const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const http = require('http');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');
const security = require('./security.cjs');
let _extract = null;
const extract = (...args) => (_extract || (_extract = require('extract-zip')))(...args);
let _AdmZip = null;
const getAdmZip = () => _AdmZip || (_AdmZip = require('adm-zip'));

let activeServerChild = null;
let localServerStarting = false;
let cachedManifest = null;

function httpGetJson(url, extraHeaders = {}, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = security.assertSafeHttpUrl(url);
    } catch (err) {
      reject(err);
      return;
    }
    const req = https
      .get(
        u.toString(),
        {
          headers: { 'User-Agent': 'ReitLauncher/1.0.0', Accept: 'application/json', ...extraHeaders },
          timeout: 15000
        },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              reject(new Error('Too many redirects'));
              return;
            }
            let nextUrl;
            try {
              nextUrl = new URL(res.headers.location, u).toString();
            } catch (e) {
              reject(e);
              return;
            }
            httpGetJson(nextUrl, extraHeaders, redirectsLeft - 1).then(resolve, reject);
            return;
          }
          let raw = '';
          let totalBytes = 0;
          res.on('data', (c) => {
            totalBytes += c.length;
            if (totalBytes > 8 * 1024 * 1024) {
              req.destroy(new Error('JSON response exceeds 8 MB limit'));
              return;
            }
            raw += c;
          });
          res.on('end', () => {
            try {
              const parsed = raw ? JSON.parse(raw) : {};
              if (res.statusCode >= 400) {
                reject(new Error(parsed.message || `HTTP ${res.statusCode}`));
                return;
              }
              resolve(parsed);
            } catch (e) {
              reject(e);
            }
          });
        }
      );
    req.on('timeout', () => req.destroy(new Error(`Timeout (${url})`)));
    req.on('error', reject);
  });
}

function downloadFile(url, destPath, redirectsLeft = 5, expectedHashes = null) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = security.assertSafeHttpUrl(url);
    } catch (err) {
      reject(err);
      return;
    }
    if (security.isBlockedExecutableName(destPath)) {
      reject(new Error(`Blocked executable download target: ${path.basename(destPath)}`));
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
      .get(parsed.toString(), { headers: { 'User-Agent': 'ReitLauncher/1.0.0' }, timeout: 30000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            fail(new Error('Too many redirects'));
            return;
          }
          let nextUrl;
          try {
            nextUrl = new URL(res.headers.location, parsed).toString();
          } catch (e) {
            fail(e);
            return;
          }
          settled = true;
          downloadFile(nextUrl, destPath, redirectsLeft - 1, expectedHashes).then(resolve, reject);
          return;
        }
        if (res.statusCode >= 400) {
          res.resume();
          fail(new Error(`HTTP ${res.statusCode} downloading ${url}`));
          return;
        }
        const total = parseInt(res.headers['content-length'] || '0', 10);
        let downloaded = 0;
        const file = fs.createWriteStream(partPath);
        res.on('data', (chunk) => {
          downloaded += chunk.length;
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
              if (expectedHashes) security.verifyFileHashes(partPath, expectedHashes);
              fs.renameSync(partPath, destPath);
              settled = true;
              resolve(destPath);
            } catch (err) {
              fail(err);
            }
          });
        });
        file.on('error', (err) => fail(err, file));
      });
    req.on('timeout', () => req.destroy(new Error(`Timeout downloading ${url}`)));
    req.on('error', (err) => fail(err));
  });
}

function readTailText(filePath, maxBytes = 65536) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return '';
    const toRead = Math.min(stat.size, maxBytes);
    const start = stat.size - toRead;
    const fd = fs.openSync(filePath, 'r');
    try {
      const buf = Buffer.allocUnsafe(toRead);
      const bytesRead = fs.readSync(fd, buf, 0, toRead, start);
      return buf.subarray(0, bytesRead).toString('utf8');
    } finally {
      try { fs.closeSync(fd); } catch {}
    }
  } catch {
    return '';
  }
}

function dirSize(dirPath, seen = new Set()) {
  let total = 0;
  if (!dirPath || !fs.existsSync(dirPath)) return 0;
  let real = dirPath;
  try {
    real = fs.realpathSync(dirPath);
    if (seen.has(real)) return 0;
    seen.add(real);
  } catch {
    return 0;
  }
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink && entry.isSymbolicLink()) continue;
    const p = path.join(dirPath, entry.name);
    if (entry.isDirectory()) total += dirSize(p, seen);
    else if (entry.isFile()) {
      try {
        total += fs.statSync(p).size;
      } catch {
        // ignore
      }
    }
  }
  return total;
}

function listPackFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const visible = [];
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const e of entries) {
    if (!e.isFile() && !e.isDirectory()) continue;
    if (security.isSystemSkinModName(e.name) || security.isSystemSkinPackName(e.name)) {
      if (e.name.endsWith('.disabled')) {
        try {
          const enabledName = e.name.replace(/\.disabled$/i, '');
          fs.renameSync(path.join(dirPath, e.name), security.safeResolveInside(dirPath, enabledName));
        } catch {}
      }
      continue;
    }
    const full = path.join(dirPath, e.name);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    const enabled = !e.name.endsWith('.disabled');
    visible.push({
      fileName: e.name,
      displayName: e.name.replace(/\.(zip|jar)(\.disabled)?$/i, ''),
      enabled,
      sizeBytes: e.isDirectory() ? dirSize(full) : stat.size,
      modifiedAt: stat.mtime.toISOString()
    });
  }
  return visible;
}

function inspectInstance(instanceDir) {
  const logsPath = path.join(instanceDir, 'logs', 'latest.log');
  const logTail = readTailText(logsPath, 98304);
  const logs = logTail ? logTail.split(/\r?\n/).slice(-300) : [];

  const resourcepacks = listPackFiles(path.join(instanceDir, 'resourcepacks'));
  const shaderpacks = listPackFiles(path.join(instanceDir, 'shaderpacks'));

  const savesDir = path.join(instanceDir, 'saves');
  const worlds = fs.existsSync(savesDir)
    ? fs
        .readdirSync(savesDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => {
          try {
            const full = path.join(savesDir, e.name);
            const stat = fs.statSync(full);
            return {
              name: e.name,
              sizeBytes: dirSize(full),
              modifiedAt: stat.mtime.toISOString()
            };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
    : [];

  const shotsDir = path.join(instanceDir, 'screenshots');
  const screenshots = fs.existsSync(shotsDir)
    ? fs
        .readdirSync(shotsDir, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.(png|jpg|jpeg)$/i.test(e.name))
        .slice(-12)
        .reverse()
        .map((e) => {
          try {
            const full = path.join(shotsDir, e.name);
            const stat = fs.statSync(full);
            if (stat.size > 3 * 1024 * 1024) return null;
            const b64 = fs.readFileSync(full).toString('base64');
            const mime = /\.png$/i.test(e.name) ? 'image/png' : 'image/jpeg';
            return {
              fileName: e.name,
              dataUrl: `data:${mime};base64,${b64}`,
              modifiedAt: stat.mtime.toISOString()
            };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
    : [];

  return { logs, resourcepacks, shaderpacks, worlds, screenshots };
}

function toggleAsset(dir, fileName) {
  if (!dir || typeof dir !== 'string' || /^(\\\\|\/\/)/.test(dir.trim())) return { ok: false };
  const safeName = security.sanitizeSingleSegment(fileName, '');
  if (!safeName) return { ok: false };
  if (security.isSystemSkinModName(safeName) || security.isSystemSkinPackName(safeName)) {
    const oldPath = security.safeResolveInside(dir, safeName);
    if (safeName.endsWith('.disabled') && fs.existsSync(oldPath)) {
      try {
        fs.renameSync(oldPath, security.safeResolveInside(dir, safeName.replace(/\.disabled$/i, '')));
      } catch {}
    }
    return { ok: false, error: 'System skin asset cannot be disabled' };
  }
  const oldPath = security.safeResolveInside(dir, safeName);
  if (!fs.existsSync(oldPath)) return { ok: false };
  const newName = safeName.endsWith('.disabled') ? safeName.replace(/\.disabled$/, '') : `${safeName}.disabled`;
  fs.renameSync(oldPath, security.safeResolveInside(dir, newName));
  return { ok: true, fileName: newName };
}

function deleteAsset(dir, fileName) {
  if (!dir || typeof dir !== 'string' || /^(\\\\|\/\/)/.test(dir.trim())) return { ok: false };
  const safeName = security.sanitizeSingleSegment(fileName, '');
  if (!safeName) return { ok: false };
  if (security.isSystemSkinModName(safeName) || security.isSystemSkinPackName(safeName)) {
    return { ok: false, error: 'System skin asset cannot be deleted' };
  }
  const target = security.safeResolveInside(dir, safeName);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    try {
      const subDir = path.basename(dir);
      const instanceDir = path.dirname(dir);
      removeInstalledAssetSource(instanceDir, subDir, safeName);
    } catch {}
    return { ok: true };
  }
  return { ok: false };
}

function deleteWorld(instanceDir, worldName) {
  if (!instanceDir || typeof instanceDir !== 'string' || /^(\\\\|\/\/)/.test(instanceDir.trim())) return { ok: false };
  const safeWorld = security.sanitizeSingleSegment(worldName, '');
  if (!safeWorld) return { ok: false };
  const target = security.safeResolveInside(path.join(instanceDir, 'saves'), safeWorld);
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
    return { ok: true };
  }
  return { ok: false };
}

function slugBase(jarName) {
  return jarName
    .replace(/\.jar(\.disabled)?$/i, '')
    .replace(/[-_+](v?\d[\d.\-+a-zA-Z]*)$/, '')
    .replace(/[-_](fabric|forge|neoforge|quilt|mc\d[\d.]*).*$/i, '')
    .toLowerCase();
}

function repairInstance({ instanceDir, version, loader }) {
  const issuesFound = [];
  const fixesApplied = [];

  if (!instanceDir || !fs.existsSync(instanceDir)) {
    return { ok: false, issuesFound: ['Папка сборки не найдена'], fixesApplied: [] };
  }

  // 1. Read logs and newest crash report
  let combinedLog = '';
  const latestLog = path.join(instanceDir, 'logs', 'latest.log');
  if (fs.existsSync(latestLog)) {
    try {
      combinedLog += readTailText(latestLog, 98304) + '\n';
    } catch {
      // ignore
    }
  }
  const crashDir = path.join(instanceDir, 'crash-reports');
  if (fs.existsSync(crashDir)) {
    const reports = fs
      .readdirSync(crashDir)
      .filter((n) => n.endsWith('.txt'))
      .sort();
    const newest = reports[reports.length - 1];
    if (newest) {
      try {
        combinedLog += fs.readFileSync(path.join(crashDir, newest), 'utf8');
      } catch {
        // ignore
      }
    }
  }

  if (/UnsupportedClassVersionError/i.test(combinedLog)) {
    issuesFound.push('Несовместимая версия Java для этой версии Minecraft');
    fixesApplied.push('Автоподбор нужной Java (8 / 17 / 21 / 25) включён при запуске');
  }
  const missingDepMatch = combinedLog.match(/Missing.*?(mod|dependency).*?\n/i);
  if (missingDepMatch) {
    issuesFound.push(`Отсутствует зависимость мода: ${missingDepMatch[0].trim()}`);
  }
  if (/3221225477|0xC0000005|EXCEPTION_ACCESS_VIOLATION/i.test(combinedLog)) {
    issuesFound.push('Сбой нативных библиотек (0xC0000005 / natives)');
  }

  // 2. Quarantine duplicate mod jars
  const modsDir = path.join(instanceDir, 'mods');
  if (fs.existsSync(modsDir)) {
    const jars = fs
      .readdirSync(modsDir)
      .filter((n) => n.endsWith('.jar') && !security.isSystemSkinModName(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    const bySlug = new Map();
    for (const j of jars) {
      const base = slugBase(j);
      if (!bySlug.has(base)) bySlug.set(base, []);
      bySlug.get(base).push(j);
    }
    const quarantine = path.join(instanceDir, '_reit_quarantine');
    for (const [slug, group] of bySlug.entries()) {
      if (group.length > 1) {
        issuesFound.push(`Дубликат мода "${slug}": ${group.join(', ')}`);
        fs.mkdirSync(quarantine, { recursive: true });
        for (const oldJar of group.slice(0, -1)) {
          try {
            fs.renameSync(path.join(modsDir, oldJar), path.join(quarantine, `${Date.now()}-${oldJar}`));
            fixesApplied.push(`Старый дубликат перемещён в _reit_quarantine: ${oldJar}`);
          } catch {}
        }
      }
    }
  }

  // 3. Clean stale native extraction temp folders
  const nativesDir = path.join(instanceDir, 'natives');
  if (fs.existsSync(nativesDir)) {
    try {
      fs.rmSync(nativesDir, { recursive: true, force: true });
      fixesApplied.push('Очищен кэш нативных библиотек natives/ для пересборки');
    } catch {
      // ignore
    }
  }

  // 4. Reset broken fullscreen in options.txt
  const optsPath = path.join(instanceDir, 'options.txt');
  if (fs.existsSync(optsPath)) {
    const opts = fs.readFileSync(optsPath, 'utf8');
    if (/^fullscreen:true/m.test(opts)) {
      fs.writeFileSync(optsPath, opts.replace(/^fullscreen:true/m, 'fullscreen:false'), 'utf8');
      issuesFound.push('Обнаружен принудительный полноэкранный режим в options.txt');
      fixesApplied.push('Сброшен fullscreen:false в options.txt');
    }
  }

  // 5. Horizon Vulkan fallback
  if (loader === 'horizon' && /Vulkan/i.test(combinedLog) && !/Horizon: first frame/i.test(combinedLog)) {
    fs.writeFileSync(path.join(instanceDir, 'horizon-graphics.txt'), 'graphicsApi:dx12\n', 'utf8');
    issuesFound.push('Сбой Vulkan драйвера в Horizon');
    fixesApplied.push('Установлен graphicsApi:dx12 для Horizon');
  }

  // 6. Remove empty or NUL-corrupted JSON configs (preserve JSON5/JSONC comments)
  const cfgDir = path.join(instanceDir, 'config');
  if (fs.existsSync(cfgDir)) {
    for (const f of fs.readdirSync(cfgDir)) {
      if (!f.endsWith('.json')) continue;
      const fp = path.join(cfgDir, f);
      try {
        const txt = fs.readFileSync(fp, 'utf8').trim();
        if (!txt || txt.includes('\u0000')) throw new Error('corrupt');
      } catch {
        fs.rmSync(fp, { force: true });
        issuesFound.push(`Битый конфиг: config/${f}`);
        fixesApplied.push(`Удалён повреждённый конфиг config/${f}`);
      }
    }
  }

  if (issuesFound.length === 0 && fixesApplied.length === 0) {
    fixesApplied.push(`Профиль ${version || ''} проверен: конфликтов не найдено, кэш нативов обновлён`);
  }

  return { ok: true, issuesFound, fixesApplied };
}

// Minimal big-endian NBT Writer for Superflat Sandbox World
class NbtWriter {
  constructor() {
    this.chunks = [];
  }
  u8(v) {
    const b = Buffer.allocUnsafe(1);
    b.writeUInt8(v & 0xff, 0);
    this.chunks.push(b);
  }
  i16(v) {
    const b = Buffer.allocUnsafe(2);
    b.writeInt16BE(v, 0);
    this.chunks.push(b);
  }
  i32(v) {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32BE(v, 0);
    this.chunks.push(b);
  }
  i64(v) {
    const b = Buffer.allocUnsafe(8);
    b.writeBigInt64BE(BigInt(v), 0);
    this.chunks.push(b);
  }
  str(s) {
    const buf = Buffer.from(String(s), 'utf8');
    this.i16(buf.length);
    this.chunks.push(buf);
  }
  tag(type, name) {
    this.u8(type);
    this.str(name);
  }
  byte(name, v) {
    this.tag(1, name);
    this.u8(v);
  }
  int(name, v) {
    this.tag(3, name);
    this.i32(v);
  }
  long(name, v) {
    this.tag(4, name);
    this.i64(v);
  }
  string(name, v) {
    this.tag(8, name);
    this.str(v);
  }
  compoundStart(name) {
    this.tag(10, name);
  }
  compoundEnd() {
    this.u8(0);
  }
  build() {
    return Buffer.concat(this.chunks);
  }
}

function prepareSandbox({ instanceDir }) {
  const worldFolder = 'ReitSandbox';
  const saveDir = path.join(instanceDir, 'saves', worldFolder);
  fs.mkdirSync(saveDir, { recursive: true });

  const w = new NbtWriter();
  w.compoundStart('');
  w.compoundStart('Data');
  w.int('version', 19133);
  w.int('DataVersion', 4189);
  w.string('LevelName', 'Reit Sandbox (Mods Test)');
  w.int('GameType', 1); // Creative
  w.byte('allowCommands', 1);
  w.byte('initialized', 1);
  w.byte('MapFeatures', 0);
  w.long('Time', 6000);
  w.long('DayTime', 6000);
  w.long('LastPlayed', Date.now());
  w.int('SpawnX', 0);
  w.int('SpawnY', 4);
  w.int('SpawnZ', 0);
  w.string('generatorName', 'flat');
  w.int('generatorVersion', 0);
  w.compoundStart('GameRules');
  w.string('doDaylightCycle', 'false');
  w.string('doMobSpawning', 'false');
  w.string('keepInventory', 'true');
  w.string('doWeatherCycle', 'false');
  w.compoundEnd();
  w.compoundStart('WorldGenSettings');
  w.long('seed', 1337);
  w.byte('generate_features', 0);
  w.compoundStart('dimensions');
  w.compoundStart('minecraft:overworld');
  w.string('type', 'minecraft:overworld');
  w.compoundStart('generator');
  w.string('type', 'minecraft:flat');
  w.compoundStart('settings');
  w.string('biome', 'minecraft:plains');
  w.byte('features', 0);
  w.byte('lakes', 0);
  w.tag(9, 'layers'); // TAG_List
  w.u8(10); // list of Compounds
  w.i32(3);
  w.string('block', 'minecraft:bedrock');
  w.int('height', 1);
  w.compoundEnd();
  w.string('block', 'minecraft:dirt');
  w.int('height', 2);
  w.compoundEnd();
  w.string('block', 'minecraft:grass_block');
  w.int('height', 1);
  w.compoundEnd();
  w.compoundEnd();
  w.compoundEnd();
  w.compoundEnd();
  w.compoundEnd();
  w.compoundEnd();
  w.compoundEnd();
  w.compoundEnd();

  const gz = zlib.gzipSync(w.build());
  fs.writeFileSync(path.join(saveDir, 'level.dat'), gz);
  return { ok: true, worldFolder };
}

function walkJunkPaths(gameDir) {
  const result = {
    duplicateMods: [],
    oldLogs: [],
    shaderAndTempCache: [],
    brokenConfigs: []
  };

  const addItem = (bucket, fullPath) => {
    if (!fs.existsSync(fullPath)) return;
    try {
      const stat = fs.statSync(fullPath);
      const size = stat.isDirectory() ? dirSize(fullPath) : stat.size;
      bucket.push({ path: fullPath, size });
    } catch {
      // ignore
    }
  };

  const instancesDir = path.join(gameDir, 'instances');
  if (fs.existsSync(instancesDir)) {
    for (const inst of fs.readdirSync(instancesDir, { withFileTypes: true })) {
      if (!inst.isDirectory()) continue;
      const instRoot = path.join(instancesDir, inst.name);

      // Duplicate mods
      const modsDir = path.join(instRoot, 'mods');
      if (fs.existsSync(modsDir)) {
        const jars = fs
          .readdirSync(modsDir)
          .filter((n) => n.endsWith('.jar') && !security.isSystemSkinModName(n))
          .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
        const bySlug = new Map();
        for (const j of jars) {
          const base = slugBase(j);
          if (!bySlug.has(base)) bySlug.set(base, []);
          bySlug.get(base).push(j);
        }
        for (const group of bySlug.values()) {
          if (group.length > 1) {
            for (const dup of group.slice(0, -1)) {
              addItem(result.duplicateMods, path.join(modsDir, dup));
            }
          }
        }
      }

      // Old logs & crash reports (never touch saves/)
      const logsDir = path.join(instRoot, 'logs');
      if (fs.existsSync(logsDir)) {
        for (const f of fs.readdirSync(logsDir)) {
          if (f.endsWith('.log.gz') || f === 'debug.log') {
            addItem(result.oldLogs, path.join(logsDir, f));
          }
        }
      }
      const crashDir = path.join(instRoot, 'crash-reports');
      if (fs.existsSync(crashDir)) {
        for (const f of fs.readdirSync(crashDir)) {
          addItem(result.oldLogs, path.join(crashDir, f));
        }
      }

      // Shader/temp/native caches
      for (const tempFolder of ['.mixin.out', 'cache']) {
        addItem(result.shaderAndTempCache, path.join(instRoot, tempFolder));
      }
      const nativesDir = path.join(instRoot, 'natives');
      if (fs.existsSync(nativesDir)) {
        for (const v of fs.readdirSync(nativesDir, { withFileTypes: true })) {
          if (!v.isDirectory()) continue;
          for (const sub of ['jna', 'lwjgl', 'netty']) {
            addItem(result.shaderAndTempCache, path.join(nativesDir, v.name, sub));
          }
        }
      }
      const shaderDir = path.join(instRoot, 'shaderpacks');
      if (fs.existsSync(shaderDir)) {
        for (const f of fs.readdirSync(shaderDir)) {
          if (f.endsWith('.txt.bak')) addItem(result.shaderAndTempCache, path.join(shaderDir, f));
        }
      }

      // Empty or NUL-corrupted JSON configs (preserve JSON5/JSONC comments)
      const cfgDir = path.join(instRoot, 'config');
      if (fs.existsSync(cfgDir)) {
        for (const f of fs.readdirSync(cfgDir)) {
          if (!f.endsWith('.json')) continue;
          const fp = path.join(cfgDir, f);
          try {
            const raw = fs.readFileSync(fp, 'utf8').trim();
            if (!raw || raw.includes('\u0000')) throw new Error('corrupt');
          } catch {
            addItem(result.brokenConfigs, fp);
          }
        }
      }
    }
  }

  addItem(result.shaderAndTempCache, path.join(gameDir, 'cache'));
  addItem(result.shaderAndTempCache, path.join(gameDir, 'runtime', '_tmp'));
  return result;
}

function scanJunk(gameDir) {
  const walked = walkJunkPaths(gameDir);
  const categories = Object.entries(walked).map(([id, items]) => ({
    id,
    bytes: items.reduce((a, x) => a + x.size, 0),
    files: items.length,
    samples: items.slice(0, 4).map((x) => path.basename(x.path))
  }));
  return {
    categories,
    totalBytes: categories.reduce((a, c) => a + c.bytes, 0),
    totalFiles: categories.reduce((a, c) => a + c.files, 0)
  };
}

function cleanJunk(gameDir, selectedIds) {
  const walked = walkJunkPaths(gameDir);
  const allow = new Set(selectedIds || Object.keys(walked));
  let freedBytes = 0;
  let removedFiles = 0;
  for (const [id, items] of Object.entries(walked)) {
    if (!allow.has(id)) continue;
    for (const item of items) {
      // Safety guard: never touch saves/
      if (item.path.includes(`${path.sep}saves${path.sep}`)) continue;
      try {
        fs.rmSync(item.path, { recursive: true, force: true });
        freedBytes += item.size;
        removedFiles += 1;
      } catch {
        // ignore locked files
      }
    }
  }
  return { ok: true, freedBytes, removedFiles };
}

function exportInstance({ instanceDir, instanceMeta, destPath }) {
  if (
    !instanceDir ||
    typeof instanceDir !== 'string' ||
    /^(\\\\|\/\/)/.test(instanceDir.trim()) ||
    !destPath ||
    typeof destPath !== 'string' ||
    /^(\\\\|\/\/)/.test(destPath.trim()) ||
    security.isBlockedExecutableName(destPath)
  ) {
    throw new Error('Unsafe export path');
  }
  const AdmZip = getAdmZip();
  const zip = new AdmZip();
  const deps = { minecraft: instanceMeta.version || '1.21.4' };
  if (instanceMeta.loader === 'fabric') deps['fabric-loader'] = instanceMeta.loaderVersion || '0.16.10';
  if (instanceMeta.loader === 'quilt') deps['quilt-loader'] = instanceMeta.loaderVersion || '0.28.0';
  if (instanceMeta.loader === 'forge') deps.forge = instanceMeta.loaderVersion || '52.0.0';
  if (instanceMeta.loader === 'neoforge') deps.neoforge = instanceMeta.loaderVersion || '21.1.0';

  const manifest = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: '1.0.0',
    name: instanceMeta.name || 'Reit Export',
    dependencies: deps,
    files: []
  };
  zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));

  let count = 0;
  for (const folder of ['mods', 'config', 'resourcepacks', 'shaderpacks']) {
    const full = path.join(instanceDir, folder);
    if (fs.existsSync(full)) {
      zip.addLocalFolder(full, `overrides/${folder}`, (filename) => {
        const base = path.basename(String(filename || ''));
        return !security.isSystemSkinModName(base) && !security.isSystemSkinPackName(base);
      });
      count += 1;
    }
  }
  zip.writeZip(destPath);
  return { ok: true, filesCount: count };
}

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyRecursive(s, d);
    } else if (entry.isFile() && !security.isBlockedExecutableName(entry.name)) {
      fs.copyFileSync(s, d);
    }
  }
}

