const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { app, shell, screen } = require('electron');
const security = require('./security.cjs');
let _extract = null;
const extract = (...args) => (_extract || (_extract = require('extract-zip')))(...args);

let _mclc = null;
function getMclc() {
  if (!_mclc) {
    const mclc = require('minecraft-launcher-core');
    const MclcHandler = require('minecraft-launcher-core/components/handler');
    patchMclcHandler(MclcHandler);
    _mclc = mclc;
  }
  return _mclc;
}

let _msmc = null;
const getAuthClass = () => (_msmc || (_msmc = require('msmc'))).Auth;

const lazyModule = (loader) => {
  let cached = null;
  return new Proxy(
    {},
    {
      get(_target, prop) {
        if (!cached) cached = loader();
        const val = cached[prop];
        return typeof val === 'function' ? val.bind(cached) : val;
      }
    }
  );
};

const horizon = lazyModule(() => require('./horizon.cjs'));
const instanceTools = lazyModule(() => require('./instanceTools.cjs'));
const skinServer = lazyModule(() => require('./skinServer.cjs'));
const serverManager = lazyModule(() => require('./serverManager.cjs'));
const bedrock = lazyModule(() => require('./bedrock.cjs'));

async function runBoundedPool(items, concurrency, workerFn) {
  const queue = [...items];
  const limit = Math.max(1, Math.min(32, Number(concurrency) || 12));
  const workers = Array.from({ length: Math.min(limit, queue.length || 1) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      if (item !== undefined) await workerFn(item);
    }
  });
  await Promise.all(workers);
}

function patchMclcHandler(MclcHandler) {
if (!MclcHandler.__reitPatched) {
  MclcHandler.__reitPatched = true;
  const origParseRule = MclcHandler.prototype.parseRule;

  MclcHandler.prototype.parseRule = function patchedParseRule(lib) {
    const name = String(lib?.name || '');
    if (process.platform === 'win32' && process.arch === 'x64') {
      if (
        name.endsWith(':natives-windows-arm64') ||
        name.endsWith(':natives-windows-x86') ||
        name.endsWith(':natives-macos-arm64') ||
        name.endsWith(':natives-linux-arm64')
      ) {
        return true;
      }
      if (Array.isArray(lib?.rules) && lib.rules.some((r) => r?.action === 'allow' && r?.os?.arch === 'x86')) {
        return true;
      }
    }
    return origParseRule.call(this, lib);
  };

  MclcHandler.prototype.getNatives = async function patchedGetNatives() {
    const id = String(this.version?.id || '');
    const parts = id.split('.');
    const major = parseInt(parts[0] || '0', 10);
    const minor = parseInt(parts[1] || '0', 10);
    const isModernSnapshot = /^\d{2}w\d+[a-z]?$/i.test(id) && parseInt(id.slice(0, 2), 10) >= 22;
    if (major >= 26 || (major === 1 && minor >= 19) || isModernSnapshot) {
      const nativeDirectory = path.resolve(
        this.options.overrides.natives || path.join(this.options.root, 'natives', id)
      );
      const javaNativeDir = path.join(nativeDirectory, 'java');
      fs.mkdirSync(javaNativeDir, { recursive: true });
      this.client.emit('debug', `[MCLC]: Set native path to ${javaNativeDir}`);
      return javaNativeDir;
    }
    const legacyNativeDir = path.resolve(
      this.options.overrides.natives || path.join(this.options.root, 'natives', id)
    );
    if (fs.existsSync(legacyNativeDir)) {
      try {
        const entries = fs.readdirSync(legacyNativeDir);
        const hasRealNatives = entries.some((f) => /\.(dll|so(\.\d+)*|dylib|jnilib)$/i.test(f));
        if (!hasRealNatives && entries.length > 0) {
          fs.rmSync(legacyNativeDir, { recursive: true, force: true });
        }
      } catch {
        // ignore native cleanup error
      }
    }
    // Safe deduplicated native download & extraction (fixes MCLC race condition ENOENT unlink on MC 1.0 / legacy versions)
    if (!fs.existsSync(legacyNativeDir) || !fs.readdirSync(legacyNativeDir).some((f) => /\.(dll|so(\.\d+)*|dylib|jnilib)$/i.test(f))) {
      fs.mkdirSync(legacyNativeDir, { recursive: true });
      const osKey = this.getOS();
      const nativeMap = new Map();
      for (const lib of Array.isArray(this.version?.libraries) ? this.version.libraries : []) {
        if (!lib?.downloads?.classifiers) continue;
        if (this.parseRule(lib)) continue;
        const osArch = process.arch === 'ia32' ? '32' : '64';
        const nativeKey = lib.natives?.[osKey]
          ? String(lib.natives[osKey]).replace('${arch}', osArch)
          : '';
        const native =
          (nativeKey && lib.downloads.classifiers[nativeKey]) ||
          (osKey === 'osx'
            ? lib.downloads.classifiers['natives-osx'] || lib.downloads.classifiers['natives-macos']
            : lib.downloads.classifiers[`natives-${osKey}`]);
        if (!native?.url || !native?.path) continue;
        const fileName = native.path.split('/').pop();
        if (fileName && !nativeMap.has(fileName)) {
          nativeMap.set(fileName, native);
        }
      }
      const uniqueNatives = Array.from(nativeMap.entries());
      const AdmZip = require('adm-zip');
      let doneCount = 0;
      this.client.emit('progress', { type: 'natives', task: 0, total: Math.max(1, uniqueNatives.length) });
      for (const [fileName, native] of uniqueNatives) {
        const zipPath = path.join(legacyNativeDir, fileName);
        try {
          await this.downloadAsync(native.url, legacyNativeDir, fileName, true, 'natives');
          if (native.sha1 && !(await this.checkSum(native.sha1, zipPath))) {
            await this.downloadAsync(native.url, legacyNativeDir, fileName, true, 'natives');
            if (!(await this.checkSum(native.sha1, zipPath))) {
              throw new Error(`Checksum mismatch for native ${fileName}`);
            }
          }
          if (fs.existsSync(zipPath)) {
            const z = new AdmZip(zipPath);
            for (const ent of z.getEntries()) {
              if (!ent || ent.isDirectory || !ent.entryName || ent.entryName.startsWith('META-INF/')) continue;
              const target = security.safeResolveInside(legacyNativeDir, ent.entryName);
              fs.mkdirSync(path.dirname(target), { recursive: true });
              fs.writeFileSync(target, ent.getData());
            }
          }
        } catch (err) {
          this.client.emit('debug', `[MCLC]: Native warning (${fileName}): ${err?.message || err}`);
        } finally {
          try {
            if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);
          } catch {}
        }
        doneCount += 1;
        this.client.emit('progress', { type: 'natives', task: doneCount, total: Math.max(1, uniqueNatives.length) });
      }
      this.client.emit('debug', '[MCLC]: Downloaded and extracted natives');
    }
    this.client.emit('debug', `[MCLC]: Set native path to ${legacyNativeDir}`);
    return legacyNativeDir;
  };

  // Bounded asset download/check pool prevents EMFILE: too many open files on Windows
  MclcHandler.prototype.getAssets = async function patchedGetAssets() {
    const assetDirectory = path.resolve(this.options.overrides.assetRoot || path.join(this.options.root, 'assets'));
    const assetId = this.options.version.custom || this.options.version.number;
    const indexPath = path.join(assetDirectory, 'indexes', `${assetId}.json`);
    if (!fs.existsSync(indexPath) && this.version?.assetIndex?.url) {
      await this.downloadAsync(this.version.assetIndex.url, path.join(assetDirectory, 'indexes'), `${assetId}.json`, true, 'asset-json');
    }
    if (!fs.existsSync(indexPath)) return;
    const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    const keys = Object.keys(index.objects || {});
    let done = 0;
    const total = Math.max(1, keys.length);
    this.client.emit('progress', { type: 'assets', task: 0, total });

    const maxConn = Math.max(4, Math.min(16, Number(this.options?.overrides?.maxSockets) || 8));
    await runBoundedPool(keys, maxConn, async (asset) => {
      const hash = index.objects[asset].hash;
      const subhash = hash.substring(0, 2);
      const subAsset = path.join(assetDirectory, 'objects', subhash);
      const target = path.join(subAsset, hash);
      if (!fs.existsSync(target) || !(await this.checkSum(hash, target))) {
        await this.downloadAsync(`${this.options.overrides.url.resource}/${subhash}/${hash}`, subAsset, hash, true, 'assets');
      }
      done += 1;
      if (done % 25 === 0 || done === total) {
        this.client.emit('progress', { type: 'assets', task: done, total });
      }
    });

    if (this.isLegacy()) {
      const legacyDirectory = path.join(this.options.root, 'resources');
      let copied = 0;
      await runBoundedPool(keys, 12, async (asset) => {
        const hash = index.objects[asset].hash;
        const subAsset = path.join(assetDirectory, 'objects', hash.substring(0, 2));
        const dest = path.join(legacyDirectory, asset);
        if (!fs.existsSync(path.dirname(dest))) {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
        }
        if (!fs.existsSync(dest) && fs.existsSync(path.join(subAsset, hash))) {
          fs.copyFileSync(path.join(subAsset, hash), dest);
        }
        copied += 1;
        if (copied % 25 === 0 || copied === total) {
          this.client.emit('progress', { type: 'assets-copy', task: copied, total });
        }
      });
    }
    this.client.emit('debug', '[MCLC]: Downloaded assets');
  };

  // Bounded library download pool prevents EMFILE during Forge/NeoForge/Vanilla library downloads
  MclcHandler.prototype.downloadToDirectory = async function patchedDownloadToDirectory(directory, libraries, eventName) {
    const libs = [];
    const list = (libraries || []).filter(Boolean);
    let done = 0;
    const total = Math.max(1, list.length);
    const maxConn = Math.max(4, Math.min(12, Number(this.options?.overrides?.maxSockets) || 8));

    await runBoundedPool(list, maxConn, async (library) => {
      if (this.parseRule(library)) {
        done += 1;
        return;
      }
      const lib = String(library.name || '').split(':');
      let jarPath;
      let name;
      if (library.downloads?.artifact?.path) {
        const segs = library.downloads.artifact.path.split('/');
        name = segs[segs.length - 1];
        jarPath = path.join(directory, this.popString(library.downloads.artifact.path));
      } else {
        name = `${lib[1]}-${lib[2]}${lib[3] ? '-' + lib[3] : ''}.jar`;
        jarPath = path.join(directory, `${lib[0].replace(/\./g, '/')}/${lib[1]}/${lib[2]}`);
      }
      const dlLib = async () => {
        if (library.url) {
          const baseLibUrl = library.url.endsWith('/') ? library.url : `${library.url}/`;
          const url = `${baseLibUrl}${lib[0].replace(/\./g, '/')}/${lib[1]}/${lib[2]}/${name}`;
          await this.downloadAsync(url, jarPath, name, true, eventName);
        } else if (library.downloads?.artifact?.url) {
          await this.downloadAsync(library.downloads.artifact.url, jarPath, name, true, eventName);
        }
      };
      const fullJar = path.join(jarPath, name);
      if (!fs.existsSync(fullJar)) await dlLib();
      if (library.downloads?.artifact?.sha1 && !(await this.checkSum(library.downloads.artifact.sha1, fullJar))) {
        await dlLib();
        if (!(await this.checkSum(library.downloads.artifact.sha1, fullJar))) {
          try { if (fs.existsSync(fullJar)) fs.unlinkSync(fullJar); } catch {}
          throw new Error(`Library checksum mismatch after retry: ${name}`);
        }
      }
      done += 1;
      this.client.emit('progress', { type: eventName, task: done, total });
      libs.push(fullJar);
    });
    return libs;
  };
}
}

let activeChild = null;
let launcherInstance = null;
let cachedMojangManifest = null;
let launchSeq = 0;
let launchInProgress = false;
let launchStartedAt = 0;
let activeLocalSkinSrv = null;
let activeHeadlessInstallers = 0;

function isChildProcessAlive(child) {
  if (!child || child.exitCode !== null || !child.pid) return false;
  try {
    process.kill(child.pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

function assertSafeInstanceDir(instanceDir, { allowServers = false } = {}) {
  if (typeof instanceDir !== 'string') {
    throw new Error('Invalid instanceDir');
  }
  const trimmed = instanceDir.trim();
  if (!trimmed || trimmed.includes('\0') || /^(?:\\\\|\/\/)/.test(trimmed)) {
    throw new Error('Unsafe instanceDir blocked');
  }
  const resolved = path.resolve(trimmed);
  const root = path.parse(resolved).root;
  if (!resolved || resolved === root) {
    throw new Error('Invalid instanceDir root');
  }
  const knownBases = [getDefaultGameDir(), lastActiveBaseDir].filter(Boolean);
  for (const base of knownBases) {
    const allowedRoots = allowServers
      ? [path.join(path.resolve(base), 'instances'), path.join(path.resolve(base), 'servers')]
      : [path.join(path.resolve(base), 'instances')];
    for (const ar of allowedRoots) {
      try {
        const rel = path.relative(ar, resolved);
        if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
          return security.safeResolveInside(ar, rel, { allowBase: false });
        }
      } catch {}
    }
  }
  // Support user-configured custom gameDir before first launch sets lastActiveBaseDir
  const parentDir = path.dirname(resolved);
  const parentName = path.basename(parentDir).toLowerCase();
  if (parentName !== 'instances' && !(allowServers && parentName === 'servers')) {
    throw new Error('instanceDir must be inside an instances directory');
  }
  return security.safeResolveInside(parentDir, path.basename(resolved), { allowBase: false });
}

function killProcessTree(child) {
  if (!child) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    } else if (child.pid) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    }
  } catch {
    // ignore
  }
  try {
    if (typeof child.kill === 'function') child.kill('SIGKILL');
  } catch {
    // ignore
  }
}