async function importBundle({ url, archivePath, folderPath, gameDir, instanceId, concurrency, sendLog, sendProgress }) {
  const instanceRoot = security.safeResolveInside(path.join(gameDir, 'instances'), security.sanitizeSingleSegment(instanceId, 'import'));
  fs.mkdirSync(instanceRoot, { recursive: true });

  if (folderPath && fs.existsSync(folderPath)) {
    for (const sub of ['mods', 'config', 'resourcepacks', 'shaderpacks', 'saves']) {
      copyRecursive(path.join(folderPath, sub), path.join(instanceRoot, sub));
    }
    return {
      ok: true,
      name: path.basename(folderPath),
      version: '1.21.4',
      loader: 'vanilla',
      detectedSource: 'Folder',
      filesCount: 1
    };
  }

  const tmpBase = path.join(gameDir || os.tmpdir(), 'runtime', '_tmp');
  fs.mkdirSync(tmpBase, { recursive: true });
  const tmpRoot = fs.mkdtempSync(path.join(tmpBase, 'reit-import-'));
  try {
    let resolvedArchive = archivePath;
    if (!resolvedArchive && url) {
      security.assertSafeHttpUrl(url);
      resolvedArchive = path.join(tmpRoot, 'pack.zip');
      sendLog?.('INFO', '[Reit] Скачивание архива сборки…');
      await downloadFile(url, resolvedArchive);
    }
    if (!resolvedArchive || !fs.existsSync(resolvedArchive)) {
      throw new Error('Архив сборки не найден');
    }
    await extract(resolvedArchive, { dir: tmpRoot });

    // 1. Modrinth (.mrpack)
    const mrPath = path.join(tmpRoot, 'modrinth.index.json');
    if (fs.existsSync(mrPath)) {
      const index = JSON.parse(fs.readFileSync(mrPath, 'utf8'));
      const deps = index.dependencies || {};
      let loader = 'vanilla';
      let loaderVersion = '';
      if (deps['fabric-loader']) { loader = 'fabric'; loaderVersion = deps['fabric-loader']; }
      else if (deps['quilt-loader']) { loader = 'quilt'; loaderVersion = deps['quilt-loader']; }
      else if (deps.forge) { loader = 'forge'; loaderVersion = deps.forge; }
      else if (deps.neoforge) { loader = 'neoforge'; loaderVersion = deps.neoforge; }

      copyRecursive(path.join(tmpRoot, 'overrides'), instanceRoot);
      copyRecursive(path.join(tmpRoot, 'client-overrides'), instanceRoot);
      const clientFiles = (index.files || []).filter((f) => !f.env || f.env.client !== 'unsupported');
      let done = 0;
      const queue = [...clientFiles];
      const worker = async () => {
        while (queue.length > 0) {
          const item = queue.shift();
          const url = item?.downloads?.[0];
          if (url && item.path) {
            const baseItemName = path.basename(String(item.path));
            if (security.isSystemSkinModName(baseItemName) || security.isSystemSkinPackName(baseItemName) || security.isBlockedExecutableName(baseItemName)) {
              done += 1;
              continue;
            }
            security.assertTrustedModCdnUrl(url);
            await downloadFile(url, security.safeResolveInside(instanceRoot, item.path), 5, item.hashes || null);
          }
          done += 1;
          sendProgress({ task: done, total: Math.max(1, clientFiles.length), type: 'import-modpack' });
        }
      };
      await Promise.all(Array.from({ length: Math.min(12, Math.max(1, concurrency || 4)) }, worker));
      return {
        ok: true,
        name: index.name || path.basename(resolvedArchive, path.extname(resolvedArchive)),
        version: deps.minecraft || '1.21.1',
        loader,
        loaderVersion,
        detectedSource: 'Modrinth',
        filesCount: done
      };
    }

    // 2. CurseForge zip (manifest.json)
    const cfPath = path.join(tmpRoot, 'manifest.json');
    if (fs.existsSync(cfPath)) {
      const cf = JSON.parse(fs.readFileSync(cfPath, 'utf8'));
      const mcVersion = cf.minecraft?.version || '1.20.1';
      let loader = 'vanilla';
      let loaderVersion = '';
      const primary = (cf.minecraft?.modLoaders || []).find((l) => l.primary) || cf.minecraft?.modLoaders?.[0];
      if (primary?.id) {
        if (primary.id.startsWith('fabric-')) { loader = 'fabric'; loaderVersion = primary.id.slice(7); }
        else if (primary.id.startsWith('neoforge-')) { loader = 'neoforge'; loaderVersion = primary.id.slice(9); }
        else if (primary.id.startsWith('forge-')) { loader = 'forge'; loaderVersion = primary.id.slice(6); }
        else if (primary.id.startsWith('quilt-')) { loader = 'quilt'; loaderVersion = primary.id.slice(6); }
      }
      const overridesDir = security.safeResolveInside(tmpRoot, String(cf.overrides || 'overrides'));
      copyRecursive(overridesDir, instanceRoot);
      const cfFiles = Array.isArray(cf.files) ? cf.files : [];
      let cfDone = 0;
      let cfDownloaded = 0;
      const cfFailedFiles = [];
      const cfQueue = [...cfFiles];
      const cfWorker = async () => {
        while (cfQueue.length > 0) {
          const f = cfQueue.shift();
          if (!f?.projectID || !f?.fileID) {
            cfDone += 1;
            continue;
          }
          let dlOk = false;
          let fName = `cf-${f.projectID}-${f.fileID}.jar`;
          try {
            let dlUrl = '';
            try {
              const cfw = await httpGetJson(`https://api.cfwidget.com/${f.projectID}`);
              const matched = (Array.isArray(cfw?.files) ? cfw.files : []).find(
                (x) => Number(x?.id) === Number(f.fileID)
              );
              if (matched?.name) {
                fName = security.sanitizeSingleSegment(matched.name, fName);
                const hi = Math.floor(Number(f.fileID) / 1000);
                const lo = Number(f.fileID) % 1000;
                dlUrl = `https://mediafilez.forgecdn.net/files/${hi}/${lo}/${encodeURIComponent(matched.name)}`;
              }
            } catch {
              // fallback below
            }
            if (!dlUrl) {
              const info = await httpGetJson(
                `https://api.curse.tools/v1/cf/mods/${f.projectID}/files/${f.fileID}`
              );
              const fileObj = info?.data || {};
              dlUrl =
                fileObj.downloadUrl ||
                (await httpGetJson(
                  `https://api.curse.tools/v1/cf/mods/${f.projectID}/files/${f.fileID}/download-url`
                ).then((r) => r?.data).catch(() => ''));
              fName = security.sanitizeSingleSegment(fileObj.fileName || fName, `cf-${f.projectID}.jar`);
            }
            if (dlUrl) {
              security.assertTrustedModCdnUrl(dlUrl);
              const subFolder = fName.toLowerCase().endsWith('.zip') ? 'resourcepacks' : 'mods';
              await downloadFile(dlUrl, security.safeResolveInside(path.join(instanceRoot, subFolder), fName));
              dlOk = true;
            }
          } catch {}
          if (dlOk) cfDownloaded += 1;
          else cfFailedFiles.push(fName);
          cfDone += 1;
          sendProgress?.({ task: cfDone, total: Math.max(1, cfFiles.length), type: 'import-modpack' });
        }
      };
      if (cfFiles.length > 0) {
        await Promise.all(Array.from({ length: Math.min(8, Math.max(1, concurrency || 4)) }, cfWorker));
      }
      if (cfFiles.length > 0 && cfDownloaded === 0) {
        return {
          ok: false,
          error: `Не удалось скачать ни один мод из CurseForge-архива (0/${cfFiles.length} — возможно, автор запретил сторонние загрузки).`,
          failedFiles: cfFailedFiles
        };
      }
      if (cfFailedFiles.length > 0) {
        sendLog?.('WARN', `[Import] Не скачано ${cfFailedFiles.length} из ${cfFiles.length} файлов (ограничение CurseForge CDN): ${cfFailedFiles.slice(0, 5).join(', ')}`);
      }
      sendLog?.('INFO', `[Import] Импортирован CurseForge-архив «${cf.name || 'Modpack'}» (${cfDownloaded}/${cfDone} файлов)`);
      return {
        ok: true,
        name: cf.name || path.basename(resolvedArchive, '.zip'),
        version: mcVersion,
        loader,
        loaderVersion,
        detectedSource: 'CurseForge',
        filesCount: cfDownloaded,
        failedCount: cfFailedFiles.length
      };
    }

    // 3. Prism / MultiMC zip (mmc-pack.json + .minecraft or minecraft)
    const mmcPath = path.join(tmpRoot, 'mmc-pack.json');
    const cfgPath = path.join(tmpRoot, 'instance.cfg');
    if (fs.existsSync(mmcPath) || fs.existsSync(cfgPath)) {
      let version = '1.21.1';
      let loader = 'vanilla';
      let loaderVersion = '';
      if (fs.existsSync(mmcPath)) {
        const mmc = JSON.parse(fs.readFileSync(mmcPath, 'utf8'));
        for (const c of mmc.components || []) {
          if (c.uid === 'net.minecraft') version = c.version || version;
          if (c.uid === 'net.fabricmc.fabric-loader') { loader = 'fabric'; loaderVersion = c.version || ''; }
          if (c.uid === 'org.quiltmc.quilt-loader') { loader = 'quilt'; loaderVersion = c.version || ''; }
          if (c.uid === 'net.minecraftforge') { loader = 'forge'; loaderVersion = c.version || ''; }
          if (c.uid === 'net.neoforged') { loader = 'neoforge'; loaderVersion = c.version || ''; }
        }
      }
      const mcFolder = fs.existsSync(path.join(tmpRoot, '.minecraft'))
        ? path.join(tmpRoot, '.minecraft')
        : path.join(tmpRoot, 'minecraft');
      if (fs.existsSync(mcFolder)) {
        copyRecursive(mcFolder, instanceRoot);
      }
      return {
        ok: true,
        name: path.basename(resolvedArchive, '.zip'),
        version,
        loader,
        loaderVersion,
        detectedSource: 'Prism / MultiMC',
        filesCount: 1
      };
    }

    // 4. ATLauncher export zip (instance.json)
    const atlPath = path.join(tmpRoot, 'instance.json');
    if (fs.existsSync(atlPath)) {
      const atl = JSON.parse(fs.readFileSync(atlPath, 'utf8'));
      const version = atl.launcher?.vanillaInstance ? atl.id : atl.id || atl.minecraft || '1.21.1';
      let loader = 'vanilla';
      let loaderVersion = '';
      const lv = atl.launcher?.loaderVersion || {};
      if (lv.type) {
        const lt = String(lv.type).toLowerCase();
        if (lt.includes('fabric')) loader = 'fabric';
        else if (lt.includes('quilt')) loader = 'quilt';
        else if (lt.includes('neoforge')) loader = 'neoforge';
        else if (lt.includes('forge')) loader = 'forge';
        loaderVersion = String(lv.version || '');
      }
      for (const sub of ['mods', 'config', 'resourcepacks', 'shaderpacks', 'saves']) {
        copyRecursive(path.join(tmpRoot, sub), path.join(instanceRoot, sub));
      }
      return {
        ok: true,
        name: atl.launcher?.name || path.basename(resolvedArchive, '.zip'),
        version: atl.launcher?.minecraft || version,
        loader,
        loaderVersion,
        detectedSource: 'ATLauncher',
        filesCount: 1
      };
    }

    // 5. GDLauncher export zip (config.json)
    const gdlPath = path.join(tmpRoot, 'config.json');
    if (fs.existsSync(gdlPath)) {
      const gdl = JSON.parse(fs.readFileSync(gdlPath, 'utf8'));
      const modLoader = gdl.loader || {};
      const lType = String(modLoader.loaderType || '').toLowerCase();
      const loader = lType.includes('fabric')
        ? 'fabric'
        : lType.includes('quilt')
          ? 'quilt'
          : lType.includes('neoforge')
            ? 'neoforge'
            : lType.includes('forge')
              ? 'forge'
              : 'vanilla';
      for (const sub of ['mods', 'config', 'resourcepacks', 'shaderpacks', 'saves']) {
        copyRecursive(path.join(tmpRoot, sub), path.join(instanceRoot, sub));
      }
      return {
        ok: true,
        name: gdl.name || path.basename(resolvedArchive, '.zip'),
        version: modLoader.mcVersion || '1.21.1',
        loader,
        loaderVersion: String(modLoader.loaderVersion || ''),
        detectedSource: 'GDLauncher',
        filesCount: 1
      };
    }

    // Fallback plain zip containing mods/
    copyRecursive(tmpRoot, instanceRoot);
    return {
      ok: true,
      name: path.basename(resolvedArchive, path.extname(resolvedArchive)),
      version: '1.21.4',
      loader: 'vanilla',
      detectedSource: 'ZIP Archive',
      filesCount: 1
    };
  } finally {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  }
}

function getLanIpv4() {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

async function startLocalServer({ version, ramMb, gameDir, javaExe, sendLog, sendStatus }) {
  if (activeServerChild || localServerStarting) {
    return { error: 'Локальный сервер уже запущен', localAddress: '127.0.0.1:25565', lanIp: getLanIpv4(), port: 25565 };
  }
  localServerStarting = true;
  try {
    const serverDir = path.join(gameDir, 'local-server', version || '1.21.4');
    fs.mkdirSync(serverDir, { recursive: true });
    const jarPath = path.join(serverDir, 'server.jar');

    if (!fs.existsSync(jarPath)) {
      sendLog('INFO', `[Server] Загрузка server.jar для Minecraft ${version}…`);
      if (!cachedManifest) {
        cachedManifest = await httpGetJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
      }
      const entry = (cachedManifest.versions || []).find((v) => v.id === version);
      if (!entry?.url) throw new Error(`Версия ${version} не найдена`);
      const meta = await httpGetJson(entry.url);
      if (!meta.downloads?.server?.url) throw new Error(`Для ${version} нет официального server.jar`);
      await downloadFile(meta.downloads.server.url, jarPath);
    }

    fs.writeFileSync(path.join(serverDir, 'eula.txt'), 'eula=true\n', 'utf8');
    const propsPath = path.join(serverDir, 'server.properties');
    if (!fs.existsSync(propsPath)) {
      fs.writeFileSync(
        propsPath,
        'server-port=25565\nonline-mode=false\nmotd=Reit Launcher Local Server\nmax-players=10\n',
        'utf8'
      );
    }

    const maxRam = Math.max(1024, Number(ramMb) || 2048);
    const javaBin = javaExe && fs.existsSync(javaExe) ? javaExe : 'java';
    sendLog('INFO', `[Server] Запуск локального сервера ${version} (${maxRam} MB)…`);

    const spawnedServer = spawn(javaBin, [`-Xmx${maxRam}M`, '-Xms512M', '-jar', 'server.jar', 'nogui'], {
      cwd: serverDir,
      windowsHide: true
    });
    activeServerChild = spawnedServer;

    const lanIp = getLanIpv4();
    sendStatus({ running: true, address: `${lanIp}:25565` });

    let stoppedReported = false;
    const reportStopped = () => {
      if (stoppedReported) return;
      stoppedReported = true;
      sendStatus({ running: false });
    };

    spawnedServer.stdout.on('data', (d) => {
      for (const line of String(d).split(/\r?\n/).filter(Boolean)) sendLog('INFO', `[Server] ${line}`);
    });
    spawnedServer.stderr.on('data', (d) => {
      for (const line of String(d).split(/\r?\n/).filter(Boolean)) sendLog('WARN', `[Server] ${line}`);
    });
    spawnedServer.on('error', (err) => {
      if (activeServerChild === spawnedServer) {
        activeServerChild = null;
      }
      sendLog('ERROR', `[Server] Не удалось запустить процесс: ${err?.message || err}`);
      reportStopped();
    });
    spawnedServer.on('close', (code) => {
      if (activeServerChild === spawnedServer) {
        activeServerChild = null;
      }
      sendLog('INFO', `[Server] Сервер остановлен (код ${code})`);
      reportStopped();
    });

    return { lanIp, localAddress: `${lanIp}:25565`, port: 25565 };
  } finally {
    localServerStarting = false;
  }
}

function stopLocalServerImmediate() {
  if (!activeServerChild) return false;
  const target = activeServerChild;
  activeServerChild = null;
  try {
    target.stdin.write('stop\n');
  } catch {}
  try {
    if (process.platform === 'win32' && target.pid) {
      const tk = spawn('taskkill', ['/PID', String(target.pid), '/T', '/F'], { windowsHide: true });
      tk.on('error', () => {});
    } else {
      target.kill();
    }
  } catch {}
  return true;
}

function stopLocalServer() {
  if (activeServerChild) {
    const target = activeServerChild;
    try {
      target.stdin.write('stop\n');
    } catch {
      // ignore
    }
    const forceTimer = setTimeout(() => {
      if (activeServerChild === target) {
        try {
          if (process.platform === 'win32' && target.pid) {
            const tk = spawn('taskkill', ['/PID', String(target.pid), '/T', '/F'], { windowsHide: true });
            tk.on('error', () => {});
          } else {
            target.kill();
          }
        } catch {
          // ignore
        }
        activeServerChild = null;
      }
    }, 2500);
    target.once('close', () => clearTimeout(forceTimer));
    return true;
  }
  return false;
}

function downloadBuffer(url, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    if (redirectsLeft <= 0) {
      reject(new Error('Too many redirects downloading texture'));
      return;
    }
    const parsed = security.assertSafeHttpUrl(url, { allowMcTexturesHttp: true });
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(parsed.toString(), { headers: { 'User-Agent': 'ReitLauncher/1.0.0' }, timeout: 15000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        let nextUrl;
        try {
          nextUrl = new URL(res.headers.location, parsed).toString();
        } catch (e) {
          reject(e);
          return;
        }
        downloadBuffer(nextUrl, redirectsLeft - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} downloading texture`));
        return;
      }
      let total = 0;
      const chunks = [];
      res.on('data', (c) => {
        total += c.length;
        if (total > 4 * 1024 * 1024) {
          req.destroy(new Error('Texture exceeds 4 MB limit'));
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.on('timeout', () => req.destroy(new Error('Texture download timeout')));
    req.on('error', reject);
  });
}

async function fetchMicrosoftProfile({ accessToken }) {
  if (!accessToken) {
    return { ok: false, error: 'Missing Microsoft access token' };
  }
  try {
    const prof = await httpGetJson('https://api.minecraftservices.com/minecraft/profile', {
      Authorization: `Bearer ${accessToken}`
    });
    const playerName = prof.name || 'Minecraft';
    const seenSkinHashes = new Set();
    const collectedSkins = [];

    const pushSkinBuffer = (buf, meta = {}) => {
      if (!buf || buf.length < 64) return;
      // Verify PNG header
      if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return;
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      if (seenSkinHashes.has(hash)) return;
      seenSkinHashes.add(hash);
      collectedSkins.push({
        id: meta.id || hash.slice(0, 12),
        name: meta.name || playerName,
        dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
        model: meta.model === 'slim' ? 'slim' : 'classic',
        url: meta.url || '',
        source: meta.source || 'microsoft',
        active: Boolean(meta.active)
      });
    };

    // 1. Official Mojang profile skins (active + any extra entries returned)
    const rawSkins = Array.isArray(prof.skins) ? prof.skins : [];
    const sortedSkins = [...rawSkins].sort((a, b) => (a.state === 'ACTIVE' ? -1 : b.state === 'ACTIVE' ? 1 : 0));
    for (let i = 0; i < sortedSkins.length; i += 1) {
      const s = sortedSkins[i];
      if (!s?.url) continue;
      try {
        const buf = await downloadBuffer(s.url);
        pushSkinBuffer(buf, {
          id: s.id,
          name: i === 0 ? playerName : `${playerName} (${i + 1})`,
          model: s.variant === 'SLIM' ? 'slim' : 'classic',
          url: s.url,
          source: 'microsoft',
          active: s.state === 'ACTIVE' || i === 0
        });
      } catch {
        // ignore texture fetch failure
      }
    }

    // 2. Microsoft Java UUID skin history via Crafty.gg (returns previously worn Mojang skins)
    if (prof.id) {
      try {
        const craftyRes = await new Promise((resolve, reject) => {
          const req = https.get(
            `https://api.crafty.gg/api/v2/players/${encodeURIComponent(prof.id)}`,
            { headers: { 'User-Agent': 'ReitLauncher/1.0.0', Accept: 'application/json' }, timeout: 6000 },
            (res) => {
              let raw = '';
              res.on('data', (c) => (raw += c));
              res.on('end', () => {
                try {
                  resolve(JSON.parse(raw));
                } catch {
                  resolve(null);
                }
              });
            }
          );
          req.on('timeout', () => req.destroy(new Error('timeout')));
          req.on('error', () => resolve(null));
        });
        const histSkins = Array.isArray(craftyRes?.data?.skins) ? craftyRes.data.skins : [];
        for (let i = 0; i < histSkins.length && i < 20; i += 1) {
          const hs = histSkins[i];
          const labelDate = hs?.changed_at ? String(hs.changed_at).slice(0, 10) : `#${i + 1}`;
          try {
            let buf = null;
            if (hs?.texture && typeof hs.texture === 'string') {
              buf = Buffer.from(hs.texture.replace(/^data:image\/\w+;base64,/, ''), 'base64');
            } else if (hs?.hash) {
              buf = await downloadBuffer(`http://textures.minecraft.net/texture/${hs.hash}`);
            }
            if (buf) {
              pushSkinBuffer(buf, {
                id: hs.id || hs.hash,
                name: `${playerName} · ${labelDate}`,
                model: hs?.slim ? 'slim' : 'classic',
                url: hs?.hash ? `http://textures.minecraft.net/texture/${hs.hash}` : '',
                source: 'microsoft'
              });
            }
          } catch {
            // ignore individual history entry failure
          }
        }
      } catch {
        // ignore history API failure
      }
    }

    // 3. Official Minecraft Launcher local library (launcher_custom_skins.json) & PrismLauncher skin cache
    try {
      const home = os.homedir();
      const mcBases = [];
      const launcherBases = [];
      if (process.platform === 'win32') {
        const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
        mcBases.push(path.join(appData, '.minecraft'));
        launcherBases.push(appData);
      } else if (process.platform === 'darwin') {
        const appSup = path.join(home, 'Library', 'Application Support');
        mcBases.push(path.join(appSup, 'minecraft'));
        launcherBases.push(appSup);
      } else {
        mcBases.push(path.join(home, '.minecraft'));
        launcherBases.push(
          path.join(home, '.local', 'share'),
          path.join(home, '.var', 'app', 'org.prismlauncher.PrismLauncher', 'data')
        );
      }
      const customSkinsFiles = mcBases.flatMap((mcDir) => [
        path.join(mcDir, 'launcher_custom_skins.json'),
        path.join(mcDir, 'launcher_skins.json')
      ]);
      for (const filePath of customSkinsFiles) {
        if (!fs.existsSync(filePath)) continue;
        try {
          const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
          const dict = parsed?.customSkins && typeof parsed.customSkins === 'object' ? parsed.customSkins : parsed;
          if (dict && typeof dict === 'object') {
            for (const [k, entry] of Object.entries(dict)) {
              if (!entry || typeof entry !== 'object') continue;
              const rawImg = entry.skinImage || entry.dataUrl;
              if (typeof rawImg === 'string' && rawImg.length > 40) {
                const b64 = rawImg.includes(',') ? rawImg.split(',')[1] : rawImg;
                const buf = Buffer.from(b64, 'base64');
                pushSkinBuffer(buf, {
                  id: entry.id || k,
                  name: entry.name || `${playerName} (Launcher)`,
                  model: entry.slim || entry.variant === 'SLIM' || entry.model === 'slim' ? 'slim' : 'classic',
                  source: 'microsoft'
                });
              }
            }
          }
        } catch {
          // ignore malformed local skins json
        }
      }

      const cachedSkinDirs = launcherBases.flatMap((base) => [
        path.join(base, 'PrismLauncher', 'assets', 'skins'),
        path.join(base, 'PolyMC', 'assets', 'skins'),
        path.join(base, 'MultiMC', 'assets', 'skins')
      ]);
      let prismIdx = 1;
      for (const sDir of cachedSkinDirs) {
        if (!fs.existsSync(sDir)) continue;
        const walkSkins = (dir) => {
          for (const item of fs.readdirSync(dir)) {
            if (collectedSkins.length >= 25) return;
            const full = path.join(dir, item);
            const stat = fs.statSync(full);
            if (stat.isDirectory()) {
              walkSkins(full);
            } else if (stat.size > 64 && stat.size < 65536) {
              try {
                const buf = fs.readFileSync(full);
                pushSkinBuffer(buf, {
                  id: item,
                  name: `${playerName} · Saved ${prismIdx}`,
                  model: 'classic',
                  source: 'microsoft'
                });
                prismIdx += 1;
              } catch {
                // ignore unreadable cache file
              }
            }
          }
        };
        walkSkins(sDir);
      }
    } catch {
      // ignore local launcher scan failure
    }

    const skin = collectedSkins[0]
      ? {
          dataUrl: collectedSkins[0].dataUrl,
          model: collectedSkins[0].model,
          url: collectedSkins[0].url
        }
      : null;

    const rawCapes = Array.isArray(prof.capes) ? prof.capes : [];
    const capes = [];
    for (const c of rawCapes) {
      let dataUrl = '';
      if (c.url) {
        try {
          const buf = await downloadBuffer(c.url);
          dataUrl = `data:image/png;base64,${buf.toString('base64')}`;
        } catch {
          // ignore cape texture failure
        }
      }
      capes.push({
        id: c.id || '',
        alias: c.alias || 'Minecraft Cape',
        state: c.state || 'INACTIVE',
        dataUrl,
        url: c.url || ''
      });
    }

    return {
      ok: true,
      id: prof.id || '',
      name: playerName,
      skin,
      skins: collectedSkins,
      capes
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function setMicrosoftCape({ accessToken, capeId }) {
  return new Promise((resolve) => {
    if (!accessToken) {
      resolve({ ok: false, error: 'Missing Microsoft access token' });
      return;
    }
    const removeCape = !capeId || capeId === 'none';
    const bodyStr = removeCape ? '' : JSON.stringify({ capeId });
    const req = https.request(
      {
        hostname: 'api.minecraftservices.com',
        path: '/minecraft/profile/capes/active',
        method: removeCape ? 'DELETE' : 'PUT',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': 'ReitLauncher/1.0.0',
          ...(removeCape
            ? {}
            : {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(bodyStr)
              })
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ ok: true });
          } else {
            resolve({ ok: false, error: `Minecraft Cape API HTTP ${res.statusCode}: ${raw.slice(0, 140)}` });
          }
        });
      }
    );
    req.setTimeout(25000, () => req.destroy(new Error('Minecraft Cape API timeout')));
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function uploadMicrosoftSkin({ accessToken, dataUrl, variant }) {
  return new Promise((resolve) => {
    if (!accessToken || !dataUrl.startsWith('data:image/png;base64,')) {
      resolve({ ok: false, error: 'Недостаточно данных (нужен Microsoft токен и PNG-скин)' });
      return;
    }
    const pngBuf = Buffer.from(dataUrl.split(',')[1], 'base64');
    const boundary = `----ReitBoundary${crypto.randomBytes(8).toString('hex')}`;
    const part1 = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="variant"\r\n\r\n${variant === 'slim' ? 'slim' : 'classic'}\r\n--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="skin.png"\r\nContent-Type: image/png\r\n\r\n`,
      'utf8'
    );
    const part3 = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
    const body = Buffer.concat([part1, pngBuf, part3]);

    const req = https.request(
      {
        hostname: 'api.minecraftservices.com',
        path: '/minecraft/profile/skins',
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': body.length
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve({ ok: true });
          } else {
            resolve({ ok: false, error: `Minecraft API HTTP ${res.statusCode}: ${raw.slice(0, 120)}` });
          }
        });
      }
    );
    req.setTimeout(25000, () => req.destroy(new Error('Minecraft Skin upload timeout')));
    req.on('error', (err) => resolve({ ok: false, error: err.message }));
    req.write(body);
    req.end();
  });
}

function base64Url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function postFormUrlEncoded(url, paramsObj) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const body = new URLSearchParams(paramsObj).toString();
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname,
        method: 'POST',
        timeout: 25000,
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body)
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const parsed = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 400) {
              reject(new Error(parsed.error_description || parsed.error || `HTTP ${res.statusCode}`));
              return;
            }
            resolve(parsed);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.setTimeout(25000, () => req.destroy(new Error('JSON request timeout')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

function readOAuthConfig(extraConfigPath) {
  let fileCfg = {};
  try {
    const cfgPath = path.join(__dirname, 'oauthConfig.json');
    if (fs.existsSync(cfgPath)) {
      fileCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) || {};
    }
  } catch {
    fileCfg = {};
  }
  let userCfg = {};
  if (extraConfigPath && fs.existsSync(extraConfigPath)) {
    try {
      userCfg = JSON.parse(fs.readFileSync(extraConfigPath, 'utf-8')) || {};
    } catch {
      userCfg = {};
    }
  }
  return {
    googleClientId: String(process.env.REE_GOOGLE_CLIENT_ID || userCfg.googleClientId || fileCfg.googleClientId || '').trim(),
    googleClientSecret: security.unsealSecret(
      String(process.env.REE_GOOGLE_CLIENT_SECRET || userCfg.googleClientSecret || fileCfg.googleClientSecret || '').trim()
    ),
    microsoftClientId: String(process.env.REE_MICROSOFT_CLIENT_ID || userCfg.microsoftClientId || fileCfg.microsoftClientId || '').trim(),
    curseforgeApiKey: security.unsealSecret(
      String(process.env.REE_CURSEFORGE_API_KEY || userCfg.curseforgeApiKey || fileCfg.curseforgeApiKey || '').trim()
    )
  };
}

function saveOAuthConfig(extraConfigPath, patch = {}) {
  if (!extraConfigPath) return false;
  let current = {};
  if (fs.existsSync(extraConfigPath)) {
    try {
      current = JSON.parse(fs.readFileSync(extraConfigPath, 'utf-8')) || {};
    } catch {
      current = {};
    }
  }
  const nextGoogleSecret = String(patch.googleClientSecret || '').trim();
  const nextCfKey = String(patch.curseforgeApiKey || '').trim();
  const merged = {
    googleClientId: String(patch.googleClientId ?? current.googleClientId ?? '').trim(),
    googleClientSecret: nextGoogleSecret ? security.sealSecret(nextGoogleSecret) : current.googleClientSecret || '',
    microsoftClientId: String(patch.microsoftClientId ?? current.microsoftClientId ?? '').trim(),
    curseforgeApiKey: nextCfKey ? security.sealSecret(nextCfKey) : current.curseforgeApiKey || ''
  };
  fs.mkdirSync(path.dirname(extraConfigPath), { recursive: true });
  fs.writeFileSync(extraConfigPath, JSON.stringify(merged, null, 2), 'utf-8');
  return true;
}

function httpsRawRequest(url, { method = 'GET', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const buf = body === null ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    const reqHeaders = {
      'User-Agent': 'ReitLauncher/1.0.0',
      ...headers
    };
    if (buf && !reqHeaders['Content-Length']) {
      reqHeaders['Content-Length'] = buf.length;
    }
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method,
        headers: reqHeaders
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve({ statusCode: res.statusCode || 0, headers: res.headers, text });
        });
      }
    );
    req.setTimeout(60000, () => req.destroy(new Error('HTTPS request timeout')));
    req.on('error', reject);
    if (buf) req.write(buf);
    req.end();
  });
}

let workerCallerFn = null;
function setWorkerCaller(fn) {
  workerCallerFn = typeof fn === 'function' ? fn : null;
}

function sanitizeCloudProfile(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const scrubBadgesAndMs = (prof) => {
    const p = { ...prof };
    delete p.cloudSync;
    delete p.cloudMirrors;
    delete p.e2eeKeys;
    delete p.ownerReceipt;
    delete p.badges;
    delete p.grantedBadges;
    delete p.grantedTag;
    delete p.gifts;
    p.connected = true;
    if (p.linkedProviders && typeof p.linkedProviders === 'object') {
      p.linkedProviders = { ...p.linkedProviders };
    }
    return p;
  };
  if (payload.schemaVersion === 2 && payload.profile && typeof payload.profile === 'object') {
    const cleanProfile = scrubBadgesAndMs(payload.profile);
    const cleanSettings = payload.settings && typeof payload.settings === 'object'
      ? { ...payload.settings }
      : undefined;
    if (cleanSettings) {
      delete cleanSettings.javaPath;
      delete cleanSettings.gameDir;
      delete cleanSettings.googleClientId;
    }
    return {
      schemaVersion: 2,
      updatedAt: payload.updatedAt || new Date().toISOString(),
      profile: cleanProfile,
      ...(cleanSettings ? { settings: cleanSettings } : {}),
      ...(Array.isArray(payload.savedSkins) ? { savedSkins: payload.savedSkins } : {}),
      ...(Array.isArray(payload.savedCapes) ? { savedCapes: payload.savedCapes } : {}),
      ...(Array.isArray(payload.servers) ? { servers: payload.servers } : {}),
      ...(Array.isArray(payload.hostedServers) ? { hostedServers: payload.hostedServers } : {}),
      ...(Array.isArray(payload.archivedInstances) ? { archivedInstances: payload.archivedInstances } : {}),
      ...(Array.isArray(payload.cloudWorlds) ? { cloudWorlds: payload.cloudWorlds } : {}),
      ...(payload.stats && typeof payload.stats === 'object' ? { stats: payload.stats } : {}),
      ...(Array.isArray(payload.unlockedAchievements) ? { unlockedAchievements: payload.unlockedAchievements } : {}),
      ...(payload.achievementDates && typeof payload.achievementDates === 'object' ? { achievementDates: payload.achievementDates } : {}),
      ...(Array.isArray(payload.friends) ? { friends: payload.friends } : {}),
      ...(payload.friendMessages && typeof payload.friendMessages === 'object' && !Array.isArray(payload.friendMessages)
        ? { friendMessages: payload.friendMessages }
        : {}),
      ...(Array.isArray(payload.cloudAccounts)
        ? {
            cloudAccounts: payload.cloudAccounts
              .filter((a) => a && typeof a === 'object' && a.username)
              .map((a) => {
                const { accessToken: _at, clientToken: _ct, refreshToken: _rt, mclcAuth: _ma, ...safeAcc } = a;
                return safeAcc;
              })
          }
        : {}),
      ...(typeof payload.activeAccountId === 'string' && payload.activeAccountId
        ? { activeAccountId: payload.activeAccountId }
        : {}),
      ...(payload.msAccountMeta && typeof payload.msAccountMeta === 'object' ? { msAccountMeta: payload.msAccountMeta } : {})
    };
  }
  const clone = { ...payload };
  delete clone.cloudSync;
  delete clone.cloudMirrors;
  delete clone.e2eeKeys;
  delete clone.ownerReceipt;
  delete clone.badges;
  delete clone.grantedBadges;
  delete clone.grantedTag;
  delete clone.gifts;
  clone.connected = true;
  return clone;
}

function postJson(url, bodyObj, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const body = JSON.stringify(bodyObj || {});
    const req = https.request(
      {
        hostname: u.hostname,
        path: u.pathname + u.search,
        method: 'POST',
        headers: {
          'User-Agent': 'Reit-Launcher',
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
          ...extraHeaders
        }
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            const parsed = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 400) {
              reject(new Error(parsed.error_description || parsed.message || parsed.error || `HTTP ${res.statusCode}`));
              return;
            }
            resolve(parsed);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.setTimeout(25000, () => req.destroy(new Error('JSON request timeout')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

let cachedReitLogoUri = '';
function getReitLogoDataUri() {
  if (cachedReitLogoUri) return cachedReitLogoUri;
  try {
    const p = path.join(__dirname, '..', 'build', 'icon.png');
    if (fs.existsSync(p)) {
      cachedReitLogoUri = `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
    }
  } catch {
    cachedReitLogoUri = '';
  }
  return cachedReitLogoUri;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pickAuthText(lang, map) {
  if (lang === 'ru') return map.ru;
  if (lang === 'uk') return map.uk;
  return map.en;
}

function renderOAuthResultPage({
  provider,
  ok,
  title,
  subtitle,
  accountName = '',
  accountSub = '',
  avatarUrl = '',
  cloudTag = '',
  errorText = '',
  lang = 'en'
}) {
  const isGoogle = provider === 'google';
  const accent = !ok ? '#EF4444' : isGoogle ? '#8ACE00' : '#A855F7';
  const logoUri = getReitLogoDataUri();
  const initialChar = escapeHtml((accountName || (isGoogle ? 'G' : 'GH')).trim().charAt(0).toUpperCase() || 'R');

  const providerSvg = isGoogle
    ? `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-.9 2.4-2 3.1l3.2 2.5c1.9-1.7 3-4.3 3-7.3 0-.7-.1-1.4-.2-2.2H12z"/><path fill="#4285F4" d="M21.4 12.4c0-.7-.1-1.4-.2-2.2H12v3.9h5.4c-.2 1.3-.9 2.4-2 3.1l3.2 2.5c1.9-1.7 3-4.3 3-7.3z"/><path fill="#FBBC05" d="M5.3 14.3a5.9 5.9 0 0 1 0-4.6L2 7.2A9.8 9.8 0 0 0 2 16.8l3.3-2.5z"/><path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.9-1.8-5.7-4.2L2.9 16.4A10 10 0 0 0 12 22z"/><path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8A9.8 9.8 0 0 0 12 2 10 10 0 0 0 2.9 7.6l3.4 2.5c.8-2.4 3.1-4.2 5.7-4.2z"/></svg>`
    : `<svg width="24" height="24" viewBox="0 0 24 24" fill="#EDEDED" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7C6.73 19.91 6.14 18 6.14 18a2.65 2.65 0 0 0-1.11-1.46c-.91-.62.07-.61.07-.61a2.1 2.1 0 0 1 1.53 1.03 2.13 2.13 0 0 0 2.91.83 2.14 2.14 0 0 1 .63-1.34c-2.22-.25-4.55-1.11-4.55-4.95a3.87 3.87 0 0 1 1.03-2.69 3.6 3.6 0 0 1 .1-2.65s.84-.27 2.75 1.03a9.48 9.48 0 0 1 5 0c1.91-1.3 2.75-1.03 2.75-1.03a3.6 3.6 0 0 1 .1 2.65 3.87 3.87 0 0 1 1.03 2.69c0 3.85-2.34 4.7-4.57 4.95a2.39 2.39 0 0 1 .68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z"/></svg>`;

  const reitLogoHtml = logoUri
    ? `<img src="${logoUri}" alt="Reit" style="width:30px;height:30px;border-radius:8px;display:block;" />`
    : `<span style="font-size:18px;font-weight:700;color:#8ACE00;">R</span>`;

  const safeAvatarUrl = /^https:\/\//i.test(String(avatarUrl || '').trim()) ? String(avatarUrl).trim() : '';
  const avatarHtml = safeAvatarUrl
    ? `<img class="user-pic" src="${escapeHtml(safeAvatarUrl)}" alt="" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" /><span class="user-fallback" style="display:none;">${initialChar}</span>`
    : `<span class="user-fallback">${initialChar}</span>`;

  const htmlLang = lang === 'ru' ? 'ru' : lang === 'uk' ? 'uk' : 'en';
  const openAppLabel = pickAuthText(lang, {
    ru: 'Вернуться в Reit Launcher',
    uk: 'Повернутися в Reit Launcher',
    en: 'Return to Reit Launcher'
  });
  const countdownInit = pickAuthText(lang, {
    ru: 'Возврат в лаунчер через 3 с',
    uk: 'Повернення в лаунчер через 3 с',
    en: 'Returning to launcher in 3 s'
  });
  const countdownStepPrefix = pickAuthText(lang, {
    ru: 'Возврат в лаунчер через ',
    uk: 'Повернення в лаунчер через ',
    en: 'Returning to launcher in '
  });
  const countdownUnit = pickAuthText(lang, {
    ru: ' с',
    uk: ' с',
    en: ' s'
  });
  const countdownDone = pickAuthText(lang, {
    ru: 'Готово — лаунчер открыт, вкладку можно закрыть (Ctrl+W)',
    uk: 'Готово — лаунчер відкрито, вкладку можна закрити (Ctrl+W)',
    en: 'Done — launcher opened, you can close this tab (Ctrl+W)'
  });

  return `<!DOCTYPE html>
<html lang="${htmlLang}">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https: data:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — Reit Launcher</title>
  ${logoUri ? `<link rel="icon" type="image/png" href="${logoUri}" />` : ''}
  <style>
    :root {
      --bg: #0f0f10;
      --surface: #141415;
      --card: #19191b;
      --border: rgba(255, 255, 255, 0.08);
      --border-strong: rgba(255, 255, 255, 0.14);
      --ink: #ededed;
      --muted: #a1a1a6;
      --dim: #71717a;
      --accent: ${accent};
      --ease: cubic-bezier(0.22, 1, 0.36, 1);
    }
    * { box-sizing: border-box; }
    html, body { height: 100%; }
    body {
      margin: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      background-color: var(--bg);
      color: var(--ink);
      font-family: "Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      -webkit-font-smoothing: antialiased;
    }
    .panel {
      width: 100%;
      max-width: 440px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 32px 28px;
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      animation: panelIn 240ms var(--ease) both;
    }
    @keyframes panelIn {
      from { opacity: 0; transform: translateY(8px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .lockup {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 12px;
      margin-bottom: 24px;
    }
    .tile {
      width: 52px;
      height: 52px;
      border-radius: 12px;
      background: var(--card);
      border: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .bridge-icon {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: ${ok ? 'rgba(138, 206, 0, 0.14)' : 'rgba(239, 68, 68, 0.14)'};
      border: 1px solid ${ok ? 'rgba(138, 206, 0, 0.35)' : 'rgba(239, 68, 68, 0.35)'};
      color: ${ok ? '#8ACE00' : '#EF4444'};
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .cloud-tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 6px;
      background: var(--card);
      border: 1px solid var(--border);
      font-size: 12px;
      font-weight: 500;
      color: var(--muted);
      margin-bottom: 14px;
    }
    .cloud-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--accent);
    }
    h1 {
      margin: 0;
      font-size: 22px;
      font-weight: 600;
      letter-spacing: -0.02em;
      line-height: 1.25;
    }
    .subtitle {
      margin: 8px 0 0;
      font-size: 13.5px;
      color: var(--muted);
      line-height: 1.5;
      max-width: 360px;
    }
    .user-row {
      margin-top: 20px;
      width: 100%;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--card);
      border: 1px solid var(--border);
      text-align: left;
    }
    .user-pic, .user-fallback {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      flex-shrink: 0;
    }
    .user-pic {
      object-fit: cover;
      border: 1px solid var(--border-strong);
    }
    .user-fallback {
      background: var(--surface);
      border: 1px solid var(--border);
      color: var(--ink);
      font-size: 14px;
      font-weight: 600;
      align-items: center;
      justify-content: center;
      display: flex;
    }
    .user-text {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .user-name {
      font-size: 13.5px;
      font-weight: 500;
      color: var(--ink);
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .user-sub {
      font-size: 12px;
      color: var(--dim);
      line-height: 1.3;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    }
    .err-box {
      margin-top: 16px;
      width: 100%;
      padding: 10px 12px;
      border-radius: 8px;
      background: rgba(239, 68, 68, 0.1);
      border: 1px solid rgba(239, 68, 68, 0.28);
      font-size: 12px;
      color: #fca5a5;
      font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
      word-break: break-word;
      text-align: left;
    }
    .actions {
      margin-top: 24px;
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 12px;
    }
    .cta {
      width: 100%;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      height: 40px;
      padding: 0 18px;
      border-radius: 8px;
      background: ${ok ? '#8ACE00' : '#232325'};
      color: ${ok ? '#0F0F10' : '#EDEDED'};
      border: 1px solid ${ok ? '#8ACE00' : 'var(--border-strong)'};
      font-size: 13.5px;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      transition: filter 140ms var(--ease), transform 90ms var(--ease);
    }
    .cta:hover { filter: brightness(1.06); }
    .cta:active { transform: scale(0.985); }
    .timer-row {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-size: 12.5px;
      color: var(--dim);
      font-variant-numeric: tabular-nums;
    }
  </style>
</head>
<body>
  <main class="panel">
    <div class="lockup">
      <div class="tile">${providerSvg}</div>
      <div class="bridge-icon">
        ${
          ok
            ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>'
            : '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>'
        }
      </div>
      <div class="tile">${reitLogoHtml}</div>
    </div>

    ${
      cloudTag
        ? `<div class="cloud-tag"><span class="cloud-dot"></span><span>${escapeHtml(cloudTag)}</span></div>`
        : ''
    }

    <h1>${escapeHtml(String(title).replace(/[!.]$/, ''))}</h1>
    <p class="subtitle">${escapeHtml(subtitle)}</p>

    ${
      ok && accountName
        ? `<div class="user-row">
            ${avatarHtml}
            <div class="user-text">
              <span class="user-name">${escapeHtml(accountName)}</span>
              ${accountSub ? `<span class="user-sub">${escapeHtml(accountSub)}</span>` : ''}
            </div>
          </div>`
        : ''
    }

    ${errorText ? `<div class="err-box">${escapeHtml(errorText)}</div>` : ''}

    <div class="actions">
      <a class="cta" id="openBtn" href="reitlauncher://focus">
        <span>${escapeHtml(openAppLabel)}</span>
      </a>

      <div class="timer-row">
        <span id="countdown">${escapeHtml(countdownInit)}</span>
      </div>
    </div>
  </main>

  <script>
    (function () {
      var left = 3;
      var label = document.getElementById('countdown');
      var doneText = ${JSON.stringify(countdownDone)};
      var stepPrefix = ${JSON.stringify(countdownStepPrefix)};
      var stepUnit = ${JSON.stringify(countdownUnit)};

      function tryCloseTab() {
        try { window.opener = null; window.open('', '_self'); window.close(); } catch (e) {}
        setTimeout(function () {
          if (label) label.textContent = doneText;
        }, 250);
      }

      var openBtn = document.getElementById('openBtn');
      if (openBtn) {
        openBtn.addEventListener('click', function () {
          setTimeout(tryCloseTab, 350);
        });
      }

      var timer = setInterval(function () {
        left -= 1;
        if (left <= 0) {
          clearInterval(timer);
          tryCloseTab();
        } else if (label) {
          label.textContent = stepPrefix + left + stepUnit;
        }
      }, 1000);
    })();
  </script>
</body>
</html>`;
}

function googleOAuthLogin({ clientId, clientSecret, lang = 'en', forceConsent = false, extraConfigPath, openExternal, onCompleteFocus }) {
  return new Promise((resolve) => {
    const cfg = readOAuthConfig(extraConfigPath);
    const cleanId = String(clientId || '').trim() || cfg.googleClientId;
    const cleanSecret = String(clientSecret || '').trim() || cfg.googleClientSecret;
    if (!cleanId) {
      resolve({
        ok: false,
        needsConfig: true,
        error: 'Google OAuth Client ID не настроен'
      });
      return;
    }

    const state = base64Url(crypto.randomBytes(16));
    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());

    let settled = false;
    let exchanging = false;
    let timer = null;
    let lastHtml = '';
    const finish = (server, payload, htmlBody) => {
      if (settled) return;
      settled = true;
      if (htmlBody) lastHtml = htmlBody;
      if (timer) clearTimeout(timer);
      const closeTimer = setTimeout(() => {
        try { server.close(); } catch {}
      }, 15000);
      if (closeTimer.unref) closeTimer.unref();
      if (payload?.ok && typeof onCompleteFocus === 'function') {
        setTimeout(() => {
          try { onCompleteFocus(); } catch {}
        }, 3100);
      }
      resolve(payload);
    };

    const server = http.createServer(async (req, res) => {
      let reqUrl;
      try {
        reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      } catch {
        res.writeHead(400, { Connection: 'close' });
        res.end();
        return;
      }
      if (reqUrl.pathname !== '/callback') {
        res.writeHead(404, { Connection: 'close' });
        res.end();
        return;
      }

      if (settled && lastHtml) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(lastHtml);
        return;
      }
      if (exchanging) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end('<html><body style="background:#0B0B0D;color:#EDEDEF;font-family:sans-serif;padding:40px;text-align:center;">Completing sign-in…</body></html>');
        return;
      }

      const errParam = reqUrl.searchParams.get('error');
      const code = reqUrl.searchParams.get('code');
      const retState = reqUrl.searchParams.get('state');

      if (errParam || !code || retState !== state) {
        const errHtml = renderOAuthResultPage({
          provider: 'google',
          ok: false,
          lang,
          title: pickAuthText(lang, {
            ru: 'Вход через Google отменён',
            uk: 'Вхід через Google скасовано',
            en: 'Google Sign-In Cancelled'
          }),
          subtitle: pickAuthText(lang, {
            ru: 'Можно закрыть вкладку или вернуться в лаунчер и попробовать снова.',
            uk: 'Можна закрити вкладку або повернутися в лаунчер і спробувати знову.',
            en: 'You can close this tab or return to Reit Launcher and try again.'
          }),
          errorText: errParam || pickAuthText(lang, {
            ru: 'Отмена пользователем',
            uk: 'Скасовано користувачем',
            en: 'Cancelled by user'
          })
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(errHtml);
        finish(server, { ok: false, error: errParam || 'Cancelled or invalid state' }, errHtml);
        return;
      }

      exchanging = true;
      try {
        const port = server.address().port;
        const redirectUri = `http://127.0.0.1:${port}/callback`;
        let tokenRes = null;
        if (!cleanSecret && workerCallerFn) {
          const wRes = await workerCallerFn({
            endpoint: '/oauth/google/exchange',
            method: 'POST',
            body: { code, codeVerifier, redirectUri }
          });
          if (wRes?.status === 426 || wRes?.data?.blocked) {
            throw new Error('This version of Reit Launcher is outdated. Please update to Reit Launcher Beta.');
          }
          if (!wRes?.ok || !wRes.data?.access_token) {
            throw new Error(wRes?.data?.error || 'Google OAuth exchange failed');
          }
          tokenRes = wRes.data;
        } else {
          const tokenPayload = {
            client_id: cleanId,
            code,
            code_verifier: codeVerifier,
            grant_type: 'authorization_code',
            redirect_uri: redirectUri
          };
          if (cleanSecret) {
            tokenPayload.client_secret = cleanSecret;
          }
          tokenRes = await postFormUrlEncoded('https://oauth2.googleapis.com/token', tokenPayload);
        }
        const grantedScope = String(tokenRes.scope || '');
        const driveGranted =
          grantedScope.includes('https://www.googleapis.com/auth/drive.appdata') ||
          grantedScope.includes('drive.appdata');
        const user = await httpGetJson('https://www.googleapis.com/oauth2/v3/userinfo', {
          Authorization: `Bearer ${tokenRes.access_token}`
        });

        const fallbackPlayer = pickAuthText(lang, { ru: 'игрок', uk: 'гравець', en: 'player' });
        const firstName = (user.given_name || user.name || fallbackPlayer).split(' ')[0];
        const okHtml = renderOAuthResultPage({
          provider: 'google',
          ok: true,
          lang,
          title: pickAuthText(lang, {
            ru: `Добро пожаловать, ${firstName}!`,
            uk: `Вітаємо, ${firstName}!`,
            en: `Welcome, ${firstName}!`
          }),
          subtitle: driveGranted
            ? pickAuthText(lang, {
                ru: 'Ваш Google аккаунт связан с Ree ID. Настройки лаунчера, фото профиля и баннер синхронизируются с Google Диском.',
                uk: 'Ваш акаунт Google повʼязано з Ree ID. Налаштування лаунчера, фото профілю та банер синхронізуються з Google Диском.',
                en: 'Your Google account is linked to Ree ID. Launcher settings, avatar, and banner sync with Google Drive.'
              })
            : pickAuthText(lang, {
                ru: 'Вход выполнен, но доступ к Google Диску не выдан! Вернитесь в лаунчер и разрешите доступ для облачного сохранения.',
                uk: 'Вхід виконано, але доступ до Google Диска не надано! Поверніться в лаунчер і дозвольте доступ для збереження в хмарі.',
                en: 'Signed in, but Google Drive permission was not granted! Re-authorize in launcher for cloud sync.'
              }),
          accountName: user.name || user.email || 'Ree Player',
          accountSub: user.email || '',
          avatarUrl: user.picture || '',
          cloudTag: driveGranted
            ? pickAuthText(lang, {
                ru: 'Google Drive · Облако активно',
                uk: 'Google Drive · Хмара активна',
                en: 'Google Drive · Cloud Active'
              })
            : pickAuthText(lang, {
                ru: 'Google Drive · Доступ не выдан',
                uk: 'Google Drive · Доступ не надано',
                en: 'Google Drive · Permission Missing'
              })
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(okHtml);

        finish(
          server,
          {
            ok: true,
            driveGranted,
            username: (user.email || user.name || 'ree-user').split('@')[0],
            displayName: user.name || 'Ree Player',
            avatarUrl: user.picture || '',
            email: user.email || '',
            bio: 'Ree ID · Google Account',
            accessToken: tokenRes.access_token || '',
            refreshToken: tokenRes.refresh_token || ''
          },
          okHtml
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const failHtml = renderOAuthResultPage({
          provider: 'google',
          ok: false,
          lang,
          title: pickAuthText(lang, {
            ru: 'Ошибка входа через Google',
            uk: 'Помилка входу через Google',
            en: 'Google Sign-In Error'
          }),
          subtitle: pickAuthText(lang, {
            ru: 'Не удалось обменять код авторизации. Попробуйте войти повторно.',
            uk: 'Не вдалося обміняти код авторизації. Спробуйте увійти повторно.',
            en: 'Could not exchange the authorization code. Please try again.'
          }),
          errorText: msg
        });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', Connection: 'close' });
        res.end(failHtml);
        finish(server, { ok: false, error: msg }, failHtml);
      }
    });

    server.on('error', (err) => {
      finish(server, { ok: false, error: err instanceof Error ? err.message : String(err) });
    });

    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      const redirectUri = `http://127.0.0.1:${port}/callback`;
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', cleanId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', 'openid profile email https://www.googleapis.com/auth/drive.appdata');
      authUrl.searchParams.set('access_type', 'offline');
      authUrl.searchParams.set('include_granted_scopes', 'true');
      authUrl.searchParams.set('code_challenge', codeChallenge);
      authUrl.searchParams.set('code_challenge_method', 'S256');
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('prompt', 'consent select_account');

      Promise.resolve(openExternal(authUrl.toString())).catch((err) => {
        finish(server, { ok: false, error: err instanceof Error ? err.message : 'Failed to open browser' });
      });
    });

    timer = setTimeout(() => {
      finish(server, { ok: false, error: 'Время ожидания входа Google истекло (10 мин)' });
    }, 600000);
  });
}