function httpRequestJson(url, options = {}, bodyObj = null, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let reqUrl;
    try {
      reqUrl = security.assertSafeHttpUrl(url);
    } catch (e) {
      reject(e);
      return;
    }
    const payload = bodyObj ? JSON.stringify(bodyObj) : null;
    const reqOpts = {
      hostname: reqUrl.hostname,
      port: reqUrl.port || 443,
      path: reqUrl.pathname + reqUrl.search,
      method: options.method || (payload ? 'POST' : 'GET'),
      headers: {
        'User-Agent': 'ReitLauncher/1.2.0',
        Accept: 'application/json',
        ...(payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload)
            }
          : {}),
        ...(options.headers || {})
      }
    };

    const req = https.request(reqOpts, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && !payload) {
        res.resume();
        if (redirectsLeft <= 0) {
          reject(new Error(`Too many redirects (${url})`));
          return;
        }
        try {
          const nextUrl = new URL(res.headers.location, reqUrl).toString();
          security.assertSafeHttpUrl(nextUrl);
          httpRequestJson(nextUrl, options, null, redirectsLeft - 1).then(resolve).catch(reject);
        } catch (e) {
          reject(e);
        }
        return;
      }

      let raw = '';
      res.on('data', (chunk) => {
        if (raw.length < 8 * 1024 * 1024) raw += chunk;
      });
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = raw ? JSON.parse(raw) : {};
        } catch {
          parsed = { raw };
        }
        if (res.statusCode && res.statusCode >= 400) {
          const err = new Error(parsed?.errorMessage || parsed?.error || `HTTP ${res.statusCode}`);
          err.statusCode = res.statusCode;
          err.body = parsed;
          reject(err);
          return;
        }
        resolve(parsed);
      });
    });

    const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 20000;
    req.setTimeout(timeoutMs, () => {
      const err = new Error(`Request timeout after ${timeoutMs}ms`);
      req.destroy(err);
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function fetchJson(url, options = {}) {
  return httpRequestJson(url, { method: 'GET', ...options });
}

function downloadFile(url, destPath, onProgress, redirectsLeft = 6) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = security.assertSafeHttpUrl(url);
    } catch (err) {
      reject(err);
      return;
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const partPath = `${destPath}.part-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;
    const cleanupPart = () => {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {}
    };
    let settled = false;
    const fail = (err, fileStream) => {
      if (settled) return;
      settled = true;
      if (fileStream && !fileStream.closed) {
        fileStream.once('close', cleanupPart);
        fileStream.destroy();
      } else {
        cleanupPart();
      }
      reject(err);
    };
    const req = https
      .get(
        parsedUrl.toString(),
        {
          headers: {
            'User-Agent': 'ReitLauncher/1.2.0'
          },
          timeout: 45000
        },
        (res) => {
          if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              fail(new Error('Too many redirects'));
              return;
            }
            let nextUrl;
            try {
              nextUrl = new URL(res.headers.location, parsedUrl).toString();
            } catch (e) {
              fail(e);
              return;
            }
            settled = true;
            downloadFile(nextUrl, destPath, onProgress, redirectsLeft - 1).then(resolve, reject);
            return;
          }
          if (res.statusCode && res.statusCode >= 400) {
            res.resume();
            fail(new Error(`HTTP ${res.statusCode} downloading ${url}`));
            return;
          }
          const total = parseInt(res.headers['content-length'] || '0', 10);
          let downloaded = 0;
          const file = fs.createWriteStream(partPath);
          res.on('data', (chunk) => {
            downloaded += chunk.length;
            if (onProgress && total > 0) {
              onProgress({ downloaded, total, percent: Math.round((downloaded / total) * 100) });
            }
          });
          res.on('aborted', () => fail(new Error(`Download aborted: ${url}`), file));
          res.on('close', () => {
            if (!res.complete && !settled) {
              fail(new Error(`Incomplete download stream: ${url}`), file);
            }
          });
          res.on('error', (err) => fail(err, file));
          res.pipe(file);
          file.on('finish', () => {
            file.close(() => {
              if (settled) {
                cleanupPart();
                return;
              }
              if (total > 0 && downloaded !== total) {
                fail(new Error(`Truncated download (${downloaded}/${total} bytes): ${path.basename(destPath)}`));
                return;
              }
              try {
                fs.renameSync(partPath, destPath);
                settled = true;
                resolve(destPath);
              } catch (err) {
                fail(err);
              }
            });
          });
          file.on('error', (err) => fail(err, file));
        }
      );
    req.on('timeout', () => req.destroy(new Error(`Timeout downloading ${url}`)));
    req.on('error', (err) => fail(err));
  });
}

function copyDirRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (security.isBlockedExecutableName(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function offlineUuid(username) {
  const md5 = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest();
  md5[6] = (md5[6] & 0x0f) | 0x30;
  md5[8] = (md5[8] & 0x3f) | 0x80;
  const hex = md5.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isPre120(versionStr) {
  const s = String(versionStr || '').trim();
  if (/^[ab]\d+\.\d+/i.test(s)) return true;
  const parts = s.split('.');
  const major = parseInt(parts[0] || '0', 10);
  const minor = parseInt(parts[1] || '0', 10);
  return major === 1 && !Number.isNaN(minor) && minor >= 0 && minor < 20;
}

const BLOCKED_JVM_ARG_RE = /^(-XX:(OnError|OnOutOfMemoryError|ErrorFile|CrashOnOutOfMemoryError)|-agentlib|-agentpath|-javaagent|-Xrunjdwp|-Xbootclasspath|-Dsun\.boot|-Dcom\.sun\.management|-Djava\.security\.manager|@)/i;

function splitJvmArgs(raw) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(raw || ''))) !== null) {
    const tok = String(m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!tok || BLOCKED_JVM_ARG_RE.test(tok)) continue;
    out.push(tok);
  }
  return out;
}

function getJavaMajor(javaExe) {
  return new Promise((resolve) => {
    if (!javaExe || !fs.existsSync(javaExe)) {
      resolve(0);
      return;
    }
    execFile(javaExe, ['-version'], { timeout: 3000 }, (_err, stdout, stderr) => {
      const output = `${stderr || ''}\n${stdout || ''}`.trim();
      const match = output.match(/version\s+"([^"]+)"/i);
      if (!match) {
        resolve(0);
        return;
      }
      const ver = match[1];
      if (ver.startsWith('1.')) {
        resolve(parseInt(ver.split('.')[1] || '8', 10) || 8);
      } else {
        resolve(parseInt(ver.split('.')[0] || '0', 10) || 0);
      }
    });
  });
}

function fallbackJavaMajor(versionStr, versionType) {
  if (versionType === 'old_alpha' || versionType === 'old_beta') return 8;
  const parts = String(versionStr || '').split('.');
  const first = parseInt(parts[0] || '1', 10);
  const minor = parseInt(parts[1] || '0', 10);
  if (first >= 26) return 25;
  if (first === 1 && !Number.isNaN(minor)) {
    if (minor <= 16) return 8;
    if (minor <= 19 || (minor === 20 && parseInt(parts[2] || '0', 10) <= 4)) return 17;
  }
  return 21;
}

async function getRequiredJavaMajor(mcVersion, versionType) {
  try {
    if (!cachedMojangManifest) {
      cachedMojangManifest = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    }
    const entry = (cachedMojangManifest?.versions || []).find((v) => v.id === mcVersion);
    if (entry?.url) {
      const meta = await fetchJson(entry.url);
      const major = Number(meta?.javaVersion?.majorVersion || 0);
      if (major > 0) return major;
    }
  } catch {
    // fallback below
  }
  return fallbackJavaMajor(mcVersion, versionType);
}

const JAVA_META_FILENAME = '.reit-java-meta.json';
const JAVA_STAGED_MARKER = '.reit-staged.json';
const activeJavaMajorOps = new Set();
const inFlightJavaEnsure = new Map();
function javaOpLockKey(baseDir, major) {
  const norm = path.resolve(String(baseDir || '.'));
  return `${process.platform === 'win32' ? norm.toLowerCase() : norm}::${major}`;
}

function parseJavaVersionString(rawStr) {
  const clean = String(rawStr || '')
    .trim()
    .replace(/^Temurin-/i, '')
    .replace(/^jdk-?/i, '');
  if (!clean) return null;

  // Java 8 style: 1.8.0_514 or 1.8.0_514-b01
  const j8 = clean.match(/^1\.(\d+)\.0_(\d+)(?:-b(\d+))?/i);
  if (j8) {
    return {
      tuple: [Number(j8[1]) || 8, 0, Number(j8[2]) || 0, 0],
      build: j8[3] !== undefined ? Number(j8[3]) : null
    };
  }

  // Java 8u514-b01 style
  const j8Short = clean.match(/^8u(\d+)(?:-?b(\d+))?/i);
  if (j8Short) {
    return {
      tuple: [8, 0, Number(j8Short[1]) || 0, 0],
      build: j8Short[2] !== undefined ? Number(j8Short[2]) : null
    };
  }

  // Modern Temurin style: 21.0.13.1+2-LTS / 17.0.21+9 / 25.0.5.1+2
  const mod = clean.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?(?:\+(\d+))?/);
  if (mod) {
    return {
      tuple: [
        Number(mod[1]) || 0,
        Number(mod[2] || 0),
        Number(mod[3] || 0),
        Number(mod[4] || 0)
      ],
      build: mod[5] !== undefined ? Number(mod[5]) : null
    };
  }
  return null;
}

function parseJavaReleaseFile(targetDir) {
  if (!targetDir || !fs.existsSync(targetDir)) return null;

  // Prefer launcher-written metadata when present (exact Adoptium release_name + build)
  const metaPath = path.join(targetDir, JAVA_META_FILENAME);
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const v = meta?.version;
      if (v && Number.isFinite(Number(v.major))) {
        return {
          releaseName: meta.releaseName || '',
          versionStr: meta.openjdkVersion || meta.semver || String(v.major),
          tuple: [
            Number(v.major) || 0,
            Number(v.minor) || 0,
            Number(v.security) || 0,
            Number(v.patch) || 0
          ],
          build: v.build !== undefined && v.build !== null ? Number(v.build) : null
        };
      }
    } catch {
      // fall through to release file
    }
  }

  const releasePath = path.join(targetDir, 'release');
  if (!fs.existsSync(releasePath)) return null;

  try {
    const raw = fs.readFileSync(releasePath, 'utf8');
    const kv = {};
    for (const line of raw.split(/\r?\n/)) {
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
      kv[key] = val;
    }
    const candidate = kv.IMPLEMENTOR_VERSION || kv.JAVA_RUNTIME_VERSION || kv.JAVA_VERSION || '';
    const parsed = parseJavaVersionString(candidate) || parseJavaVersionString(kv.JAVA_VERSION || '');
    if (!parsed) return null;
    return {
      releaseName: '',
      versionStr: candidate || kv.JAVA_VERSION || '',
      tuple: parsed.tuple,
      build: parsed.build
    };
  } catch {
    return null;
  }
}

function isJavaUpdateAvailable(installedInfo, remoteAsset) {
  if (!installedInfo || !remoteAsset?.version) return false;
  if (
    installedInfo.releaseName &&
    remoteAsset.releaseName &&
    installedInfo.releaseName === remoteAsset.releaseName
  ) {
    return false;
  }
  const rv = remoteAsset.version;
  const remoteTuple = [
    Number(rv.major) || 0,
    Number(rv.minor) || 0,
    Number(rv.security) || 0,
    Number(rv.patch) || 0
  ];
  const localTuple = Array.isArray(installedInfo.tuple) ? installedInfo.tuple : [0, 0, 0, 0];
  for (let i = 0; i < 4; i += 1) {
    if (remoteTuple[i] > (localTuple[i] || 0)) return true;
    if (remoteTuple[i] < (localTuple[i] || 0)) return false;
  }
  const remoteBuild = rv.build !== undefined && rv.build !== null ? Number(rv.build) : null;
  if (installedInfo.build !== null && remoteBuild !== null && Number.isFinite(remoteBuild)) {
    return remoteBuild > installedInfo.build;
  }
  return false;
}

function getJavaBinName() {
  return process.platform === 'win32' ? 'java.exe' : 'java';
}

function resolveJavaBinInHome(homeDir) {
  if (!homeDir) return null;
  const binName = getJavaBinName();
  const candidates = [
    path.join(homeDir, 'bin', binName),
    path.join(homeDir, 'Contents', 'Home', 'bin', binName)
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function getAdoptiumTarget() {
  const osName = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux';
  const arch = process.arch === 'arm64' ? 'aarch64' : 'x64';
  const ext = osName === 'windows' ? '.zip' : '.tar.gz';
  return { osName, arch, ext };
}

function extractJavaArchive(archivePath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  if (/\.(tar\.gz|tgz)$/i.test(archivePath)) {
    return new Promise((resolve, reject) => {
      execFile('tar', ['--no-same-owner', '-xzf', archivePath, '-C', destDir], (err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
  return extract(archivePath, { dir: destDir });
}

function findUnpackedJavaRoot(extractDir) {
  const entries = fs.readdirSync(extractDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  for (const d of entries) {
    const dirPath = path.join(extractDir, d.name);
    if (resolveJavaBinInHome(dirPath)) {
      const macHome = path.join(dirPath, 'Contents', 'Home');
      return fs.existsSync(path.join(macHome, 'bin', getJavaBinName())) ? macHome : dirPath;
    }
  }
  return null;
}

function getInstalledJavaDirs(baseDir) {
  const runtimeDir = path.join(baseDir, 'runtime');
  if (!fs.existsSync(runtimeDir)) return [];
  try {
    return fs
      .readdirSync(runtimeDir, { withFileTypes: true })
      .map((entry) => {
        if (!entry.isDirectory()) return null;
        const m = entry.name.match(/^jre(\d+)$/i);
        if (!m) return null;
        const major = Number(m[1]);
        const targetDir = path.join(runtimeDir, entry.name);
        if (!resolveJavaBinInHome(targetDir)) return null;
        return { major, folderName: entry.name, targetDir };
      })
      .filter(Boolean)
      .sort((a, b) => a.major - b.major);
  } catch {
    return [];
  }
}

async function fetchLatestAdoptiumAsset(majorVersion) {
  const { osName, arch } = getAdoptiumTarget();
  const apiUrl = `https://api.adoptium.net/v3/assets/latest/${majorVersion}/hotspot?architecture=${arch}&image_type=jre&os=${osName}`;
  const list = await fetchJson(apiUrl, { timeoutMs: 12000 });
  if (!Array.isArray(list) || list.length === 0) return null;
  const item = list.find((entry) => entry?.binary?.package?.link) || list[0];
  const link = item?.binary?.package?.link;
  if (!link) return null;
  return {
    major: Number(majorVersion),
    releaseName: String(item.release_name || ''),
    openjdkVersion: String(item.version?.openjdk_version || item.release_name || `Java ${majorVersion}`),
    semver: String(item.version?.semver || ''),
    version: item.version || { major: Number(majorVersion), minor: 0, security: 0, patch: 0 },
    link,
    checksum: String(item.binary?.package?.checksum || '').toLowerCase()
  };
}

function verifyFileSha256(filePath, expectedHex) {
  return new Promise((resolve) => {
    const targetHex = String(expectedHex || '').trim().toLowerCase();
    if (!targetHex) {
      resolve(true);
      return;
    }
    try {
      const hash = crypto.createHash('sha256');
      const stream = fs.createReadStream(filePath);
      stream.on('data', (chunk) => hash.update(chunk));
      stream.on('end', () => resolve(hash.digest('hex').toLowerCase() === targetHex));
      stream.on('error', () => resolve(false));
    } catch {
      resolve(false);
    }
  });
}

function writeJavaMeta(targetDir, asset) {
  if (!targetDir || !asset) return;
  try {
    fs.writeFileSync(
      path.join(targetDir, JAVA_META_FILENAME),
      JSON.stringify(
        {
          major: asset.major,
          releaseName: asset.releaseName || '',
          openjdkVersion: asset.openjdkVersion || '',
          semver: asset.semver || '',
          version: asset.version || {},
          updatedAt: new Date().toISOString()
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {
    // non-fatal
  }
}

function isJavaRuntimeBusy() {
  try {
    if (activeChild || launchInProgress) return true;
    if (activeHeadlessInstallers > 0) return true;
    if (serverManager.getServerStatus?.()?.running) return true;
    if (instanceTools.isLocalServerRunning?.()) return true;
  } catch {
    // ignore
  }
  return false;
}

function swapStagedJavaRuntime(majorVersion, baseDir, sendLog, options = {}) {
  const runtimeDir = path.join(baseDir, 'runtime');
  const folderName = `jre${majorVersion}`;
  const stagedDir = path.join(runtimeDir, `_${folderName}_staged`);
  const targetDir = path.join(runtimeDir, folderName);
  const backupDir = path.join(runtimeDir, `_${folderName}_old`);

  // Clean leftover backup from an earlier swap if possible
  if (fs.existsSync(backupDir)) {
    try {
      fs.rmSync(backupDir, { recursive: true, force: true });
    } catch {
      // still locked
    }
  }

  if (!fs.existsSync(stagedDir)) return { swapped: false, reason: 'none' };
  const stagedExe = resolveJavaBinInHome(stagedDir);
  const tzdbOk = Number(majorVersion) <= 8 || fs.existsSync(path.join(stagedDir, 'lib', 'tzdb.dat'));
  if (!stagedExe || !tzdbOk) {
    try {
      fs.rmSync(stagedDir, { recursive: true, force: true });
    } catch {}
    return { swapped: false, reason: 'invalid_staged' };
  }

  const isBusyFn = typeof options.isBusyFn === 'function' ? options.isBusyFn : isJavaRuntimeBusy;
  if (!options.forceAllowBusy && isBusyFn()) {
    return { swapped: false, reason: 'busy' };
  }
  if (fs.existsSync(backupDir)) {
    return { swapped: false, reason: 'locked' };
  }

  let versionLabel = `Java ${majorVersion}`;
  try {
    const markerPath = path.join(stagedDir, JAVA_STAGED_MARKER);
    if (fs.existsSync(markerPath)) {
      const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      versionLabel = marker.openjdkVersion || marker.releaseName || versionLabel;
    }
  } catch {}

  let movedTargetOut = false;
  try {
    if (fs.existsSync(targetDir)) {
      fs.renameSync(targetDir, backupDir);
      movedTargetOut = true;
    }
    fs.renameSync(stagedDir, targetDir);
    try {
      fs.rmSync(path.join(targetDir, JAVA_STAGED_MARKER), { force: true });
    } catch {}
    if (movedTargetOut) {
      try {
        fs.rmSync(backupDir, { recursive: true, force: true });
      } catch {
        // non-fatal, cleaned at next startup
      }
    }
    if (typeof options.onCacheInvalidate === 'function') {
      try {
        options.onCacheInvalidate();
      } catch {}
    }
    sendLog?.('INFO', `[Reit] Java ${majorVersion} обновлена до ${versionLabel}`);
    return { swapped: true, major: Number(majorVersion), label: versionLabel };
  } catch (err) {
    if (movedTargetOut && !fs.existsSync(targetDir) && fs.existsSync(backupDir)) {
      try {
        fs.renameSync(backupDir, targetDir);
      } catch {}
    }
    const code = err?.code || '';
    if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
      return { swapped: false, reason: 'locked' };
    }
    return { swapped: false, reason: 'error', error: err instanceof Error ? err.message : String(err) };
  }
}

function applyPendingJavaUpdates(baseDir, sendLog, onCacheInvalidate) {
  if (!baseDir) return [];
  const runtimeDir = path.join(baseDir, 'runtime');
  if (!fs.existsSync(runtimeDir)) return [];
  const applied = [];
  try {
    const entries = fs.readdirSync(runtimeDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const oldMatch = entry.name.match(/^_jre(\d+)_old$/i);
      if (oldMatch) {
        try {
          fs.rmSync(path.join(runtimeDir, entry.name), { recursive: true, force: true });
        } catch {}
        continue;
      }
      const stagedMatch = entry.name.match(/^_jre(\d+)_staged$/i);
      if (!stagedMatch) continue;
      const major = Number(stagedMatch[1]);
      if (activeJavaMajorOps.has(javaOpLockKey(baseDir, major))) continue;
      const res = swapStagedJavaRuntime(major, baseDir, sendLog, { onCacheInvalidate });
      if (res.swapped) applied.push(res);
    }
  } catch {
    // ignore scan errors
  }
  return applied;
}

async function checkAndUpdateInstalledJavasInBackground({ baseDirs = [], sendLog, onCacheInvalidate } = {}) {
  const dirs = Array.from(new Set((Array.isArray(baseDirs) ? baseDirs : [baseDirs]).filter((d) => typeof d === 'string' && d.trim())));
  for (const baseDir of dirs) {
    applyPendingJavaUpdates(baseDir, sendLog, onCacheInvalidate);
    const installedList = getInstalledJavaDirs(baseDir);
    for (const { major, folderName, targetDir } of installedList) {
      const lockKey = javaOpLockKey(baseDir, major);
      if (activeJavaMajorOps.has(lockKey)) continue;
      activeJavaMajorOps.add(lockKey);
      try {
        const asset = await fetchLatestAdoptiumAsset(major).catch(() => null);
        if (!asset) continue;

        const currentInfo = parseJavaReleaseFile(targetDir);
        if (!isJavaUpdateAvailable(currentInfo, asset)) continue;

        const runtimeDir = path.join(baseDir, 'runtime');
        const stagedDir = path.join(runtimeDir, `_${folderName}_staged`);
        const label = asset.openjdkVersion || asset.releaseName || `Java ${major}`;

        // Skip re-download if this exact update is already staged and intact
        let alreadyStaged = false;
        const markerPath = path.join(stagedDir, JAVA_STAGED_MARKER);
        if (fs.existsSync(markerPath) && resolveJavaBinInHome(stagedDir)) {
          try {
            const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
            if (marker.releaseName && marker.releaseName === asset.releaseName) {
              alreadyStaged = true;
            }
          } catch {}
        }

        if (!alreadyStaged) {
          const tmpDir = path.join(runtimeDir, '_tmp');
          fs.mkdirSync(tmpDir, { recursive: true });
          const { ext } = getAdoptiumTarget();
          const zipPath = path.join(tmpDir, `reit-temurin${major}-update${ext}`);
          const extractDir = path.join(runtimeDir, `_${folderName}_upd_tmp`);
          try {
            fs.rmSync(extractDir, { recursive: true, force: true });
            await downloadFile(asset.link, zipPath);
            const hashOk = await verifyFileSha256(zipPath, asset.checksum);
            if (!hashOk) {
              fs.rmSync(zipPath, { force: true });
              continue;
            }
            await extractJavaArchive(zipPath, extractDir);
            fs.rmSync(zipPath, { force: true });

            const innerDir = findUnpackedJavaRoot(extractDir);
            if (!innerDir) {
              fs.rmSync(extractDir, { recursive: true, force: true });
              continue;
            }
            if (process.platform !== 'win32') {
              const unpackedBin = resolveJavaBinInHome(innerDir);
              if (unpackedBin) {
                try { fs.chmodSync(unpackedBin, 0o755); } catch {}
              }
            }

            writeJavaMeta(innerDir, asset);
            fs.writeFileSync(
              path.join(innerDir, JAVA_STAGED_MARKER),
              JSON.stringify({ major, releaseName: asset.releaseName, openjdkVersion: label }),
              'utf8'
            );

            fs.rmSync(stagedDir, { recursive: true, force: true });
            fs.renameSync(innerDir, stagedDir);
            fs.rmSync(extractDir, { recursive: true, force: true });
          } catch {
            try { fs.rmSync(zipPath, { force: true }); } catch {}
            try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch {}
            continue;
          }
        }

        const swapRes = swapStagedJavaRuntime(major, baseDir, sendLog, { onCacheInvalidate });
        if (!swapRes.swapped && (swapRes.reason === 'busy' || swapRes.reason === 'locked')) {
          sendLog?.(
            'INFO',
            `[Reit] Новая Java ${major} (${label}) скачана в фоне и применится после закрытия игры`
          );
        }
      } finally {
        activeJavaMajorOps.delete(lockKey);
      }
    }
  }
}

async function ensureJavaRuntime(majorVersion, baseDir, sendLog, sendProgress, onCacheInvalidate) {
  const lockKey = javaOpLockKey(baseDir, majorVersion);
  if (inFlightJavaEnsure.has(lockKey)) {
    return inFlightJavaEnsure.get(lockKey);
  }
  applyPendingJavaUpdates(baseDir, sendLog, onCacheInvalidate);
  const runtimeDir = path.join(baseDir, 'runtime');
  const folderName = `jre${majorVersion}`;
  const targetDir = path.join(runtimeDir, folderName);
  const binName = getJavaBinName();
  const javaExe = path.join(targetDir, 'bin', binName);
  const tzdbOk = majorVersion <= 8 || fs.existsSync(path.join(targetDir, 'lib', 'tzdb.dat'));
  if (fs.existsSync(javaExe) && tzdbOk) return javaExe;

  const runPromise = (async () => {
    activeJavaMajorOps.add(lockKey);
    const tmpDir = path.join(runtimeDir, '_tmp');
    const { osName, arch, ext } = getAdoptiumTarget();
    const zipPath = path.join(tmpDir, `reit-temurin${majorVersion}-jre${ext}`);
    const tmpExtract = path.join(runtimeDir, `_${folderName}_tmp`);
    try {
      fs.mkdirSync(runtimeDir, { recursive: true });
      fs.mkdirSync(tmpDir, { recursive: true });
      const asset = await fetchLatestAdoptiumAsset(majorVersion).catch(() => null);
      const url =
        asset?.link ||
        `https://api.adoptium.net/v3/binary/latest/${majorVersion}/ga/${osName}/${arch}/jre/hotspot/normal/eclipse`;
      sendLog('INFO', `[Reit] Загрузка Java ${majorVersion} (Temurin JRE)…`);
      await downloadFile(url, zipPath, (prog) => {
        sendProgress({ task: prog.downloaded, total: prog.total, type: `java${majorVersion}-jre` });
      });
      if (asset?.checksum) {
        const okHash = await verifyFileSha256(zipPath, asset.checksum);
        if (!okHash) {
          throw new Error(`Ошибка проверки SHA-256 архива Java ${majorVersion} JRE`);
        }
      }

      fs.rmSync(tmpExtract, { recursive: true, force: true });
      await extractJavaArchive(zipPath, tmpExtract);

      const unpackedHome = findUnpackedJavaRoot(tmpExtract);
      if (!unpackedHome) {
        throw new Error(`Не удалось распаковать Java ${majorVersion} JRE`);
      }
      fs.rmSync(targetDir, { recursive: true, force: true });
      fs.renameSync(unpackedHome, targetDir);
      if (asset) writeJavaMeta(targetDir, asset);

      if (!fs.existsSync(javaExe)) {
        throw new Error(`${binName} не найден в архиве Java ${majorVersion} JRE`);
      }
      if (process.platform !== 'win32') {
        try { fs.chmodSync(javaExe, 0o755); } catch {}
      }
      try {
        onCacheInvalidate?.();
      } catch {}
      sendLog('INFO', `[Reit] Java ${majorVersion} JRE готова к запуску`);
      return javaExe;
    } finally {
      try { fs.rmSync(zipPath, { force: true }); } catch {}
      try { fs.rmSync(tmpExtract, { recursive: true, force: true }); } catch {}
      activeJavaMajorOps.delete(lockKey);
      inFlightJavaEnsure.delete(lockKey);
    }
  })();
  inFlightJavaEnsure.set(lockKey, runPromise);
  return runPromise;
}

function classifyLogLine(line) {
  if (/\[.*\/ERROR\]|Exception|FATAL|Error:/i.test(line)) return 'ERROR';
  if (/\[.*\/WARN\]|Warning:/i.test(line)) return 'WARN';
  return 'INFO';
}

async function fetchLoaderVersionsList(loader, mcVersion) {
  if (!mcVersion || loader === 'vanilla') return [];
  if (loader === 'fabric') {
    const list = await fetchJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`);
    return Array.isArray(list)
      ? list.map((item) => ({
          version: item.loader?.version,
          stable: Boolean(item.loader?.stable)
        })).filter((x) => x.version)
      : [];
  }
  if (loader === 'quilt') {
    const list = await fetchJson(`https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mcVersion)}`);
    return Array.isArray(list)
      ? list.map((item) => ({
          version: item.loader?.version,
          stable: !String(item.loader?.version || '').includes('beta')
        })).filter((x) => x.version)
      : [];
  }
  if (loader === 'forge') {
    const data = await fetchJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
    const promos = data?.promos || {};
    const out = [];
    const rec = promos[`${mcVersion}-recommended`];
    const lat = promos[`${mcVersion}-latest`];
    if (rec) out.push({ version: rec, stable: true });
    if (lat && lat !== rec) out.push({ version: lat, stable: false });
    return out;
  }
  if (loader === 'neoforge') {
    const data = await fetchJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
    const all = Array.isArray(data?.versions) ? data.versions : [];
    const parts = mcVersion.split('.');
    const p0 = Number(parts[0] || 0);
    let prefix = parts.length >= 2 ? `${parts[1]}.${parts[2] || '0'}` : mcVersion;
    if (mcVersion === '1.20.1') {
      prefix = '47.1';
    } else if (p0 >= 26) {
      prefix = `${parts[0]}.${parts[1] || '0'}`;
    }
    const matched = all.filter((v) => v.startsWith(`${prefix}.`)).reverse();
    return matched.slice(0, 25).map((v) => ({
      version: v,
      stable: !v.includes('beta') && !v.includes('alpha')
    }));
  }
  return [];
}

function findInstalledForgeCustomProfile(instanceRoot, token) {
  const versDir = path.join(instanceRoot, 'versions');
  if (!fs.existsSync(versDir)) return null;
  const entries = fs.readdirSync(versDir, { withFileTypes: true }).filter((d) => d.isDirectory());
  const exact = entries.find((d) => {
    const okJson = fs.existsSync(path.join(versDir, d.name, `${d.name}.json`));
    return okJson && (d.name === token || d.name.endsWith(`-${token}`) || d.name.includes(`-${token}-`));
  });
  return exact ? exact.name : null;
}

function runHeadlessInstaller(javaExe, installerPath, instanceRoot, sendLog) {
  activeHeadlessInstallers += 1;
  return new Promise((resolve, reject) => {
    const lpPath = path.join(instanceRoot, 'launcher_profiles.json');
    if (!fs.existsSync(lpPath)) {
      fs.writeFileSync(lpPath, JSON.stringify({ profiles: {} }, null, 2), 'utf8');
    }
    const child = execFile(
      javaExe || 'java',
      ['-Djava.awt.headless=true', '-jar', installerPath, '--installClient', instanceRoot],
      { cwd: instanceRoot, timeout: 180000, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => {
        activeHeadlessInstallers = Math.max(0, activeHeadlessInstallers - 1);
        if (err) {
          reject(new Error(stderr || stdout || err.message));
          return;
        }
        resolve(stdout || '');
      }
    );
    child.stdout?.on('data', (c) => {
      const lines = String(c).split(/\r?\n/).filter(Boolean);
      for (const l of lines.slice(-2)) sendLog?.('INFO', `[Installer] ${l}`);
    });
  });
}

function isLegacyPreAuthlibMcVersion(versionStr, versionType) {
  if (versionType === 'old_alpha' || versionType === 'old_beta') return true;
  const m = String(versionStr || '').trim().match(/^1\.(\d+)(?:\.(\d+))?/);
  if (!m) return false;
  const minor = Number(m[1]);
  const patch = Number(m[2] || 0);
  if (minor < 7) return true;
  if (minor === 7 && patch < 6) return true;
  return false;
}

async function ensureModLoader({ loader, mcVersion, loaderVersion, instanceRoot, javaExe, sendLog }) {
  if (!loader || loader === 'vanilla') return {};

  let resolvedLoaderVer = loaderVersion;
  if (!resolvedLoaderVer) {
    const available = await fetchLoaderVersionsList(loader, mcVersion);
    const preferred = available.find((v) => v.stable) || available[0];
    resolvedLoaderVer = preferred?.version;
  }

  if (!resolvedLoaderVer) {
    throw new Error(`Не найдена совместимая версия ${loader} для Minecraft ${mcVersion}`);
  }

  if (loader === 'fabric' || loader === 'quilt') {
    const customId = `${loader}-${mcVersion}-${resolvedLoaderVer}`;
    const verDir = path.join(instanceRoot, 'versions', customId);
    const jsonPath = path.join(verDir, `${customId}.json`);
    if (!fs.existsSync(jsonPath)) {
      fs.mkdirSync(verDir, { recursive: true });
      const profileUrl =
        loader === 'fabric'
          ? `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(resolvedLoaderVer)}/profile/json`
          : `https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(resolvedLoaderVer)}/profile/json`;
      sendLog('INFO', `[Reit] Загрузка профиля ${loader} ${resolvedLoaderVer} для ${mcVersion}`);
      const profileJson = await fetchJson(profileUrl);
      profileJson.id = customId;
      fs.writeFileSync(jsonPath, JSON.stringify(profileJson, null, 2), 'utf8');
    }
    return { custom: customId };
  }

  const mcParts = String(mcVersion || '').split('.');
  const isModernForgeMc = parseInt(mcParts[0] || '1', 10) >= 26 || parseInt(mcParts[1] || '0', 10) >= 13;

  if (loader === 'forge') {
    const fullVer = `${mcVersion}-${resolvedLoaderVer}`;
    if (isModernForgeMc && javaExe) {
      const expectedForgeClientJar = path.join(
        instanceRoot,
        'libraries',
        'net',
        'minecraftforge',
        'forge',
        fullVer,
        `forge-${fullVer}-client.jar`
      );
      const hasValidForgeClient = (() => {
        try {
          if (fs.existsSync(expectedForgeClientJar) && fs.statSync(expectedForgeClientJar).size > 100 * 1024) return true;
        } catch {}
        // Forge 1.18+ (ModLauncher 9+) sometimes doesn't produce a standalone -client.jar if it uses client-*-srg.jar directly
        const mcMajor = parseInt(mcParts[0] || '1', 10);
        const mcMinor = parseInt(mcParts[1] || '0', 10);
        if (mcMajor >= 26 || mcMinor >= 18) return true;
        return false;
      })();
      const existingCustom = findInstalledForgeCustomProfile(instanceRoot, resolvedLoaderVer);
      if (existingCustom && hasValidForgeClient) {
        return { custom: existingCustom };
      }
      if (existingCustom && !hasValidForgeClient) {
        sendLog('WARN', `[Reit] Обнаружен неполный Forge ${fullVer} (нет forge-${fullVer}-client.jar) — выполняется автовосстановление…`);
        try {
          fs.rmSync(path.join(instanceRoot, 'versions', existingCustom), { recursive: true, force: true });
        } catch {}
      }
      const installerPath = path.join(instanceRoot, `forge-${fullVer}-installer.jar`);
      if (!fs.existsSync(installerPath)) {
        const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${fullVer}/forge-${fullVer}-installer.jar`;
        sendLog('INFO', `[Reit] Загрузка Forge ${fullVer}…`);
        await downloadFile(url, installerPath);
      }
      try {
        sendLog('INFO', `[Reit] Установка Forge ${fullVer} (headless client, без конфликтов модулей)…`);
        await runHeadlessInstaller(javaExe, installerPath, instanceRoot, sendLog);
        const installedId = findInstalledForgeCustomProfile(instanceRoot, resolvedLoaderVer) || `${mcVersion}-forge-${resolvedLoaderVer}`;
        const mcMajor = parseInt(mcParts[0] || '1', 10);
        const mcMinor = parseInt(mcParts[1] || '0', 10);
        const needClientJar = mcMajor === 1 && mcMinor >= 13 && mcMinor <= 17;
        const clientJarOk = !needClientJar || (fs.existsSync(expectedForgeClientJar) && fs.statSync(expectedForgeClientJar).size > 100 * 1024);
        if (fs.existsSync(path.join(instanceRoot, 'versions', installedId, `${installedId}.json`)) && clientJarOk) {
          fs.rmSync(installerPath, { force: true });
          return { custom: installedId };
        }
        if (!clientJarOk) {
          sendLog('WARN', `[Reit] Forge ${fullVer} installer не создал forge-${fullVer}-client.jar — повтор через ForgeWrapper.`);
        }
      } catch (instErr) {
        sendLog('WARN', `[Reit] Fallback ForgeWrapper: ${instErr instanceof Error ? instErr.message : String(instErr)}`);
      }
      return { forge: installerPath };
    }
    const installerPath = path.join(instanceRoot, `forge-${fullVer}-installer.jar`);
    if (!fs.existsSync(installerPath)) {
      const url = `https://maven.minecraftforge.net/net/minecraftforge/forge/${fullVer}/forge-${fullVer}-installer.jar`;
      sendLog('INFO', `[Reit] Загрузка Forge ${fullVer}`);
      await downloadFile(url, installerPath);
    }
    return { forge: installerPath };
  }

  if (loader === 'neoforge') {
    const existingCustom = findInstalledForgeCustomProfile(instanceRoot, resolvedLoaderVer);
    if (existingCustom) {
      return { custom: existingCustom };
    }
    const installerPath = path.join(instanceRoot, `neoforge-${resolvedLoaderVer}-installer.jar`);
    if (!fs.existsSync(installerPath)) {
      const url = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${resolvedLoaderVer}/neoforge-${resolvedLoaderVer}-installer.jar`;
      sendLog('INFO', `[Reit] Загрузка NeoForge ${resolvedLoaderVer}`);
      await downloadFile(url, installerPath);
    }
    if (javaExe) {
      try {
        sendLog('INFO', `[Reit] Установка NeoForge ${resolvedLoaderVer} (headless client)…`);
        await runHeadlessInstaller(javaExe, installerPath, instanceRoot, sendLog);
        const installedId = findInstalledForgeCustomProfile(instanceRoot, resolvedLoaderVer);
        if (installedId) {
          fs.rmSync(installerPath, { force: true });
          return { custom: installedId };
        }
      } catch (instErr) {
        sendLog('WARN', `[Reit] Fallback NeoForge: ${instErr instanceof Error ? instErr.message : String(instErr)}`);
      }
    }
    return { forge: installerPath };
  }

  return {};
}

async function ensureAuthlibInjector(baseDir, sendLog) {
  const runtimeDir = path.join(baseDir, 'runtime');
  const jarPath = path.join(runtimeDir, 'authlib-injector.jar');
  if (fs.existsSync(jarPath)) return jarPath;

  sendLog('INFO', '[Reit] Загрузка модуля синхронизации скинов (authlib-injector)…');
  const meta = await fetchJson('https://authlib-injector.yushi.moe/artifact/latest.json');
  if (!meta?.download_url) {
    throw new Error('Не удалось получить ссылку на authlib-injector');
  }
  await downloadFile(meta.download_url, jarPath);
  const expectedSha256 = String(meta?.checksums?.sha256 || '').trim().toLowerCase();
  if (expectedSha256 && /^[a-f0-9]{64}$/.test(expectedSha256)) {
    const actualSha256 = crypto.createHash('sha256').update(fs.readFileSync(jarPath)).digest('hex');
    if (actualSha256 !== expectedSha256) {
      try { fs.unlinkSync(jarPath); } catch {}
      throw new Error('Ошибка проверки контрольной суммы authlib-injector.jar');
    }
  }
  return jarPath;
}

async function syncMicrosoftAppearance({ accessToken, refreshToken, account, instanceRoot, isHorizon, sendLog }) {
  let activeToken = accessToken || '';
  if (!activeToken && !refreshToken) return activeToken;

  const tryRefresh = async () => {
    if (!refreshToken) return null;
    try {
      const ref = await refreshMsToken(refreshToken);
      if (ref?.mclcAuth?.access_token) {
        activeToken = ref.mclcAuth.access_token;
        return ref.mclcAuth;
      }
    } catch {
      // ignore
    }
    return null;
  };

  if (!activeToken && refreshToken) {
    await tryRefresh();
  }
  if (!activeToken) return activeToken;

  let retriedRefresh = false;
  const runWith401Retry = async (fn) => {
    let res = await fn(activeToken);
    if (!res.ok && /401/.test(res.error || '') && refreshToken && !retriedRefresh) {
      retriedRefresh = true;
      const refAuth = await tryRefresh();
      if (refAuth?.access_token) {
        res = await fn(activeToken);
      }
    }
    return res;
  };

  const prefix = isHorizon ? '[Horizon Rust]' : '[Reit]';

  if (account?.skinDataUrl && account.skinDataUrl.startsWith('data:image/png;base64,')) {
    try {
      const up = await runWith401Retry((tok) =>
        instanceTools.uploadMicrosoftSkin({
          accessToken: tok,
          dataUrl: account.skinDataUrl,
          variant: account.skinModel || 'classic'
        })
      );
      if (up.ok) {
        sendLog('INFO', `${prefix} Скин синхронизирован с Microsoft/Mojang`);
      } else if (/401/.test(up.error || '')) {
        sendLog('WARN', `${prefix} Токен Microsoft истёк — обновите вход Microsoft во вкладке «Аккаунт» для синхронизации скина`);
      } else {
        sendLog('WARN', `${prefix} Ошибка загрузки скина в Microsoft: ${up.error || 'unknown'}`);
      }
    } catch (err) {
      sendLog('WARN', `${prefix} Ошибка загрузки скина в Microsoft: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (account?.msCapeId) {
    try {
      const cpRes = await runWith401Retry((tok) =>
        instanceTools.setMicrosoftCape({
          accessToken: tok,
          capeId: account.msCapeId
        })
      );
      if (cpRes.ok) {
        sendLog('INFO', `${prefix} Официальный плащ Microsoft активирован`);
      } else if (/401/.test(cpRes.error || '')) {
        sendLog('WARN', `${prefix} Токен Microsoft истёк — обновите вход Microsoft во вкладке «Аккаунт» для активации плаща`);
      } else {
        sendLog('WARN', `${prefix} Ошибка активации плаща Microsoft: ${cpRes.error || 'unknown'}`);
      }
    } catch (err) {
      sendLog('WARN', `${prefix} Ошибка активации плаща Microsoft: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else if (account?.capeId === 'none') {
    try {
      await runWith401Retry((tok) =>
        instanceTools.setMicrosoftCape({
          accessToken: tok,
          capeId: ''
        })
      );
    } catch {
      // ignore
    }
  }

  if (!isHorizon && instanceRoot) {
    const capePngBuf =
      account?.capeDataUrl && account.capeDataUrl.startsWith('data:image/png;base64,')
        ? Buffer.from(account.capeDataUrl.split(',')[1], 'base64')
        : skinServer.renderPresetCapePngBuffer(account?.capeId);
    if (capePngBuf && !account?.msCapeId) {
      try {
        skinServer.writeSkinCapeResourcePack({ instanceRoot, capePngBuf });
        sendLog('INFO', '[Reit] Кастомный плащ подключён для элитр (reit-skin-cape-pack)');
      } catch {}
    } else {
      try {
        skinServer.clearSkinCapeResourcePack({ instanceRoot });
      } catch {}
    }
  }

  return activeToken;
}

async function refreshMsToken(refreshToken) {
  const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
  const cfg = instanceTools.readOAuthConfig(userOAuthPath);
  const Auth = getAuthClass();
  const authManager = new Auth(
    cfg.microsoftClientId
      ? { client_id: cfg.microsoftClientId, redirect: 'http://localhost', prompt: 'select_account' }
      : 'select_account'
  );
  const xbox = await authManager.refresh(refreshToken);
  const mc = await xbox.getMinecraft();
  return {
    mclcAuth: mc.mclc(),
    refreshToken: xbox.msToken?.refresh_token || refreshToken,
    username: mc.profile?.name || 'Player',
    uuid: mc.profile?.id || ''
  };
}

function registerLauncherIpc(rawIpcMain, getMainWindow, getDefaultGameDir, focusMainWindow, securityHooks = {}) {
  const ipcMain = {
    handle: (channel, handler) =>
      rawIpcMain.handle(channel, (event, ...args) => {
        security.assertTrustedIpcEvent(event);
        return handler(event, ...args);
      }),
    removeHandler: (...args) => rawIpcMain.removeHandler?.(...args)
  };
  const isOwnerOk = () => Boolean(securityHooks?.isOwnerSessionVerified?.());
  if (typeof securityHooks?.callWorker === 'function') {
    instanceTools.setWorkerCaller(securityHooks.callWorker);
  }
  const onJavaRuntimeUpdated = () => {
    try {
      securityHooks?.invalidateJavaCache?.();
    } catch {}
  };
  let lastActiveBaseDir = null;
  const markOwnerSession = (username, uuid) => {
    const isOwner = String(username || '').trim().toLowerCase() === 'seniiree';
    securityHooks?.setOwnerSessionVerified?.(isOwner);
    if (isOwner && uuid) {
      try {
        const userDataDir = app.getPath('userData');
        const receipt = security.sealOwnerSessionReceipt(uuid, userDataDir);
        if (receipt) {
          if (typeof securityHooks?.setOwnerReceipt === 'function') {
            securityHooks.setOwnerReceipt(receipt);
          } else {
            const statePath = path.join(userDataDir, 'reit-state.json');
            if (fs.existsSync(statePath)) {
              const cur = JSON.parse(fs.readFileSync(statePath, 'utf8'));
              cur.ownerReceipt = receipt;
              fs.writeFileSync(statePath, JSON.stringify(cur, null, 2), 'utf8');
            }
          }
        }
      } catch {}
    }
  };
  const send = (channel, payload) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send(channel, payload);
    }
  };

  const sendLog = (level, text) => send('mc:log', { level, text });

  ipcMain.handle('mc:fetchVersions', async () => {
    const manifest = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    cachedMojangManifest = manifest;
    return {
      latest: manifest.latest,
      versions: (manifest.versions || []).map((v) => ({
        id: v.id,
        type: v.type,
        releaseTime: v.releaseTime
      }))
    };
  });

  ipcMain.handle('mc:fetchLoaderVersions', async (_event, { loader, mcVersion }) => {
    return fetchLoaderVersionsList(loader, mcVersion);
  });

  ipcMain.handle('mc:fetchLoaderCompat', async () => {
    const safeFetch = async (fn, fallback) => {
      try {
        return await fn();
      } catch {
        return fallback;
      }
    };

    const [fabricList, quiltList, forgeData, neoData] = await Promise.all([
      safeFetch(() => fetchJson('https://meta.fabricmc.net/v2/versions/game'), []),
      safeFetch(() => fetchJson('https://meta.quiltmc.org/v3/versions/game'), []),
      safeFetch(() => fetchJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json'), {}),
      safeFetch(() => fetchJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge'), {})
    ]);

    const fabric = Array.isArray(fabricList) ? fabricList.map((x) => x.version).filter(Boolean) : [];
    const quilt = Array.isArray(quiltList) ? quiltList.map((x) => x.version).filter(Boolean) : [];
    const forgeSet = new Set();
    for (const key of Object.keys(forgeData?.promos || {})) {
      const idx = key.lastIndexOf('-');
      if (idx > 0) forgeSet.add(key.slice(0, idx));
    }
    const neoSet = new Set();
    for (const v of Array.isArray(neoData?.versions) ? neoData.versions : []) {
      const parts = String(v).split('.');
      if (parts.length >= 2) {
        const major = Number(parts[0]);
        let mcVer;
        if (parts[0] === '47' && parts[1] === '1') mcVer = '1.20.1';
        else if (major >= 26) mcVer = parts[1] === '0' ? `${parts[0]}` : `${parts[0]}.${parts[1]}`;
        else mcVer = parts[1] === '0' ? `1.${parts[0]}` : `1.${parts[0]}.${parts[1]}`;
        neoSet.add(mcVer);
      }
    }

    return {
      fabric,
      quilt,
      forge: Array.from(forgeSet),
      neoforge: Array.from(neoSet)
    };
  });

  ipcMain.handle('mc:installMrpack', async (_event, { url, localPath, instanceId, gameDir, concurrency }) => {
    const baseDir = gameDir || getDefaultGameDir();
    const safeInstId = security.sanitizeSingleSegment(instanceId, 'modpack');
    const instanceRoot = security.safeResolveInside(path.join(baseDir, 'instances'), safeInstId);
    fs.mkdirSync(instanceRoot, { recursive: true });

    const tmpBase = path.join(baseDir, 'runtime', '_tmp');
    fs.mkdirSync(tmpBase, { recursive: true });
    const tmpRoot = fs.mkdtempSync(path.join(tmpBase, 'obsidian-mrpack-'));
    try {
      let archivePath = localPath;
      if (!archivePath && url) {
        security.assertSafeHttpUrl(url);
        archivePath = path.join(tmpRoot, 'pack.mrpack');
        sendLog('INFO', '[Reit] Скачивание архива сборки (.mrpack)…');
        await downloadFile(url, archivePath, (prog) => {
          send('mc:progress', { task: prog.downloaded, total: prog.total, type: 'modpack-archive' });
        });
      }
      if (!archivePath || !fs.existsSync(archivePath)) {
        throw new Error('Файл сборки .mrpack не найден');
      }

      const extractDir = path.join(tmpRoot, 'unpacked');
      await extract(archivePath, { dir: extractDir });

      const indexPath = path.join(extractDir, 'modrinth.index.json');
      if (!fs.existsSync(indexPath)) {
        throw new Error('В архиве отсутствует modrinth.index.json');
      }
      const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));

      const deps = index.dependencies || {};
      const mcVersion = deps.minecraft || '1.21.1';
      let loader = 'vanilla';
      let loaderVersion = '';
      if (deps['fabric-loader']) {
        loader = 'fabric';
        loaderVersion = deps['fabric-loader'];
      } else if (deps['quilt-loader']) {
        loader = 'quilt';
        loaderVersion = deps['quilt-loader'];
      } else if (deps.forge) {
        loader = 'forge';
        loaderVersion = deps.forge;
      } else if (deps.neoforge) {
        loader = 'neoforge';
        loaderVersion = deps.neoforge;
      }

      copyDirRecursive(path.join(extractDir, 'overrides'), instanceRoot);
      copyDirRecursive(path.join(extractDir, 'client-overrides'), instanceRoot);

      const clientFiles = (index.files || []).filter(
        (f) => !f.env || f.env.client !== 'unsupported'
      );

      let completed = 0;
      const total = clientFiles.length;
      const queue = [...clientFiles];
      let sourceWriteChain = Promise.resolve();

      const worker = async () => {
        while (queue.length > 0) {
          const item = queue.shift();
          if (!item) break;
          const dlCandidates = Array.isArray(item.downloads) ? item.downloads.filter(Boolean) : [];
          if (dlCandidates.length > 0 && item.path) {
            if (security.isBlockedExecutableName(item.path) || security.isSystemSkinModName(item.path) || security.isSystemSkinPackName(item.path)) {
              throw new Error(`Blocked file target: ${path.basename(item.path)}`);
            }
            const dest = security.safeResolveInside(instanceRoot, item.path);
            let usedUrl = dlCandidates[0];
            let lastErr = null;
            for (const candidateUrl of dlCandidates) {
              try {
                security.assertTrustedModCdnUrl(candidateUrl);
                await downloadFile(candidateUrl, dest);
                if (item.hashes) {
                  security.verifyFileHashes(dest, item.hashes);
                }
                usedUrl = candidateUrl;
                lastErr = null;
                break;
              } catch (e) {
                lastErr = e;
              }
            }
            if (lastErr) throw lastErr;
            const normRel = String(item.path).replace(/\\/g, '/');
            const topDir = normRel.split('/')[0];
            if (topDir === 'mods' || topDir === 'resourcepacks' || topDir === 'shaderpacks') {
              const mrMatch = String(usedUrl).match(/cdn\.modrinth\.com\/data\/([^/]+)\//i);
              sourceWriteChain = sourceWriteChain.then(() => {
                try {
                  instanceTools.recordInstalledAssetSource(instanceRoot, topDir, path.basename(dest), {
                    url: usedUrl,
                    ...(mrMatch?.[1] ? { projectId: mrMatch[1], source: 'modrinth' } : {})
                  });
                } catch {}
              });
            }
          }
          completed += 1;
          send('mc:progress', { task: completed, total: Math.max(1, total), type: 'modpack' });
        }
      };

      const workerCount = Math.max(1, Math.min(16, Number(concurrency) || 4));
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
      await sourceWriteChain;
      sendLog('INFO', `[Reit] Сборка «${index.name || instanceId}» распакована (${completed} файлов)`);

      return {
        ok: true,
        name: index.name || 'Modrinth Pack',
        version: mcVersion,
        loader,
        loaderVersion,
        filesCount: completed
      };
    } finally {
      try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
    }
  });

  ipcMain.handle('auth:elyby', async (_event, { username, password, totp }) => {
    const clientToken = crypto.randomUUID();
    const secret = totp ? `${password}:${totp}` : password;
    try {
      const data = await httpRequestJson(
        'https://authserver.ely.by/auth/authenticate',
        { method: 'POST' },
        {
          username,
          password: secret,
          clientToken,
          requestUser: true
        }
      );
      return {
        ok: true,
        accessToken: data.accessToken,
        clientToken: data.clientToken || clientToken,
        uuid: data.selectedProfile?.id || offlineUuid(username),
        username: data.selectedProfile?.name || username
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const needs2fa = /two factor|2fa|totp/i.test(msg);
      return {
        ok: false,
        needs2fa,
        error: msg
      };
    }
  });

  ipcMain.handle('auth:oauthCapabilities', () => {
    const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    const cfg = instanceTools.readOAuthConfig(userOAuthPath);
    return {
      microsoft: true,
      microsoftBrowser: Boolean(cfg.microsoftClientId),
      google: Boolean(cfg.googleClientId)
    };
  });

  ipcMain.handle('auth:isOwnerSession', () => {
    return isOwnerOk();
  });

  ipcMain.handle('auth:getOAuthConfig', () => {
    if (!isOwnerOk()) {
      return { googleClientId: '', hasGoogleSecret: false, microsoftClientId: '' };
    }
    const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    const cfg = instanceTools.readOAuthConfig(userOAuthPath);
    return {
      googleClientId: cfg.googleClientId || '',
      hasGoogleSecret: Boolean(cfg.googleClientSecret),
      microsoftClientId: cfg.microsoftClientId || ''
    };
  });

  ipcMain.handle('auth:saveOAuthConfig', (event, payload) => {
    security.assertTrustedIpcEvent(event);
    if (!isOwnerOk()) {
      throw new Error('Forbidden: owner verification required');
    }
    const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    const ok = instanceTools.saveOAuthConfig(userOAuthPath, payload);
    return Boolean(ok);
  });

  ipcMain.handle('auth:hasOwnerSigningKey', (event) => {
    security.assertTrustedIpcEvent(event);
    if (!isOwnerOk()) return false;
    return security.hasOwnerSigningKey(app.getPath('userData'));
  });

  ipcMain.handle('auth:signAdminPayload', (event, canonicalString) => {
    security.assertTrustedIpcEvent(event);
    if (!isOwnerOk()) {
      throw new Error('Forbidden: owner verification required');
    }
    return security.signAdminPayload(app.getPath('userData'), String(canonicalString || ''));
  });

  ipcMain.handle('auth:exportOwnerSigningKey', (event, passphrase) => {
    security.assertTrustedIpcEvent(event);
    if (!isOwnerOk()) {
      throw new Error('Forbidden: owner verification required');
    }
    return security.exportEncryptedOwnerSigningKey(app.getPath('userData'), passphrase);
  });

  ipcMain.handle('auth:importOwnerSigningKey', (event, payload) => {
    security.assertTrustedIpcEvent(event);
    if (!isOwnerOk()) {
      throw new Error('Forbidden: owner verification required');
    }
    return security.importEncryptedOwnerSigningKey(app.getPath('userData'), payload?.bundle, payload?.passphrase);
  });

  ipcMain.handle('auth:createGrantCode', (event, payload) => {
    security.assertTrustedIpcEvent(event);
    if (!isOwnerOk()) {
      throw new Error('Forbidden: owner verification required');
    }
    return security.createSignedGrantCode({
      targetUsername: payload?.targetUsername,
      customTag: payload?.customTag,
      badges: payload?.badges,
      userDataPath: app.getPath('userData')
    });
  });

  ipcMain.handle('auth:redeemGrantCode', (event, payload) => {
    security.assertTrustedIpcEvent(event);
    return security.verifySignedGrantCode(payload?.code, payload?.currentUsername);
  });

  ipcMain.handle('auth:googleReeId', async (_event, payload) => {
    const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.googleOAuthLogin({
      clientId: payload?.clientId,
      clientSecret: payload?.clientSecret,
      lang: payload?.lang,
      forceConsent: Boolean(payload?.forceConsent),
      extraConfigPath: userOAuthPath,
      openExternal: (url) => shell.openExternal(security.assertSafeHttpUrl(url).toString()),
      onCompleteFocus: focusMainWindow
    });
  });

  ipcMain.handle('cloud:syncPull', async (_event, payload) => {
    const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    try {
      if (payload?.provider === 'google') {
        return await instanceTools.googleDriveLoadProfile({
          accessToken: payload.accessToken || '',
          refreshToken: payload.refreshToken || '',
          extraConfigPath: userOAuthPath
        });
      }
      if (payload?.provider === 'github') {
        return { ok: false, error: 'GitHub sync has been permanently disabled' };
      }
      return { ok: false, error: 'Unsupported cloud provider' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  function resolveCloudMediaValue(val, userDataDir) {
    if (typeof val !== 'string' || !val.startsWith('reit-media://')) return val;
    try {
      const parsed = new URL(val);
      const safeName = path.basename(decodeURIComponent(parsed.pathname || '')).replace(/[^a-zA-Z0-9._-]/g, '');
      if (!safeName) return val;
      const mediaPath = path.join(userDataDir, 'media', safeName);
      if (!fs.existsSync(mediaPath)) return val;
      const stat = fs.statSync(mediaPath);
      if (stat.size > 2 * 1024 * 1024) return '';
      const ext = path.extname(safeName).toLowerCase().replace('.', '');
      const mime = ext === 'jpg' ? 'jpeg' : ext || 'png';
      const b64 = fs.readFileSync(mediaPath).toString('base64');
      return `data:image/${mime};base64,${b64}`;
    } catch {
      return val;
    }
  }

  function hydrateCloudProfileMedia(profile, userDataDir) {
    if (!profile || typeof profile !== 'object') return profile;
    const next = { ...profile };
    if (typeof next.bannerImage === 'string') {
      next.bannerImage = resolveCloudMediaValue(next.bannerImage, userDataDir);
    }
    if (typeof next.avatarUrl === 'string') {
      next.avatarUrl = resolveCloudMediaValue(next.avatarUrl, userDataDir);
    }
    if (next.profile && typeof next.profile === 'object') {
      next.profile = {
        ...next.profile,
        bannerImage: resolveCloudMediaValue(next.profile.bannerImage, userDataDir),
        avatarUrl: resolveCloudMediaValue(next.profile.avatarUrl, userDataDir)
      };
    }
    if (next.reeId && typeof next.reeId === 'object') {
      next.reeId = {
        ...next.reeId,
        bannerImage: resolveCloudMediaValue(next.reeId.bannerImage, userDataDir),
        avatarUrl: resolveCloudMediaValue(next.reeId.avatarUrl, userDataDir)
      };
    }
    return next;
  }

  ipcMain.handle('cloud:syncPush', async (_event, payload) => {
    const userDataDir = app.getPath('userData');
    const userOAuthPath = path.join(userDataDir, 'oauthConfig.json');
    const resolvedProfile = hydrateCloudProfileMedia(payload?.profile, userDataDir);
    try {
      if (payload?.provider === 'google') {
        return await instanceTools.googleDriveSaveProfile({
          accessToken: payload.accessToken || '',
          refreshToken: payload.refreshToken || '',
          remoteId: payload.remoteId || '',
          profile: resolvedProfile,
          extraConfigPath: userOAuthPath
        });
      }
      if (payload?.provider === 'github') {
        return { ok: false, error: 'GitHub sync has been permanently disabled' };
      }
      return { ok: false, error: 'Unsupported cloud provider' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('cloud:syncDelete', async (_event, payload) => {
    const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    try {
      if (payload?.provider === 'google') {
        return await instanceTools.googleDriveDeleteProfile({
          accessToken: payload.accessToken || '',
          refreshToken: payload.refreshToken || '',
          remoteId: payload.remoteId || '',
          extraConfigPath: userOAuthPath
        });
      }
      if (payload?.provider === 'github') {
        return { ok: false, error: 'GitHub sync has been permanently disabled' };
      }
      return { ok: false, error: 'Unsupported cloud provider' };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('auth:microsoft', async () => {
    try {
      const userOAuthPath = path.join(app.getPath('userData'), 'oauthConfig.json');
      const cfg = instanceTools.readOAuthConfig(userOAuthPath);
      if (cfg.microsoftClientId) {
        const Auth = getAuthClass();
        const authManager = new Auth({
          client_id: cfg.microsoftClientId,
          redirect: 'http://localhost',
          prompt: 'select_account'
        });
        const xbox = await new Promise((resolve, reject) => {
          let settled = false;
          let srvRef = null;
          const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            try { srvRef?.close(); } catch {}
            reject(new Error('Время ожидания входа Microsoft истекло (150 сек)'));
          }, 150000);

          authManager
            .setServer((res) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              try { srvRef?.close(); } catch {}
              if (res && typeof res.getMinecraft === 'function') resolve(res);
              else reject(new Error('Ошибка получения токена Microsoft'));
            })
            .then((info) => {
              srvRef = info.server;
              if (settled) {
                try { srvRef?.close(); } catch {}
                return;
              }
              shell.openExternal(security.assertSafeHttpUrl(info.link, { allowHttpLoopback: true }).toString());
            })
            .catch((e) => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              try { srvRef?.close(); } catch {}
              reject(e);
            });
        });
        const mc = await xbox.getMinecraft();
        markOwnerSession(mc.profile?.name, mc.profile?.id);
        return {
          ok: true,
          username: mc.profile?.name || 'Player',
          uuid: mc.profile?.id || '',
          mclcAuth: mc.mclc(),
          refreshToken: xbox.msToken?.refresh_token || ''
        };
      }

      const Auth = getAuthClass();
      const authManager = new Auth('select_account');
      const xbox = await authManager.launch('electron', {
        width: 520,
        height: 680,
        backgroundColor: '#07060A',
        webPreferences: {
          partition: 'persist:reit-ms-auth'
        }
      });
      const mc = await xbox.getMinecraft();
      markOwnerSession(mc.profile?.name, mc.profile?.id);
      return {
        ok: true,
        username: mc.profile?.name || 'Player',
        uuid: mc.profile?.id || '',
        mclcAuth: mc.mclc(),
        refreshToken: xbox.msToken?.refresh_token || ''
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/error\.gui\.closed/i.test(msg)) {
        return {
          ok: false,
          cancelled: true,
          error: 'Вход через Microsoft отменён'
        };
      }
      return {
        ok: false,
        error: msg
      };
    }
  });

  ipcMain.handle('auth:microsoftRefresh', async (_event, { refreshToken }) => {
    try {
      const ref = await refreshMsToken(refreshToken);
      markOwnerSession(ref.username, ref.uuid);
      return {
        ok: true,
        username: ref.username,
        uuid: ref.uuid,
        mclcAuth: ref.mclcAuth,
        refreshToken: ref.refreshToken
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  });

  ipcMain.handle('mc:launch', async (_event, payload) => {
    if (activeChild && !isChildProcessAlive(activeChild)) {
      activeChild = null;
    }
    if (launchInProgress && !activeChild && launchStartedAt > 0 && Date.now() - launchStartedAt > 180000) {
      launchInProgress = false;
    }
    if (activeChild || launchInProgress) {
      return { ok: false, error: 'Minecraft already running' };
    }
    launchInProgress = true;
    launchStartedAt = Date.now();

    const mySeq = ++launchSeq;
    const isCancelled = () => mySeq !== launchSeq;
    try {

    const {
      instanceId,
      version,
      versionType,
      loader,
      loaderVersion,
      account,
      username,
      ramMb,
      javaPath,
      gameDir,
      width,
      height,
      fullscreen,
      maxConcurrentDownloads,
      jvmArgs,
      serverAddress,
      quickPlayWorld,
      syncGameOptions
    } = payload;

    const baseDir = gameDir || getDefaultGameDir();
    lastActiveBaseDir = baseDir;
    const safeInstanceId = security.sanitizeSingleSegment(instanceId, 'default');
    const instanceRoot = security.safeResolveInside(path.join(baseDir, 'instances'), safeInstanceId);
    const instanceModsDir = path.join(instanceRoot, 'mods');
    if (loader !== 'bedrock') {
      fs.mkdirSync(instanceModsDir, { recursive: true });
      try {
        for (const entry of fs.readdirSync(instanceModsDir, { withFileTypes: true })) {
          if (entry.isFile() && security.isSystemSkinModName(entry.name) && entry.name.endsWith('.disabled')) {
            const enabledName = entry.name.replace(/\.disabled$/i, '');
            try {
              fs.renameSync(path.join(instanceModsDir, entry.name), security.safeResolveInside(instanceModsDir, enabledName));
            } catch {}
          }
        }
      } catch {}
    }

    if (loader === 'bedrock') {
      try {
        const bedrockMode = payload?.bedrockMode === 'custom' ? 'custom' : 'official';
        const customExePath = typeof payload?.customExePath === 'string' ? payload.customExePath : '';
        if (bedrockMode === 'custom') {
          sendLog('INFO', `[Bedrock] Запуск локального клиента ${path.basename(customExePath || 'bedrock')}…`);
          return await bedrock.launchBedrock({ mode: 'custom', customExePath, serverAddress });
        }
        const bStatus = await bedrock.getBedrockStatus();
        const isPreview = loaderVersion === 'preview';
        const isAvailable = isPreview ? bStatus.previewInstalled : bStatus.installed;
        if (!isAvailable) {
          const msg = isPreview
            ? 'Minecraft Bedrock Preview не найден в Microsoft Store на этом ПК.'
            : 'Minecraft for Windows (Bedrock Edition) не установлен в Microsoft Store на этом ПК. Выберите свой .exe в настройках профиля или включите GeyserMC на сервере для кроссплея с Java.';
          sendLog('WARN', `[Bedrock] ${msg}`);
          return { ok: false, error: msg };
        }
        sendLog('INFO', `[Bedrock] Запуск Minecraft Bedrock ${isPreview ? `Preview (${bStatus.previewVersion})` : bStatus.version}…`);
        const launched = await bedrock.launchBedrock({
          mode: 'official',
          channel: isPreview ? 'preview' : 'release',
          serverAddress
        });
        return launched;
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : String(err) };
      }
    }

    if (syncGameOptions !== false && loader !== 'horizon') {
      try {
        instanceTools.syncGameOptionsAcrossInstances({ gameDir: baseDir, targetInstanceDir: instanceRoot });
      } catch {
        // non-fatal
      }
    }
    if (serverAddress && loader !== 'horizon') {
      try {
        instanceTools.upsertServerInServersDat(instanceRoot, {
          name: String(payload?.serverName || serverAddress).slice(0, 64),
          ip: serverAddress
        });
      } catch {
        // non-fatal
      }
    }

    if (loader === 'horizon') {
      try {
        let horizonJavaExe = '';
        if ((await getJavaMajor(javaPath)) === 25) {
          horizonJavaExe = javaPath;
        } else {
          horizonJavaExe = await ensureJavaRuntime(25, baseDir, sendLog, (p) => {
            if (!isCancelled()) send('mc:progress', p);
          }, onJavaRuntimeUpdated);
        }
        if (isCancelled()) return { ok: false, cancelled: true };
        const javaHome = horizonJavaExe ? path.dirname(path.dirname(horizonJavaExe)) : '';

        // Sync Microsoft skin & cape before Horizon launch if signed into Microsoft
        let syncedHorizonAccount = account;
        if (account?.type === 'microsoft' && (account?.mclcAuth || account?.refreshToken)) {
          let msAuth = account.mclcAuth;
          if (account.refreshToken) {
            try {
              const ref = await refreshMsToken(account.refreshToken);
              if (ref?.mclcAuth) {
                msAuth = ref.mclcAuth;
                syncedHorizonAccount = { ...account, mclcAuth: msAuth, refreshToken: ref.refreshToken || account.refreshToken };
              }
            } catch {
              // keep cached mclcAuth and let sync handle 401 cleanly
            }
          }
          if (msAuth?.access_token) {
            const latestTok = await syncMicrosoftAppearance({
              accessToken: msAuth.access_token,
              refreshToken: syncedHorizonAccount.refreshToken,
              account: syncedHorizonAccount,
              isHorizon: true,
              sendLog
            });
            if (latestTok && latestTok !== msAuth.access_token) {
              msAuth = { ...msAuth, access_token: latestTok };
              syncedHorizonAccount = { ...syncedHorizonAccount, mclcAuth: msAuth };
            }
          }
        }

        const spawned = await horizon.launchHorizon({
          instanceRoot,
          baseDir,
          tag: loaderVersion,
          javaHome,
          account: syncedHorizonAccount,
          username,
          width,
          height,
          fullscreen,
          serverAddress,
          quickPlayWorld,
          sendLog: (lvl, msg) => {
            if (!isCancelled()) sendLog(lvl, msg);
          },
          sendProgress: (p) => {
            if (!isCancelled()) send('mc:progress', p);
          },
          onClose: (code) => {
            if (activeChild === spawned) activeChild = null;
            setTimeout(() => applyPendingJavaUpdates(baseDir, sendLog, onJavaRuntimeUpdated), 350);
            if (isCancelled()) return;
            sendLog(
              code === 0 ? 'INFO' : 'WARN',
              `[Horizon Rust] Процесс игры завершён с кодом ${code}`
            );
            send('mc:close', { code });
          }
        });
        if (isCancelled()) {
          killProcessTree(spawned);
          if (mySeq === launchSeq) activeChild = null;
          return { ok: false, cancelled: true };
        }
        activeChild = spawned;
        return { ok: true };
      } catch (err) {
        if (mySeq === launchSeq) activeChild = null;
        if (isCancelled()) return { ok: false, cancelled: true };
        const errMsg = err instanceof Error ? err.message : String(err);
        sendLog('ERROR', `[Horizon Rust] Ошибка запуска: ${errMsg}`);
        return { ok: false, error: errMsg };
      }
    }

    let localSkinSrv = null;
    try {
      let effectiveJavaPath = javaPath;
      if (effectiveJavaPath) {
        const jStr = String(effectiveJavaPath).trim();
        const jBase = path.basename(jStr).toLowerCase();
        if (/^(\\\\|\/\/)/.test(jStr) || !/^javaw?(\.exe)?$/.test(jBase) || !fs.existsSync(jStr)) {
          effectiveJavaPath = '';
        }
      }
      let customArgs = jvmArgs ? splitJvmArgs(jvmArgs) : [];
      const requiredMajor = await getRequiredJavaMajor(version || '1.21.4', versionType);
      if (isCancelled()) return { ok: false, cancelled: true };
      let currentMajor = await getJavaMajor(effectiveJavaPath);

      if (requiredMajor === 8 && currentMajor !== 8) {
        effectiveJavaPath = await ensureJavaRuntime(8, baseDir, sendLog, (p) => {
          if (!isCancelled()) send('mc:progress', p);
        }, onJavaRuntimeUpdated);
        currentMajor = 8;
        customArgs = customArgs.filter(
          (arg) => arg !== '-XX:+UseZGC' && arg !== '-XX:+ZGenerational'
        );
      } else if (requiredMajor > currentMajor || (requiredMajor < 25 && currentMajor >= 25)) {
        effectiveJavaPath = await ensureJavaRuntime(requiredMajor, baseDir, sendLog, (p) => {
          if (!isCancelled()) send('mc:progress', p);
        }, onJavaRuntimeUpdated);
        currentMajor = requiredMajor;
      }
      if (isCancelled()) return { ok: false, cancelled: true };

      const loaderSpec = await ensureModLoader({
        loader: loader || 'vanilla',
        mcVersion: version || '1.21.4',
        loaderVersion,
        instanceRoot,
        javaExe: effectiveJavaPath,
        sendLog: (lvl, msg) => {
          if (!isCancelled()) sendLog(lvl, msg);
        }
      });
      if (isCancelled()) return { ok: false, cancelled: true };

      // Self-healing pre-launch check: repair corrupt/missing files & download all missing dependencies (Modrinth + CurseForge)
      try {
        const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
        const repRes = await instanceTools.autoRepairAndRestoreInstance({
          instanceDir: instanceRoot,
          version: version || '1.21.4',
          loader: String(loader || 'vanilla').toLowerCase(),
          extraConfigPath,
          sendLog: (lvl, msg) => {
            if (!isCancelled()) sendLog(lvl, msg);
          },
          restoreMissing: true
        });
        if (repRes?.restoredFiles?.length) {
          sendLog('INFO', `[AutoRepair] Восстановлено файлов (${repRes.restoredFiles.length}): ${repRes.restoredFiles.join(', ')}`);
        }
        if (repRes?.installedDeps?.length) {
          sendLog('INFO', `[Deps] Установлены недостающие зависимости (${repRes.installedDeps.length}): ${repRes.installedDeps.map((d) => d.title || d.fileName).join(', ')}`);
        }
      } catch (err) {
        sendLog('WARN', `[AutoRepair] Пропущена автопроверка сборки: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (isCancelled()) return { ok: false, cancelled: true };

      if (loaderSpec.custom) {
        try {
          const customJsonPath = path.join(instanceRoot, 'versions', loaderSpec.custom, `${loaderSpec.custom}.json`);
          if (fs.existsSync(customJsonPath)) {
            const cJson = JSON.parse(fs.readFileSync(customJsonPath, 'utf8'));
            const cJvm = Array.isArray(cJson?.arguments?.jvm) ? cJson.arguments.jvm : [];
            const libDir = path.join(instanceRoot, 'libraries');
            const sep = process.platform === 'win32' ? ';' : ':';
            const verParts = String(version || '1.21.4').split('.');
            const verMajor = parseInt(verParts[0] || '0', 10);
            const verMinor = parseInt(verParts[1] || '0', 10);
            const useModernNatSubdir = verMajor >= 26 || (verMajor === 1 && verMinor >= 19);
            const natDir = useModernNatSubdir
              ? path.join(instanceRoot, 'natives', version || '1.21.4', 'java')
              : path.join(instanceRoot, 'natives', version || '1.21.4');
            for (const rawItem of cJvm) {
              if (typeof rawItem !== 'string') continue;
              const resolved = rawItem
                .replace(/\$\{library_directory\}/g, libDir)
                .replace(/\$\{classpath_separator\}/g, sep)
                .replace(/\$\{version_name\}/g, loaderSpec.custom || version || '1.21.4')
                .replace(/\$\{natives_directory\}/g, natDir);
              if (/^-X(mx|ms)/i.test(resolved) || resolved.startsWith('-Djava.library.path=')) continue;
              customArgs.push(resolved);
            }
          }
        } catch {
          // ignore non-fatal custom jvm parse
        }
      }

      sendLog('INFO', `[Reit] Используется Java ${currentMajor || requiredMajor} для Minecraft ${version || '1.21.4'}`);

      if ((currentMajor || requiredMajor) >= 21) {
        const nativesRoot = path.join(instanceRoot, 'natives', version || '1.21.4');
        const javaNatTmp = path.join(nativesRoot, 'java');
        const jnaTmp = path.join(nativesRoot, 'jna');
        const lwjglTmp = path.join(nativesRoot, 'lwjgl');
        const nettyTmp = path.join(nativesRoot, 'netty');
        for (const dir of [javaNatTmp, jnaTmp, lwjglTmp, nettyTmp]) {
          fs.mkdirSync(dir, { recursive: true });
        }
        const modernFlags = [
          '-XX:StackShadowPages=32',
          '--enable-native-access=ALL-UNNAMED',
          '--add-exports=java.base/jdk.internal.misc=ALL-UNNAMED',
          `-Djna.tmpdir=${jnaTmp}`,
          `-Dorg.lwjgl.system.SharedLibraryExtractPath=${lwjglTmp}`,
          `-Dio.netty.native.workdir=${nettyTmp}`
        ];
        for (const flag of modernFlags) {
          const isKv = flag.startsWith('-D');
          const keyPrefix = isKv ? `${flag.split('=')[0]}=` : '';
          if (!customArgs.some((a) => a === flag || (keyPrefix && a.startsWith(keyPrefix)))) {
            customArgs.push(flag);
          }
        }
      }

      const accType = account?.type || 'offline';
      const playerName = account?.username || username || 'Player';
      let authorization;

      if (accType === 'microsoft' && (account?.mclcAuth || account?.refreshToken)) {
        if (account.refreshToken) {
          try {
            const ref = await refreshMsToken(account.refreshToken);
            if (ref?.mclcAuth) {
              authorization = ref.mclcAuth;
            }
          } catch {
            authorization = account.mclcAuth;
          }
        }
        if (!authorization) {
          authorization = account.mclcAuth;
        }
      } else if (accType === 'elyby' && account?.accessToken) {
        const injectorPath = await ensureAuthlibInjector(baseDir, sendLog);
        customArgs.unshift(`-javaagent:${injectorPath}=ely.by`);
        customArgs.unshift('-Dauthlibinjector.noShowServerName=true');
        authorization = {
          access_token: account.accessToken,
          client_token: account.clientToken || crypto.randomUUID(),
          uuid: account.uuid || offlineUuid(playerName),
          name: playerName,
          user_properties: {},
          meta: { type: 'mojang', demo: false }
        };
      } else {
        const { Authenticator } = getMclc();
        const baseAuth = await Authenticator.getAuth(playerName);
        authorization = {
          ...baseAuth,
          uuid: offlineUuid(playerName),
          name: playerName
        };
      }
      if (isCancelled()) return { ok: false, cancelled: true };

      const skinPngBuf =
        account?.skinDataUrl && account.skinDataUrl.startsWith('data:image/png;base64,')
          ? Buffer.from(account.skinDataUrl.split(',')[1], 'base64')
          : null;
      const capePngBuf =
        account?.capeDataUrl && account.capeDataUrl.startsWith('data:image/png;base64,')
          ? Buffer.from(account.capeDataUrl.split(',')[1], 'base64')
          : skinServer.renderPresetCapePngBuffer(account?.capeId);

      if (accType === 'microsoft' && authorization?.access_token) {
        const latestTok = await syncMicrosoftAppearance({
          accessToken: authorization.access_token,
          refreshToken: account?.refreshToken,
          account,
          instanceRoot,
          isHorizon: false,
          sendLog
        });
        if (latestTok && latestTok !== authorization.access_token) {
          authorization = { ...authorization, access_token: latestTok };
        }
      } else if (accType === 'elyby') {
        if (capePngBuf) {
          try {
            skinServer.writeSkinCapeResourcePack({ instanceRoot, capePngBuf });
          } catch {
            // ignore
          }
        } else {
          try {
            skinServer.clearSkinCapeResourcePack({ instanceRoot });
          } catch {
            // ignore
          }
        }
      } else if (accType === 'offline') {
        const isLegacyPreAuth = isLegacyPreAuthlibMcVersion(version, versionType);
        const isModernResourcePackVer = !isLegacyPreAuth || /^1\.(6|7)\b/.test(String(version || ''));
        let injectorApplied = false;
        try {
          localSkinSrv = await skinServer.startLocalSkinServer({
            uuid: authorization.uuid,
            username: playerName,
            skinPngBuf,
            skinModel: account?.skinModel || 'classic',
            capePngBuf
          });
          activeLocalSkinSrv = localSkinSrv;
          if (isLegacyPreAuth) {
            customArgs.unshift('-Dhttp.nonProxyHosts=localhost|127.0.0.1');
            customArgs.unshift(`-Dhttp.proxyPort=${localSkinSrv.port}`);
            customArgs.unshift('-Dhttp.proxyHost=127.0.0.1');
            injectorApplied = true;
            sendLog('INFO', `[Reit] Legacy Skin Proxy активен для Minecraft ${version || '1.0-1.7.5'}`);
          } else {
            const injectorPath = await ensureAuthlibInjector(baseDir, sendLog);
            customArgs.unshift(`-javaagent:${injectorPath}=${localSkinSrv.url}`);
            customArgs.unshift('-Dauthlibinjector.noShowServerName=true');
            injectorApplied = true;
            sendLog('INFO', '[Reit] Reit Skin Server активен для всех версий Minecraft (включая Vanilla)');
          }
        } catch (err) {
          if (localSkinSrv) {
            localSkinSrv.close();
            localSkinSrv = null;
          }
          sendLog('WARN', `[Reit] Fallback-скин ресурс-пак: ${err instanceof Error ? err.message : String(err)}`);
        }
        try {
          if (!isModernResourcePackVer) {
            skinServer.clearSkinCapeResourcePack({ instanceRoot });
          } else if (injectorApplied) {
            if (capePngBuf) {
              skinServer.writeSkinCapeResourcePack({ instanceRoot, capePngBuf });
            } else {
              skinServer.clearSkinCapeResourcePack({ instanceRoot });
            }
          } else if (skinPngBuf || capePngBuf) {
            skinServer.writeSkinCapeResourcePack({ instanceRoot, skinPngBuf, capePngBuf });
          } else {
            skinServer.clearSkinCapeResourcePack({ instanceRoot });
          }
        } catch {
          // ignore
        }
      } else {
        try {
          skinServer.clearSkinCapeResourcePack({ instanceRoot });
        } catch {
          // ignore
        }
      }
      if (isCancelled()) {
        if (localSkinSrv) {
          localSkinSrv.close();
          if (activeLocalSkinSrv === localSkinSrv) activeLocalSkinSrv = null;
        }
        return { ok: false, cancelled: true };
      }

      const { Client } = getMclc();
      const thisClient = new Client();
      launcherInstance = thisClient;
      let lastMclcError = '';

      thisClient.on('debug', (e) => {
        if (isCancelled()) return;
        const msg = String(e);
        if (/Couldn't start|Failed to start/i.test(msg)) {
          lastMclcError = msg;
        }
        sendLog('INFO', msg);
      });

      thisClient.on('data', (e) => {
        if (isCancelled()) return;
        const lines = String(e).split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          sendLog(classifyLogLine(line), line);
        }
      });

      thisClient.on('progress', (e) => {
        if (isCancelled()) return;
        send('mc:progress', {
          task: e.task || 0,
          total: e.total || 1,
          type: e.type || 'assets'
        });
      });

      thisClient.on('close', (code) => {
        if (localSkinSrv) {
          localSkinSrv.close();
          if (activeLocalSkinSrv === localSkinSrv) activeLocalSkinSrv = null;
          localSkinSrv = null;
        }
        if (launcherInstance === thisClient) launcherInstance = null;
        if (mySeq === launchSeq) activeChild = null;
        setTimeout(() => applyPendingJavaUpdates(baseDir, sendLog, onJavaRuntimeUpdated), 350);
        if (isCancelled()) return;
        if (syncGameOptions) {
          try {
            const syncRes = instanceTools.syncGameOptionsAcrossInstances({
              gameDir: baseDir,
              sourceInstanceDir: instanceRoot
            });
            if (syncRes?.updatedCount > 0) {
              sendLog('INFO', `[Reit] Настройки игры синхронизированы ещё с ${syncRes.updatedCount} сборками`);
            }
          } catch {
            // non-fatal
          }
        }
        sendLog(
          code === 0 ? 'INFO' : 'WARN',
          `[Reit] Процесс игры завершён с кодом ${code}`
        );
        send('mc:close', { code });
      });

      const maxRam = Math.max(1024, Number(ramMb) || 4096);
      const minRam = Math.min(1024, maxRam);

      const wantFullscreen = Boolean(fullscreen);
      let winW = Number(width) || 1280;
      let winH = Number(height) || 720;
      if (!wantFullscreen) {
        try {
          const wa = screen.getPrimaryDisplay()?.workAreaSize;
          if (wa && wa.width > 0 && wa.height > 0) {
            const maxWinW = Math.max(854, wa.width - 64);
            const maxWinH = Math.max(480, wa.height - 80);
            if (winW >= wa.width - 16 && winH >= wa.height - 40) {
              winW = Math.min(1280, maxWinW);
              winH = Math.min(720, maxWinH);
            } else {
              winW = Math.min(winW, maxWinW);
              winH = Math.min(winH, maxWinH);
            }
          }
        } catch {}
      }

      const opts = {
        authorization,
        root: instanceRoot,
        javaPath: effectiveJavaPath,
        version: {
          number: version || '1.21.4',
          type: versionType || (version && version.includes('w') ? 'snapshot' : 'release'),
          ...(loaderSpec.custom ? { custom: loaderSpec.custom } : {})
        },
        ...(loaderSpec.forge ? { forge: loaderSpec.forge } : {}),
        memory: {
          max: `${maxRam}M`,
          min: `${minRam}M`
        },
        window: {
          width: winW,
          height: winH,
          fullscreen: wantFullscreen
        },
        overrides: {
          maxSockets: Math.max(1, Math.min(16, Number(maxConcurrentDownloads) || 4))
        },
        ...(serverAddress
          ? {
              quickPlay: {
                type: isPre120(version) ? 'legacy' : 'multiplayer',
                identifier: serverAddress
              }
            }
          : quickPlayWorld
            ? {
                quickPlay: {
                  type: 'singleplayer',
                  identifier: quickPlayWorld
                }
              }
            : {}),
        customArgs
      };

      sendLog(
        'INFO',
        `[Reit] Запуск Minecraft ${opts.version.number} (${loader || 'vanilla'}) для ${playerName} [${accType}]`
      );
      if (serverAddress) {
        sendLog('INFO', `[Reit] Автоподключение к серверу ${serverAddress}`);
      }

      const spawned = await thisClient.launch(opts);
      if (isCancelled()) {
        if (localSkinSrv) {
          localSkinSrv.close();
          if (activeLocalSkinSrv === localSkinSrv) activeLocalSkinSrv = null;
        }
        killProcessTree(spawned);
        if (mySeq === launchSeq) activeChild = null;
        return { ok: false, cancelled: true };
      }
      if (!spawned) {
        if (localSkinSrv) {
          localSkinSrv.close();
          if (activeLocalSkinSrv === localSkinSrv) activeLocalSkinSrv = null;
        }
        const failMsg = lastMclcError || 'Не удалось запустить процесс Minecraft';
        sendLog('ERROR', `[Reit] Ошибка запуска: ${failMsg}`);
        return { ok: false, error: failMsg };
      }
      if (mySeq === launchSeq) {
        activeChild = spawned;
        const clearIfCurrent = () => {
          if (activeChild === spawned) activeChild = null;
          if (mySeq === launchSeq) launchInProgress = false;
        };
        if (typeof spawned.once === 'function') {
          spawned.once('exit', clearIfCurrent);
          spawned.once('close', clearIfCurrent);
        }
      }
      return { ok: true };
    } catch (err) {
      if (typeof localSkinSrv !== 'undefined' && localSkinSrv) {
        localSkinSrv.close();
        if (activeLocalSkinSrv === localSkinSrv) activeLocalSkinSrv = null;
      }
      if (mySeq === launchSeq) activeChild = null;
      if (isCancelled()) return { ok: false, cancelled: true };
      const errMsg = err instanceof Error ? err.message : String(err);
      sendLog('ERROR', `[Reit] Ошибка запуска: ${errMsg}`);
      return { ok: false, error: errMsg };
    }
    } finally {
      if (mySeq === launchSeq) {
        launchInProgress = false;
      }
    }
  });

  ipcMain.handle('mc:kill', async () => {
    launchSeq += 1;
    launchInProgress = false;
    const srvToClose = activeLocalSkinSrv;
    activeLocalSkinSrv = null;
    if (srvToClose) {
      try { srvToClose.close(); } catch {}
    }
    const childToKill = activeChild;
    activeChild = null;
    launcherInstance = null;
    if (childToKill) {
      killProcessTree(childToKill);
    }
    setTimeout(() => applyPendingJavaUpdates(lastActiveBaseDir || getDefaultGameDir(), sendLog, onJavaRuntimeUpdated), 500);
    sendLog('WARN', '[Reit] Запуск остановлен пользователем');
    send('mc:close', { code: -1 });
    return true;
  });

  ipcMain.handle('mc:listMods', async (_event, instanceDir) => {
    const rootDir = instanceDir || path.join(getDefaultGameDir(), 'instances', 'default');
    const modsDir = path.join(rootDir, 'mods');
    if (!fs.existsSync(modsDir)) return [];
    const entries = fs.readdirSync(modsDir, { withFileTypes: true });
    const visible = [];
    for (const e of entries) {
      if (!e.isFile() || !/\.(jar|hmod|hnmod|wasm)(\.disabled)?$/i.test(e.name)) continue;
      if (security.isSystemSkinModName(e.name)) {
        if (e.name.endsWith('.disabled')) {
          try {
            const enabledName = e.name.replace(/\.disabled$/i, '');
            fs.renameSync(path.join(modsDir, e.name), security.safeResolveInside(modsDir, enabledName));
          } catch {}
        }
        continue;
      }
      const full = path.join(modsDir, e.name);
      const stat = fs.statSync(full);
      const enabled = !e.name.endsWith('.disabled');
      visible.push({
        fileName: e.name,
        displayName: e.name.replace(/\.(jar|hmod|hnmod|wasm)(\.disabled)?$/i, ''),
        enabled,
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString()
      });
    }
    return instanceTools.enrichAssetsWithModrinth(rootDir, 'mods', visible).catch(() => visible);
  });

  ipcMain.handle('mc:toggleMod', async (_event, { instanceDir, fileName }) => {
    let safeInstDir;
    try {
      safeInstDir = assertSafeInstanceDir(instanceDir);
    } catch {
      return { ok: false };
    }
    const modsDir = path.join(safeInstDir, 'mods');
    const safeName = security.sanitizeSingleSegment(fileName, '');
    if (!safeName) return { ok: false };
    if (security.isSystemSkinModName(safeName)) {
      const oldPath = security.safeResolveInside(modsDir, safeName);
      if (safeName.endsWith('.disabled') && fs.existsSync(oldPath)) {
        const enabledName = safeName.replace(/\.disabled$/i, '');
        try {
          fs.renameSync(oldPath, security.safeResolveInside(modsDir, enabledName));
        } catch {}
      }
      return { ok: false, error: 'Системный мод скинов нельзя отключить' };
    }
    const oldPath = security.safeResolveInside(modsDir, safeName);
    if (!fs.existsSync(oldPath)) return { ok: false };
    const newName = safeName.endsWith('.disabled')
      ? safeName.replace(/\.disabled$/, '')
      : `${safeName}.disabled`;
    fs.renameSync(oldPath, security.safeResolveInside(modsDir, newName));
    return { ok: true, fileName: newName };
  });

  ipcMain.handle('mc:deleteMod', async (_event, { instanceDir, fileName }) => {
    let safeInstDir;
    try {
      safeInstDir = assertSafeInstanceDir(instanceDir);
    } catch {
      return { ok: false };
    }
    const modsDir = path.join(safeInstDir, 'mods');
    const safeName = security.sanitizeSingleSegment(fileName, '');
    if (!safeName) return { ok: false };
    if (security.isSystemSkinModName(safeName)) {
      return { ok: false, error: 'Системный мод скинов нельзя удалить' };
    }
    const target = security.safeResolveInside(modsDir, safeName);
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
      try {
        instanceTools.removeInstalledAssetSource(instanceDir, 'mods', safeName);
      } catch {}
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('mc:installMod', async (event, { instanceDir, url, fileName, source, projectId, title, iconUrl, modVersion, mcVersion, loader, cfRequiredDeps } = {}) => {
    security.assertTrustedIpcEvent(event);
    security.assertTrustedModCdnUrl(url);
    const safeInstDir = assertSafeInstanceDir(instanceDir);
    const modsDir = path.join(safeInstDir, 'mods');
    const safeName = security.sanitizeSingleSegment(path.basename(String(fileName || '')), 'mod.jar');
    if (security.isBlockedExecutableName(safeName) || security.isSystemSkinModName(safeName) || security.isSystemSkinPackName(safeName)) {
      throw new Error(`Недопустимое имя файла мода: ${safeName}`);
    }
    const dest = security.safeResolveInside(modsDir, safeName);
    await downloadFile(url, dest, (prog) => {
      send('mc:progress', {
        task: prog.downloaded,
        total: prog.total,
        type: `mod:${safeName}`
      });
    });
    send('mc:progress', { task: 1, total: 1, type: `mod-done:${safeName}` });
    instanceTools.recordInstalledAssetSource(safeInstDir, 'mods', safeName, {
      url,
      source,
      projectId,
      title,
      iconUrl,
      modVersion,
      mcVersion,
      loader
    });
    sendLog('INFO', `[Reit] Установлен мод ${safeName}`);
    try {
      instanceTools.deduplicateInstanceMods(safeInstDir, {
        preferFileName: safeName,
        projectId,
        sendLog
      });
    } catch {}

    let installedDeps = [];
    const cleanLoader = String(loader || '').trim().toLowerCase();
    if (['fabric', 'quilt', 'forge', 'neoforge'].includes(cleanLoader) && mcVersion) {
      try {
        const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
        const depRes = await instanceTools.ensureModDependencies({
          instanceDir: safeInstDir,
          mcVersion,
          loader: cleanLoader,
          extraConfigPath,
          sendLog,
          initialCfDeps: Array.isArray(cfRequiredDeps) ? cfRequiredDeps : []
        });
        if (Array.isArray(depRes?.installedDeps)) installedDeps = depRes.installedDeps;
      } catch (err) {
        sendLog('WARN', `[Deps] Ошибка автоустановки зависимостей: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { ok: true, path: dest, installedDeps };
  });

  ipcMain.handle('mc:deleteInstance', async (_event, { instanceId, gameDir }) => {
    const baseDir = gameDir || getDefaultGameDir();
    return instanceTools.deleteInstanceDir({ instanceId, gameDir: baseDir });
  });

  // Horizon Rust Minecraft IPC
  ipcMain.handle('horizon:fetchReleases', async (_event, gameDir) => {
    return horizon.fetchHorizonReleases(gameDir || getDefaultGameDir());
  });

  ipcMain.handle('horizon:install', async (_event, { tag, gameDir }) => {
    try {
      const res = await horizon.ensureHorizonInstalled(
        gameDir || getDefaultGameDir(),
        tag,
        undefined,
        sendLog,
        (p) => send('mc:progress', p)
      );
      return { ok: true, tag, exePath: res.exePath };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('horizon:status', async (_event, gameDir) => {
    const installedTags = horizon.getInstalledHorizonTags(gameDir || getDefaultGameDir());
    return { installedTags, latestTag: installedTags[0] || null };
  });

  ipcMain.handle('horizon:searchMods', async (_event, payload) => {
    return horizon.searchHorizonMods(payload || {});
  });

  // Prism Inspector, Crash Repair, Sandbox, Smart Cleaner, Import/Export, Server Host, Skin Sync
  ipcMain.handle('tools:inspectInstance', async (_event, instanceDir) => {
    const res = instanceTools.inspectInstance(instanceDir);
    try {
      res.resourcepacks = await instanceTools.enrichAssetsWithModrinth(instanceDir, 'resourcepacks', res.resourcepacks || []);
      res.shaderpacks = await instanceTools.enrichAssetsWithModrinth(instanceDir, 'shaderpacks', res.shaderpacks || []);
    } catch {}
    return res;
  });

  ipcMain.handle('tools:toggleAsset', async (_event, { dir, fileName }) => {
    return instanceTools.toggleAsset(dir, fileName);
  });

  ipcMain.handle('tools:deleteAsset', async (_event, { dir, fileName }) => {
    return instanceTools.deleteAsset(dir, fileName);
  });

  ipcMain.handle('tools:deleteWorld', async (_event, { instanceDir, worldName }) => {
    return instanceTools.deleteWorld(instanceDir, worldName);
  });

  ipcMain.handle('tools:repairInstance', async (_event, payload) => {
    const baseRes = instanceTools.repairInstance(payload);
    let autoRes = { issuesFound: [], fixesApplied: [], restoredFiles: [], installedDeps: [] };
    try {
      const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
      autoRes = await instanceTools.autoRepairAndRestoreInstance({
        instanceDir: payload?.instanceDir,
        version: payload?.version,
        loader: payload?.loader,
        extraConfigPath,
        sendLog,
        restoreMissing: true
      });
    } catch {}
    const res = {
      ok: Boolean(baseRes.ok || autoRes.ok),
      issuesFound: [...(baseRes.issuesFound || []), ...(autoRes.issuesFound || [])],
      fixesApplied: [...(baseRes.fixesApplied || []), ...(autoRes.fixesApplied || [])],
      restoredFiles: autoRes.restoredFiles || [],
      installedDeps: autoRes.installedDeps || []
    };
    sendLog('INFO', `[Repair] Диагностика завершена: найдено проблем — ${res.issuesFound.length}, исправлений — ${res.fixesApplied.length}`);
    return res;
  });

  ipcMain.handle('tools:prepareSandbox', async (_event, payload) => {
    return instanceTools.prepareSandbox(payload);
  });

  ipcMain.handle('tools:scanJunk', async (_event, gameDir) => {
    return instanceTools.scanJunk(gameDir || getDefaultGameDir());
  });

  ipcMain.handle('tools:cleanJunk', async (_event, { gameDir, categories }) => {
    return instanceTools.cleanJunk(gameDir || getDefaultGameDir(), categories);
  });

  ipcMain.handle('tools:exportInstance', async (_event, payload) => {
    return instanceTools.exportInstance(payload);
  });

  ipcMain.handle('tools:importBundle', async (_event, payload) => {
    return instanceTools.importBundle({
      ...payload,
      gameDir: payload.gameDir || getDefaultGameDir(),
      sendLog,
      sendProgress: (p) => send('mc:progress', p)
    });
  });

  ipcMain.handle('tools:startLocalServer', async (_event, { version, ramMb, gameDir }) => {
    const baseDir = gameDir || getDefaultGameDir();
    lastActiveBaseDir = baseDir;
    const requiredMajor = await getRequiredJavaMajor(version || '1.21.4', 'release');
    const javaExe = await ensureJavaRuntime(requiredMajor, baseDir, sendLog, (p) => send('mc:progress', p), onJavaRuntimeUpdated);
    return instanceTools.startLocalServer({
      version,
      ramMb,
      gameDir: baseDir,
      javaExe,
      sendLog: (level, text) => send('tools:serverLog', { level, text }),
      sendStatus: (st) => {
        send('tools:serverStatus', st);
        if (st && st.running === false) {
          setTimeout(() => applyPendingJavaUpdates(baseDir, sendLog, onJavaRuntimeUpdated), 350);
        }
      }
    });
  });

  ipcMain.handle('tools:stopLocalServer', async () => {
    return instanceTools.stopLocalServer();
  });

  ipcMain.handle('tools:fetchMicrosoftProfile', async (_event, payload) => {
    let token = payload?.accessToken || '';
    let res = token ? await instanceTools.fetchMicrosoftProfile({ accessToken: token }) : { ok: false };
    if ((!res.ok || !token) && payload?.refreshToken) {
      try {
        const ref = await refreshMsToken(payload.refreshToken);
        token = ref.mclcAuth?.access_token || '';
        res = await instanceTools.fetchMicrosoftProfile({ accessToken: token });
        if (res.ok) res.refreshedMclcAuth = ref.mclcAuth;
      } catch (err) {
        if (!res.error) res.error = err instanceof Error ? err.message : String(err);
      }
    }
    return res;
  });

  ipcMain.handle('tools:setMicrosoftCape', async (_event, payload) => {
    let token = payload?.accessToken || '';
    let res = token
      ? await instanceTools.setMicrosoftCape({ accessToken: token, capeId: payload?.capeId })
      : { ok: false };
    if ((!res.ok || !token) && payload?.refreshToken) {
      try {
        const ref = await refreshMsToken(payload.refreshToken);
        token = ref.mclcAuth?.access_token || '';
        res = await instanceTools.setMicrosoftCape({ accessToken: token, capeId: payload?.capeId });
      } catch {
        // ignore
      }
    }
    return res;
  });

  ipcMain.handle('tools:uploadMicrosoftSkin', async (_event, payload) => {
    let token = payload?.accessToken || '';
    let res = token
      ? await instanceTools.uploadMicrosoftSkin({
          accessToken: token,
          dataUrl: payload?.dataUrl || '',
          variant: payload?.variant || 'classic'
        })
      : { ok: false };
    if ((!res.ok || !token) && payload?.refreshToken) {
      try {
        const ref = await refreshMsToken(payload.refreshToken);
        token = ref.mclcAuth?.access_token || '';
        res = await instanceTools.uploadMicrosoftSkin({
          accessToken: token,
          dataUrl: payload?.dataUrl || '',
          variant: payload?.variant || 'classic'
        });
      } catch (err) {
        if (!res.error) res.error = err instanceof Error ? err.message : String(err);
      }
    }
    return res;
  });

  ipcMain.handle('tools:installPackFile', async (_event, payload) => {
    return instanceTools.installPackFile(payload);
  });

  ipcMain.handle('tools:snapshotInstanceForCloud', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    const safeId = security.sanitizeSingleSegment(payload?.instanceMeta?.id, '');
    const instanceDir =
      payload?.instanceDir ||
      (safeId ? security.safeResolveInside(path.join(baseDir, 'instances'), safeId) : '');
    return instanceTools.snapshotInstanceForCloud({
      instanceDir,
      instanceMeta: payload?.instanceMeta
    });
  });

  ipcMain.handle('tools:restoreInstanceFromCloud', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    return instanceTools.restoreInstanceFromCloud({
      archive: payload?.archive,
      instanceId: payload?.instanceId,
      gameDir: baseDir,
      sendLog,
      sendProgress: (p) => send('mc:progress', p)
    });
  });

  ipcMain.handle('tools:uploadWorldToCloud', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    const safeId = security.sanitizeSingleSegment(payload?.instanceMeta?.id, '');
    const instanceDir =
      payload?.instanceDir ||
      (safeId ? security.safeResolveInside(path.join(baseDir, 'instances'), safeId) : '');
    const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.uploadWorldToClouds({
      instanceDir,
      instanceMeta: payload?.instanceMeta,
      worldName: payload?.worldName,
      mirrors: payload?.mirrors || [],
      existingRecord: payload?.existingRecord,
      extraConfigPath
    });
  });

  ipcMain.handle('tools:syncInstanceWorldsToCloud', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    const safeId = security.sanitizeSingleSegment(payload?.instanceMeta?.id, '');
    const instanceDir =
      payload?.instanceDir ||
      (safeId ? security.safeResolveInside(path.join(baseDir, 'instances'), safeId) : '');
    const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.syncInstanceWorldsForCloud({
      instanceDir,
      instanceMeta: payload?.instanceMeta,
      mirrors: payload?.mirrors || [],
      existingWorlds: payload?.existingWorlds || [],
      extraConfigPath
    });
  });

  ipcMain.handle('tools:restoreWorldFromCloud', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    const safeId = security.sanitizeSingleSegment(payload?.targetInstanceId, '');
    const targetInstanceDir =
      payload?.targetInstanceDir ||
      (safeId ? security.safeResolveInside(path.join(baseDir, 'instances'), safeId) : '');
    const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.restoreWorldFromClouds({
      record: payload?.record,
      targetInstanceDir,
      targetWorldName: payload?.targetWorldName,
      mirrors: payload?.mirrors || [],
      extraConfigPath
    });
  });

  ipcMain.handle('tools:deleteWorldFromCloud', async (_event, payload) => {
    const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.deleteWorldFromClouds({
      record: payload?.record,
      mirrors: payload?.mirrors || [],
      extraConfigPath
    });
  });

  ipcMain.handle('catalog:searchCurseForge', async (_event, payload) => {
    const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.searchCurseForgeProjects({ ...(payload || {}), extraConfigPath });
  });

  ipcMain.handle('catalog:resolveCurseForgeFile', async (_event, payload) => {
    const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.resolveCurseForgeFile({ ...(payload || {}), extraConfigPath });
  });

  ipcMain.handle('catalog:translateTexts', async (_event, payload) => {
    const cachePath = path.join(app.getPath('userData'), 'catalog-translations.json');
    return instanceTools.translateCatalogTexts({ ...(payload || {}), cachePath });
  });

  ipcMain.handle('tools:ensureDependencies', async (_event, payload) => {
    const safeInstDir = assertSafeInstanceDir(payload?.instanceDir, { allowServers: true });
    const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
    return instanceTools.ensureModDependencies({
      instanceDir: safeInstDir,
      mcVersion: payload?.mcVersion,
      loader: payload?.loader,
      extraConfigPath,
      sendLog,
      initialCfDeps: payload?.initialCfDeps || []
    });
  });

  ipcMain.handle('tools:publishPublicSkin', async (_event, payload) => {
    const dataUrl = String(payload?.dataUrl || '');
    if (!dataUrl.startsWith('data:image/png;base64,')) {
      return { ok: false, error: 'Invalid skin PNG' };
    }
    const skinPngBuf = Buffer.from(dataUrl.split(',')[1], 'base64');
    return skinServer.publishSkinViaMineSkin({
      skinPngBuf,
      variant: payload?.variant === 'slim' ? 'slim' : 'classic'
    });
  });

  ipcMain.handle('tools:boostInstanceFps', async (_event, payload) => {
    return instanceTools.boostInstanceFps(payload || {});
  });

  ipcMain.handle('tools:installPvpPack', async (_event, payload) => {
    return instanceTools.installPvpPackToInstance(payload || {});
  });

  ipcMain.handle('tools:diagnoseCrash', async (_event, payload) => {
    return instanceTools.diagnoseCrashLogs(payload || {});
  });

  ipcMain.handle('tools:syncGameOptions', async (_event, payload) => {
    return instanceTools.syncGameOptionsAcrossInstances({
      gameDir: payload?.gameDir || getDefaultGameDir(),
      sourceInstanceDir: payload?.sourceInstanceDir || '',
      targetInstanceDir: payload?.targetInstanceDir || ''
    });
  });

  ipcMain.handle('tools:upsertInstanceServer', async (_event, payload) => {
    if (!payload?.instanceDir || !payload?.ip) return { ok: false, error: 'Invalid server payload' };
    let safeInstDir;
    try {
      safeInstDir = assertSafeInstanceDir(payload.instanceDir);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid instanceDir' };
    }
    return instanceTools.upsertServerInServersDat(safeInstDir, {
      name: payload?.name || payload.ip,
      ip: payload.ip
    });
  });

  ipcMain.handle('tools:reconcileInstanceMods', async (_event, payload) => {
    if (!payload?.instanceDir) return { ok: false, removedCount: 0, removedFiles: [] };
    let safeInstDir;
    try {
      safeInstDir = assertSafeInstanceDir(payload.instanceDir);
    } catch (err) {
      return { ok: false, removedCount: 0, removedFiles: [], error: err instanceof Error ? err.message : 'Invalid instanceDir' };
    }
    return instanceTools.reconcileInstanceMods({
      instanceDir: safeInstDir,
      desiredFileNames: Array.isArray(payload?.desiredFileNames) ? payload.desiredFileNames : [],
      desiredProjectIds: Array.isArray(payload?.desiredProjectIds) ? payload.desiredProjectIds : [],
      sendLog
    });
  });

  ipcMain.handle('bedrock:fetchVersions', async () => {
    return bedrock.fetchBedrockVersions();
  });

  ipcMain.handle('bedrock:getStatus', async () => {
    return bedrock.getBedrockStatus();
  });

  ipcMain.handle('bedrock:installVersion', async (_event, payload) => {
    return bedrock.installOfficialBedrockVersion({
      versionId: payload?.versionId,
      uuid: payload?.uuid,
      gameDir: payload?.gameDir || getDefaultGameDir(),
      sendLog,
      sendProgress: (p) => send('mc:progress', p)
    });
  });

  ipcMain.handle('bedrock:launch', async (_event, payload) => {
    return bedrock.launchBedrock(payload || {});
  });

  // Multi-Engine Server Studio (Paper, Purpur, Fabric, Forge, NeoForge, Vanilla)
  ipcMain.handle('server:inspect', async (_event, payload) => {
    return serverManager.inspectServer({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:saveProperties', async (_event, payload) => {
    const serverDir = serverManager.getServerRoot(payload?.gameDir || getDefaultGameDir(), payload?.serverId);
    const merged = serverManager.writeProperties(path.join(serverDir, 'server.properties'), payload?.properties || {});
    return { ok: true, properties: merged };
  });

  ipcMain.handle('server:importWorld', async (_event, payload) => {
    return serverManager.importWorldToServer({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:installWorldUrl', async (_event, payload) => {
    return serverManager.installServerWorldFromUrl({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:backupWorld', async (_event, payload) => {
    return serverManager.backupWorldToZip({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:resetWorld', async (_event, payload) => {
    return serverManager.resetServerWorld({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:installLocalAddons', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    const res = await serverManager.installServerAddonsFromPaths({
      ...payload,
      gameDir: baseDir
    });
    const sw = String(payload?.software || '').toLowerCase();
    if (res?.ok !== false && ['fabric', 'quilt', 'forge', 'neoforge'].includes(sw) && payload?.mcVersion && payload?.serverId) {
      try {
        const sDir = security.safeResolveInside(path.join(baseDir, 'servers'), security.sanitizeSingleSegment(payload.serverId, 'srv'));
        const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
        const depRes = await instanceTools.ensureModDependencies({ instanceDir: sDir, mcVersion: payload.mcVersion, loader: sw, extraConfigPath, sendLog });
        if (depRes?.installedDeps?.length) res.installedDeps = depRes.installedDeps;
      } catch {}
    }
    return res;
  });

  ipcMain.handle('server:installAddonUrl', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    const res = await serverManager.installServerAddonFromUrl({
      ...payload,
      gameDir: baseDir
    });
    const sw = String(payload?.software || '').toLowerCase();
    if (res?.ok !== false && ['fabric', 'quilt', 'forge', 'neoforge'].includes(sw) && payload?.mcVersion && payload?.serverId) {
      try {
        const sDir = security.safeResolveInside(path.join(baseDir, 'servers'), security.sanitizeSingleSegment(payload.serverId, 'srv'));
        const extraConfigPath = path.join(app.getPath('userData'), 'oauthConfig.json');
        const depRes = await instanceTools.ensureModDependencies({
          instanceDir: sDir,
          mcVersion: payload.mcVersion,
          loader: sw,
          extraConfigPath,
          sendLog,
          initialCfDeps: Array.isArray(payload?.cfRequiredDeps) ? payload.cfRequiredDeps : []
        });
        if (depRes?.installedDeps?.length) res.installedDeps = depRes.installedDeps;
      } catch {}
    }
    return res;
  });

  ipcMain.handle('server:toggleAddon', async (_event, payload) => {
    return serverManager.toggleServerAddon({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:deleteAddon', async (_event, payload) => {
    return serverManager.deleteServerAddon({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:start', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    lastActiveBaseDir = baseDir;
    const version = payload?.version || '1.21.4';
    const requiredMajor = await getRequiredJavaMajor(version, 'release');
    const javaExe = await ensureJavaRuntime(requiredMajor, baseDir, sendLog, (p) => send('mc:progress', p), onJavaRuntimeUpdated);
    return serverManager.startServer({
      ...payload,
      gameDir: baseDir,
      javaExe,
      sendLog: (level, text) => send('tools:serverLog', { level, text }),
      sendStatus: (st) => {
        send('tools:serverStatus', st);
        if (st && st.running === false) {
          setTimeout(() => applyPendingJavaUpdates(baseDir, sendLog, onJavaRuntimeUpdated), 350);
        }
      }
    });
  });

  ipcMain.handle('server:stop', async () => {
    return serverManager.stopServer();
  });

  ipcMain.handle('server:command', async (_event, cmd) => {
    return serverManager.sendServerCommand(cmd);
  });

  ipcMain.handle('server:status', async () => {
    return serverManager.getServerStatus();
  });

  ipcMain.handle('server:waitReady', async (_event, payload) => {
    return serverManager.waitForServerReady(payload?.timeoutMs || 180000, payload?.serverId);
  });

  ipcMain.handle('server:deleteDir', async (_event, payload) => {
    return serverManager.deleteServerDir({
      ...payload,
      gameDir: payload?.gameDir || getDefaultGameDir()
    });
  });

  ipcMain.handle('server:startTunnel', async (_event, payload) => {
    return serverManager.startPublicTunnel({
      port: payload?.port || 25565,
      mode: payload?.mode || 'pinggy',
      gameDir: payload?.gameDir || getDefaultGameDir(),
      sendLog: (level, text) => send('tools:serverLog', { level, text }),
      sendTunnelStatus: (st) => send('server:tunnelStatus', st)
    });
  });

  ipcMain.handle('server:stopTunnel', async () => {
    return serverManager.stopPublicTunnel((st) => send('server:tunnelStatus', st));
  });

  ipcMain.handle('server:tunnelStatus', async () => {
    return serverManager.getTunnelStatus();
  });

  ipcMain.handle('server:prepareSkinSupport', async (_event, payload) => {
    const baseDir = payload?.gameDir || getDefaultGameDir();
    const serverDir = serverManager.getServerRoot(baseDir, payload?.serverId);
    fs.mkdirSync(serverDir, { recursive: true });
    await serverManager.ensureServerSkinSupport({
      serverDir,
      software: payload?.software || 'paper',
      version: payload?.version || '1.21.4',
      sendLog: (level, text) => send('tools:serverLog', { level, text })
    });
    return { ok: true };
  });

  ipcMain.handle('server:syncClientModpack', async (_event, payload) => {
    return serverManager.syncServerToClientModpack({
      serverId: payload?.serverId,
      software: payload?.software,
      gameDir: payload?.gameDir || getDefaultGameDir(),
      instanceId: payload?.instanceId
    });
  });
}

module.exports = {
  registerLauncherIpc,
  refreshMsToken,
  applyPendingJavaUpdates,
  checkAndUpdateInstalledJavasInBackground,
  killActiveSync: () => {
    try {
      if (activeLocalSkinSrv) {
        activeLocalSkinSrv.close();
        activeLocalSkinSrv = null;
      }
      if (activeChild) {
        killProcessTree(activeChild);
        activeChild = null;
      }
    } catch {}
  },
  _javaTestHelpers: {
    parseJavaVersionString,
    parseJavaReleaseFile,
    isJavaUpdateAvailable,
    getInstalledJavaDirs,
    swapStagedJavaRuntime,
    writeJavaMeta
  }
};