async function refreshGoogleAccessTokenDetailed({ refreshToken, extraConfigPath }) {
  if (!refreshToken) return { accessToken: null, revoked: true, error: 'Missing refresh token' };
  const cfg = readOAuthConfig(extraConfigPath);
  if (!cfg.googleClientSecret && workerCallerFn) {
    try {
      const wRes = await workerCallerFn({
        endpoint: '/oauth/google/refresh',
        method: 'POST',
        body: { refreshToken }
      });
      if (wRes?.status === 426 || wRes?.data?.blocked) {
        return { accessToken: null, revoked: false, blocked: true, error: 'Update required (HTTP 426)' };
      }
      if (wRes?.ok && wRes.data?.access_token) {
        return { accessToken: wRes.data.access_token, revoked: false };
      }
      const revoked = Boolean(wRes?.data?.revoked || wRes?.status === 400 || wRes?.status === 401 || wRes?.status === 403);
      return { accessToken: null, revoked, error: wRes?.data?.error || `HTTP ${wRes?.status || 0}` };
    } catch (e) {
      return { accessToken: null, revoked: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  if (!cfg.googleClientId) return { accessToken: null, revoked: false, error: 'Google Client ID missing' };
  try {
    const params = {
      client_id: cfg.googleClientId,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    };
    if (cfg.googleClientSecret) params.client_secret = cfg.googleClientSecret;
    const tokenRes = await postFormUrlEncoded('https://oauth2.googleapis.com/token', params);
    return { accessToken: tokenRes.access_token || null, revoked: !tokenRes.access_token };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const revoked = /invalid_grant|revoked|unauthorized|400|401|403/i.test(msg);
    return { accessToken: null, revoked, error: msg };
  }
}

async function refreshGoogleAccessToken(args) {
  const res = await refreshGoogleAccessTokenDetailed(args);
  return res.accessToken;
}

function isDriveAuthRevokedResponse(res) {
  if (!res) return false;
  if (res.statusCode === 401 || res.statusCode === 403) return true;
  const txt = String(res.text || '');
  return /invalid_grant|insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|UNAUTHENTICATED|authError/i.test(txt);
}

async function googleDriveLoadProfile({ accessToken, refreshToken, extraConfigPath }) {
  let token = accessToken;
  const queryList = async (tok) =>
    httpsRawRequest(
      "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name%3D'reit-reeid-profile.json'&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc",
      { headers: { Authorization: `Bearer ${tok}` } }
    );

  let listRes = token ? await queryList(token) : { statusCode: 401, text: '' };
  let refreshRevoked = false;
  if ((listRes.statusCode === 401 || listRes.statusCode === 403) && refreshToken) {
    const refRes = await refreshGoogleAccessTokenDetailed({ refreshToken, extraConfigPath });
    if (refRes.blocked) {
      return { ok: false, blocked: true, error: refRes.error || 'Update required (HTTP 426)' };
    }
    if (refRes.accessToken) {
      token = refRes.accessToken;
      listRes = await queryList(token);
    } else if (refRes.revoked) {
      refreshRevoked = true;
    }
  }
  if (refreshRevoked || isDriveAuthRevokedResponse(listRes)) {
    return {
      ok: false,
      authExpired: true,
      revoked: true,
      error: 'Доступ к Google Диску отозван или сессия истекла — данные не сохраняются в облако!'
    };
  }
  if (listRes.statusCode >= 400) {
    return { ok: false, error: `Google Drive HTTP ${listRes.statusCode}` };
  }
  const parsedList = JSON.parse(listRes.text || '{}');
  const file = Array.isArray(parsedList.files) ? parsedList.files[0] : null;
  if (!file?.id) {
    return { ok: true, missingBackup: true, remoteId: '', profile: null, accessToken: token };
  }
  const contentRes = await httpsRawRequest(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (isDriveAuthRevokedResponse(contentRes)) {
    return {
      ok: false,
      authExpired: true,
      revoked: true,
      error: 'Доступ к Google Диску отозван или сессия истекла — данные не сохраняются в облако!'
    };
  }
  if (contentRes.statusCode >= 400) {
    return { ok: false, error: `Google Drive read HTTP ${contentRes.statusCode}` };
  }
  let profile = null;
  try {
    profile = JSON.parse(contentRes.text || 'null');
  } catch {
    profile = null;
  }
  return { ok: true, remoteId: file.id, profile, accessToken: token };
}

async function googleDriveSaveProfile({ accessToken, refreshToken, remoteId, profile, extraConfigPath }) {
  let token = accessToken;
  const cleanJson = JSON.stringify(sanitizeCloudProfile(profile) || {});
  const createMultipart = (tok) => {
    const boundary = `ReitDriveBoundary${crypto.randomBytes(8).toString('hex')}`;
    const meta = JSON.stringify({ name: 'reit-reeid-profile.json', parents: ['appDataFolder'] });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${cleanJson}\r\n--${boundary}--`;
    return httpsRawRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    });
  };

  const patchExisting = (tok, id) =>
    httpsRawRequest(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json; charset=UTF-8'
      },
      body: cleanJson
    });

  let res = remoteId ? await patchExisting(token, remoteId) : await createMultipart(token);
  let refreshRevoked = false;
  if ((res.statusCode === 401 || res.statusCode === 403) && refreshToken) {
    const refRes = await refreshGoogleAccessTokenDetailed({ refreshToken, extraConfigPath });
    if (refRes.blocked) {
      return { ok: false, blocked: true, error: refRes.error || 'Update required (HTTP 426)' };
    }
    if (refRes.accessToken) {
      token = refRes.accessToken;
      res = remoteId ? await patchExisting(token, remoteId) : await createMultipart(token);
    } else if (refRes.revoked) {
      refreshRevoked = true;
    }
  }
  if (res.statusCode === 404 && remoteId && !refreshRevoked) {
    res = await createMultipart(token);
  }
  if (refreshRevoked || isDriveAuthRevokedResponse(res)) {
    return {
      ok: false,
      authExpired: true,
      revoked: true,
      error: 'Доступ к Google Диску отозван или сессия истекла — данные не сохраняются в облако!'
    };
  }
  if (res.statusCode >= 400) {
    return { ok: false, error: `Google Drive save HTTP ${res.statusCode}` };
  }
  const saved = JSON.parse(res.text || '{}');
  return { ok: true, remoteId: saved.id || remoteId || '', accessToken: token };
}

async function googleDriveDeleteProfile({ accessToken, refreshToken, remoteId, extraConfigPath }) {
  let token = accessToken;
  const queryList = async (tok) =>
    httpsRawRequest(
      "https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=name%3D'reit-reeid-profile.json'&fields=files(id,name)",
      { headers: { Authorization: `Bearer ${tok}` } }
    );

  let ids = remoteId ? [remoteId] : [];
  let listRes = token ? await queryList(token) : { statusCode: 401, text: '' };
  let refreshRevoked = false;
  if ((listRes.statusCode === 401 || listRes.statusCode === 403) && refreshToken) {
    const refRes = await refreshGoogleAccessTokenDetailed({ refreshToken, extraConfigPath });
    if (refRes.blocked) {
      return { ok: false, blocked: true, error: refRes.error || 'Update required (HTTP 426)' };
    }
    if (refRes.accessToken) {
      token = refRes.accessToken;
      listRes = await queryList(token);
    } else if (refRes.revoked) {
      refreshRevoked = true;
    }
  }
  if (refreshRevoked || isDriveAuthRevokedResponse(listRes)) {
    return { ok: false, authExpired: true, revoked: true, error: 'Google token expired or revoked' };
  }
  if (listRes.statusCode < 400) {
    try {
      const parsedList = JSON.parse(listRes.text || '{}');
      for (const f of parsedList.files || []) {
        if (f?.id && !ids.includes(f.id)) ids.push(f.id);
      }
    } catch {}
  }
  let deleted = 0;
  for (const id of ids) {
    const res = await httpsRawRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.statusCode === 401) return { ok: false, authExpired: true, deleted };
    if (res.statusCode >= 400 && res.statusCode !== 404) {
      return { ok: false, error: `Google Drive HTTP ${res.statusCode}`, deleted };
    }
    deleted += 1;
  }
  return { ok: true, deleted };
}

async function installPackFile({ instanceDir, subDir, url, fileName, source, projectId, title, iconUrl, modVersion, mcVersion, loader }) {
  security.assertTrustedModCdnUrl(url);
  const allowedDirs = new Set(['mods', 'resourcepacks', 'shaderpacks']);
  const cleanSub = allowedDirs.has(subDir) ? subDir : 'mods';
  const safeName = security.sanitizeSingleSegment(path.basename(String(fileName || '')), 'addon.jar');
  if (security.isBlockedExecutableName(safeName) || security.isSystemSkinModName(safeName) || security.isSystemSkinPackName(safeName)) {
    throw new Error('Blocked protected or executable filename');
  }
  const dest = security.safeResolveInside(path.join(instanceDir, cleanSub), safeName);
  await downloadFile(url, dest);
  recordInstalledAssetSource(instanceDir, cleanSub, safeName, {
    url,
    source,
    projectId,
    title,
    iconUrl,
    modVersion,
    mcVersion,
    loader
  });
  return { ok: true, path: dest };
}

const cfCache = new Map();
const CF_CURATED_IDS = {
  mod: [
    306612, 394468, 238222, 32274, 348521, 351264, 309927, 459701, 419699, 60089,
    245755, 227083, 303657, 250398, 240630, 526606, 399558, 398521, 563928, 308702,
    429235, 310111, 228756, 268560, 272515, 238086, 248787, 328085, 686911, 447673,
    455508, 237167, 243121, 350595, 253449, 235279, 245211, 223794, 246996, 231951,
    361579, 256717, 229002, 239197, 240633, 319057, 263420, 421850, 233105, 535489,
    401955, 421649, 274259, 324717, 416089, 247007, 405076, 400012, 570073, 499980
  ],
  modpack: [
    285109, 715572, 925200, 462042, 238298, 565956, 916969, 444965, 395312, 353051,
    314904, 495017, 264236, 405593, 688768, 245420, 262903, 564268, 297038, 862598,
    300409, 439970, 381671, 618604
  ],
  resourcepack: [
    236821, 327786, 478165, 337673, 416640, 368718, 286407, 410085, 250550, 271802,
    424943, 324717, 502579, 344061, 291112, 264601, 456500, 225811
  ],
  shader: [
    322506, 627557, 385587, 544096, 678384, 572882, 416546, 513328, 608710, 817134
  ]
};

function buildForgeCdnUrl(fileId, fileName) {
  if (!fileId || !fileName) return '';
  const hi = Math.floor(Number(fileId) / 1000);
  const lo = Number(fileId) % 1000;
  return `https://mediafilez.forgecdn.net/files/${hi}/${lo}/${encodeURIComponent(String(fileName))}`;
}

async function fetchCfWidgetProject(slugOrId) {
  const key = String(slugOrId).trim();
  const cached = cfCache.get(key);
  if (cached && Date.now() - cached.at < 300000) return cached.data;
  const data = await httpGetJson(`https://api.cfwidget.com/${key}`);
  if (data && data.id) {
    if (cfCache.size >= 120) {
      const oldest = cfCache.keys().next().value;
      if (oldest !== undefined) cfCache.delete(oldest);
    }
    cfCache.set(key, { at: Date.now(), data });
  }
  return data;
}

function fileMatchesCfFilter(fileObj, cleanMc, cleanLoader, projectType) {
  const vers = Array.isArray(fileObj?.versions) ? fileObj.versions.map((v) => String(v)) : [];
  const lowerVers = vers.map((v) => v.toLowerCase());
  const singleVer = String(fileObj?.version || '').trim();
  if (cleanMc) {
    const hasMc = vers.includes(cleanMc) || singleVer === cleanMc;
    if (!hasMc) return false;
  }
  if (projectType === 'mod' && cleanLoader) {
    const l = cleanLoader.toLowerCase();
    if (l === 'fabric' || l === 'forge' || l === 'neoforge' || l === 'quilt') {
      if (!lowerVers.includes(l)) return false;
    }
  }
  return true;
}

function mapCfWidgetToHit(item, projectType, mcVersion, loader = '') {
  const files = Array.isArray(item?.files) ? item.files : [];
  const cleanMc = String(mcVersion || '').trim();
  const cleanLoader = String(loader || '').trim().toLowerCase();

  let matched = null;
  if (cleanMc || (projectType === 'mod' && cleanLoader)) {
    matched = files.find((f) => fileMatchesCfFilter(f, cleanMc, cleanLoader, projectType)) || null;
    if (!matched) return null;
  } else {
    matched = item?.download || files[0] || null;
  }

  const rawUrls = item?.urls?.curseforge || '';
  const slugFromUrl = rawUrls ? rawUrls.split('/').filter(Boolean).pop() : '';
  const slug = slugFromUrl || String(item?.id || '');
  const fName = matched?.name || `${slug}.jar`;
  const dlUrl = matched?.id ? buildForgeCdnUrl(matched.id, fName) : '';
  const members = Array.isArray(item?.members) ? item.members : [];
  const allVersions = new Set();
  for (const f of files.slice(0, 12)) {
    if (f?.version) allVersions.add(String(f.version));
    if (Array.isArray(f?.versions)) {
      for (const v of f.versions) {
        if (/^\d+\.\d+/.test(String(v))) allVersions.add(String(v));
      }
    }
  }
  return {
    project_id: `cf-${item.id}`,
    slug,
    title: item.title || `CurseForge #${item.id}`,
    description: item.summary || '',
    author: members[0]?.username || 'CurseForge',
    downloads: Number(item?.downloads?.total || 0),
    icon_url: item.thumbnail || '',
    categories: [],
    project_type: projectType,
    versions: [...allVersions],
    source: 'curseforge',
    directDownloadUrl: dlUrl,
    directFileName: fName
  };
}

async function resolveCurseForgeFile({ modId, mcVersion = '', loader = '', projectType = 'mod', extraConfigPath = null } = {}) {
  const numId = String(modId || '').replace(/^cf-/i, '').trim();
  if (!/^\d+$/.test(numId)) return null;
  const cleanType = ['mod', 'modpack', 'resourcepack', 'shader'].includes(projectType) ? projectType : 'mod';
  const cleanLoader = String(loader || '').trim().toLowerCase();
  const cfLoaderMap = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
  const cfg = readOAuthConfig(extraConfigPath);

  const tryFetchFiles = async (baseUrl, headers = {}) => {
    const qs = new URLSearchParams({ pageSize: '5' });
    if (mcVersion && cleanType !== 'modpack') qs.set('gameVersion', String(mcVersion));
    if (cleanType === 'mod' && cfLoaderMap[cleanLoader]) {
      qs.set('modLoaderType', String(cfLoaderMap[cleanLoader]));
    }
    const resp = await httpGetJson(`${baseUrl}/v1/mods/${numId}/files?${qs.toString()}`, headers);
    return Array.isArray(resp?.data) ? resp.data : [];
  };

  let files = [];
  if (cfg.curseforgeApiKey) {
    try {
      const qs = new URLSearchParams({ pageSize: '5' });
      if (mcVersion && cleanType !== 'modpack') qs.set('gameVersion', String(mcVersion));
      if (cleanType === 'mod' && cfLoaderMap[cleanLoader]) {
        qs.set('modLoaderType', String(cfLoaderMap[cleanLoader]));
      }
      const official = await httpGetJson(`https://api.curseforge.com/v1/mods/${numId}/files?${qs.toString()}`, {
        'x-api-key': cfg.curseforgeApiKey
      });
      files = Array.isArray(official?.data) ? official.data : [];
    } catch {}
  }
  if (files.length === 0) {
    try {
      files = await tryFetchFiles('https://api.curse.tools');
    } catch {}
  }
  if (files.length === 0) {
    // Fallback without loader param (some 1.16.5/older mods lack modLoaderType tag on CF)
    try {
      const qs = new URLSearchParams({ pageSize: '10' });
      if (mcVersion && cleanType !== 'modpack') qs.set('gameVersion', String(mcVersion));
      const resp = await httpGetJson(`https://api.curse.tools/v1/mods/${numId}/files?${qs.toString()}`);
      const all = Array.isArray(resp?.data) ? resp.data : [];
      if (cleanType === 'mod' && cleanLoader && cfLoaderMap[cleanLoader]) {
        const knownLoaders = ['forge', 'fabric', 'quilt', 'neoforge'];
        const tagged = all.filter((f) => {
          const gvs = Array.isArray(f?.gameVersions) ? f.gameVersions.map((v) => String(v).toLowerCase()) : [];
          return gvs.includes(cleanLoader);
        });
        files =
          tagged.length > 0
            ? tagged
            : all.filter((f) => {
                const gvs = Array.isArray(f?.gameVersions) ? f.gameVersions.map((v) => String(v).toLowerCase()) : [];
                return !gvs.some((v) => knownLoaders.includes(v));
              });
      } else {
        files = all;
      }
    } catch {}
  }
  if (files.length === 0) {
    // Final fallback: CFWidget
    try {
      const cfw = await fetchCfWidgetProject(numId);
      const hit = mapCfWidgetToHit(cfw, cleanType, mcVersion, cleanLoader);
      if (hit?.directDownloadUrl) {
        return {
          url: hit.directDownloadUrl,
          fileName: hit.directFileName || `${hit.slug || numId}.jar`,
          versionNumber: '',
          requiredDeps: [],
          title: hit.title,
          iconUrl: hit.icon_url
        };
      }
    } catch {}
    return null;
  }

  // Prefer releaseType === 1 (release) over beta/alpha
  const picked = files.find((f) => f?.releaseType === 1) || files[0];
  if (!picked?.fileName) return null;
  const dlUrl = picked.downloadUrl || buildForgeCdnUrl(picked.id, picked.fileName);
  if (!dlUrl) return null;
  const requiredDeps = Array.isArray(picked.dependencies)
    ? picked.dependencies
        .filter((d) => Number(d?.relationType) === 3 && d?.modId)
        .map((d) => String(d.modId))
    : [];
  const verMatch = String(picked.displayName || picked.fileName).match(/(\d+\.\d+(?:\.\d+)*(?:[-+._a-z0-9]*)?)/i);
  return {
    url: dlUrl,
    fileName: String(picked.fileName),
    fileId: picked.id,
    versionNumber: verMatch ? verMatch[1] : '',
    requiredDeps
  };
}

function mapCurseToolsModToHit(item, cleanType, mcVersion, cleanLoader) {
  const gvs = Array.isArray(item?.latestFilesIndexes) ? item.latestFilesIndexes : [];
  const knownLoaders = ['forge', 'fabric', 'quilt', 'neoforge'];
  const candidates = (item?.latestFiles || []).filter((f) => {
    const fgvs = Array.isArray(f?.gameVersions) ? f.gameVersions : [];
    if (mcVersion && cleanType !== 'modpack' && !fgvs.includes(mcVersion)) return false;
    return true;
  });
  const matchingFile =
    cleanType === 'mod' && cleanLoader
      ? candidates.find((f) => {
          const lower = (Array.isArray(f?.gameVersions) ? f.gameVersions : []).map((v) => String(v).toLowerCase());
          return lower.includes(cleanLoader);
        }) ||
        candidates.find((f) => {
          const lower = (Array.isArray(f?.gameVersions) ? f.gameVersions : []).map((v) => String(v).toLowerCase());
          return !lower.some((v) => knownLoaders.includes(v));
        })
      : candidates[0];
  const picked = matchingFile || null;
  const idxVersions = [...new Set(gvs.map((x) => String(x?.gameVersion || '')).filter((v) => /^\d+\.\d+/.test(v)))];
  return {
    project_id: `cf-${item.id}`,
    slug: item.slug || String(item.id),
    title: item.name || `CurseForge #${item.id}`,
    description: item.summary || '',
    author: item.authors?.[0]?.name || 'CurseForge',
    downloads: Number(item.downloadCount || 0),
    icon_url: item.logo?.url || '',
    categories: [],
    project_type: cleanType,
    versions: picked?.gameVersions || idxVersions,
    source: 'curseforge',
    directDownloadUrl: picked ? (picked.downloadUrl || buildForgeCdnUrl(picked.id, picked.fileName)) : '',
    directFileName: picked?.fileName || ''
  };
}

async function searchCurseForgeProjects({ query = '', projectType = 'mod', mcVersion = '', loader = '', offset = 0, extraConfigPath = null } = {}) {
  const q = String(query || '').trim();
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const cleanType = ['mod', 'modpack', 'resourcepack', 'shader'].includes(projectType) ? projectType : 'mod';
  const cleanLoader = String(loader || '').trim().toLowerCase();

  // Vanilla, Horizon (Rust), and Bedrock do not run Java CurseForge .jar mods
  if (cleanType === 'mod' && (cleanLoader === 'vanilla' || cleanLoader === 'horizon' || cleanLoader === 'bedrock')) {
    return [];
  }

  const cfLoaderMap = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
  const classIdMap = { mod: 6, modpack: 4471, resourcepack: 12, shader: 6552 };
  const buildSearchQs = () => {
    const qs = new URLSearchParams({
      gameId: '432',
      classId: String(classIdMap[cleanType] || 6),
      index: String(safeOffset),
      pageSize: '20',
      sortField: q ? '1' : '2',
      sortOrder: 'desc'
    });
    if (q) qs.set('searchFilter', q);
    if (mcVersion && cleanType !== 'modpack') qs.set('gameVersion', mcVersion);
    if (cleanType === 'mod' && cfLoaderMap[cleanLoader]) {
      qs.set('modLoaderType', String(cfLoaderMap[cleanLoader]));
    }
    return qs;
  };

  // 1. Official CurseForge Core API if configured
  const cfg = readOAuthConfig(extraConfigPath);
  if (cfg.curseforgeApiKey) {
    try {
      const official = await httpGetJson(`https://api.curseforge.com/v1/mods/search?${buildSearchQs().toString()}`, {
        'x-api-key': cfg.curseforgeApiKey
      });
      if (Array.isArray(official?.data) && official.data.length > 0) {
        return official.data.map((item) => mapCurseToolsModToHit(item, cleanType, mcVersion, cleanLoader));
      }
    } catch {
      // fall through to keyless CurseForge proxy
    }
  }

  // 2. Keyless live CurseForge search proxy (10,000+ real CurseForge projects, full pagination!)
  try {
    const proxied = await httpGetJson(`https://api.curse.tools/v1/mods/search?${buildSearchQs().toString()}`);
    if (Array.isArray(proxied?.data)) {
      return proxied.data.map((item) => mapCurseToolsModToHit(item, cleanType, mcVersion, cleanLoader));
    }
  } catch {
    // fall through to curated CFWidget list only if proxy is unavailable
  }

  const resolved = [];
  const sectionMap = {
    mod: 'mc-mods',
    modpack: 'modpacks',
    resourcepack: 'texture-packs',
    shader: 'shaders'
  };

  if (q) {
    const idMatch = q.match(/^\d{4,10}$/)?.[0] || q.match(/curseforge\.com\/minecraft\/[^/]+\/([^/?#]+)/i)?.[1];
    const directCandidates = [];
    if (idMatch) {
      if (/^\d+$/.test(idMatch)) directCandidates.push(idMatch);
      else directCandidates.push(`minecraft/${sectionMap[cleanType]}/${idMatch}`);
    } else if (/^[a-z0-9\s-]+$/i.test(q) && q.length >= 3) {
      directCandidates.push(`minecraft/${sectionMap[cleanType]}/${q.toLowerCase().replace(/\s+/g, '-')}`);
    }
    for (const cand of directCandidates) {
      try {
        const direct = await fetchCfWidgetProject(cand);
        if (direct?.id) {
          const mapped = mapCfWidgetToHit(direct, cleanType, mcVersion, cleanLoader);
          if (mapped) resolved.push(mapped);
        }
      } catch {}
    }
  }

  const ids = CF_CURATED_IDS[cleanType] || CF_CURATED_IDS.mod;
  const settled = await Promise.allSettled(ids.map((id) => fetchCfWidgetProject(id)));
  const seen = new Set(resolved.map((r) => r.project_id));
  const ql = q.toLowerCase();
  for (const res of settled) {
    if (res.status !== 'fulfilled' || !res.value?.id) continue;
    const pid = `cf-${res.value.id}`;
    if (seen.has(pid)) continue;
    const hit = mapCfWidgetToHit(res.value, cleanType, mcVersion, cleanLoader);
    if (!hit) continue;
    if (ql) {
      const hay = `${hit.title} ${hit.description} ${hit.slug} ${hit.author}`.toLowerCase();
      if (!hay.includes(ql)) continue;
    }
    seen.add(pid);
    resolved.push(hit);
  }

  return resolved.sort((a, b) => b.downloads - a.downloads).slice(safeOffset, safeOffset + 18);
}

const KNOWN_MOD_DEP_ALIASES = {
  fabric: 'P7dR8mSH',
  'fabric-api': 'P7dR8mSH',
  'fabric-language-kotlin': 'Ha28R6CL',
  'cloth-config': '9s6osm5g',
  'cloth-config2': '9s6osm5g',
  architectury: 'lhGA9TYQ',
  geckolib: '8BmcQJ2H',
  geckolib3: '8BmcQJ2H',
  modmenu: 'mOgUt4GM',
  midnightlib: 'codAaoxh',
  yet_another_config_lib_v3: '1eAoo2KR',
  'yet-another-config-lib': '1eAoo2KR',
  yacl: '1eAoo2KR',
  trinkets: '5aaWibi9',
  owo: 'ccKDOlHs',
  'owo-lib': 'ccKDOlHs',
  forgeconfigapiport: 'ohNO6lps',
  creativecore: 'OsZiaDHq',
  curios: 'vvuO3ImH',
  balm: 'MBAkmtvl',
  bookshelf: 'uy4Cnpcm',
  kotlinforforge: 'ordsPcFz',
  kffmod: 'ordsPcFz',
  kfflang: 'ordsPcFz',
  mcpitanlibarch: 'uNRoUnGT',
  mcpitanlib: 'uNRoUnGT',
  fabric: 'P7dR8mSH',
  fabric_api: 'P7dR8mSH',
  cloth_config: '9s6osm5g',
  cloth_config2: '9s6osm5g',
  kiwi: 'ufdDoWPd',
  libx: 'g85a31uR',
  framework: 'rUgZvGzi',
  iceberg: '5faXoLqX',
  prism: '1OE8wbN0',
  cupboard: 'Ym9f3J8U',
  cristellib: 'cl223EMc',
  octolib: 'RH2KUdsr',
  valhelsia_core: '5p605d5C',
  coroutil: 'rLLJ1OZM',
  fusion: 'p19vrgc2',
  athena: '8shC1gFX',
  citadel: 'jJfV67b1',
  patchouli: 'nU0bVIaL',
  qsl: 'qvIfYCYJ',
  quilted_fabric_api: 'qvIfYCYJ',
  tconstruct: 'rxIIYO6c',
  'tinkers-construct': 'rxIIYO6c',
  farmersdelight: 'R2OftAxM',
  'farmers-delight': 'R2OftAxM',
  mantle: 'Cg6Uc79H',
  abnormals_core: 'VsM5EDoI',
  blueprint: 'VsM5EDoI',
  moonlight: 'twkfQtEc',
  selene: 'twkfQtEc',
  puzzleslib: 'QAGBst4M',
  sophisticatedcore: 'nmoqTijg',
  sophisticatedbackpacks: 'TyCTlI4b',
  jade: 'nvQzSEkH',
  jei: 'u6dRKJwZ',
  create: 'LNytGWDc',
  flywheel: '5lpsZoRi',
  resourcefullib: 'G1hIVOrD',
  resourcefulconfig: 'M1953qlQ',
  placebo: 'tCkE8p2N',
  collective: 'e0M1UDsY',
  supermartijn642corelib: 'rOUBggPv',
  supermartijn642configlib: 'LN9BxssP',
  terrablender: 'kkmrDlKT',
  zeta: 'MVARlG2f',
  autoreglib: 'NvZ9ZhwE',
  caelus: '40FYwb4z',
  playeranimator: 'gedNE4y2',
  lionfishapi: 'FoVacERa'
};

const KNOWN_MOD_DEP_CF_ALIASES = {
  farmersdelight: '398521',
  'farmers-delight': '398521',
  tconstruct: '74072',
  'tinkers-construct': '74072',
  mantle: '74924',
  abnormals_core: '382216',
  blueprint: '382216',
  autoreglib: '250363',
  quark: '243121',
  botania: '225643',
  cofh_core: '69162',
  thermal: '222880',
  iceandfire: '264231',
  alexsmobs: '426558',
  twilightforest: '227639',
  appliedenergistics2: '223794',
  immersiveengineering: '231951',
  cucumber: '272335',
  titanium: '287342',
  flywheel: '486392',
  create: '328085',
  curios: '309927',
  geckolib: '388172',
  geckolib3: '388172',
  kotlinforforge: '351264',
  kffmod: '351264',
  kfflang: '351264',
  mcpitanlibarch: '682213',
  mcpitanlib: '682213',
  architectury: '419699',
  cloth_config: '348521',
  cloth_config2: '348521',
  patchouli: '306770',
  balm: '531761',
  bookshelf: '228525',
  citadel: '331936',
  moonlight: '499980',
  selene: '499980',
  placebo: '283644',
  collective: '342584',
  puzzleslib: '495476',
  supermartijn642corelib: '454372',
  supermartijn642configlib: '438332',
  terrablender: '563928',
  caelus: '308989',
  playeranimator: '658587',
  creativecore: '257814',
  kiwi: '303657',
  framework: '549225',
  iceberg: '520110',
  valhelsia_core: '416935',
  coroutil: '237749',
  cupboard: '326652',
  jei: '238222',
  resourcefulconfig: '714059',
  resourcefullib: '570073',
  sophisticatedcore: '618298'
};

const IGNORED_DEP_IDS = new Set([
  'minecraft',
  'java',
  'fabricloader',
  'fabric-loader',
  'quilt_loader',
  'quilt-loader',
  'quilted_fabric_loader',
  'forge',
  'fml',
  'neoforge',
  'mixinextras',
  'mixin',
  'optifine',
  'embeddium',
  'oculus',
  'rubidium'
]);

function normalizeModIdKey(str) {
  return String(str || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function readJarIdsAndDeps(fullPath) {
  const selfIds = new Set();
  const requiredDeps = new Set();
  const embeddedIds = new Set();
  try {
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > 60 * 1024 * 1024) {
      return { selfIds, requiredDeps, embeddedIds };
    }
    const AdmZip = getAdmZip();
    const zip = new AdmZip(fullPath);
    const readEntryText = (name) => {
      const e = zip.getEntry(name);
      if (!e || e.isDirectory) return '';
      const rawSize = Number(e.header?.size || 0);
      if (rawSize > 2 * 1024 * 1024) return '';
      const buf = e.getData();
      if (!buf || buf.length > 2 * 1024 * 1024) return '';
      return buf.toString('utf8');
    };

    const inspectFabricJson = (raw, isEmbedded) => {
      if (!raw) return;
      try {
        const fm = JSON.parse(raw);
        const addSelf = (v) => {
          if (typeof v === 'string' && v.trim()) {
            const id = v.trim().toLowerCase();
            if (isEmbedded) embeddedIds.add(id);
            else selfIds.add(id);
          }
        };
        addSelf(fm?.id);
        if (Array.isArray(fm?.provides)) {
          for (const p of fm.provides) addSelf(p);
        }
        if (!isEmbedded && fm?.depends && typeof fm.depends === 'object') {
          for (const depId of Object.keys(fm.depends)) {
            const clean = String(depId || '').trim().toLowerCase();
            if (!clean || IGNORED_DEP_IDS.has(clean)) continue;
            // Skip internal fabric-* sub-modules if full fabric-api is mapped
            if (/^fabric-(api-base|api-lookup-api|biome-api|block|command|content|convention|crash|data|dimensions|entity|events|game|item|key-binding|lifecycle|loot|message|mining|model|networking|object-builder|particles|recipe|registry|renderer|rendering|resource|screen|sound|tag|transfer|transitive)/.test(clean)) {
              requiredDeps.add('fabric-api');
            } else {
              requiredDeps.add(clean);
            }
          }
        }
        if (!isEmbedded && Array.isArray(fm?.jars)) {
          for (const nested of fm.jars) {
            if (!nested?.file) continue;
            const entry = zip.getEntry(String(nested.file));
            if (!entry || entry.isDirectory) continue;
            try {
              const nestedSize = Number(entry.header?.size || 0);
              if (nestedSize > 25 * 1024 * 1024) {
                const baseStem = path.basename(String(nested.file), '.jar').toLowerCase().replace(/[-_+]\d.*$/, '');
                if (baseStem) embeddedIds.add(baseStem);
                continue;
              }
              const nestedBuf = entry.getData();
              if (!nestedBuf || nestedBuf.length > 25 * 1024 * 1024) continue;
              const innerZip = new AdmZip(nestedBuf);
              const innerFabric = innerZip.getEntry('fabric.mod.json');
              if (innerFabric && !innerFabric.isDirectory && Number(innerFabric.header?.size || 0) <= 2 * 1024 * 1024) {
                inspectFabricJson(innerFabric.getData().toString('utf8'), true);
              }
              const baseStem = path.basename(String(nested.file), '.jar').toLowerCase().replace(/[-_+]\d.*$/, '');
              if (baseStem) embeddedIds.add(baseStem);
            } catch {
              const baseStem = path.basename(String(nested.file), '.jar').toLowerCase().replace(/[-_+]\d.*$/, '');
              if (baseStem) embeddedIds.add(baseStem);
            }
          }
        }
      } catch {}
    };

    inspectFabricJson(readEntryText('fabric.mod.json'), false);

    const quiltRaw = readEntryText('quilt.mod.json');
    if (quiltRaw) {
      try {
        const qm = JSON.parse(quiltRaw);
        const ql = qm?.quilt_loader || {};
        if (ql.id) selfIds.add(String(ql.id).toLowerCase());
        if (Array.isArray(ql.provides)) {
          for (const p of ql.provides) {
            if (p?.id) selfIds.add(String(p.id).toLowerCase());
          }
        }
        if (Array.isArray(ql.depends)) {
          for (const d of ql.depends) {
            if (typeof d === 'string') {
              const clean = d.toLowerCase();
              if (!IGNORED_DEP_IDS.has(clean)) requiredDeps.add(clean);
            } else if (d && typeof d === 'object' && d.id && !d.optional) {
              const clean = String(d.id).toLowerCase();
              if (!IGNORED_DEP_IDS.has(clean)) requiredDeps.add(clean);
            }
          }
        }
      } catch {}
    }

    const tomlRaw = readEntryText('META-INF/neoforge.mods.toml') || readEntryText('META-INF/mods.toml');
    if (tomlRaw) {
      // Parse top-level modLoader language provider (e.g. kotlinforforge / kfflang / kffmod)
      const headerRaw = tomlRaw.split(/\[\[/)[0] || '';
      const mlMatch = headerRaw.match(/^\s*modLoader\s*=\s*["']([^"']+)["']/m);
      if (mlMatch?.[1]) {
        const rawLoader = mlMatch[1].trim().toLowerCase();
        if (!['javafml', 'lowcodefml', 'fml', 'minecraft'].includes(rawLoader)) {
          if (rawLoader === 'kotlinforforge' || rawLoader === 'kfflang' || rawLoader === 'kffmod') {
            requiredDeps.add('kotlinforforge');
          } else {
            requiredDeps.add(rawLoader);
          }
        }
      }
      // Parse [[mods]] blocks for self modIds
      const modBlocks = tomlRaw.split(/\[\[mods\]\]/i).slice(1);
      for (const blk of modBlocks) {
        const section = blk.split(/\[\[/)[0];
        const m = section.match(/^\s*modId\s*=\s*["']([^"']+)["']/m);
        if (m?.[1]) selfIds.add(m[1].trim().toLowerCase());
      }
      // Parse [[dependencies.*]] blocks
      const depBlocks = tomlRaw.split(/\[\[dependencies\.[^\]]+\]\]/i).slice(1);
      for (const blk of depBlocks) {
        const section = blk.split(/\[\[/)[0];
        const idM = section.match(/^\s*modId\s*=\s*["']([^"']+)["']/m);
        if (!idM?.[1]) continue;
        const depId = idM[1].trim().toLowerCase();
        if (IGNORED_DEP_IDS.has(depId)) continue;
        const mandM = section.match(/^\s*mandatory\s*=\s*(true|false)/mi);
        const typeM = section.match(/^\s*type\s*=\s*["']([^"']+)["']/mi);
        const sideM = section.match(/^\s*side\s*=\s*["']([^"']+)["']/mi);
        const isRequired = typeM ? typeM[1].toLowerCase() === 'required' : (mandM ? mandM[1].toLowerCase() === 'true' : false);
        const isServerOnly = sideM && sideM[1].toUpperCase() === 'SERVER';
        if (isRequired && !isServerOnly) {
          requiredDeps.add(depId);
        }
      }
    }

    // Also inspect META-INF/jarjar/metadata.json for Forge/NeoForge embedded jars
    const jarjarRaw = readEntryText('META-INF/jarjar/metadata.json');
    if (jarjarRaw) {
      try {
        const jj = JSON.parse(jarjarRaw);
        for (const j of jj?.jars || []) {
          if (j?.identifier?.artifact) embeddedIds.add(String(j.identifier.artifact).toLowerCase());
          if (j?.path) {
            const st = path.basename(String(j.path), '.jar').toLowerCase().replace(/[-_+]\d.*$/, '');
            if (st) embeddedIds.add(st);
          }
        }
      } catch {}
    }

    // Legacy 1.7.10-1.12.2 mcmod.info
    const mcmodRaw = readEntryText('mcmod.info');
    if (mcmodRaw) {
      try {
        const arr = JSON.parse(mcmodRaw);
        const list = Array.isArray(arr) ? arr : (arr?.modList || []);
        for (const m of list) {
          if (m?.modid) selfIds.add(String(m.modid).toLowerCase());
          if (Array.isArray(m?.requiredMods)) {
            for (const req of m.requiredMods) {
              const clean = String(req || '').split('@')[0].trim().toLowerCase();
              if (clean && !IGNORED_DEP_IDS.has(clean)) requiredDeps.add(clean);
            }
          }
        }
      } catch {}
    }
  } catch {}
  return { selfIds, requiredDeps, embeddedIds };
}

async function resolveModrinthProjectByModId(depId, mcVersion, loader) {
  if (KNOWN_MOD_DEP_ALIASES[depId]) return KNOWN_MOD_DEP_ALIASES[depId];
  const normTarget = normalizeModIdKey(depId);
  if (!normTarget || normTarget.length < 3) return null;

  // Try direct slug lookup first (fast & exact)
  for (const slugCand of [depId, depId.replace(/_/g, '-')]) {
    try {
      const proj = await httpGetJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(slugCand)}`);
      if (proj?.id && proj.project_type === 'mod') {
        return String(proj.id);
      }
    } catch {}
  }

  // Strict search fallback (exact normalized slug/title match only)
  try {
    const facets = [['project_type:mod']];
    if (loader && loader !== 'vanilla' && loader !== 'horizon' && loader !== 'bedrock') {
      facets.push(loader === 'quilt' ? ['categories:quilt', 'categories:fabric'] : [`categories:${loader}`]);
    }
    if (mcVersion) facets.push([`versions:${mcVersion}`]);
    const qs = new URLSearchParams({
      query: depId.replace(/[_-]+/g, ' '),
      limit: '8',
      facets: JSON.stringify(facets)
    });
    const res = await httpGetJson(`https://api.modrinth.com/v2/search?${qs.toString()}`);
    const hits = Array.isArray(res?.hits) ? res.hits : [];
    const stripSuffix = (s) => normalizeModIdKey(s).replace(/(fabric|forge|neoforge|quilt|mod|api|lib|arch|core|common|client|server|shared|mc\d+)$/i, '');
    const exact = hits.find((h) => {
      const hs = normalizeModIdKey(h.slug);
      const ht = normalizeModIdKey(h.title);
      const sHs = stripSuffix(hs);
      const sNorm = stripSuffix(normTarget);
      return (
        hs === normTarget ||
        ht === normTarget ||
        (sHs.length >= 4 && sHs === sNorm) ||
        (hs.length >= 6 && normTarget.startsWith(hs)) ||
        (normTarget.length >= 6 && hs.startsWith(normTarget))
      );
    });
    if (exact?.project_id) return String(exact.project_id);
  } catch {}
  return null;
}

async function resolveCurseForgeProjectByModId(depId, mcVersion, loader, extraConfigPath = null) {
  const cleanDep = String(depId || '').trim().toLowerCase();
  if (!cleanDep) return null;
  if (KNOWN_MOD_DEP_CF_ALIASES[cleanDep]) return KNOWN_MOD_DEP_CF_ALIASES[cleanDep];
  const normTarget = normalizeModIdKey(cleanDep);
  if (!normTarget || normTarget.length < 3) return null;

  const cfLoaderMap = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
  const cleanLoader = String(loader || '').trim().toLowerCase();
  const cfg = readOAuthConfig(extraConfigPath);
  const endpoints = [];
  if (cfg.curseforgeApiKey) {
    endpoints.push({ base: 'https://api.curseforge.com', headers: { 'x-api-key': cfg.curseforgeApiKey } });
  }
  endpoints.push({ base: 'https://api.curse.tools', headers: {} });

  const stripSuffix = (s) => normalizeModIdKey(s).replace(/(fabric|forge|neoforge|quilt|mod|api|lib)$/i, '');
  const isExactMatch = (item) => {
    const hs = normalizeModIdKey(item?.slug);
    const ht = normalizeModIdKey(item?.name);
    return (
      hs === normTarget ||
      ht === normTarget ||
      (stripSuffix(hs).length >= 4 && stripSuffix(hs) === stripSuffix(normTarget)) ||
      (stripSuffix(ht).length >= 4 && stripSuffix(ht) === stripSuffix(normTarget))
    );
  };

  for (const ep of endpoints) {
    // 1. Direct slug match (highest precision, handles e.g. farmers-delight, tinkers-construct, mantle)
    for (const slugCand of Array.from(new Set([cleanDep, cleanDep.replace(/_/g, '-')]))) {
      try {
        const qs = new URLSearchParams({ gameId: '432', classId: '6', slug: slugCand });
        const resp = await httpGetJson(`${ep.base}/v1/mods/search?${qs.toString()}`, ep.headers);
        const list = Array.isArray(resp?.data) ? resp.data : [];
        if (list[0]?.id) return String(list[0].id);
      } catch {}
    }
    // 2. Popularity-sorted search with exact normalized slug/name matching
    try {
      const qs = new URLSearchParams({
        gameId: '432',
        classId: '6',
        searchFilter: cleanDep.replace(/[_-]+/g, ' '),
        sortField: '2',
        sortOrder: 'desc',
        pageSize: '10'
      });
      if (mcVersion) qs.set('gameVersion', String(mcVersion));
      if (cfLoaderMap[cleanLoader]) qs.set('modLoaderType', String(cfLoaderMap[cleanLoader]));
      const resp = await httpGetJson(`${ep.base}/v1/mods/search?${qs.toString()}`, ep.headers);
      const list = Array.isArray(resp?.data) ? resp.data : [];
      const exact = list.find(isExactMatch);
      if (exact?.id) return String(exact.id);
    } catch {}
  }
  return null;
}

async function installModrinthProjectSafe({ instanceDir, projectId, mcVersion, loader, installedNames, depth = 0, maxDepth = 2, visited = new Set(), sendLog = null, installedDeps = [] }) {
  if (!projectId || visited.has(projectId)) return null;
  visited.add(projectId);
  try {
    const qs = new URLSearchParams();
    if (loader && loader !== 'vanilla' && loader !== 'horizon' && loader !== 'bedrock') {
      const loaderList = loader === 'quilt' ? ['quilt', 'fabric'] : [loader];
      qs.set('loaders', JSON.stringify(loaderList));
    }
    if (mcVersion) qs.set('game_versions', JSON.stringify([mcVersion]));
    let list = await httpGetJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version?${qs.toString()}`);
    if (!Array.isArray(list) || list.length === 0) return null;
    const first = list[0];
    const file = (first.files || []).find((f) => f.primary) || first.files?.[0];
    if (!file?.url || !file?.filename) return null;
    const safeName = security.sanitizeSingleSegment(file.filename, `${projectId}.jar`);
    const extractModSlug = (name) =>
      String(name || '')
        .replace(/\.(jar|hmod|hnmod|wasm)(\.disabled)?$/i, '')
        .toLowerCase()
        .replace(/(?:[-_+](?:fabric|quilt|neoforge|forge|mc\d|v?\d+\.\d+).*)$/i, '');
    const targetSlug = extractModSlug(safeName);
    const prevSources = readSourcesManifest(instanceDir);
    const installedLower = new Set(installedNames.map((n) => String(n || '').replace(/\.disabled$/i, '').toLowerCase()));
    const alreadyByProject = Object.values(prevSources).some(
      (meta) =>
        meta?.projectId === projectId &&
        (!meta?.subDir || meta.subDir === 'mods') &&
        meta?.fileName &&
        installedLower.has(String(meta.fileName).replace(/\.disabled$/i, '').toLowerCase())
    );
    if (
      alreadyByProject ||
      installedNames.some(
        (n) => n.toLowerCase() === safeName.toLowerCase() || (targetSlug && extractModSlug(n) === targetSlug)
      )
    ) {
      return { skipped: true, fileName: safeName };
    }
    security.assertTrustedModCdnUrl(file.url);
    const modsDir = path.join(instanceDir, 'mods');
    fs.mkdirSync(modsDir, { recursive: true });
    await downloadFile(file.url, security.safeResolveInside(modsDir, safeName), 5, file.hashes || null);

    let projMeta = null;
    try {
      projMeta = await httpGetJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}`);
    } catch {}
    recordInstalledAssetSource(instanceDir, 'mods', safeName, {
      url: file.url,
      source: 'modrinth',
      projectId,
      ...(projMeta?.title ? { title: String(projMeta.title) } : {}),
      ...(projMeta?.icon_url ? { iconUrl: String(projMeta.icon_url) } : {}),
      ...(first.version_number ? { modVersion: String(first.version_number) } : {}),
      ...(mcVersion ? { mcVersion: String(mcVersion) } : {}),
      ...(loader ? { loader: String(loader) } : {})
    });
    installedNames.push(safeName);
    deduplicateInstanceMods(instanceDir, { preferFileName: safeName, projectId, sendLog });
    const depInfo = { projectId, fileName: safeName, title: projMeta?.title || safeName, iconUrl: projMeta?.icon_url || undefined };
    installedDeps.push(depInfo);
    sendLog?.('INFO', `[Deps] Автоустановлена зависимость: ${depInfo.title} (${safeName})`);

    if (depth < maxDepth && Array.isArray(first.dependencies)) {
      for (const dep of first.dependencies) {
        if (dep?.dependency_type === 'required' && dep.project_id) {
          await installModrinthProjectSafe({
            instanceDir,
            projectId: dep.project_id,
            mcVersion,
            loader,
            installedNames,
            depth: depth + 1,
            maxDepth,
            visited,
            sendLog,
            installedDeps
          });
        }
      }
    }
    return { installed: true, fileName: safeName, ...depInfo };
  } catch {
    return null;
  }
}

async function installCurseForgeDepsRecursive({ instanceDir, depIds, mcVersion, loader, installedNames, visitedCfIds, extraConfigPath, sendLog, installedDeps, depth = 0, maxDepth = 2 }) {
  if (!Array.isArray(depIds) || depIds.length === 0 || depth > maxDepth) return;
  const modsDir = path.join(instanceDir, 'mods');
  fs.mkdirSync(modsDir, { recursive: true });
  for (const rawId of depIds) {
    const numId = String(rawId || '').replace(/^cf-/i, '').trim();
    if (!numId || visitedCfIds.has(numId)) continue;
    visitedCfIds.add(numId);
    const prevSources = readSourcesManifest(instanceDir);
    const installedLower = new Set(installedNames.map((n) => String(n || '').replace(/\.disabled$/i, '').toLowerCase()));
    if (
      Object.values(prevSources).some(
        (m) =>
          m?.projectId === `cf-${numId}` &&
          (!m?.subDir || m.subDir === 'mods') &&
          m?.fileName &&
          installedLower.has(String(m.fileName).replace(/\.disabled$/i, '').toLowerCase())
      )
    ) {
      continue;
    }
    try {
      const resolved = await resolveCurseForgeFile({ modId: numId, mcVersion, loader, projectType: 'mod', extraConfigPath });
      if (!resolved?.url || !resolved?.fileName) continue;
      const safeName = security.sanitizeSingleSegment(resolved.fileName, `cf-${numId}.jar`);
      if (installedNames.some((n) => n.toLowerCase() === safeName.toLowerCase())) continue;
      security.assertTrustedModCdnUrl(resolved.url);
      await downloadFile(resolved.url, security.safeResolveInside(modsDir, safeName));
      let projTitle = safeName;
      let projIcon = '';
      try {
        const meta = await httpGetJson(`https://api.curse.tools/v1/mods/${numId}`);
        if (meta?.data?.name) projTitle = String(meta.data.name);
        if (meta?.data?.logo?.url) projIcon = String(meta.data.logo.url);
      } catch {}
      recordInstalledAssetSource(instanceDir, 'mods', safeName, {
        url: resolved.url,
        source: 'curseforge',
        projectId: `cf-${numId}`,
        title: projTitle,
        ...(projIcon ? { iconUrl: projIcon } : {}),
        ...(resolved.versionNumber ? { modVersion: resolved.versionNumber } : {}),
        mcVersion,
        loader
      });
      installedNames.push(safeName);
      deduplicateInstanceMods(instanceDir, { preferFileName: safeName, projectId: `cf-${numId}`, sendLog });
      installedDeps.push({ projectId: `cf-${numId}`, fileName: safeName, title: projTitle, iconUrl: projIcon || undefined });
      sendLog?.('INFO', `[Deps] Автоустановлена зависимость (CurseForge): ${projTitle} (${safeName})`);
      if (resolved.requiredDeps?.length) {
        await installCurseForgeDepsRecursive({
          instanceDir,
          depIds: resolved.requiredDeps,
          mcVersion,
          loader,
          installedNames,
          visitedCfIds,
          extraConfigPath,
          sendLog,
          installedDeps,
          depth: depth + 1,
          maxDepth
        });
      }
    } catch {}
  }
}

const GENERIC_DEDUP_MOD_IDS = new Set([
  'examplemod', 'mod', 'core', 'api', 'lib', 'common', 'client', 'server', 'main', 'minecraft', 'fabric', 'forge', 'neoforge', 'quilt'
]);

function deduplicateInstanceMods(instanceDir, { preferFileName = '', projectId = '', sendLog = null } = {}) {
  const removed = [];
  try {
    const modsDir = path.join(instanceDir, 'mods');
    if (!fs.existsSync(modsDir)) return { ok: true, removedCount: 0, removedFiles: [] };
    const manifest = readSourcesManifest(instanceDir);
    const entries = [];
    for (const d of fs.readdirSync(modsDir, { withFileTypes: true })) {
      if (!d.isFile() || !/\.jar(\.disabled)?$/i.test(d.name)) continue;
      if (security.isSystemSkinModName(d.name)) continue;
      const fullPath = security.safeResolveInside(modsDir, d.name);
      let mtimeMs = 0;
      try { mtimeMs = fs.statSync(fullPath).mtimeMs || 0; } catch {}
      const cleanLower = d.name.replace(/\.disabled$/i, '').toLowerCase();
      const srcMeta = manifest[`mods/${cleanLower}`] || {};
      const parsed = readJarIdsAndDeps(fullPath);
      const primarySelfId = Array.from(parsed.selfIds).find((id) => id && id.length >= 3 && !GENERIC_DEDUP_MOD_IDS.has(id)) || '';
      entries.push({
        fileName: d.name,
        cleanLower,
        fullPath,
        mtimeMs,
        projectId: String(srcMeta.projectId || '').toLowerCase(),
        primarySelfId: String(primarySelfId).toLowerCase()
      });
    }
    const preferLower = String(preferFileName || '').replace(/\.disabled$/i, '').toLowerCase();
    const removedSet = new Set();
    const dedupByKey = (keyFn) => {
      const groups = new Map();
      for (const e of entries) {
        if (removedSet.has(e.fileName)) continue;
        const k = keyFn(e);
        if (!k) continue;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(e);
      }
      for (const list of groups.values()) {
        if (list.length <= 1) continue;
        list.sort((a, b) => {
          const aPref = preferLower && a.cleanLower === preferLower ? 1 : 0;
          const bPref = preferLower && b.cleanLower === preferLower ? 1 : 0;
          if (aPref !== bPref) return bPref - aPref;
          const aEnabled = !a.fileName.toLowerCase().endsWith('.disabled') ? 1 : 0;
          const bEnabled = !b.fileName.toLowerCase().endsWith('.disabled') ? 1 : 0;
          if (aEnabled !== bEnabled) return bEnabled - aEnabled;
          return b.mtimeMs - a.mtimeMs;
        });
        for (let i = 1; i < list.length; i += 1) {
          const victim = list[i];
          try {
            fs.rmSync(victim.fullPath, { force: true });
            removedSet.add(victim.fileName);
            removed.push(victim.fileName);
            delete manifest[`mods/${victim.cleanLower}`];
            sendLog?.('INFO', `[Deps] Удалён дубликат мода: ${victim.fileName}`);
          } catch {}
        }
      }
    };
    dedupByKey((e) => e.projectId);
    dedupByKey((e) => e.primarySelfId);
    if (projectId && preferLower) {
      const pidLow = String(projectId).toLowerCase();
      for (const e of entries) {
        if (removedSet.has(e.fileName) || e.cleanLower === preferLower) continue;
        if (e.projectId && e.projectId === pidLow) {
          try {
            fs.rmSync(e.fullPath, { force: true });
            removedSet.add(e.fileName);
            removed.push(e.fileName);
            delete manifest[`mods/${e.cleanLower}`];
            sendLog?.('INFO', `[Deps] Удалён дубликат мода: ${e.fileName}`);
          } catch {}
        }
      }
    }
    if (removed.length > 0) {
      writeSourcesManifest(instanceDir, manifest);
    }
  } catch {}
  return { ok: true, removedCount: removed.length, removedFiles: removed };
}

function reconcileInstanceMods({ instanceDir, desiredFileNames = [], desiredProjectIds = [], sendLog = null } = {}) {
  const modsDir = path.join(instanceDir, 'mods');
  if (!fs.existsSync(modsDir)) return { ok: true, removedCount: 0, removedFiles: [] };
  const wantFiles = new Set(
    (Array.isArray(desiredFileNames) ? desiredFileNames : [])
      .map((n) => String(n || '').replace(/\.disabled$/i, '').trim().toLowerCase())
      .filter(Boolean)
  );
  const wantPids = new Set(
    (Array.isArray(desiredProjectIds) ? desiredProjectIds : [])
      .map((p) => String(p || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const manifest = readSourcesManifest(instanceDir);
  const removedFiles = [];
  for (const d of fs.readdirSync(modsDir, { withFileTypes: true })) {
    if (!d.isFile() || !/\.jar(\.disabled)?$/i.test(d.name)) continue;
    if (security.isSystemSkinModName(d.name)) continue;
    const cleanLower = d.name.replace(/\.disabled$/i, '').toLowerCase();
    const meta = manifest[`mods/${cleanLower}`] || {};
    const pidLow = String(meta.projectId || '').toLowerCase();
    const keepByFile = wantFiles.has(cleanLower);
    const keepByPid = pidLow && wantPids.has(pidLow);
    if (!keepByFile && !keepByPid) {
      try {
        fs.rmSync(security.safeResolveInside(modsDir, d.name), { force: true });
        delete manifest[`mods/${cleanLower}`];
        removedFiles.push(d.name);
        sendLog?.('INFO', `[Sync] Удалён устаревший мод: ${d.name}`);
      } catch {}
    }
  }
  if (removedFiles.length > 0) {
    writeSourcesManifest(instanceDir, manifest);
  }
  return { ok: true, removedCount: removedFiles.length, removedFiles };
}

function nbtWriteString(str) {
  const b = Buffer.from(String(str || ''), 'utf8');
  const len = Buffer.alloc(2);
  len.writeUInt16BE(Math.min(65535, b.length), 0);
  return Buffer.concat([len, b.slice(0, 65535)]);
}

function nbtReadExistingServers(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf.length > 4 * 1024 * 1024) {
    throw new Error('servers.dat size out of bounds');
  }
  let off = 0;
  let nodes = 0;
  const MAX_NODES = 20000;
  const MAX_DEPTH = 16;
  const ensure = (n) => { if (off + n > buf.length) throw new Error('EOF'); };
  const bumpNode = () => {
    nodes += 1;
    if (nodes > MAX_NODES) throw new Error('NBT node limit exceeded');
  };
  const readU16 = () => { ensure(2); const v = buf.readUInt16BE(off); off += 2; return v; };
  const readI32 = () => { ensure(4); const v = buf.readInt32BE(off); off += 4; return v; };
  const readStr = () => {
    const l = readU16();
    ensure(l);
    const s = buf.toString('utf8', off, off + l);
    off += l;
    return s;
  };
  const readPayload = (type, depth) => {
    if (depth > MAX_DEPTH) throw new Error('NBT depth limit exceeded');
    bumpNode();
    if (type === 1) { ensure(1); const v = buf.readInt8(off); off += 1; return v; }
    if (type === 2) { ensure(2); const v = buf.readInt16BE(off); off += 2; return v; }
    if (type === 3) { return readI32(); }
    if (type === 4) { ensure(8); const v = buf.readBigInt64BE(off); off += 8; return v; }
    if (type === 5) { ensure(4); const v = buf.readFloatBE(off); off += 4; return v; }
    if (type === 6) { ensure(8); const v = buf.readDoubleBE(off); off += 8; return v; }
    if (type === 7) { const l = readI32(); if (l < 0 || l > 2000000) throw new Error('bad byte[]'); ensure(l); off += l; return null; }
    if (type === 8) { return readStr(); }
    if (type === 9) {
      ensure(1);
      const et = buf.readUInt8(off); off += 1;
      const cnt = readI32();
      if (cnt < 0 || cnt > 2000) throw new Error('bad list');
      const arr = [];
      for (let i = 0; i < cnt; i += 1) arr.push(readPayload(et, depth + 1));
      return arr;
    }
    if (type === 10) {
      const obj = Object.create(null);
      let closed = false;
      for (let guard = 0; guard < 2000; guard += 1) {
        ensure(1);
        const t = buf.readUInt8(off); off += 1;
        if (t === 0) {
          closed = true;
          break;
        }
        const k = readStr();
        obj[k] = readPayload(t, depth + 1);
      }
      if (!closed) throw new Error('NBT compound entry limit exceeded');
      return obj;
    }
    if (type === 11) { const l = readI32(); if (l < 0 || l > 500000) throw new Error('bad int[]'); ensure(l * 4); off += l * 4; return null; }
    if (type === 12) { const l = readI32(); if (l < 0 || l > 500000) throw new Error('bad long[]'); ensure(l * 8); off += l * 8; return null; }
    throw new Error(`bad tag ${type}`);
  };
  const rootType = buf.readUInt8(off); off += 1;
  if (rootType !== 10) throw new Error('Invalid servers.dat root tag');
  readStr(); // root name
  const root = readPayload(10, 0);
  if (!Array.isArray(root?.servers)) return [];
  return root.servers
    .filter((s) => s && typeof s.ip === 'string' && s.ip.trim())
    .map((s) => ({
      name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : s.ip.trim(),
      ip: s.ip.trim(),
      ...(typeof s.icon === 'string' && s.icon ? { icon: s.icon } : {}),
      ...(typeof s.acceptTextures === 'number' ? { acceptTextures: s.acceptTextures } : {}),
      ...(typeof s.hidden === 'number' ? { hidden: s.hidden } : {})
    }));
}

function upsertServerInServersDat(instanceDir, { name, ip } = {}) {
  const cleanIp = String(ip || '').replace(/[\r\n\0]+/g, '').trim().slice(0, 180);
  if (!instanceDir || typeof instanceDir !== 'string' || /^(?:\\\\|\/\/)/.test(instanceDir.trim()) || !cleanIp) {
    return { ok: false, error: 'Invalid server ip or instanceDir' };
  }
  const cleanName = String(name || cleanIp).replace(/[\r\n\0]+/g, '').trim().slice(0, 64) || cleanIp;
  let tmpPath = '';
  try {
    const resolvedDir = path.resolve(instanceDir);
    fs.mkdirSync(resolvedDir, { recursive: true });
    const datPath = path.join(resolvedDir, 'servers.dat');
    let existing = [];
    if (fs.existsSync(datPath)) {
      try {
        const st = fs.statSync(datPath);
        if (!st.isFile() || st.size > 4 * 1024 * 1024) {
          return { ok: false, error: 'servers.dat parse failed: file too large' };
        }
        existing = nbtReadExistingServers(fs.readFileSync(datPath));
      } catch (parseErr) {
        return { ok: false, error: `servers.dat parse failed: ${parseErr instanceof Error ? parseErr.message : String(parseErr)}` };
      }
    }
    const lowIp = cleanIp.toLowerCase();
    const prevMatch = existing.find((s) => s.ip.toLowerCase() === lowIp);
    const merged = [
      {
        name: cleanName,
        ip: cleanIp,
        acceptTextures: prevMatch?.acceptTextures ?? 1,
        ...(prevMatch?.icon ? { icon: prevMatch.icon } : {})
      },
      ...existing.filter((s) => s.ip.toLowerCase() !== lowIp)
    ].slice(0, 200);

    const chunks = [
      Buffer.from([0x0a, 0x00, 0x00]), // TAG_Compound ""
      Buffer.from([0x09]),
      nbtWriteString('servers'),
      Buffer.from([0x0a]) // list element type TAG_Compound
    ];
    const cntBuf = Buffer.alloc(4);
    cntBuf.writeInt32BE(merged.length, 0);
    chunks.push(cntBuf);
    for (const s of merged) {
      chunks.push(Buffer.from([0x08]), nbtWriteString('name'), nbtWriteString(s.name));
      chunks.push(Buffer.from([0x08]), nbtWriteString('ip'), nbtWriteString(s.ip));
      if (s.icon) {
        chunks.push(Buffer.from([0x08]), nbtWriteString('icon'), nbtWriteString(s.icon));
      }
      if (typeof s.acceptTextures === 'number') {
        chunks.push(Buffer.from([0x01]), nbtWriteString('acceptTextures'), Buffer.from([s.acceptTextures ? 1 : 0]));
      }
      if (typeof s.hidden === 'number') {
        chunks.push(Buffer.from([0x01]), nbtWriteString('hidden'), Buffer.from([s.hidden ? 1 : 0]));
      }
      chunks.push(Buffer.from([0x00]));
    }
    chunks.push(Buffer.from([0x00]));
    const outBuf = Buffer.concat(chunks);
    tmpPath = path.join(resolvedDir, `servers.dat.${crypto.randomUUID()}.tmp`);
    fs.writeFileSync(tmpPath, outBuf);
    fs.renameSync(tmpPath, datPath);
    tmpPath = '';
    return { ok: true, count: merged.length, ip: cleanIp };
  } catch (err) {
    if (tmpPath) {
      try { fs.rmSync(tmpPath, { force: true }); } catch {}
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function ensureModDependencies({ instanceDir, mcVersion, loader, extraConfigPath = null, sendLog = null, maxWaves = 5, initialCfDeps = [] } = {}) {
  const cleanLoader = String(loader || '').trim().toLowerCase();
  if (!instanceDir || !['fabric', 'quilt', 'forge', 'neoforge'].includes(cleanLoader)) {
    return { ok: true, installedDeps: [], checkedCount: 0 };
  }
  const modsDir = path.join(instanceDir, 'mods');
  if (!fs.existsSync(modsDir)) return { ok: true, installedDeps: [], checkedCount: 0 };
  deduplicateInstanceMods(instanceDir, { sendLog });

  const installedDeps = [];
  const visitedProjects = new Set();
  const visitedCfIds = new Set();
  const attemptedModIds = new Set();

  // First handle explicit CurseForge required dependencies (if passed directly after CF install)
  const installedNamesStart = fs
    .readdirSync(modsDir)
    .filter((n) => /\.jar$/i.test(n) && !security.isSystemSkinModName(n));
  if (Array.isArray(initialCfDeps) && initialCfDeps.length > 0) {
    await installCurseForgeDepsRecursive({
      instanceDir,
      depIds: initialCfDeps,
      mcVersion,
      loader: cleanLoader,
      installedNames: [...installedNamesStart],
      visitedCfIds,
      extraConfigPath,
      sendLog,
      installedDeps,
      depth: 0,
      maxDepth: 2
    });
  }

  let totalChecked = 0;
  for (let wave = 0; wave < maxWaves; wave += 1) {
    const jars = fs
      .readdirSync(modsDir)
      .filter((n) => /\.jar$/i.test(n) && !security.isSystemSkinModName(n));
    if (jars.length === 0) break;
    totalChecked = jars.length;

    const installedNames = [...jars];
    const presentIds = new Set();
    const presentNormIds = new Set();
    const missingModIds = new Set();
    const sha1Map = new Map();

    for (const j of jars) {
      const fullPath = path.join(modsDir, j);
      const { selfIds, requiredDeps, embeddedIds } = readJarIdsAndDeps(fullPath);
      for (const id of selfIds) {
        presentIds.add(id);
        presentNormIds.add(normalizeModIdKey(id));
      }
      for (const id of embeddedIds) {
        presentIds.add(id);
        presentNormIds.add(normalizeModIdKey(id));
      }
      const fnameNorm = normalizeModIdKey(j.replace(/\.jar$/i, '').replace(/[-_+](fabric|forge|neoforge|quilt|mc\d|v?\d+\.\d+).*$/i, ''));
      if (fnameNorm.length >= 3) presentNormIds.add(fnameNorm);
      for (const d of requiredDeps) missingModIds.add(d);

      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && stat.size > 0 && stat.size < 45 * 1024 * 1024) {
          const sha1 = crypto.createHash('sha1').update(fs.readFileSync(fullPath)).digest('hex').toLowerCase();
          sha1Map.set(sha1, j);
        }
      } catch {}
    }

    const manifest = readSourcesManifest(instanceDir);
    const jarsLower = new Set(jars.map((n) => String(n || '').replace(/\.disabled$/i, '').toLowerCase()));
    for (const m of Object.values(manifest)) {
      if (
        m?.projectId &&
        (!m.subDir || m.subDir === 'mods') &&
        m?.fileName &&
        jarsLower.has(String(m.fileName).replace(/\.disabled$/i, '').toLowerCase())
      ) {
        visitedProjects.add(String(m.projectId));
      }
    }

    const addedThisWave = installedDeps.length;

    // 1. Authoritative Modrinth SHA1 lookup for ALL installed jars (handles old versions & manually dropped internet jars!)
    if (sha1Map.size > 0) {
      const versionBySha1 = await lookupModrinthBySha1(Array.from(sha1Map.keys()));
      const requiredProjectIds = new Set();
      for (const ver of Object.values(versionBySha1)) {
        if (ver?.project_id) visitedProjects.add(String(ver.project_id));
        if (Array.isArray(ver?.dependencies)) {
          for (const dep of ver.dependencies) {
            if (dep?.dependency_type === 'required' && dep.project_id) {
              const pid = String(dep.project_id);
              if (!visitedProjects.has(pid)) requiredProjectIds.add(pid);
            }
          }
        }
      }
      for (const pid of requiredProjectIds) {
        await installModrinthProjectSafe({
          instanceDir,
          projectId: pid,
          mcVersion,
          loader: cleanLoader,
          installedNames,
          depth: 0,
          maxDepth: 2,
          visited: visitedProjects,
          sendLog,
          installedDeps
        });
      }
    }

    // 2. Fallback: metadata-declared required modIds (fabric.mod.json / quilt.mod.json / mods.toml / neoforge.mods.toml)
    for (const depId of missingModIds) {
      if (IGNORED_DEP_IDS.has(depId) || attemptedModIds.has(depId)) continue;
      const norm = normalizeModIdKey(depId);
      if (presentIds.has(depId) || (norm && presentNormIds.has(norm))) continue;
      attemptedModIds.add(depId);
      let resolvedViaModrinth = false;
      const pid = await resolveModrinthProjectByModId(depId, mcVersion, cleanLoader);
      if (pid && !visitedProjects.has(pid)) {
        const mrRes = await installModrinthProjectSafe({
          instanceDir,
          projectId: pid,
          mcVersion,
          loader: cleanLoader,
          installedNames,
          depth: 0,
          maxDepth: 2,
          visited: visitedProjects,
          sendLog,
          installedDeps
        });
        if (mrRes?.installed || mrRes?.skipped) {
          resolvedViaModrinth = true;
        }
      }
      if (!resolvedViaModrinth) {
        // CurseForge fallback (critical when Modrinth lacks the mod or lacks the target MC version, e.g. Farmer's Delight 1.16.5)
        const cfId = await resolveCurseForgeProjectByModId(depId, mcVersion, cleanLoader, extraConfigPath);
        if (cfId && !visitedCfIds.has(cfId)) {
          await installCurseForgeDepsRecursive({
            instanceDir,
            depIds: [cfId],
            mcVersion,
            loader: cleanLoader,
            installedNames,
            visitedCfIds,
            extraConfigPath,
            sendLog,
            installedDeps,
            depth: 0,
            maxDepth: 3
          });
        }
      }
    }

    if (installedDeps.length === addedThisWave) break; // Converged — no new deps downloaded
  }

  deduplicateInstanceMods(instanceDir, { sendLog });
  return { ok: true, installedDeps, checkedCount: totalChecked };
}

const TRANSLATION_CACHE = new Map();
let translationDiskLoaded = false;
let translationSaveTimer = null;

function loadTranslationCacheFromDisk(cachePath) {
  if (translationDiskLoaded || !cachePath) return;
  translationDiskLoaded = true;
  try {
    if (fs.existsSync(cachePath)) {
      const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed).slice(-2500)) {
          if (typeof v === 'string' && v) TRANSLATION_CACHE.set(k, v);
        }
      }
    }
  } catch {}
}

function scheduleSaveTranslationCache(cachePath) {
  if (!cachePath || translationSaveTimer) return;
  translationSaveTimer = setTimeout(() => {
    translationSaveTimer = null;
    try {
      const obj = {};
      const entries = Array.from(TRANSLATION_CACHE.entries()).slice(-2500);
      for (const [k, v] of entries) obj[k] = v;
      fs.mkdirSync(path.dirname(cachePath), { recursive: true });
      fs.writeFileSync(cachePath, JSON.stringify(obj), 'utf8');
    } catch {}
  }, 1200);
}

async function googleTranslateSingle(text, tl) {
  const q = String(text || '').trim();
  if (!q) return '';
  // Primary: clients5.google.com (fast, no 429 on gtx)
  try {
    const c5Url = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(tl)}&q=${encodeURIComponent(q)}`;
    const c5 = await httpGetJson(c5Url, { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' });
    if (Array.isArray(c5) && c5[0]) {
      const val = Array.isArray(c5[0]) ? String(c5[0][0] || '') : String(c5[0]);
      if (val.trim()) return val.trim();
    }
  } catch {}
  // Fallback 1: MyMemory free translation API (no key required, max ~500 chars)
  if (q.length <= 480) {
    try {
      const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=en|${encodeURIComponent(tl)}`;
      const mm = await httpGetJson(mmUrl);
      const val = mm?.responseData?.translatedText;
      if (typeof val === 'string' && val.trim() && !/MYMEMORY WARNING/i.test(val)) {
        return val.trim();
      }
    } catch {}
  }
  // Fallback 2: classic gtx endpoint
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(q)}`;
  const res = await httpGetJson(url);
  if (Array.isArray(res) && Array.isArray(res[0])) {
    return res[0].map((seg) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('').trim();
  }
  return q;
}

async function translateCatalogTexts({ texts = [], targetLang = 'en', cachePath = null } = {}) {
  const langMap = { ru: 'ru', uk: 'uk', en: 'en', de: 'de', pl: 'pl', es: 'es', fr: 'fr', tr: 'tr', pt: 'pt', zh: 'zh-CN' };
  const tl = langMap[String(targetLang || 'en').toLowerCase()] || '';
  if (!tl || tl === 'en' || !Array.isArray(texts) || texts.length === 0) {
    return { ok: true, translations: {} };
  }
  loadTranslationCacheFromDisk(cachePath);

  const translations = {};
  const missing = [];
  const seenMissing = new Set();

  for (const raw of texts) {
    const clean = String(raw || '').trim();
    if (!clean || clean.length < 3) continue;
    const key = `${tl}::${clean}`;
    if (TRANSLATION_CACHE.has(key)) {
      translations[clean] = TRANSLATION_CACHE.get(key);
      continue;
    }
    if (!seenMissing.has(clean)) {
      seenMissing.add(clean);
      missing.push(clean);
    }
  }

  // Batch up to 10 items (~1100 chars) per request with delimiter
  const SEP = '\n<<<REITSEP>>>\n';
  const batches = [];
  let cur = [];
  let curLen = 0;
  for (const item of missing.slice(0, 60)) {
    const clipped = item.slice(0, 320);
    if (cur.length > 0 && (cur.length >= 10 || curLen + clipped.length > 1100)) {
      batches.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push({ orig: item, clipped });
    curLen += clipped.length + SEP.length;
  }
  if (cur.length > 0) batches.push(cur);

  let changed = false;
  for (let i = 0; i < batches.length; i += 3) {
    const chunk = batches.slice(i, i + 3);
    await Promise.all(
      chunk.map(async (batch) => {
        try {
          const joined = batch.map((b) => b.clipped).join(SEP);
          const out = await googleTranslateSingle(joined, tl);
          const parts = out.split(/\s*<<<\s*REITSEP\s*>>>\s*/i);
          if (parts.length === batch.length) {
            for (let j = 0; j < batch.length; j += 1) {
              const tVal = parts[j].trim();
              if (tVal) {
                translations[batch[j].orig] = tVal;
                TRANSLATION_CACHE.set(`${tl}::${batch[j].orig}`, tVal);
                changed = true;
              }
            }
          } else {
            // Fallback to individual translation if separator shifted (capped concurrency = 2)
            for (let j = 0; j < batch.length; j += 2) {
              const pair = batch.slice(j, j + 2);
              await Promise.all(
                pair.map(async (b) => {
                  try {
                    const single = await googleTranslateSingle(b.clipped, tl);
                    if (single) {
                      translations[b.orig] = single;
                      TRANSLATION_CACHE.set(`${tl}::${b.orig}`, single);
                      changed = true;
                    }
                  } catch {}
                })
              );
            }
          }
        } catch {}
      })
    );
  }
  if (changed) scheduleSaveTranslationCache(cachePath);
  return { ok: true, translations };
}

async function boostInstanceFps({ instanceDir, version, loader, extraConfigPath = null, sendLog = null }) {
  if (!instanceDir) return { ok: false, installed: [], skipped: [], unavailable: [] };
  fs.mkdirSync(instanceDir, { recursive: true });
  const cleanLoader = String(loader || '').trim().toLowerCase();
  if (cleanLoader === 'horizon') {
    const gPath = path.join(instanceDir, 'horizon-graphics.txt');
    const overrides = { renderDistance: '10', vsync: 'false', gpuCull: 'true' };
    const existing = fs.existsSync(gPath) ? fs.readFileSync(gPath, 'utf8').split(/\r?\n/) : [];
    const seen = new Set();
    const merged = existing
      .filter((l) => l.trim().length > 0)
      .map((l) => {
        const key = l.split(':')[0]?.trim();
        if (key && key in overrides) {
          seen.add(key);
          return `${key}:${overrides[key]}`;
        }
        return l;
      });
    for (const [k, v] of Object.entries(overrides)) {
      if (!seen.has(k)) merged.push(`${k}:${v}`);
    }
    fs.writeFileSync(gPath, merged.join('\n') + '\n', 'utf8');
    return { ok: true, installed: ['Horizon GPU Cull & Low-Latency Profile'], skipped: [], unavailable: [] };
  }
  if (cleanLoader === 'vanilla' || cleanLoader === 'bedrock') {
    return { ok: false, installed: [], skipped: [], unavailable: [], error: 'Vanilla/Bedrock do not load FPS mods' };
  }
  const modsDir = path.join(instanceDir, 'mods');
  fs.mkdirSync(modsDir, { recursive: true });
  const installedNames = fs.readdirSync(modsDir).filter((n) => /\.(jar|jar\.disabled)$/i.test(n));

  const tryInstallMod = async (mod) => {
    const mrRes = await installModrinthProjectSafe({
      instanceDir,
      projectId: mod.id,
      mcVersion: version,
      loader: cleanLoader,
      installedNames,
      sendLog
    });
    if (mrRes?.installed || mrRes?.skipped) return mrRes;
    if (mod.cfId) {
      const cfVisited = new Set();
      const beforeLen = installedNames.length;
      const cfDeps = [];
      await installCurseForgeDepsRecursive({
        instanceDir,
        depIds: [mod.cfId],
        mcVersion: version,
        loader: cleanLoader,
        installedNames,
        visitedCfIds: cfVisited,
        extraConfigPath,
        sendLog,
        installedDeps: cfDeps,
        depth: 0,
        maxDepth: 2
      });
      if (installedNames.length > beforeLen) return { installed: true, fileName: cfDeps[0]?.fileName };
    }
    return null;
  };

  const targets =
    cleanLoader === 'fabric' || cleanLoader === 'quilt'
      ? [
          ...(cleanLoader === 'fabric' ? [{ id: 'P7dR8mSH', label: 'Fabric API' }] : []),
          { id: 'AANobbMI', label: 'Sodium' },
          { id: 'gvQqBUqZ', label: 'Lithium' },
          { id: 'uXXizFIs', label: 'FerriteCore' },
          { id: '5ZwdcRci', label: 'ImmediatelyFast' },
          { id: 'NNAgCjsB', label: 'Entity Culling' },
          { id: 'PtjYWJkn', label: 'Sodium Extra' },
          { id: 'Bh37bMuy', label: "Reese's Sodium Options" },
          { id: 'nmDcB62a', label: 'ModernFix' },
          ...(cleanLoader === 'fabric' ? [{ id: 'fQEb0iXm', label: 'Krypton' }] : []),
          { id: 'kYq5qkSL', label: 'LazyDFU' }
        ]
      : cleanLoader === 'neoforge'
        ? [
            { id: 'AANobbMI', label: 'Sodium', alt: [{ id: 'sk9rgfiA', label: 'Embeddium', cfId: '908741' }] },
            { id: 'gvQqBUqZ', label: 'Lithium' },
            { id: 'uXXizFIs', label: 'FerriteCore', cfId: '429235' },
            { id: 'nmDcB62a', label: 'ModernFix', cfId: '790626' },
            { id: '5ZwdcRci', label: 'ImmediatelyFast' },
            { id: 'NNAgCjsB', label: 'Entity Culling', cfId: '448233' },
            { id: 'PtjYWJkn', label: 'Sodium Extra' },
            { id: 'Bh37bMuy', label: "Reese's Sodium Options" }
          ]
        : [
            {
              id: 'sk9rgfiA',
              label: 'Embeddium',
              cfId: '908741',
              alt: [
                { id: 'ftdbN0KK', label: 'Rubidium', cfId: '574856' },
                { id: 'o6qsdrrQ', label: 'Magnesium', cfId: '549940' }
              ]
            },
            { id: 'uXXizFIs', label: 'FerriteCore', cfId: '429235' },
            { id: 'nmDcB62a', label: 'ModernFix', cfId: '790626' },
            { id: '5ZwdcRci', label: 'ImmediatelyFast' },
            { id: 'NNAgCjsB', label: 'Entity Culling', cfId: '448233' },
            { id: 'G1s2WpNo', label: 'Radium Reforged' },
            { id: 'reCfnRvJ', label: 'Saturn' },
            { id: 'kYq5qkSL', label: 'LazyDFU' }
          ];

  const installed = [];
  const skipped = [];
  const unavailable = [];
  for (const mod of targets) {
    let res = await tryInstallMod(mod);
    let chosenLabel = mod.label;
    if (!res && Array.isArray(mod.alt)) {
      for (const altMod of mod.alt) {
        const altRes = await tryInstallMod(altMod);
        if (altRes?.installed || altRes?.skipped) {
          res = altRes;
          chosenLabel = altMod.label;
          break;
        }
      }
    }
    if (res?.installed) installed.push(chosenLabel);
    else if (res?.skipped) skipped.push(chosenLabel);
    else unavailable.push(mod.label);
  }

  let installedDeps = [];
  try {
    const depRes = await ensureModDependencies({
      instanceDir,
      mcVersion: version,
      loader: cleanLoader,
      extraConfigPath,
      sendLog
    });
    if (depRes?.installedDeps?.length) installedDeps = depRes.installedDeps;
  } catch {}

  return { ok: true, installed, skipped, unavailable, installedDeps };
}

async function autoRepairAndRestoreInstance({ instanceDir, version, loader, extraConfigPath = null, sendLog = null, restoreMissing = true } = {}) {
  const issuesFound = [];
  const fixesApplied = [];
  const restoredFiles = [];
  if (!instanceDir) return { ok: false, issuesFound: ['Не указана папка сборки'], fixesApplied: [], restoredFiles: [] };
  fs.mkdirSync(instanceDir, { recursive: true });

  // 1. Clean 0-byte / leftover .part-* files inside versions/ and libraries/ so MCLC re-downloads cleanly
  const cleanZeroAndParts = (dirPath, depth = 0) => {
    if (depth > 6 || !fs.existsSync(dirPath)) return;
    let entries = [];
    try { entries = fs.readdirSync(dirPath, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      const full = path.join(dirPath, ent.name);
      if (ent.isDirectory()) {
        cleanZeroAndParts(full, depth + 1);
      } else if (ent.isFile()) {
        try {
          if (/\.part-[a-z0-9-]+$/i.test(ent.name)) {
            fs.rmSync(full, { force: true });
            fixesApplied.push(`Удалён недокачанный файл: ${ent.name}`);
          } else if (/\.(jar|json)$/i.test(ent.name)) {
            const st = fs.statSync(full);
            if (st.size === 0) {
              fs.rmSync(full, { force: true });
              issuesFound.push(`Пустой (0 B) файл: ${ent.name}`);
              fixesApplied.push(`Удалён для повторной загрузки: ${ent.name}`);
            }
          }
        } catch {}
      }
    }
  };
  cleanZeroAndParts(path.join(instanceDir, 'versions'), 0);
  cleanZeroAndParts(path.join(instanceDir, 'libraries'), 0);

  // 2. Verify archive integrity of installed mods/resourcepacks/shaderpacks & re-download corrupt ones
  const manifest = readSourcesManifest(instanceDir);
  const AdmZip = getAdmZip();
  const quarantine = path.join(instanceDir, '_reit_quarantine');

  const reDownloadRecord = async (rec, subDir, targetFileName) => {
    const destDir = path.join(instanceDir, subDir);
    fs.mkdirSync(destDir, { recursive: true });
    const safeName = security.sanitizeSingleSegment(targetFileName || rec?.fileName || '', '');
    if (!safeName || security.isBlockedExecutableName(safeName)) return false;
    const destPath = security.safeResolveInside(destDir, safeName);
    try {
      if (rec?.url) {
        security.assertTrustedModCdnUrl(rec.url);
        await downloadFile(rec.url, destPath);
        return true;
      }
    } catch {}
    if (rec?.projectId) {
      const pid = String(rec.projectId);
      try {
        if (pid.startsWith('cf-')) {
          const cf = await resolveCurseForgeFile({
            modId: pid,
            mcVersion: rec.mcVersion || version || '',
            loader: rec.loader || loader || '',
            projectType: subDir === 'shaderpacks' ? 'shader' : subDir === 'resourcepacks' ? 'resourcepack' : 'mod',
            extraConfigPath
          });
          if (cf?.url) {
            security.assertTrustedModCdnUrl(cf.url);
            const actualFileName = security.sanitizeSingleSegment(cf.fileName || safeName, safeName);
            await downloadFile(cf.url, security.safeResolveInside(destDir, actualFileName));
            if (actualFileName.toLowerCase() !== safeName.toLowerCase()) {
              delete manifest[`${subDir}/${safeName.toLowerCase()}`];
              manifest[`${subDir}/${actualFileName.toLowerCase()}`] = { ...rec, fileName: actualFileName };
              try { fs.writeFileSync(path.join(instanceDir, '.reit-sources.json'), JSON.stringify(manifest, null, 2), 'utf8'); } catch {}
            }
            return true;
          }
        } else {
          const qs = new URLSearchParams();
          const ld = String(rec.loader || loader || '').toLowerCase();
          if (ld && ld !== 'vanilla' && ld !== 'horizon' && ld !== 'bedrock') {
            qs.set('loaders', JSON.stringify(ld === 'quilt' ? ['quilt', 'fabric'] : [ld]));
          }
          if (rec.mcVersion || version) qs.set('game_versions', JSON.stringify([rec.mcVersion || version]));
          const list = await httpGetJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(pid)}/version?${qs.toString()}`);
          const file = Array.isArray(list) && list[0] ? ((list[0].files || []).find((f) => f.primary) || list[0].files?.[0]) : null;
          if (file?.url) {
            security.assertTrustedModCdnUrl(file.url);
            const actualFileName = security.sanitizeSingleSegment(file.filename || safeName, safeName);
            await downloadFile(file.url, security.safeResolveInside(destDir, actualFileName), 5, file.hashes || null);
            if (actualFileName.toLowerCase() !== safeName.toLowerCase()) {
              delete manifest[`${subDir}/${safeName.toLowerCase()}`];
              manifest[`${subDir}/${actualFileName.toLowerCase()}`] = { ...rec, fileName: actualFileName };
              try { fs.writeFileSync(path.join(instanceDir, '.reit-sources.json'), JSON.stringify(manifest, null, 2), 'utf8'); } catch {}
            }
            return true;
          }
        }
      } catch {}
    }
    return false;
  };

  for (const subDir of ['mods', 'resourcepacks', 'shaderpacks']) {
    const dirPath = path.join(instanceDir, subDir);
    if (!fs.existsSync(dirPath)) continue;
    let entries = [];
    try { entries = fs.readdirSync(dirPath, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      if (!ent.isFile() || !/\.(jar|zip)$/i.test(ent.name)) continue;
      if (security.isSystemSkinModName(ent.name) || security.isSystemSkinPackName(ent.name)) continue;
      const fullPath = path.join(dirPath, ent.name);
      let corrupt = false;
      try {
        const st = fs.statSync(fullPath);
        if (st.size < 22) corrupt = true;
        else {
          const z = new AdmZip(fullPath);
          z.getEntries();
        }
      } catch {
        corrupt = true;
      }
      if (corrupt) {
        issuesFound.push(`Повреждённый архив в ${subDir}/: ${ent.name}`);
        try {
          fs.mkdirSync(quarantine, { recursive: true });
          fs.renameSync(fullPath, path.join(quarantine, `${Date.now()}-${ent.name}`));
        } catch {
          try { fs.rmSync(fullPath, { force: true }); } catch {}
        }
        const rec = manifest[`${subDir}/${ent.name.toLowerCase()}`];
        if (rec && (await reDownloadRecord(rec, subDir, ent.name))) {
          restoredFiles.push(ent.name);
          fixesApplied.push(`Перескачан повреждённый файл: ${ent.name}`);
          sendLog?.('INFO', `[AutoRepair] Перескачан повреждённый файл: ${ent.name}`);
        } else {
          fixesApplied.push(`Повреждённый файл перемещён в _reit_quarantine/: ${ent.name}`);
          sendLog?.('WARN', `[AutoRepair] Повреждённый файл изолирован в _reit_quarantine/: ${ent.name}`);
        }
      }
    }
  }

  // 3. Restore missing files recorded in .reit-sources.json (not intentionally deleted via launcher)
  if (restoreMissing && Object.keys(manifest).length > 0) {
    for (const [mKey, rec] of Object.entries(manifest)) {
      if (!rec?.fileName) continue;
      const subDir = rec.subDir && ['mods', 'resourcepacks', 'shaderpacks'].includes(rec.subDir)
        ? rec.subDir
        : mKey.startsWith('resourcepacks/')
          ? 'resourcepacks'
          : mKey.startsWith('shaderpacks/')
            ? 'shaderpacks'
            : 'mods';
      if (security.isSystemSkinModName(rec.fileName) || security.isSystemSkinPackName(rec.fileName)) continue;
      const dirPath = path.join(instanceDir, subDir);
      const base = rec.fileName.replace(/\.disabled$/i, '');
      if (fs.existsSync(path.join(dirPath, base)) || fs.existsSync(path.join(dirPath, `${base}.disabled`))) continue;
      issuesFound.push(`Отсутствует файл сборки: ${subDir}/${base}`);
      if (await reDownloadRecord(rec, subDir, base)) {
        restoredFiles.push(base);
        fixesApplied.push(`Восстановлен пропавший файл: ${base}`);
        sendLog?.('INFO', `[AutoRepair] Восстановлен пропавший файл: ${base}`);
      }
    }
  }

  // 4. Ensure all mod dependencies (Modrinth + CurseForge fallback, transitive waves)
  const cleanLoader = String(loader || '').trim().toLowerCase();
  let installedDeps = [];
  if (['fabric', 'quilt', 'forge', 'neoforge'].includes(cleanLoader)) {
    try {
      const depRes = await ensureModDependencies({
        instanceDir,
        mcVersion: version || '',
        loader: cleanLoader,
        extraConfigPath,
        sendLog
      });
      if (depRes?.installedDeps?.length) {
        installedDeps = depRes.installedDeps;
        for (const d of depRes.installedDeps) {
          fixesApplied.push(`Докачана зависимость: ${d.title || d.fileName}`);
        }
      }
    } catch {}
  }

  return { ok: true, issuesFound, fixesApplied, restoredFiles, installedDeps };
}

async function installPvpPackToInstance({ instanceDir, version, loader, modules = [] }) {
  if (!instanceDir || loader === 'vanilla' || loader === 'horizon' || loader === 'bedrock') {
    return { ok: false, installed: [], error: 'PvP mods require Fabric, Quilt, Forge, or NeoForge' };
  }
  const modsDir = path.join(instanceDir, 'mods');
  fs.mkdirSync(modsDir, { recursive: true });
  const installedNames = fs.readdirSync(modsDir).filter((n) => /\.(jar|jar\.disabled)$/i.test(n));

  const catalog = {
    togglesprint: { id: 'LKRpengd', label: 'ToggleSprint' },
    crosshair: { id: 'o1tyE5vJ', label: 'Custom Crosshair Mod' },
    kronhud: { id: 'uDMPYwAN', label: 'KronHUD (Armor / Keystrokes / CPS)' },
    durability: { id: 'WnbN2C6I', label: 'Durability Viewer (Armor & Shield)' },
    totemcounter: { id: 'T9R7YTnA', label: 'TotemCounter' },
    chatheads: { id: 'Wb5oqrBJ', label: 'Chat Heads' },
    viafabricplus: { id: 'rIC2XJV4', label: 'ViaFabricPlus' },
    armorhud: { id: 'LLzI0kbc', label: 'Inventory HUD+' },
    potions: { id: 'x02cBj9Y', label: 'Status Effect Bars' },
    appleskin: { id: 'EsAfCjCV', label: 'AppleSkin' },
    fullbright: { id: 'wdLuzzEP', label: 'Gamma Utils (Fullbright)' },
    nochat: { id: 'qQyHxfxd', label: 'No Chat Reports' },
    culling: { id: 'NNAgCjsB', label: 'Entity Culling' }
  };

  const chosen = Array.isArray(modules) && modules.length > 0 ? modules : Object.keys(catalog);
  const installed = [];
  const skipped = [];
  if (loader === 'fabric') {
    await installModrinthProjectSafe({ instanceDir, projectId: 'P7dR8mSH', mcVersion: version, loader, installedNames });
  }
  for (const key of chosen) {
    const item = catalog[key];
    if (!item) continue;
    const res = await installModrinthProjectSafe({
      instanceDir,
      projectId: item.id,
      mcVersion: version,
      loader,
      installedNames
    });
    if (res?.installed) installed.push(item.label);
    else if (res?.skipped) skipped.push(item.label);
  }
  return { ok: true, installed, skipped };
}

function diagnoseCrashLogs({ instanceDir, rawLogs = '' }) {
  let text = String(rawLogs || '');
  if (instanceDir && fs.existsSync(instanceDir)) {
    const latestLog = path.join(instanceDir, 'logs', 'latest.log');
    if (fs.existsSync(latestLog)) {
      try {
        text += '\n' + readTailText(latestLog, 65536);
      } catch {
        // ignore
      }
    }
    const crashDir = path.join(instanceDir, 'crash-reports');
    if (fs.existsSync(crashDir)) {
      const files = fs.readdirSync(crashDir).filter((f) => f.endsWith('.txt')).sort();
      const newest = files[files.length - 1];
      if (newest) {
        try {
          text += '\n' + readTailText(path.join(crashDir, newest), 49152);
        } catch {
          // ignore
        }
      }
    }
  }

  const issues = [];
  const addIssue = (id, titleRu, titleUk, titleEn, adviceRu, adviceUk, adviceEn, autoFixable = true) => {
    if (!issues.some((x) => x.id === id)) {
      issues.push({ id, titleRu, titleUk, titleEn, adviceRu, adviceUk, adviceEn, autoFixable });
    }
  };

  if (/OutOfMemoryError|Java heap space|GC overhead limit exceeded/i.test(text)) {
    addIssue(
      'oom',
      'Нехватка оперативной памяти (OutOfMemoryError)',
      'Недостатньо оперативної памʼяті (OutOfMemoryError)',
      'Out of Memory (Java Heap Space)',
      'Выделите на 1–2 ГБ больше ОЗУ в настройках сборки и поставьте FerriteCore.',
      'Виділіть на 1–2 ГБ більше ОЗП у налаштуваннях збірки та встановіть FerriteCore.',
      'Increase RAM allocation by 1–2 GB and install FerriteCore.',
      false
    );
  }
  if (/UnsupportedClassVersionError|class file version/i.test(text)) {
    addIssue(
      'java-ver',
      'Неподходящая версия Java для этой версии Minecraft',
      'Невідповідна версія Java для цієї версії Minecraft',
      'Incompatible Java Runtime version',
      'Нажмите «Починить» — лаунчер сбросит неверный путь к Java и автоматически скачает нужную JRE.',
      'Натисніть «Полагодити» — лаунчер автоматично підбере потрібну версію Java.',
      'Click Auto-Fix to reset custom Java path and use the matching Java version.',
      true
    );
  }
  if (/EMFILE: too many open files/i.test(text)) {
    addIssue(
      'emfile',
      'Открыто слишком много файлов при скачивании ресурсов (EMFILE)',
      'Відкрито забагато файлів під час завантаження ресурсів (EMFILE)',
      'Too many concurrent open files (EMFILE)',
      'Потоки загрузки ограничены в новой версии Reit; уменьшите параллельные загрузки до 4 и нажмите «Играть».',
      'Потоки завантаження обмежено; зменшіть паралельні потоки до 4 і натисніть «Грати».',
      'Bounded asset downloads prevent EMFILE; set concurrent downloads to 4.',
      true
    );
  }
  if (/ResolutionException: Modules forge\.installer and jopt\.simple/i.test(text)) {
    addIssue(
      'forge-module',
      'Конфликт модулей ForgeWrapper и jopt.simple',
      'Конфлікт модулів ForgeWrapper та jopt.simple',
      'Forge module resolution conflict',
      'Нажмите «Починить» — сборка очистит старый forge/ кеш и запустится через headless клиент.',
      'Натисніть «Полагодити» — збірка очистить старий кеш forge/ і запуститься чисто.',
      'Click Auto-Fix to clear stale forge wrapper cache.',
      true
    );
  }
  const missingDep = text.match(/Mod\s+([a-zA-Z0-9_-]+)\s+requires\s+([^\n]+)|Requires\s+([a-zA-Z0-9_-]+)\s+/i);
  if (/Missing or unsupported mandatory dependencies|ModResolutionException|requires.*fabric-api|requires any version of/i.test(text)) {
    const hint = missingDep ? missingDep[0].trim().slice(0, 110) : 'Fabric API / зависимый мод';
    addIssue(
      'missing-dep',
      `Отсутствует обязательный мод-зависимость (${hint})`,
      `Відсутній обовʼязковий мод-залежність (${hint})`,
      `Missing required mod dependency (${hint})`,
      'Установите недостающую библиотеку (обычно Fabric API или GeckoLib/Cloth Config) во вкладке «Моды».',
      'Встановіть відсутню бібліотеку (зазвичай Fabric API або GeckoLib) у вкладці «Моди».',
      'Install the missing dependency library (such as Fabric API) in the Mods tab.',
      false
    );
  }
  if (/3221225477|0xC0000005|EXCEPTION_ACCESS_VIOLATION/i.test(text)) {
    addIssue(
      'natives-crash',
      'Аварийное завершение нативных библиотек графики/звука (0xC0000005)',
      'Аварійне завершення нативних бібліотек графіки/звуку (0xC0000005)',
      'Native memory access crash (0xC0000005)',
      'Нажмите «Починить» чтобы пересоздать папку natives/ и сбросить fullscreen.',
      'Натисніть «Полагодити», щоб перестворити теку natives/ і скинути повноекранний режим.',
      'Click Auto-Fix to rebuild natives/ and reset broken fullscreen options.',
      true
    );
  }
  if (/file\s+.*\.json|JsonSyntaxException|MalformedJsonException/i.test(text)) {
    addIssue(
      'bad-config',
      'Повреждённый JSON-конфиг мода в папке config/',
      'Пошкоджений JSON-конфіг мода в теці config/',
      'Corrupted JSON configuration file',
      'Нажмите «Починить» — лаунчер автоматически удалит битые пустые/сломанные JSON-файлы.',
      'Натисніть «Полагодити» — лаунчер видалить пошкоджені JSON-конфіги.',
      'Click Auto-Fix to remove broken JSON config files.',
      true
    );
  }

  return { ok: true, issues, scannedChars: text.length };
}

const SYNCABLE_OPTION_PREFIXES = [
  'lang:',
  'fov:',
  'gamma:',
  'renderDistance:',
  'simulationDistance:',
  'maxFps:',
  'fullscreen:',
  'guiScale:',
  'particles:',
  'entityShadows:',
  'graphicsMode:',
  'clouds:',
  'bobView:',
  'mouseSensitivity:',
  'invertYMouse:',
  'autoJump:',
  'enableVsync:',
  'biomeBlendRadius:',
  'mipmapLevels:',
  'soundCategory_',
  'key_'
];

function isSyncableOptionLine(line) {
  return SYNCABLE_OPTION_PREFIXES.some((p) => line.startsWith(p));
}

function syncGameOptionsAcrossInstances({ gameDir, sourceInstanceDir, targetInstanceDir }) {
  if (!gameDir) return { ok: false, updatedCount: 0 };
  const sharedPath = path.join(gameDir, 'reit-shared-options.txt');
  const instancesRoot = path.join(gameDir, 'instances');
  const syncedMap = new Map();

  const loadSyncableFile = (filePath) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) return 0;
      let added = 0;
      for (const raw of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
        if (isSyncableOptionLine(raw)) {
          const idx = raw.indexOf(':');
          if (idx > 0) {
            syncedMap.set(raw.slice(0, idx + 1), raw);
            added += 1;
          }
        }
      }
      return added;
    } catch {
      return 0;
    }
  };

  loadSyncableFile(sharedPath);
  if (sourceInstanceDir) {
    loadSyncableFile(path.join(sourceInstanceDir, 'options.txt'));
  }

  // If shared options are still empty, auto-seed from the newest instance options.txt or OS default .minecraft/options.txt
  if (syncedMap.size === 0) {
    const candidates = [];
    if (fs.existsSync(instancesRoot)) {
      for (const dir of fs.readdirSync(instancesRoot, { withFileTypes: true })) {
        if (!dir.isDirectory()) continue;
        const p = path.join(instancesRoot, dir.name, 'options.txt');
        if (fs.existsSync(p)) {
          try { candidates.push({ path: p, mtime: fs.statSync(p).mtimeMs || 0 }); } catch {}
        }
      }
      candidates.sort((a, b) => b.mtime - a.mtime);
    }
    for (const c of candidates) {
      if (loadSyncableFile(c.path) > 0) break;
    }
    if (syncedMap.size === 0) {
      const osDefaultMc =
        process.platform === 'win32'
          ? path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), '.minecraft', 'options.txt')
          : process.platform === 'darwin'
            ? path.join(os.homedir(), 'Library', 'Application Support', 'minecraft', 'options.txt')
            : path.join(os.homedir(), '.minecraft', 'options.txt');
      loadSyncableFile(osDefaultMc);
    }
  }

  if (syncedMap.size === 0) return { ok: true, updatedCount: 0 };
  fs.mkdirSync(gameDir, { recursive: true });
  fs.writeFileSync(sharedPath, Array.from(syncedMap.values()).join('\n') + '\n', 'utf8');

  const applyToInstance = (instDir) => {
    fs.mkdirSync(instDir, { recursive: true });
    const optFile = path.join(instDir, 'options.txt');
    const existingLines = fs.existsSync(optFile)
      ? fs.readFileSync(optFile, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0)
      : [];
    const resultMap = new Map();
    const nonSyncLines = [];
    for (const l of existingLines) {
      if (isSyncableOptionLine(l)) {
        const idx = l.indexOf(':');
        if (idx > 0) resultMap.set(l.slice(0, idx + 1), l);
      } else {
        nonSyncLines.push(l);
      }
    }
    for (const [k, v] of syncedMap.entries()) {
      resultMap.set(k, v);
    }
    fs.writeFileSync(
      optFile,
      [...nonSyncLines, ...Array.from(resultMap.values())].join('\n') + '\n',
      'utf8'
    );
  };

  let updatedCount = 0;
  const touched = new Set();
  if (targetInstanceDir) {
    const resolvedTarget = path.resolve(targetInstanceDir);
    if (!sourceInstanceDir || resolvedTarget !== path.resolve(sourceInstanceDir)) {
      applyToInstance(resolvedTarget);
      touched.add(resolvedTarget);
      updatedCount += 1;
    }
  }
  if (fs.existsSync(instancesRoot)) {
    for (const dir of fs.readdirSync(instancesRoot, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue;
      const instDir = path.resolve(path.join(instancesRoot, dir.name));
      if (touched.has(instDir)) continue;
      if (sourceInstanceDir && instDir === path.resolve(sourceInstanceDir)) continue;
      applyToInstance(instDir);
      updatedCount += 1;
    }
  }
  return { ok: true, updatedCount, keysCount: syncedMap.size };
}

const SOURCES_MANIFEST_FILE = '.reit-sources.json';
const ARCHIVE_SUBDIRS = ['mods', 'resourcepacks', 'shaderpacks'];
const MAX_CUSTOM_CLOUD_BYTES = 14 * 1024 * 1024;

function inferAssetSourceFromUrl(rawUrl) {
  const u = String(rawUrl || '').toLowerCase();
  if (u.includes('modrinth.com')) return 'modrinth';
  if (u.includes('forgecdn.net') || u.includes('curseforge.com')) return 'curseforge';
  if (u.includes('github.com') || u.includes('githubusercontent.com')) return 'horizon';
  return 'modrinth';
}

function readSourcesManifest(instanceDir) {
  try {
    const p = path.join(instanceDir, SOURCES_MANIFEST_FILE);
    if (!fs.existsSync(p)) return {};
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeSourcesManifest(instanceDir, map) {
  try {
    fs.mkdirSync(instanceDir, { recursive: true });
    fs.writeFileSync(path.join(instanceDir, SOURCES_MANIFEST_FILE), JSON.stringify(map, null, 2), 'utf8');
  } catch {
    // non-fatal metadata write
  }
}

const ARCHIVE_META_CACHE = new Map();
const ENRICH_SHA1_SKIP_SET = new Set();

function inferVersionsFromFilename(fileName) {
  const stem = String(fileName || '').replace(/\.(jar|zip|hmod|hnmod|wasm)(\.disabled)?$/i, '');
  const mcMatch = stem.match(/(?:^|[-_+a-z])(1\.\d+(?:\.\d+)?|2\d\.\d+(?:\.\d+)?)/i);
  const mcVersion = mcMatch ? mcMatch[1] : '';
  let modVersion = '';
  const cleaned = mcMatch ? stem.replace(mcMatch[1], '') : stem;
  const verMatches = cleaned.match(/(\d+(?:\.\d+){1,3})/g);
  if (verMatches && verMatches.length > 0) {
    modVersion = verMatches[verMatches.length - 1];
  }
  const titleGuess = stem
    .replace(/[-_+]?(?:mc)?1\.\d+(?:\.\d+)?/gi, '')
    .replace(/[-_+](?:fabric|forge|neoforge|quilt|paper|spigot|bukkit|universal|all)$/gi, '')
    .replace(/[-_+]+v?\d+(?:\.\d+)*(?:[-+._a-z0-9]*)?$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return { titleGuess, mcVersion, modVersion };
}

function parseAssetArchiveMetadata(fullPath, fileName) {
  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch {
    return {};
  }
  const cacheKey = `${fullPath}:${stat.size}:${Math.floor(stat.mtimeMs)}`;
  if (ARCHIVE_META_CACHE.has(cacheKey)) return ARCHIVE_META_CACHE.get(cacheKey);

  const fallback = inferVersionsFromFilename(fileName);
  const meta = {
    title: '',
    modVersion: fallback.modVersion || '',
    mcVersion: fallback.mcVersion || '',
    loader: '',
    iconUrl: ''
  };

  try {
    const lower = String(fileName || '').toLowerCase().replace(/\.disabled$/, '');
    if (stat.isFile() && /\.(jar|zip)$/i.test(lower) && stat.size > 0 && stat.size < 45 * 1024 * 1024) {
      const zip = getAdmZip()(fullPath);
      const readTextEntry = (entryName) => {
        const entry = zip.getEntry(entryName);
        if (!entry || entry.isDirectory) return '';
        return entry.getData().toString('utf8');
      };
      const readPngDataUrl = (entryName) => {
        if (!entryName) return '';
        const clean = String(entryName).replace(/^\/+/, '');
        const entry = zip.getEntry(clean) || zip.getEntries().find((e) => e.entryName.toLowerCase() === clean.toLowerCase());
        if (!entry || entry.isDirectory) return '';
        const buf = entry.getData();
        if (buf.length > 64 && buf.length < 65536 && buf[0] === 0x89 && buf[1] === 0x50) {
          return `data:image/png;base64,${buf.toString('base64')}`;
        }
        return '';
      };

      const fabricRaw = readTextEntry('fabric.mod.json');
      if (fabricRaw) {
        try {
          const fm = JSON.parse(fabricRaw);
          if (fm?.name) meta.title = String(fm.name).slice(0, 80);
          if (fm?.version && !/^\$\{/.test(String(fm.version))) meta.modVersion = String(fm.version).slice(0, 40);
          const mcDep = fm?.depends?.minecraft;
          if (typeof mcDep === 'string') {
            const mv = mcDep.match(/1\.\d+(?:\.\d+)?|2\d\.\d+(?:\.\d+)?/);
            if (mv) meta.mcVersion = mv[0];
          } else if (Array.isArray(mcDep) && mcDep[0]) {
            const mv = String(mcDep[0]).match(/1\.\d+(?:\.\d+)?|2\d\.\d+(?:\.\d+)?/);
            if (mv) meta.mcVersion = mv[0];
          }
          meta.loader = 'Fabric';
          if (typeof fm?.icon === 'string') meta.iconUrl = readPngDataUrl(fm.icon);
        } catch {}
      }

      if (!meta.title) {
        const tomlRaw = readTextEntry('META-INF/neoforge.mods.toml') || readTextEntry('META-INF/mods.toml');
        if (tomlRaw) {
          const dn = tomlRaw.match(/displayName\s*=\s*["']([^"'\n]+)["']/);
          const ver = tomlRaw.match(/(?:^|\n)\s*version\s*=\s*["']([^"'\n]+)["']/);
          const logo = tomlRaw.match(/logoFile\s*=\s*["']([^"'\n]+)["']/);
          const vr = tomlRaw.match(/versionRange\s*=\s*["']\[?([^"'\],\n]+)/);
          if (dn && !/\$\{/.test(dn[1])) meta.title = dn[1].trim().slice(0, 80);
          if (ver && !/\$\{/.test(ver[1])) meta.modVersion = ver[1].trim().slice(0, 40);
          if (vr && /\d+\.\d+/.test(vr[1])) {
            const mv = vr[1].match(/\d+\.\d+(?:\.\d+)?/);
            if (mv) meta.mcVersion = mv[0];
          }
          meta.loader = tomlRaw.includes('neoforge') ? 'NeoForge' : 'Forge';
          if (logo?.[1]) meta.iconUrl = readPngDataUrl(logo[1].trim());
        }
      }

      if (!meta.title) {
        const mcmodRaw = readTextEntry('mcmod.info');
        if (mcmodRaw) {
          try {
            const arr = JSON.parse(mcmodRaw);
            const first = Array.isArray(arr) ? arr[0] : arr?.modList?.[0];
            if (first?.name) meta.title = String(first.name).slice(0, 80);
            if (first?.version && !/\$\{/.test(String(first.version))) meta.modVersion = String(first.version).slice(0, 40);
            if (first?.mcversion && /\d+\.\d+/.test(String(first.mcversion))) meta.mcVersion = String(first.mcversion);
            if (first?.logoFile) meta.iconUrl = readPngDataUrl(first.logoFile);
            meta.loader = 'Forge';
          } catch {}
        }
      }

      if (!meta.title) {
        const plugRaw = readTextEntry('paper-plugin.yml') || readTextEntry('plugin.yml');
        if (plugRaw) {
          const nm = plugRaw.match(/^name\s*:\s*(.+)$/m);
          const pv = plugRaw.match(/^version\s*:\s*(.+)$/m);
          const api = plugRaw.match(/^api-version\s*:\s*(.+)$/m);
          if (nm) meta.title = nm[1].replace(/^['"]|['"]$/g, '').trim().slice(0, 80);
          if (pv) meta.modVersion = pv[1].replace(/^['"]|['"]$/g, '').trim().slice(0, 40);
          if (api && /\d+\.\d+/.test(api[1])) meta.mcVersion = api[1].replace(/^['"]|['"]$/g, '').trim();
          meta.loader = 'Plugin';
        }
      }

      if (!meta.iconUrl) {
        meta.iconUrl = readPngDataUrl('pack.png') || readPngDataUrl('icon.png') || readPngDataUrl('logo.png');
      }
    }
  } catch {
    // fallback cleanly to filename parsing
  }

  if (!meta.title) meta.title = fallback.titleGuess || fileName.replace(/\.(jar|zip|hmod|hnmod|wasm)(\.disabled)?$/i, '');
  if (ARCHIVE_META_CACHE.size > 500) ARCHIVE_META_CACHE.clear();
  ARCHIVE_META_CACHE.set(cacheKey, meta);
  return meta;
}

function enrichAssetList(rootDir, subDir, items) {
  if (!Array.isArray(items) || items.length === 0) return items || [];
  const manifest = readSourcesManifest(rootDir);
  const cleanSub = ARCHIVE_SUBDIRS.includes(subDir) ? subDir : (subDir === 'plugins' ? 'plugins' : 'mods');
  return items.map((item) => {
    const baseName = String(item.fileName || '').replace(/\.disabled$/i, '');
    const key = `${cleanSub}/${baseName.toLowerCase()}`;
    const altKey = `mods/${baseName.toLowerCase()}`;
    const rec = manifest[key] || manifest[altKey] || {};
    const fullPath = path.join(rootDir, cleanSub, item.fileName);
    const parsed = parseAssetArchiveMetadata(fullPath, item.fileName);
    return {
      ...item,
      title: rec.title || parsed.title || item.displayName,
      iconUrl: rec.iconUrl || parsed.iconUrl || undefined,
      modVersion: rec.modVersion || parsed.modVersion || undefined,
      mcVersion: rec.mcVersion || parsed.mcVersion || undefined,
      loader: rec.loader || parsed.loader || undefined,
      ...(rec.projectId ? { projectId: rec.projectId } : {}),
      ...(rec.source ? { source: rec.source } : {})
    };
  });
}

async function enrichAssetsWithModrinth(rootDir, subDir, items) {
  const initial = enrichAssetList(rootDir, subDir, items);
  if (!initial.length) return initial;
  const cleanSub = ARCHIVE_SUBDIRS.includes(subDir) ? subDir : (subDir === 'plugins' ? 'plugins' : 'mods');
  const manifest = readSourcesManifest(rootDir);
  const missingSha1ToItem = new Map();
  for (const item of initial) {
    if (item.iconUrl && item.title && item.modVersion && item.mcVersion) continue;
    const fullPath = path.join(rootDir, cleanSub, item.fileName);
    try {
      const stat = fs.statSync(fullPath);
      if (!stat.isFile() || stat.size > 45 * 1024 * 1024) continue;
      const skipKey = `${fullPath}:${stat.size}:${Math.floor(stat.mtimeMs)}`;
      if (ENRICH_SHA1_SKIP_SET.has(skipKey)) continue;
      const sha1 = crypto.createHash('sha1').update(fs.readFileSync(fullPath)).digest('hex').toLowerCase();
      missingSha1ToItem.set(sha1, { item, fullPath, skipKey });
    } catch {}
  }
  if (missingSha1ToItem.size === 0) return initial;

  try {
    const versionMap = await lookupModrinthBySha1(Array.from(missingSha1ToItem.keys()));
    const lookupSucceeded = versionMap && typeof versionMap === 'object' && Object.keys(versionMap).length > 0;
    const projIds = Array.from(
      new Set(
        Object.values(versionMap)
          .map((v) => v?.project_id)
          .filter(Boolean)
      )
    );
    const projectById = new Map();
    if (projIds.length > 0) {
      const qs = new URLSearchParams({ ids: JSON.stringify(projIds) });
      const projects = await httpGetJson(`https://api.modrinth.com/v2/projects?${qs.toString()}`).catch(() => []);
      if (Array.isArray(projects)) {
        for (const p of projects) {
          if (p?.id) projectById.set(p.id, p);
        }
      }
    }

    let dirty = false;
    for (const [sha1, { item, skipKey }] of missingSha1ToItem.entries()) {
      const ver = versionMap[sha1];
      if (!ver) {
        if (lookupSucceeded) ENRICH_SHA1_SKIP_SET.add(skipKey);
        continue;
      }
      const proj = ver.project_id ? projectById.get(ver.project_id) : null;
      const fileObj = (ver.files || []).find((f) => f.hashes?.sha1?.toLowerCase() === sha1) || ver.files?.[0];
      const baseName = String(item.fileName || '').replace(/\.disabled$/i, '');
      const mKey = `${cleanSub}/${baseName.toLowerCase()}`;
      const existing = manifest[mKey] || {};
      const mcVers = Array.isArray(ver.game_versions) && ver.game_versions.length > 0
        ? (ver.game_versions.length > 2 ? `${ver.game_versions[0]}–${ver.game_versions[ver.game_versions.length - 1]}` : ver.game_versions.join(', '))
        : (existing.mcVersion || item.mcVersion || '');
      manifest[mKey] = {
        ...existing,
        subDir: cleanSub,
        fileName: baseName,
        source: 'modrinth',
        ...(fileObj?.url ? { url: fileObj.url } : {}),
        ...(ver.project_id ? { projectId: String(ver.project_id) } : {}),
        ...(proj?.title ? { title: String(proj.title) } : existing.title ? { title: existing.title } : {}),
        ...(proj?.icon_url ? { iconUrl: String(proj.icon_url) } : existing.iconUrl ? { iconUrl: existing.iconUrl } : {}),
        ...(ver.version_number ? { modVersion: String(ver.version_number) } : existing.modVersion ? { modVersion: existing.modVersion } : {}),
        ...(mcVers ? { mcVersion: mcVers } : {}),
        ...(Array.isArray(ver.loaders) && ver.loaders[0] ? { loader: String(ver.loaders[0]) } : {}),
        updatedAt: new Date().toISOString()
      };
      dirty = true;
    }
    if (dirty) writeSourcesManifest(rootDir, manifest);
  } catch {
    // non-fatal online enrichment fallback
  }
  return enrichAssetList(rootDir, subDir, items);
}

function recordInstalledAssetSource(instanceDir, subDir, fileName, meta = {}) {
  if (!instanceDir || !fileName) return;
  const cleanSub = ARCHIVE_SUBDIRS.includes(subDir) ? subDir : (subDir === 'plugins' ? 'plugins' : 'mods');
  const baseName = String(fileName).replace(/\.disabled$/i, '');
  if (!baseName) return;
  const url = typeof meta.url === 'string' ? meta.url : '';
  if (!url && !meta.title && !meta.iconUrl && !meta.modVersion && !meta.mcVersion) return;
  const map = readSourcesManifest(instanceDir);
  const key = `${cleanSub}/${baseName.toLowerCase()}`;
  const prev = map[key] || {};
  map[key] = {
    ...prev,
    subDir: cleanSub,
    fileName: baseName,
    source: meta.source || (url ? inferAssetSourceFromUrl(url) : prev.source || 'local'),
    ...(url ? { url } : prev.url ? { url: prev.url } : {}),
    ...(meta.projectId ? { projectId: String(meta.projectId) } : {}),
    ...(meta.title ? { title: String(meta.title) } : {}),
    ...(meta.iconUrl ? { iconUrl: String(meta.iconUrl) } : {}),
    ...(meta.modVersion ? { modVersion: String(meta.modVersion) } : {}),
    ...(meta.mcVersion ? { mcVersion: String(meta.mcVersion) } : {}),
    ...(meta.loader ? { loader: String(meta.loader) } : {}),
    updatedAt: new Date().toISOString()
  };
  writeSourcesManifest(instanceDir, map);
}

function deleteInstanceDir({ instanceId, gameDir }) {
  const cleanId = security.sanitizeSingleSegment(instanceId, '');
  if (!cleanId || !gameDir) return { ok: false, error: 'Не указан ID сборки или папка игры' };
  const instancesRoot = path.join(path.resolve(gameDir), 'instances');
  const targetDir = security.safeResolveInside(instancesRoot, cleanId);
  if (!fs.existsSync(targetDir)) {
    return { ok: true, deleted: false };
  }
  try {
    fs.rmSync(targetDir, { recursive: true, force: true });
    return { ok: true, deleted: true };
  } catch (err) {
    const code = err?.code || '';
    if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES') {
      return {
        ok: false,
        error: 'Папка сборки занята запущенной игрой или другим процессом. Закройте игру и попробуйте снова.'
      };
    }
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function lookupModrinthBySha1(hashes) {
  if (!Array.isArray(hashes) || hashes.length === 0) return {};
  const resultMap = {};
  for (let i = 0; i < hashes.length; i += 100) {
    const batch = hashes.slice(i, i + 100);
    try {
      const resp = await postJson('https://api.modrinth.com/v2/version_files', {
        hashes: batch,
        algorithm: 'sha1'
      });
      if (resp && typeof resp === 'object') {
        Object.assign(resultMap, resp);
      }
    } catch {
      // network unavailable or offline — treat unresolved hashes safely as custom files
    }
  }
  return resultMap;
}

async function snapshotInstanceForCloud({ instanceDir, instanceMeta }) {
  if (!instanceMeta || !instanceMeta.id) {
    return { ok: false, error: 'Не переданы метаданные сборки' };
  }
  const sourceManifest = instanceDir && fs.existsSync(instanceDir) ? readSourcesManifest(instanceDir) : {};
  const diskFiles = [];

  if (instanceDir && fs.existsSync(instanceDir)) {
    for (const subDir of ARCHIVE_SUBDIRS) {
      const dirPath = path.join(instanceDir, subDir);
      if (!fs.existsSync(dirPath)) continue;
      const extRe =
        subDir === 'mods'
          ? /\.(jar|hmod|hnmod|wasm|zip)(\.disabled)?$/i
          : /\.(zip|jar)(\.disabled)?$/i;
      let entries = [];
      try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isFile() || !extRe.test(entry.name)) continue;
        const fullPath = path.join(dirPath, entry.name);
        const enabled = !entry.name.endsWith('.disabled');
        const baseName = entry.name.replace(/\.disabled$/i, '');
        if (security.isBlockedExecutableName(baseName)) continue;
        if (security.isSystemSkinModName(baseName) || security.isSystemSkinPackName(baseName)) continue;
        let sizeBytes = 0;
        try {
          sizeBytes = fs.statSync(fullPath).size;
        } catch {
          continue;
        }
        const manifestKey = `${subDir}/${baseName.toLowerCase()}`;
        const recorded = sourceManifest[manifestKey];
        diskFiles.push({ subDir, fullPath, baseName, enabled, sizeBytes, recorded });
      }
    }
  }

  // Batch SHA-1 lookup on Modrinth for files lacking a local catalog record (e.g. legacy pre-update installs)
  const unknownSha1Entries = [];
  const fileSha1Map = new Map();
  for (const item of diskFiles) {
    if (item.recorded && item.recorded.url) continue;
    try {
      const buf = fs.readFileSync(item.fullPath);
      const sha1 = crypto.createHash('sha1').update(buf).digest('hex').toLowerCase();
      fileSha1Map.set(item.fullPath, sha1);
      unknownSha1Entries.push(sha1);
    } catch {
      // ignore unreadable
    }
  }
  const modrinthHits = await lookupModrinthBySha1(Array.from(new Set(unknownSha1Entries)));

  const items = [];
  let catalogCount = 0;
  let customFileCount = 0;
  let totalCustomEncodedBytes = 0;

  for (const item of diskFiles) {
    if (item.recorded && item.recorded.url) {
      items.push({
        subDir: item.subDir,
        fileName: item.baseName,
        enabled: item.enabled,
        kind: 'catalog',
        source: item.recorded.source || inferAssetSourceFromUrl(item.recorded.url),
        ...(item.recorded.projectId ? { projectId: item.recorded.projectId } : {}),
        ...(item.recorded.title ? { title: item.recorded.title } : {}),
        url: item.recorded.url,
        sizeBytes: item.sizeBytes
      });
      catalogCount += 1;
      continue;
    }

    const sha1 = fileSha1Map.get(item.fullPath);
    const mrVer = sha1 ? modrinthHits[sha1] : null;
    const mrFile =
      mrVer && Array.isArray(mrVer.files)
        ? mrVer.files.find((f) => f.hashes?.sha1?.toLowerCase() === sha1) || mrVer.files.find((f) => f.primary) || mrVer.files[0]
        : null;
    if (mrVer && mrFile?.url) {
      items.push({
        subDir: item.subDir,
        fileName: item.baseName,
        enabled: item.enabled,
        kind: 'catalog',
        source: 'modrinth',
        ...(mrVer.project_id ? { projectId: String(mrVer.project_id) } : {}),
        url: mrFile.url,
        sizeBytes: item.sizeBytes
      });
      catalogCount += 1;
      continue;
    }

    // Custom / non-catalog file — store actual file payload (never Minecraft assets)
    let rawBuf;
    try {
      rawBuf = fs.readFileSync(item.fullPath);
    } catch {
      continue;
    }
    const gz = zlib.gzipSync(rawBuf);
    const useGzip = gz.length < rawBuf.length;
    const dataBase64 = (useGzip ? gz : rawBuf).toString('base64');
    totalCustomEncodedBytes += dataBase64.length;
    if (totalCustomEncodedBytes > MAX_CUSTOM_CLOUD_BYTES) {
      return {
        ok: false,
        error: `Сторонние файлы сборки (вне Modrinth/CurseForge) превышают лимит облака (~14 МБ). Удалите самые тяжёлые пользовательские файлы или сохраните их локально.`
      };
    }
    items.push({
      subDir: item.subDir,
      fileName: item.baseName,
      enabled: item.enabled,
      kind: 'file',
      source: 'custom',
      sizeBytes: item.sizeBytes,
      encoding: useGzip ? 'gzip+base64' : 'base64',
      dataBase64
    });
    customFileCount += 1;
  }

  return {
    ok: true,
    archive: {
      id: String(instanceMeta.id),
      name: String(instanceMeta.name || 'Modpack'),
      version: String(instanceMeta.version || '1.21.4'),
      ...(instanceMeta.versionType ? { versionType: String(instanceMeta.versionType) } : {}),
      loader: instanceMeta.loader || 'vanilla',
      ...(instanceMeta.loaderVersion ? { loaderVersion: String(instanceMeta.loaderVersion) } : {}),
      ramMb: Number(instanceMeta.ramMb) || 4096,
      width: Number(instanceMeta.width) || 1280,
      height: Number(instanceMeta.height) || 720,
      jvmArgs: String(instanceMeta.jvmArgs || ''),
      ...(instanceMeta.notes ? { notes: String(instanceMeta.notes) } : {}),
      ...(instanceMeta.bedrockMode ? { bedrockMode: instanceMeta.bedrockMode } : {}),
      items,
      catalogCount,
      customFileCount,
      archivedAt: new Date().toISOString()
    }
  };
}

async function resolveModrinthFallbackUrl(projectId, mcVersion, loader) {
  if (!projectId) return null;
  try {
    const qs = new URLSearchParams();
    if (loader && loader !== 'vanilla' && loader !== 'horizon' && loader !== 'bedrock') {
      qs.set('loaders', JSON.stringify([loader]));
    }
    if (mcVersion) qs.set('game_versions', JSON.stringify([mcVersion]));
    let list = await httpGetJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version?${qs.toString()}`);
    if (!Array.isArray(list) || list.length === 0) {
      list = await httpGetJson(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version`);
    }
    if (!Array.isArray(list) || list.length === 0) return null;
    const first = list[0];
    const file = (first.files || []).find((f) => f.primary) || first.files?.[0];
    return file?.url || null;
  } catch {
    return null;
  }
}

async function restoreInstanceFromCloud({ archive, instanceId, gameDir, sendLog, sendProgress }) {
  if (!archive || !gameDir) {
    return { ok: false, error: 'Отсутствуют данные облачной сборки' };
  }
  const safeId = security.sanitizeSingleSegment(instanceId || archive.id, `cloud-${Date.now().toString(36)}`);
  const instancesRoot = path.join(path.resolve(gameDir), 'instances');
  const instanceRoot = security.safeResolveInside(instancesRoot, safeId);
  for (const subDir of ARCHIVE_SUBDIRS) {
    fs.mkdirSync(path.join(instanceRoot, subDir), { recursive: true });
  }

  const items = Array.isArray(archive.items) ? archive.items : [];
  const total = Math.max(1, items.length);
  let completed = 0;
  let restoredCount = 0;
  const failedItems = [];

  for (const item of items) {
    const cleanSub = ARCHIVE_SUBDIRS.includes(item?.subDir) ? item.subDir : 'mods';
    const baseName = security.sanitizeSingleSegment(String(item?.fileName || '').replace(/\.disabled$/i, ''), '');
    if (!baseName || security.isBlockedExecutableName(baseName) || security.isSystemSkinModName(baseName) || security.isSystemSkinPackName(baseName)) {
      completed += 1;
      continue;
    }
    const diskName = item.enabled === false ? `${baseName}.disabled` : baseName;
    const destPath = security.safeResolveInside(path.join(instanceRoot, cleanSub), diskName);

    try {
      if (item.kind === 'file' && typeof item.dataBase64 === 'string') {
        const rawEncoded = Buffer.from(item.dataBase64, 'base64');
        const outBuf = item.encoding === 'gzip+base64' ? zlib.gunzipSync(rawEncoded) : rawEncoded;
        fs.writeFileSync(destPath, outBuf);
        restoredCount += 1;
      } else if (item.kind === 'catalog') {
        let dlUrl = typeof item.url === 'string' ? item.url : '';
        if (dlUrl) {
          try {
            security.assertTrustedModCdnUrl(dlUrl);
            await downloadFile(dlUrl, destPath);
          } catch {
            dlUrl = '';
          }
        }
        if (!dlUrl && item.source === 'modrinth' && item.projectId) {
          const fallbackUrl = await resolveModrinthFallbackUrl(item.projectId, archive.version, archive.loader);
          if (fallbackUrl) {
            security.assertTrustedModCdnUrl(fallbackUrl);
            await downloadFile(fallbackUrl, destPath);
            dlUrl = fallbackUrl;
          }
        }
        if (dlUrl && fs.existsSync(destPath)) {
          recordInstalledAssetSource(instanceRoot, cleanSub, baseName, {
            url: dlUrl,
            source: item.source,
            projectId: item.projectId,
            title: item.title
          });
          restoredCount += 1;
        } else {
          failedItems.push(baseName);
        }
      }
    } catch {
      failedItems.push(baseName);
    }

    completed += 1;
    sendProgress?.({ task: completed, total, type: 'cloud-restore' });
  }

  sendLog?.('INFO', `[Reit Cloud] Сборка «${archive.name}» восстановлена (${restoredCount}/${items.length})`);
  return { ok: true, instanceId: safeId, restoredCount, failedItems };
}

const MAX_CLOUD_WORLD_ZIP_B64 = 28 * 1024 * 1024;

function packWorldToZipPayload(instanceDir, worldName) {
  const safeWorld = security.sanitizeSingleSegment(worldName, '');
  if (!safeWorld || !instanceDir) return { ok: false, error: 'Не указано имя мира' };
  const savesDir = path.join(instanceDir, 'saves');
  const worldDir = security.safeResolveInside(savesDir, safeWorld);
  if (!fs.existsSync(worldDir)) return { ok: false, error: `Мир «${safeWorld}» не найден на диске` };

  const AdmZip = getAdmZip();
  const zip = new AdmZip();
  let sizeBytes = 0;

  const walkAdd = (dir, relBase) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.toLowerCase() === 'session.lock') continue;
      const full = path.join(dir, entry.name);
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walkAdd(full, rel);
      } else if (entry.isFile()) {
        try {
          const buf = fs.readFileSync(full);
          sizeBytes += buf.length;
          zip.addFile(rel, buf);
        } catch {
          // ignore locked/unreadable temp file
        }
      }
    }
  };
  walkAdd(worldDir, '');

  const zipBuffer = zip.toBuffer();
  const zipBase64 = zipBuffer.toString('base64');
  if (zipBase64.length > MAX_CLOUD_WORLD_ZIP_B64) {
    return {
      ok: false,
      error: `Мир «${safeWorld}» слишком большой (${(zipBuffer.length / (1024 * 1024)).toFixed(1)} МБ сжатый архив, лимит ~21 МБ).`
    };
  }

  let iconDataUrl;
  try {
    const iconPath = path.join(worldDir, 'icon.png');
    if (fs.existsSync(iconPath)) {
      const ibuf = fs.readFileSync(iconPath);
      if (ibuf.length > 0 && ibuf.length <= 65536) {
        iconDataUrl = `data:image/png;base64,${ibuf.toString('base64')}`;
      }
    }
  } catch {}

  return {
    ok: true,
    worldName: safeWorld,
    zipBuffer,
    zipBase64,
    sizeBytes,
    compressedBytes: zipBuffer.length,
    iconDataUrl
  };
}

async function googleDriveSaveWorldBlob({ accessToken, refreshToken, driveFileId, fileName, jsonText, extraConfigPath }) {
  let token = accessToken;
  const createMultipart = (tok) => {
    const boundary = `ReitWorldBoundary${crypto.randomBytes(8).toString('hex')}`;
    const meta = JSON.stringify({ name: fileName, parents: ['appDataFolder'] });
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${jsonText}\r\n--${boundary}--`;
    return httpsRawRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': `multipart/related; boundary=${boundary}`
      },
      body
    });
  };
  const patchExisting = (tok, id) =>
    httpsRawRequest(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tok}`,
        'Content-Type': 'application/json; charset=UTF-8'
      },
      body: jsonText
    });

  let res = driveFileId ? await patchExisting(token, driveFileId) : await createMultipart(token);
  if (res.statusCode === 401 && refreshToken) {
    const refreshed = await refreshGoogleAccessToken({ refreshToken, extraConfigPath }).catch(() => null);
    if (refreshed) {
      token = refreshed;
      res = driveFileId ? await patchExisting(token, driveFileId) : await createMultipart(token);
    }
  }
  if (res.statusCode === 404 && driveFileId) {
    res = await createMultipart(token);
  }
  if (res.statusCode === 401) {
    return { ok: false, authExpired: true, error: 'Google Drive HTTP 401' };
  }
  if (res.statusCode >= 400) {
    return { ok: false, error: `Google Drive world HTTP ${res.statusCode}` };
  }
  const saved = JSON.parse(res.text || '{}');
  return { ok: true, fileId: saved.id || driveFileId || '', accessToken: token };
}

async function uploadWorldToClouds({ instanceDir, instanceMeta, worldName, mirrors = [], existingRecord, extraConfigPath }) {
  const packed = packWorldToZipPayload(instanceDir, worldName);
  if (!packed.ok) return { ok: false, error: packed.error, okProviders: [], authExpiredProviders: [] };

  const worldId =
    existingRecord?.worldId ||
    `w-${crypto.createHash('sha1').update(`${instanceMeta?.id || 'inst'}:${packed.worldName}`).digest('hex').slice(0, 12)}`;
  const savedAt = new Date().toISOString();
  const blobFileName = `reit-world-${worldId}.json`;
  const blobJson = JSON.stringify({
    schemaVersion: 1,
    worldId,
    worldName: packed.worldName,
    sourceInstanceId: String(instanceMeta?.id || ''),
    sourceInstanceName: String(instanceMeta?.name || ''),
    mcVersion: String(instanceMeta?.version || ''),
    loader: String(instanceMeta?.loader || 'vanilla'),
    savedAt,
    zipBase64: packed.zipBase64
  });

  const okProviders = [];
  const authExpiredProviders = [];
  const errors = [];
  const updatedMirrors = {};
  let driveFileId = existingRecord?.driveFileId || '';

  for (const m of Array.isArray(mirrors) ? mirrors : []) {
    if (!m || !m.provider) continue;
    if (m.provider === 'google' && !m.driveDenied && (m.accessToken || m.refreshToken)) {
      const r = await googleDriveSaveWorldBlob({
        accessToken: m.accessToken || '',
        refreshToken: m.refreshToken || '',
        driveFileId,
        fileName: blobFileName,
        jsonText: blobJson,
        extraConfigPath
      }).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
      if (r.ok) {
        okProviders.push('google');
        driveFileId = r.fileId || driveFileId;
        updatedMirrors.google = { ...m, accessToken: r.accessToken || m.accessToken };
      } else {
        if (r.authExpired || /401/.test(r.error || '')) authExpiredProviders.push('google');
        if (r.error) errors.push(`google: ${r.error}`);
      }
    }
  }

  if (okProviders.length === 0) {
    return {
      ok: false,
      error: errors[0] || 'Нет активного облака для сохранения мира',
      okProviders,
      authExpiredProviders,
      updatedMirrors,
      errors
    };
  }

  return {
    ok: true,
    okProviders,
    authExpiredProviders,
    updatedMirrors,
    record: {
      worldId,
      worldName: packed.worldName,
      sourceInstanceId: String(instanceMeta?.id || ''),
      sourceInstanceName: String(instanceMeta?.name || ''),
      mcVersion: String(instanceMeta?.version || ''),
      loader: String(instanceMeta?.loader || 'vanilla'),
      sizeBytes: packed.sizeBytes,
      compressedBytes: packed.compressedBytes,
      ...(packed.iconDataUrl ? { iconDataUrl: packed.iconDataUrl } : {}),
      ...(driveFileId ? { driveFileId } : {}),
      savedAt
    }
  };
}

async function restoreWorldFromClouds({ record, targetInstanceDir, targetWorldName, mirrors = [], extraConfigPath }) {
  if (!record || !targetInstanceDir) {
    return { ok: false, error: 'Не указаны данные облачного мира или целевая сборка' };
  }
  const blobFileName = `reit-world-${record.worldId}.json`;
  let payloadText = '';
  const errors = [];

  const ggMirror = (mirrors || []).find((m) => m?.provider === 'google' && !m.driveDenied && (m.accessToken || m.refreshToken));
  if (!payloadText && ggMirror && record.driveFileId) {
    try {
      let token = ggMirror.accessToken || '';
      const fetchDrive = (tok) =>
        httpsRawRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(record.driveFileId)}?alt=media`, {
          headers: { Authorization: `Bearer ${tok}` }
        });
      let dRes = token ? await fetchDrive(token) : { statusCode: 401, text: '' };
      if (dRes.statusCode === 401 && ggMirror.refreshToken) {
        const refreshed = await refreshGoogleAccessToken({ refreshToken: ggMirror.refreshToken, extraConfigPath }).catch(() => null);
        if (refreshed) {
          token = refreshed;
          dRes = await fetchDrive(token);
        }
      }
      if (dRes.statusCode < 400 && dRes.text) {
        payloadText = dRes.text;
      } else {
        errors.push(`Google Drive HTTP ${dRes.statusCode}`);
      }
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }

  if (!payloadText) {
    return { ok: false, error: errors[0] || 'Не удалось скачать мир из облака' };
  }

  let parsed;
  try {
    parsed = JSON.parse(payloadText);
  } catch {
    return { ok: false, error: 'Повреждён файл облачного мира' };
  }
  if (!parsed?.zipBase64) {
    return { ok: false, error: 'Архив мира пуст' };
  }

  const savesDir = path.join(targetInstanceDir, 'saves');
  fs.mkdirSync(savesDir, { recursive: true });
  const baseName = security.sanitizeSingleSegment(targetWorldName || record.worldName || 'World', 'CloudWorld');
  let finalName = baseName;
  let finalDir = security.safeResolveInside(savesDir, finalName);
  if (fs.existsSync(finalDir)) {
    finalName = security.sanitizeSingleSegment(`${baseName} (Cloud)`, 'CloudWorld');
    finalDir = security.safeResolveInside(savesDir, finalName);
    let idx = 2;
    while (fs.existsSync(finalDir) && idx < 50) {
      finalName = security.sanitizeSingleSegment(`${baseName} (Cloud ${idx})`, `CloudWorld_${idx}`);
      finalDir = security.safeResolveInside(savesDir, finalName);
      idx += 1;
    }
  }
  fs.mkdirSync(finalDir, { recursive: true });

  const AdmZip = getAdmZip();
  const zip = new AdmZip(Buffer.from(parsed.zipBase64, 'base64'));
  for (const entry of zip.getEntries()) {
    const cleanRel = String(entry.entryName || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanRel || entry.isDirectory || security.isBlockedExecutableName(cleanRel)) continue;
    const outPath = security.safeResolveInside(finalDir, cleanRel);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, entry.getData());
  }

  return { ok: true, worldName: finalName };
}

async function deleteWorldFromClouds({ record, mirrors = [], extraConfigPath }) {
  if (!record) return { ok: true };
  for (const m of Array.isArray(mirrors) ? mirrors : []) {
    if (m?.provider === 'google' && !m.driveDenied && (m.accessToken || m.refreshToken) && record.driveFileId) {
      try {
        let token = m.accessToken || '';
        const delDrive = (tok) =>
          httpsRawRequest(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(record.driveFileId)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${tok}` }
          });
        let res = token ? await delDrive(token) : { statusCode: 401 };
        if (res.statusCode === 401 && m.refreshToken) {
          const ref = await refreshGoogleAccessToken({ refreshToken: m.refreshToken, extraConfigPath }).catch(() => null);
          if (ref) await delDrive(ref);
        }
      } catch {}
    }
  }
  return { ok: true };
}

async function syncInstanceWorldsForCloud({ instanceDir, instanceMeta, mirrors = [], existingWorlds = [], extraConfigPath }) {
  const savesDir = instanceDir ? path.join(instanceDir, 'saves') : '';
  if (!savesDir || !fs.existsSync(savesDir)) {
    return { ok: true, uploadedRecords: [], failedWorlds: [], okProviders: [], authExpiredProviders: [], updatedMirrors: {} };
  }
  const worldDirs = fs.readdirSync(savesDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const uploadedRecords = [];
  const failedWorlds = [];
  const okSet = new Set();
  const expiredSet = new Set();
  let updatedMirrors = {};

  for (const wName of worldDirs) {
    const existing = (existingWorlds || []).find(
      (w) => w.sourceInstanceId === String(instanceMeta?.id || '') && w.worldName === wName
    );
    const up = await uploadWorldToClouds({
      instanceDir,
      instanceMeta,
      worldName: wName,
      mirrors,
      existingRecord: existing,
      extraConfigPath
    });
    for (const p of up.okProviders || []) okSet.add(p);
    for (const p of up.authExpiredProviders || []) expiredSet.add(p);
    if (up.updatedMirrors) updatedMirrors = { ...updatedMirrors, ...up.updatedMirrors };
    if (up.ok && up.record) {
      uploadedRecords.push(up.record);
    } else {
      failedWorlds.push({ worldName: wName, error: up.error || 'Upload error' });
    }
  }

  return {
    ok: failedWorlds.length === 0 || uploadedRecords.length > 0,
    uploadedRecords,
    failedWorlds,
    okProviders: Array.from(okSet),
    authExpiredProviders: Array.from(expiredSet),
    updatedMirrors
  };
}

function removeInstalledAssetSource(instanceDir, subDir, fileName) {
  if (!instanceDir || !fileName) return;
  const cleanSub = ARCHIVE_SUBDIRS.includes(subDir) ? subDir : (subDir === 'plugins' ? 'plugins' : 'mods');
  const baseName = String(fileName).replace(/\.disabled$/i, '');
  if (!baseName) return;
  const map = readSourcesManifest(instanceDir);
  const key = `${cleanSub}/${baseName.toLowerCase()}`;
  if (Object.prototype.hasOwnProperty.call(map, key)) {
    delete map[key];
    writeSourcesManifest(instanceDir, map);
  }
}

module.exports = {
  inspectInstance,
  recordInstalledAssetSource,
  removeInstalledAssetSource,
  deleteInstanceDir,
  snapshotInstanceForCloud,
  restoreInstanceFromCloud,
  sanitizeCloudProfile,
  setWorkerCaller,
  packWorldToZipPayload,
  uploadWorldToClouds,
  restoreWorldFromClouds,
  deleteWorldFromClouds,
  syncInstanceWorldsForCloud,
  toggleAsset,
  deleteAsset,
  deleteWorld,
  repairInstance,
  autoRepairAndRestoreInstance,
  prepareSandbox,
  scanJunk,
  cleanJunk,
  exportInstance,
  importBundle,
  startLocalServer,
  stopLocalServer,
  stopLocalServerImmediate,
  isLocalServerRunning: () => Boolean(activeServerChild),
  fetchMicrosoftProfile,
  setMicrosoftCape,
  uploadMicrosoftSkin,
  readOAuthConfig,
  saveOAuthConfig,
  googleOAuthLogin,
  googleDriveLoadProfile,
  googleDriveSaveProfile,
  googleDriveDeleteProfile,
  installPackFile,
  searchCurseForgeProjects,
  resolveCurseForgeFile,
  ensureModDependencies,
  translateCatalogTexts,
  recordInstalledAssetSource,
  readSourcesManifest,
  writeSourcesManifest,
  enrichAssetList,
  enrichAssetsWithModrinth,
  boostInstanceFps,
  installPvpPackToInstance,
  diagnoseCrashLogs,
  syncGameOptionsAcrossInstances,
  deduplicateInstanceMods,
  reconcileInstanceMods,
  upsertServerInServersDat
};
