const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const extract = require('extract-zip');
const security = require('./security.cjs');
const skinServer = require('./skinServer.cjs');

const OFFLINE_RELEASES_API = 'https://api.github.com/repos/gerdaroot/Horizon-Offline-Launcher/releases?per_page=10';
const OFFICIAL_RELEASES_API = 'https://api.github.com/repos/horizon-rust/horizon/releases?per_page=8';

function getHorizonPlatformConfig() {
  if (process.platform === 'win32') {
    return {
      clientBin: 'horizon-client.exe',
      prepareBin: 'horizon-prepare.exe',
      assetRegex: /^horizon-windows-x64\.(zip|tar\.gz)$/i,
      defaultAsset: 'horizon-windows-x64.zip'
    };
  }
  if (process.platform === 'darwin') {
    const isArm = process.arch === 'arm64';
    return {
      clientBin: 'horizon-client',
      prepareBin: 'horizon-prepare',
      assetRegex: isArm
        ? /^horizon-(macos|darwin)-(arm64|aarch64|universal)\.(tar\.gz|zip)$/i
        : /^horizon-(macos|darwin)-(x86_64|x64|universal)\.(tar\.gz|zip)$/i,
      defaultAsset: isArm ? 'horizon-macos-arm64.tar.gz' : 'horizon-macos-x64.tar.gz'
    };
  }
  return {
    clientBin: 'horizon-client',
    prepareBin: 'horizon-prepare',
    assetRegex: /^horizon-linux-(x86_64|x64)\.(tar\.gz|zip)$/i,
    defaultAsset: 'horizon-linux-x64.tar.gz'
  };
}

const HORIZON_CFG = getHorizonPlatformConfig();
const FALLBACK_NIGHTLY_URL =
  `https://github.com/gerdaroot/Horizon-Offline-Launcher/releases/download/nightly/${HORIZON_CFG.defaultAsset}`;
const FALLBACK_OFFICIAL_NIGHTLY_URL =
  `https://github.com/horizon-rust/horizon/releases/download/nightly/${HORIZON_CFG.defaultAsset}`;

function extractHorizonArchive(archivePath, destDir) {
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

let cachedReleases = null;
let cachedAt = 0;

function fetchJson(url, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = security.assertSafeHttpUrl(url);
    } catch (err) {
      reject(err);
      return;
    }
    const req = https.get(
      parsed.toString(),
      {
        headers: { 'User-Agent': 'ReitLauncher/1.0.0', Accept: 'application/json' },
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
            nextUrl = new URL(res.headers.location, parsed).toString();
          } catch (e) {
            reject(e);
            return;
          }
          fetchJson(nextUrl, redirectsLeft - 1).then(resolve, reject);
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
            const data = raw ? JSON.parse(raw) : {};
            if (res.statusCode >= 400) {
              const err = new Error(data.message || `HTTP ${res.statusCode}`);
              err.statusCode = res.statusCode;
              reject(err);
              return;
            }
            resolve(data);
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error(`Timeout fetching ${url}`)));
    req.on('error', reject);
  });
}

function downloadFile(url, destPath, onProgress, redirectsLeft = 5) {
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
      .get(parsedUrl.toString(), { headers: { 'User-Agent': 'ReitLauncher/1.0.0' }, timeout: 45000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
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
      });
    req.on('timeout', () => req.destroy(new Error(`Timeout downloading ${url}`)));
    req.on('error', (err) => fail(err));
  });
}

function getHorizonRuntimeRoot(baseDir) {
  return path.join(baseDir, 'runtime', 'horizon');
}

function findExeRecursive(dir, targetName) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === targetName.toLowerCase()) {
      return full;
    }
    if (entry.isDirectory()) {
      const found = findExeRecursive(full, targetName);
      if (found) return found;
    }
  }
  return null;
}

function getInstalledHorizonTags(baseDir) {
  const root = getHorizonRuntimeRoot(baseDir);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && findExeRecursive(path.join(root, d.name), HORIZON_CFG.clientBin))
    .map((d) => d.name);
}

async function fetchHorizonReleases(baseDir) {
  const installedTags = new Set(getInstalledHorizonTags(baseDir));
  if (cachedReleases && Date.now() - cachedAt < 180000) {
    return cachedReleases.map((r) => ({ ...r, installed: installedTags.has(r.tag) }));
  }

  const out = [];
  const parseList = (list, channelPrefix) => {
    if (!Array.isArray(list)) return;
    for (const rel of list) {
      const asset = (rel.assets || []).find((a) => HORIZON_CFG.assetRegex.test(String(a.name || '')));
      if (!asset?.browser_download_url) continue;
      const tag = channelPrefix ? `${channelPrefix}-${rel.tag_name}` : rel.tag_name;
      out.push({
        tag,
        name: rel.name || rel.tag_name,
        publishedAt: rel.published_at || new Date().toISOString(),
        downloadUrl: asset.browser_download_url,
        installed: installedTags.has(tag)
      });
    }
  };

  try {
    const [offlineList, officialList] = await Promise.allSettled([
      fetchJson(OFFLINE_RELEASES_API),
      fetchJson(OFFICIAL_RELEASES_API)
    ]);
    if (offlineList.status === 'fulfilled') parseList(offlineList.value, '');
    if (officialList.status === 'fulfilled') parseList(officialList.value, 'official');
  } catch {
    // fallback below
  }

  const usedFallback = out.length === 0;
  if (usedFallback) {
    out.push(
      {
        tag: 'nightly',
        name: 'Horizon Nightly',
        publishedAt: new Date().toISOString(),
        downloadUrl: FALLBACK_NIGHTLY_URL,
        installed: installedTags.has('nightly')
      },
      {
        tag: 'official-nightly',
        name: 'Horizon Official Nightly (playhorizon.dev)',
        publishedAt: new Date().toISOString(),
        downloadUrl: FALLBACK_OFFICIAL_NIGHTLY_URL,
        installed: installedTags.has('official-nightly')
      }
    );
  } else {
    cachedReleases = out;
    cachedAt = Date.now();
  }
  return out;
}

async function ensureHorizonInstalled(baseDir, requestedTag, downloadUrl, sendLog, sendProgress) {
  const tag = requestedTag || 'nightly';
  const runtimeRoot = getHorizonRuntimeRoot(baseDir);
  const safeTagFolder = tag.replace(/[^a-zA-Z0-9._-]/g, '_');
  const tagDir = path.join(runtimeRoot, safeTagFolder);
  const existingExe = findExeRecursive(tagDir, HORIZON_CFG.clientBin);
  if (existingExe) {
    if (process.platform !== 'win32') {
      try { fs.chmodSync(existingExe, 0o755); } catch {}
    }
    return { tagDir, exePath: existingExe };
  }

  let url = downloadUrl;
  if (!url) {
    const releases = await fetchHorizonReleases(baseDir);
    const hit = releases.find((r) => r.tag === tag) || releases[0];
    url =
      hit?.downloadUrl ||
      (tag.startsWith('official') ? FALLBACK_OFFICIAL_NIGHTLY_URL : FALLBACK_NIGHTLY_URL);
  }
  security.assertTrustedModCdnUrl(url);
  const parsedHorizonUrl = new URL(url);
  if (parsedHorizonUrl.hostname.toLowerCase() === 'github.com') {
    const lowPath = parsedHorizonUrl.pathname.toLowerCase();
    if (
      !lowPath.startsWith('/gerdaroot/horizon-offline-launcher/releases/download/') &&
      !lowPath.startsWith('/horizon-rust/horizon/releases/download/')
    ) {
      throw new Error(`Untrusted Horizon release repository: ${parsedHorizonUrl.pathname}`);
    }
  }

  fs.mkdirSync(runtimeRoot, { recursive: true });
  const tmpDir = path.join(baseDir, 'runtime', '_tmp');
  fs.mkdirSync(tmpDir, { recursive: true });
  const archiveExt = /\.tar\.gz($|\?)/i.test(url) ? '.tar.gz' : '.zip';
  const zipPath = path.join(tmpDir, `reit-horizon-${Date.now()}${archiveExt}`);
  const extractStageDir = path.join(tmpDir, `reit-horizon-unpack-${Date.now()}`);
  try {
    sendLog('INFO', `[Horizon Rust] Загрузка клиента ${tag}…`);
    await downloadFile(url, zipPath, (prog) => {
      sendProgress({ task: prog.downloaded, total: prog.total, type: 'horizon-rust' });
    });

    sendLog('INFO', `[Horizon Rust] Распаковка в ${tagDir}…`);
    fs.mkdirSync(extractStageDir, { recursive: true });
    await extractHorizonArchive(zipPath, extractStageDir);

    const stagedExe = findExeRecursive(extractStageDir, HORIZON_CFG.clientBin);
    if (!stagedExe) {
      throw new Error(`${HORIZON_CFG.clientBin} не найден внутри архива Horizon`);
    }
    if (fs.existsSync(tagDir)) {
      fs.rmSync(tagDir, { recursive: true, force: true });
    }
    fs.renameSync(extractStageDir, tagDir);
    const finalExe = findExeRecursive(tagDir, HORIZON_CFG.clientBin);
    if (finalExe && process.platform !== 'win32') {
      try { fs.chmodSync(finalExe, 0o755); } catch {}
    }
    sendLog('INFO', `[Horizon Rust] Клиент ${tag} установлен!`);
    return { tagDir, exePath: finalExe };
  } finally {
    try { fs.rmSync(zipPath, { force: true }); } catch {}
    try {
      if (fs.existsSync(extractStageDir)) fs.rmSync(extractStageDir, { recursive: true, force: true });
    } catch {}
  }
}

function getPlatformMcRootDirs() {
  const home = os.homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || '';
    return {
      mcDirs: appData ? [path.join(appData, '.minecraft')] : [],
      prismDirs: appData ? [path.join(appData, 'PrismLauncher')] : []
    };
  }
  if (process.platform === 'darwin') {
    const appSup = path.join(home, 'Library', 'Application Support');
    return {
      mcDirs: [path.join(appSup, 'minecraft')],
      prismDirs: [path.join(appSup, 'PrismLauncher')]
    };
  }
  return {
    mcDirs: [path.join(home, '.minecraft')],
    prismDirs: [
      path.join(home, '.local', 'share', 'PrismLauncher'),
      path.join(home, '.var', 'app', 'org.prismlauncher.PrismLauncher', 'data', 'PrismLauncher')
    ]
  };
}

function findExistingMc263Dir(baseDir) {
  const candidates = [];
  const instancesDir = path.join(baseDir, 'instances');
  if (fs.existsSync(instancesDir)) {
    for (const d of fs.readdirSync(instancesDir, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      candidates.push(path.join(instancesDir, d.name));
    }
  }
  const { mcDirs } = getPlatformMcRootDirs();
  candidates.push(...mcDirs);
  for (const dir of candidates) {
    const jarPath = path.join(dir, 'versions', '26.3', '26.3.jar');
    if (fs.existsSync(jarPath)) {
      return dir;
    }
  }
  return null;
}

function isHostLibAllowed(rules) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  const mojOs = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  let allow = false;
  for (const r of rules) {
    const osMatch = !r.os || r.os.name === mojOs;
    if (osMatch) allow = r.action === 'allow';
  }
  return allow;
}

async function runWithConcurrency(items, concurrency, worker) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx];
      idx += 1;
      await worker(current);
    }
  });
  await Promise.all(workers);
}

async function sync263LibrariesForMeta({ meta, targetLibDir, sendLog }) {
  const { mcDirs: hostMcDirs, prismDirs: hostPrismDirs } = getPlatformMcRootDirs();
  const prismLibDir = hostPrismDirs.map((d) => path.join(d, 'libraries')).find((d) => fs.existsSync(d)) || '';
  const mcAppLibDir = hostMcDirs.map((d) => path.join(d, 'libraries')).find((d) => fs.existsSync(d)) || '';
  fs.mkdirSync(targetLibDir, { recursive: true });

  const libsToFetch = [];
  for (const lib of meta.libraries || []) {
    if (!isHostLibAllowed(lib.rules)) continue;
    const art = lib.downloads?.artifact;
    if (!art?.path || !art?.url) continue;
    const dest = path.join(targetLibDir, art.path);
    if (fs.existsSync(dest)) continue;
    const cachedSrc = [prismLibDir, mcAppLibDir].find((d) => d && fs.existsSync(path.join(d, art.path)));
    if (cachedSrc) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(cachedSrc, art.path), dest);
    } else {
      libsToFetch.push({ url: art.url, dest });
    }
  }
  if (libsToFetch.length > 0) {
    sendLog('INFO', `[Horizon Rust] Загрузка недостающих библиотек 26.3 (${libsToFetch.length})…`);
    await runWithConcurrency(libsToFetch, 6, async ({ url, dest }) => {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      await downloadFile(url, dest);
    });
  }
}

async function ensureVanilla263Assets(baseDir, sendLog, sendProgress) {
  const existingDir = findExistingMc263Dir(baseDir);
  const sharedMcDir = path.join(getHorizonRuntimeRoot(baseDir), '_mc263');
  const sharedVerDir = path.join(sharedMcDir, 'versions', '26.3');
  const sharedJarPath = path.join(sharedVerDir, '26.3.jar');
  const sharedJsonPath = path.join(sharedVerDir, '26.3.json');
  const sharedServerPath = path.join(sharedVerDir, 'server.jar');
  const sharedLibDir = path.join(sharedMcDir, 'libraries');
  const sharedAssetsDir = path.join(sharedMcDir, 'assets');

  const mcDir = existingDir || sharedMcDir;
  const verDir = path.join(mcDir, 'versions', '26.3');
  const clientJarPath = fs.existsSync(path.join(verDir, '26.3.jar'))
    ? path.join(verDir, '26.3.jar')
    : sharedJarPath;
  let serverJarPath = fs.existsSync(path.join(verDir, 'server.jar'))
    ? path.join(verDir, 'server.jar')
    : fs.existsSync(sharedServerPath)
      ? sharedServerPath
      : '';

  if (!fs.existsSync(sharedJsonPath) || !fs.existsSync(clientJarPath) || !serverJarPath) {
    fs.mkdirSync(sharedVerDir, { recursive: true });
    sendLog('INFO', '[Horizon Rust] Загрузка манифеста и файлов Minecraft 26.3…');
    sendProgress({ task: 0, total: 0, type: 'mc-26.3-manifest' });
    const manifest = await fetchJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
    const entry = (manifest.versions || []).find((v) => v.id === '26.3');
    if (!entry?.url) throw new Error('Не найден манифест Minecraft 26.3 в Mojang Meta');

    if (!fs.existsSync(sharedJsonPath)) {
      await downloadFile(entry.url, sharedJsonPath);
    }
    const metaPre = JSON.parse(fs.readFileSync(sharedJsonPath, 'utf8'));
    if (metaPre.downloads?.client?.url && !fs.existsSync(clientJarPath)) {
      await downloadFile(metaPre.downloads.client.url, sharedJarPath, (prog) => {
        sendProgress({ task: prog.downloaded, total: prog.total, type: 'mc-26.3-jar' });
      });
    }
    if (metaPre.downloads?.server?.url && !serverJarPath) {
      await downloadFile(metaPre.downloads.server.url, sharedServerPath, (prog) => {
        sendProgress({ task: prog.downloaded, total: prog.total, type: 'mc-26.3-server' });
      });
      serverJarPath = sharedServerPath;
    }
  }

  const meta = JSON.parse(fs.readFileSync(sharedJsonPath, 'utf8'));

  // Ensure all required host libraries exist in target librariesDir (reuse Prism / .minecraft caches when available)
  const { mcDirs: hostMcDirs, prismDirs: hostPrismDirs } = getPlatformMcRootDirs();
  const targetLibDir = fs.existsSync(path.join(mcDir, 'libraries')) ? path.join(mcDir, 'libraries') : sharedLibDir;
  await sync263LibrariesForMeta({ meta, targetLibDir, sendLog });

  // Locate complete asset index (e.g. 34.json) across Reit, PrismLauncher, official .minecraft, or download into _mc263
  const assetIndexId = meta.assetIndex?.id || '26.3';
  const prismAssetsDir = hostPrismDirs.map((d) => path.join(d, 'assets')).find((d) => fs.existsSync(d)) || '';
  const mcAppAssetsDir = hostMcDirs.map((d) => path.join(d, 'assets')).find((d) => fs.existsSync(d)) || '';
  const candidateAssetsDirs = [
    path.join(mcDir, 'assets'),
    sharedAssetsDir,
    prismAssetsDir,
    mcAppAssetsDir
  ].filter(Boolean);

  let chosenAssetsDir = candidateAssetsDirs.find((dir) =>
    fs.existsSync(path.join(dir, 'indexes', `${assetIndexId}.json`))
  );

  if (!chosenAssetsDir && meta.assetIndex?.url) {
    chosenAssetsDir = sharedAssetsDir;
    const idxDest = path.join(chosenAssetsDir, 'indexes', `${assetIndexId}.json`);
    const idxTmp = `${idxDest}.tmp-${Date.now()}`;
    fs.mkdirSync(path.dirname(idxDest), { recursive: true });
    await downloadFile(meta.assetIndex.url, idxTmp);
    const idxJson = JSON.parse(fs.readFileSync(idxTmp, 'utf8'));
    const objs = Object.entries(idxJson.objects || {});
    const missingObjs = [];
    for (const [, info] of objs) {
      const h = info?.hash;
      if (!h) continue;
      const objDest = path.join(chosenAssetsDir, 'objects', h.slice(0, 2), h);
      if (!fs.existsSync(objDest)) {
        missingObjs.push({ url: `https://resources.download.minecraft.net/${h.slice(0, 2)}/${h}`, dest: objDest });
      }
    }
    if (missingObjs.length > 0) {
      sendLog('INFO', `[Horizon Rust] Загрузка ассетов Minecraft 26.3 (${missingObjs.length})…`);
      let done = 0;
      await runWithConcurrency(missingObjs, 16, async ({ url, dest }) => {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        await downloadFile(url, dest);
        done += 1;
        if (done % 100 === 0 || done === missingObjs.length) {
          sendProgress({ task: done, total: missingObjs.length, type: 'mc-26.3-assets' });
        }
      });
    }
    fs.renameSync(idxTmp, idxDest);
  }

  return {
    mcDir,
    sharedJsonPath,
    versionJsonPath: sharedJsonPath,
    clientJarPath: fs.existsSync(clientJarPath) ? clientJarPath : '',
    serverJarPath: serverJarPath && fs.existsSync(serverJarPath) ? serverJarPath : '',
    assetsDir: chosenAssetsDir && fs.existsSync(chosenAssetsDir) ? chosenAssetsDir : '',
    librariesDir: fs.existsSync(targetLibDir) ? targetLibDir : ''
  };
}

function offlineUuid(username) {
  const md5 = crypto.createHash('md5').update(`OfflinePlayer:${username}`).digest();
  md5[6] = (md5[6] & 0x0f) | 0x30;
  md5[8] = (md5[8] & 0x3f) | 0x80;
  const hex = md5.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function ensurePreparedResources({ tagDir, exeDir, baseDir, javaHome, sendLog, sendProgress }) {
  const resourcesOut = path.join(getHorizonRuntimeRoot(baseDir), 'prepared-resources');
  const prepExe =
    findExeRecursive(exeDir, HORIZON_CFG.prepareBin) ||
    findExeRecursive(tagDir, HORIZON_CFG.prepareBin);

  if (!prepExe) {
    const manifestFile = path.join(resourcesOut, 'horizon-resources.json');
    if (fs.existsSync(manifestFile)) return resourcesOut;
    throw new Error(`${HORIZON_CFG.prepareBin} не найден в установленной сборке Horizon`);
  }
  if (process.platform !== 'win32') {
    try { fs.chmodSync(prepExe, 0o755); } catch {}
  }

  // Fast integrity check via horizon-prepare --check PLUS verify required root resource files actually exist on disk
  const REQUIRED_PREPARED_FILES = [
    'horizon-resources.json',
    'block-tags.json',
    'facts.json',
    'items.json',
    'registries.json',
    'damage-types.json',
    'gameplay-facts.json',
    'version.json',
    path.join('worldgen', 'block_tags.json')
  ];
  const allRequiredPresent = REQUIRED_PREPARED_FILES.every((rel) =>
    fs.existsSync(path.join(resourcesOut, rel))
  );

  const checkOk = await new Promise((resolve) => {
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(v);
    };
    const chk = spawn(prepExe, ['--check', '--root', exeDir, '--output', resourcesOut], {
      cwd: exeDir,
      stdio: 'ignore',
      windowsHide: true
    });
    const timer = setTimeout(() => {
      try { chk.kill(); } catch {}
      finish(false);
    }, 15000);
    chk.on('close', (code) => finish(code === 0));
    chk.on('error', () => finish(false));
  });
  if (checkOk && allRequiredPresent) {
    sendLog('INFO', '[Horizon Rust] Ресурсы проверены и готовы к запуску');
    return resourcesOut;
  }
  if (checkOk && !allRequiredPresent) {
    sendLog('WARN', '[Horizon Rust] Обнаружены недостающие файлы prepared-resources (block-tags.json и др.) — пересобираем ресурсы…');
    try {
      const stampPath = path.join(resourcesOut, 'horizon-prepare.json');
      if (fs.existsSync(stampPath)) fs.rmSync(stampPath, { force: true });
    } catch {
      // ignore
    }
  }

  const mcAssets = await ensureVanilla263Assets(baseDir, sendLog, sendProgress);
  fs.mkdirSync(resourcesOut, { recursive: true });

  const buildPrepArgs = (vJsonPath) => {
    const args = [
      '--prepare',
      '--complete',
      '--minecraft-dir',
      mcAssets.mcDir,
      '--root',
      exeDir,
      '--output',
      resourcesOut,
      '--progress',
      'json'
    ];
    if (vJsonPath) args.push('--version-json', vJsonPath);
    if (mcAssets.clientJarPath) args.push('--client-jar', mcAssets.clientJarPath);
    if (mcAssets.serverJarPath) args.push('--server-jar', mcAssets.serverJarPath);
    if (mcAssets.assetsDir) args.push('--assets-dir', mcAssets.assetsDir);
    if (mcAssets.librariesDir) args.push('--libraries-dir', mcAssets.librariesDir);
    if (javaHome) args.push('--java-home', javaHome);
    return args;
  };

  const runPrepare = (args) =>
    new Promise((resolve) => {
      let stdoutBuf = '';
      let lastPrepError = '';
      let exitCode = -1;

      const p = spawn(prepExe, args, {
        cwd: exeDir,
        windowsHide: true
      });

      p.stdout.on('data', (chunk) => {
        stdoutBuf += String(chunk);
        const lines = stdoutBuf.split(/\r?\n/);
        stdoutBuf = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const obj = JSON.parse(line);
            if (typeof obj.fraction === 'number') {
              const pct = Math.max(1, Math.min(99, Math.round(obj.fraction * 100)));
              sendProgress({ task: pct, total: 100, type: 'horizon-prepare' });
            }
            if (obj.message) {
              sendLog('INFO', `[Horizon] ${obj.message}`);
            }
            if (obj.error) {
              lastPrepError = String(obj.error);
              sendLog('ERROR', `[Horizon] ${lastPrepError}`);
            }
          } catch {
            sendLog('INFO', line);
          }
        }
      });

      p.stderr.on('data', (d) => {
        const msg = String(d).trim();
        if (msg) {
          lastPrepError = msg;
          sendLog('WARN', `[Horizon] ${msg}`);
        }
      });

      p.on('close', (code) => {
        exitCode = typeof code === 'number' ? code : -1;
        resolve({ code: exitCode, error: lastPrepError });
      });
      p.on('error', (err) => {
        resolve({ code: -1, error: err.message });
      });
    });

  sendLog('INFO', '[Horizon Rust] Подготовка и экспорт ресурсов (horizon-prepare)…');
  sendProgress({ task: 0, total: 0, type: 'horizon-prepare' });

  let prepResult = await runPrepare(buildPrepArgs(mcAssets.versionJsonPath));

  // Auto-resolve Horizon's pinned Mojang manifest if vanilla 26.3.json was rewritten or republished
  if (prepResult.code !== 0 && prepResult.error) {
    const urlMatch = prepResult.error.match(/https:\/\/piston-meta\.mojang\.com\/v1\/packages\/[a-f0-9]+\/[^\s]+\.json/i);
    if (urlMatch) {
      const pinnedUrl = urlMatch[0];
      const destMatch = prepResult.error.match(/as\s+([^\r\n]+manifest\.json)/i);
      try {
        let localManifestDest = path.join(exeDir, '.local', 'minecraft', '26.3', 'manifest.json');
        if (destMatch) {
          try {
            localManifestDest = security.safeResolveInside(exeDir, destMatch[1].trim().replace(/^[/\\]+/, ''));
          } catch {
            // fallback to default local manifest path
          }
        }
        sendLog('INFO', '[Horizon Rust] Загрузка точного манифеста Mojang для Horizon…');
        fs.mkdirSync(path.dirname(localManifestDest), { recursive: true });
        await downloadFile(pinnedUrl, localManifestDest);
        fs.mkdirSync(path.dirname(mcAssets.sharedJsonPath), { recursive: true });
        fs.copyFileSync(localManifestDest, mcAssets.sharedJsonPath);
        try {
          const pinnedMeta = JSON.parse(fs.readFileSync(mcAssets.sharedJsonPath, 'utf8'));
          if (mcAssets.librariesDir) {
            await sync263LibrariesForMeta({ meta: pinnedMeta, targetLibDir: mcAssets.librariesDir, sendLog });
          }
        } catch (libErr) {
          sendLog('WARN', `[Horizon Rust] Ошибка дозагрузки библиотек pinned-манифеста: ${libErr instanceof Error ? libErr.message : String(libErr)}`);
        }
        prepResult = await runPrepare(buildPrepArgs(mcAssets.sharedJsonPath));
      } catch (dlErr) {
        sendLog('WARN', `[Horizon Rust] Не удалось скачать pinned manifest: ${dlErr instanceof Error ? dlErr.message : String(dlErr)}`);
      }
    }
  }

  if (prepResult.code !== 0) {
    throw new Error(
      `Ошибка подготовки ресурсов Horizon (код ${prepResult.code})${prepResult.error ? `: ${prepResult.error}` : ''}`
    );
  }

  return resourcesOut;
}

function ensureCleanHorizonDefaults(instanceRoot) {
  // 1. Pre-seed Horizon's marker files so it never injects preset official/partner servers into servers.dat
  try {
    const officialMarker = path.join(instanceRoot, 'horizon_official_server.txt');
    if (!fs.existsSync(officialMarker)) {
      fs.writeFileSync(officialMarker, 'play.playhorizon.dev\n', 'utf8');
    }
    const partnerMarker = path.join(instanceRoot, 'horizon_partner_servers.txt');
    if (!fs.existsSync(partnerMarker)) {
      fs.writeFileSync(partnerMarker, 'horizon.bunchy7s.dev\nafri-network.co.za\n', 'utf8');
    }
    // If servers.dat doesn't exist yet, seed an empty NBT Compound { List("servers") = [] }
    const serversDatPath = path.join(instanceRoot, 'servers.dat');
    const emptyServersNbt = Buffer.from([
      0x0a, 0x00, 0x00, // TAG_Compound ""
      0x09, 0x00, 0x07, 0x73, 0x65, 0x72, 0x76, 0x65, 0x72, 0x73, // TAG_List "servers"
      0x0a, 0x00, 0x00, 0x00, 0x00, // element type TAG_Compound, length 0
      0x00 // TAG_End
    ]);
    if (!fs.existsSync(serversDatPath)) {
      fs.writeFileSync(serversDatPath, emptyServersNbt);
    } else {
      // Strip preset Horizon entries cleanly if present
      try {
        const raw = fs.readFileSync(serversDatPath);
        const text = raw.toString('latin1');
        if (/play\.playhorizon\.dev|horizon\.bunchy7s\.dev|afri-network\.co\.za/i.test(text)) {
          const parsedEntries = parseServersDatBasic(raw);
          const kept = parsedEntries.filter(
            (e) => !/play\.playhorizon\.dev|horizon\.bunchy7s\.dev|afri-network\.co\.za/i.test(e.ip || '')
          );
          if (kept.length === 0) {
            fs.writeFileSync(serversDatPath, emptyServersNbt);
          } else {
            fs.writeFileSync(serversDatPath, encodeServersDatBasic(kept));
          }
        }
      } catch {}
    }
  } catch {}

  // 2. Override Horizon's "Sign in with your Microsoft account in the Horizon launcher" notice via resource pack
  try {
    const packName = 'reit-horizon-clean';
    const packDir = path.join(instanceRoot, 'resourcepacks', packName);
    fs.mkdirSync(packDir, { recursive: true });
    fs.writeFileSync(
      path.join(packDir, 'pack.mcmeta'),
      JSON.stringify(
        {
          pack: {
            pack_format: 34,
            supported_formats: [1, 99],
            min_format: 1,
            max_format: 99,
            description: 'Reit Launcher Horizon Defaults'
          }
        },
        null,
        2
      ),
      'utf8'
    );
    const langs = {
      en_us: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      ru_ru: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      uk_ua: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      de_de: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      pl_pl: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      es_es: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      fr_fr: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      tr_tr: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      pt_br: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' },
      zh_cn: { 'horizon.multiplayer.not_signed_in': '', 'horizon.realms.not_signed_in': '' }
    };
    for (const ns of ['horizon', 'minecraft']) {
      const langDir = path.join(packDir, 'assets', ns, 'lang');
      fs.mkdirSync(langDir, { recursive: true });
      for (const [code, map] of Object.entries(langs)) {
        fs.writeFileSync(path.join(langDir, `${code}.json`), JSON.stringify(map), 'utf8');
      }
    }
    const optionsPath = path.join(instanceRoot, 'options.txt');
    const entryToken = `"file/${packName}"`;
    let lines = fs.existsSync(optionsPath) ? fs.readFileSync(optionsPath, 'utf8').split(/\r?\n/) : [];
    let updated = false;
    lines = lines.map((line) => {
      if (line.startsWith('resourcePacks:')) {
        updated = true;
        const rawArr = line.slice('resourcePacks:'.length).trim();
        try {
          const parsed = JSON.parse(rawArr);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((x) => x !== `file/${packName}`);
            filtered.push(`file/${packName}`);
            return `resourcePacks:${JSON.stringify(filtered)}`;
          }
        } catch {}
        if (line.includes(entryToken)) return line;
        if (rawArr.endsWith(']')) {
          const inner = rawArr.slice(0, -1).trim();
          return `resourcePacks:${inner === '[' ? `[${entryToken}]` : `${inner},${entryToken}]`}`;
        }
        return `resourcePacks:["vanilla",${entryToken}]`;
      }
      return line;
    });
    if (!updated) lines.push(`resourcePacks:["vanilla",${entryToken}]`);
    fs.writeFileSync(optionsPath, lines.filter((l, idx) => idx < lines.length - 1 || l !== '').join('\n') + '\n', 'utf8');
  } catch {}
}

function parseServersDatBasic(buf) {
  let off = 0;
  const ensure = (n) => {
    if (n < 0 || off < 0 || off + n > buf.length) throw new Error('NBT EOF');
  };
  const readU16 = () => { ensure(2); const v = buf.readUInt16BE(off); off += 2; return v; };
  const readI32 = () => { ensure(4); const v = buf.readInt32BE(off); off += 4; return v; };
  const readStr = () => { const n = readU16(); ensure(n); const s = buf.toString('utf8', off, off + n); off += n; return s; };
  const skipPayload = (type, depth = 0) => {
    if (depth > 32) throw new Error('NBT depth');
    if (type === 1) { ensure(1); off += 1; }
    else if (type === 2) { ensure(2); off += 2; }
    else if (type === 3 || type === 5) { ensure(4); off += 4; }
    else if (type === 4 || type === 6) { ensure(8); off += 8; }
    else if (type === 7) { const n = readI32(); if (n < 0 || n > 10_000_000) throw new Error('NBT len'); ensure(n); off += n; }
    else if (type === 8) { const n = readU16(); ensure(n); off += n; }
    else if (type === 9) { ensure(1); const et = buf[off++]; const n = readI32(); if (n < 0 || n > 10_000) throw new Error('NBT count'); for (let i = 0; i < n; i++) skipPayload(et, depth + 1); }
    else if (type === 10) { while (off < buf.length) { const t = buf[off++]; if (t === 0) break; readStr(); skipPayload(t, depth + 1); } }
    else if (type === 11) { const n = readI32(); if (n < 0 || n > 10_000_000) throw new Error('NBT len'); ensure(n * 4); off += n * 4; }
    else if (type === 12) { const n = readI32(); if (n < 0 || n > 10_000_000) throw new Error('NBT len'); ensure(n * 8); off += n * 8; }
    else throw new Error(`Unknown NBT tag ${type}`);
  };
  const out = [];
  if (!buf || buf.length < 3 || buf[off++] !== 10) return out;
  try {
    readStr();
    while (off < buf.length) {
      const t = buf[off++];
      if (t === 0) break;
      const name = readStr();
      if (name === 'servers' && t === 9) {
        ensure(1);
        const et = buf[off++];
        const count = readI32();
        if (count < 0 || count > 10_000) break;
        if (et !== 10) { for (let i = 0; i < count; i++) skipPayload(et, 1); continue; }
        for (let i = 0; i < count; i++) {
          const entry = { name: '', ip: '', acceptTextures: undefined };
          while (off < buf.length) {
            const ft = buf[off++];
            if (ft === 0) break;
            const fn = readStr();
            if (fn === 'name' && ft === 8) entry.name = readStr();
            else if (fn === 'ip' && ft === 8) entry.ip = readStr();
            else if (fn === 'acceptTextures' && ft === 1) { ensure(1); entry.acceptTextures = buf[off++]; }
            else skipPayload(ft, 1);
          }
          if (entry.ip) out.push(entry);
        }
      } else {
        skipPayload(t, 1);
      }
    }
  } catch {
    return out;
  }
  return out;
}

function encodeServersDatBasic(entries) {
  const parts = [];
  const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n, 0); return b; };
  const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n, 0); return b; };
  const str = (s) => { const sb = Buffer.from(String(s || ''), 'utf8'); return Buffer.concat([u16(sb.length), sb]); };
  parts.push(Buffer.from([0x0a]), str(''));
  parts.push(Buffer.from([0x09]), str('servers'), Buffer.from([0x0a]), i32(entries.length));
  for (const e of entries) {
    parts.push(Buffer.from([0x08]), str('ip'), str(e.ip));
    parts.push(Buffer.from([0x08]), str('name'), str(e.name || e.ip));
    if (typeof e.acceptTextures === 'number') {
      parts.push(Buffer.from([0x01]), str('acceptTextures'), Buffer.from([e.acceptTextures]));
    }
    parts.push(Buffer.from([0x00]));
  }
  parts.push(Buffer.from([0x00]));
  return Buffer.concat(parts);
}

async function launchHorizon({
  instanceRoot,
  baseDir,
  tag,
  javaHome,
  account,
  username,
  width,
  height,
  fullscreen,
  serverAddress,
  quickPlayWorld,
  sendLog,
  sendProgress,
  onClose
}) {
  fs.mkdirSync(instanceRoot, { recursive: true });
  const isLicensed = account?.type === 'microsoft' && Boolean(account?.mclcAuth);
  const chosenTag = tag || (isLicensed ? 'official-nightly' : 'nightly');

  const { tagDir, exePath } = await ensureHorizonInstalled(
    baseDir,
    chosenTag,
    undefined,
    sendLog,
    sendProgress
  );
  const exeDir = path.dirname(exePath);
  const resourcesDir = await ensurePreparedResources({
    tagDir,
    exeDir,
    baseDir,
    javaHome,
    sendLog,
    sendProgress
  });

  const env = {
    ...process.env,
    HORIZON_HOME: instanceRoot,
    HORIZON_PLAYER_NAME: username || account?.username || 'Player'
  };

  let activeSession = account?.mclcAuth;
  // launcher.cjs refreshes token and syncs Microsoft skin/cape before calling launchHorizon;
  // skip redundant refresh/upload unless horizon.launchHorizon was invoked standalone.
  if (!activeSession?.access_token && isLicensed && account?.refreshToken) {
    try {
      const { Auth } = require('msmc');
      const authManager = new Auth('select_account');
      const xbox = await authManager.refresh(account.refreshToken);
      const mc = await xbox.getMinecraft();
      if (mc?.mclc()) activeSession = mc.mclc();
    } catch {
      // keep existing mclcAuth
    }
  }

  // Pass offline/custom/Ely.by/Mojang skin and cape for Horizon Rust + fallback resourcepack
  let skinPngBuf =
    account?.skinDataUrl && account.skinDataUrl.startsWith('data:image/png;base64,')
      ? Buffer.from(account.skinDataUrl.split(',')[1], 'base64')
      : null;
  if (!skinPngBuf && account?.type === 'elyby') {
    skinPngBuf = await skinServer.fetchElyBySkinPng(env.HORIZON_PLAYER_NAME);
  }
  if (!skinPngBuf && !isLicensed && env.HORIZON_PLAYER_NAME) {
    skinPngBuf = await skinServer.fetchPlayerSkinPngByName(env.HORIZON_PLAYER_NAME);
  }
  if (skinPngBuf && skinPngBuf.length > 0) {
    const skinPath = path.join(instanceRoot, 'reit-skin.png');
    fs.writeFileSync(skinPath, skinPngBuf);
    env.HORIZON_OFFLINE_SKIN = skinPath;
    env.HORIZON_OFFLINE_SKIN_MODEL = account?.skinModel === 'slim' ? 'slim' : 'classic';
  } else {
    try { fs.rmSync(path.join(instanceRoot, 'reit-skin.png'), { force: true }); } catch {}
  }
  const horizonCapeBuf =
    account?.capeDataUrl && account.capeDataUrl.startsWith('data:image/png;base64,')
      ? Buffer.from(account.capeDataUrl.split(',')[1], 'base64')
      : skinServer.renderPresetCapePngBuffer(account?.capeId);
  if (horizonCapeBuf && horizonCapeBuf.length > 0) {
    const capePath = path.join(instanceRoot, 'reit-cape.png');
    fs.writeFileSync(capePath, horizonCapeBuf);
    env.HORIZON_OFFLINE_CAPE = capePath;
  } else {
    try { fs.rmSync(path.join(instanceRoot, 'reit-cape.png'), { force: true }); } catch {}
  }
  try {
    if (!isLicensed && (skinPngBuf || horizonCapeBuf)) {
      skinServer.writeSkinCapeResourcePack({ instanceRoot, skinPngBuf, capePngBuf: horizonCapeBuf });
    } else if (isLicensed && horizonCapeBuf) {
      skinServer.writeSkinCapeResourcePack({ instanceRoot, capePngBuf: horizonCapeBuf });
    } else {
      skinServer.clearSkinCapeResourcePack({ instanceRoot });
    }
  } catch {
    // non-fatal for Horizon
  }
  ensureCleanHorizonDefaults(instanceRoot);

  const safePlayerName = String(username || account?.username || 'Player').replace(/^-+/, '').trim() || 'Player';
  const args = [
    '--game-dir',
    instanceRoot,
    '--home',
    instanceRoot,
    '--name',
    safePlayerName,
    '--width',
    String(Number(width) || 1280),
    '--height',
    String(Number(height) || 720)
  ];

  if (fs.existsSync(resourcesDir)) {
    args.push('--resources', resourcesDir);
  }
  if (fullscreen) {
    args.push('--fullscreen');
  }
  const safeServerAddr = String(serverAddress || '').trim();
  const safeQuickWorld = String(quickPlayWorld || '').trim();
  if (safeServerAddr && !safeServerAddr.startsWith('-')) {
    args.push('--server', safeServerAddr);
  } else if (safeQuickWorld && !safeQuickWorld.startsWith('-')) {
    args.push('--quickPlaySingleplayer', safeQuickWorld);
  }

  let sessionFilePath = null;
  if (isLicensed && activeSession) {
    const mclc = activeSession;
    sessionFilePath = path.join(instanceRoot, '.horizon-session.json');
    const sessionPayload = {
      name: mclc.name || account.username,
      uuid: mclc.uuid || account.uuid || offlineUuid(account.username),
      access_token: mclc.access_token || '',
      xuid: mclc.meta?.xuid || ''
    };
    fs.writeFileSync(sessionFilePath, JSON.stringify(sessionPayload), { encoding: 'utf8', mode: 0o600 });
    args.push('--session-file', sessionFilePath);
  }

  sendLog(
    'INFO',
    `[Horizon Rust] Запуск Minecraft на Rust (${chosenTag}) для ${env.HORIZON_PLAYER_NAME} [${isLicensed ? 'Microsoft' : 'Offline'}]`
  );

  const child = spawn(exePath, args, {
    cwd: instanceRoot,
    env,
    detached: false
  });

  let sawVulkan = false;
  let sawFirstFrame = false;

  const emitLine = (line) => {
    if (!line) return;
    if (line.includes('Vulkan,')) sawVulkan = true;
    if (line.includes('Horizon: first frame')) sawFirstFrame = true;
    const lvl = /error|panic|fatal/i.test(line)
      ? 'ERROR'
      : /warn/i.test(line)
        ? 'WARN'
        : 'INFO';
    sendLog(lvl, line);
  };
  let stdoutBuf = '';
  let stderrBuf = '';
  const makeOutputHandler = (isErr) => (chunk) => {
    const combined = (isErr ? stderrBuf : stdoutBuf) + String(chunk);
    const lines = combined.split(/\r?\n/);
    const tail = lines.pop() || '';
    if (isErr) stderrBuf = tail;
    else stdoutBuf = tail;
    for (const line of lines) {
      if (line) emitLine(line);
    }
  };

  child.stdout.on('data', makeOutputHandler(false));
  child.stderr.on('data', makeOutputHandler(true));
  child.stdout.on('end', () => { if (stdoutBuf) { emitLine(stdoutBuf); stdoutBuf = ''; } });
  child.stderr.on('end', () => { if (stderrBuf) { emitLine(stderrBuf); stderrBuf = ''; } });

  let closeReported = false;
  const finishClose = (code) => {
    if (closeReported) return;
    closeReported = true;
    onClose(code);
  };

  child.on('error', (err) => {
    if (sessionFilePath && fs.existsSync(sessionFilePath)) {
      try { fs.rmSync(sessionFilePath, { force: true }); } catch {}
    }
    sendLog('ERROR', `[Horizon Rust] Ошибка запуска процесса: ${err?.message || err}`);
    finishClose(1);
  });

  child.on('close', (code) => {
    if (sessionFilePath && fs.existsSync(sessionFilePath)) {
      try { fs.rmSync(sessionFilePath, { force: true }); } catch {}
    }
    if (code !== 0 && sawVulkan && !sawFirstFrame && process.platform === 'win32') {
      try {
        const gfxPath = path.join(instanceRoot, 'horizon-graphics.txt');
        let lines = fs.existsSync(gfxPath) ? fs.readFileSync(gfxPath, 'utf8').split(/\r?\n/) : [];
        let replaced = false;
        lines = lines.map((l) => {
          if (/^graphicsApi\s*:/i.test(l.trim())) {
            replaced = true;
            return 'graphicsApi:dx12';
          }
          return l;
        }).filter((l, idx, arr) => l !== '' || idx < arr.length - 1);
        if (!replaced) lines.push('graphicsApi:dx12');
        fs.writeFileSync(gfxPath, lines.join('\n') + '\n', 'utf8');
        sendLog('WARN', '[Horizon Rust] Обнаружен сбой Vulkan при старте — автоматически переключено на DirectX 12');
      } catch {
        // ignore
      }
    }
    finishClose(code);
  });

  return child;
}

function fetchText(url, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = security.assertSafeHttpUrl(url);
    } catch (err) {
      reject(err);
      return;
    }
    const req = https
      .get(
        parsed.toString(),
        {
          headers: { 'User-Agent': 'ReitLauncher/1.0.0' },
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
              nextUrl = new URL(res.headers.location, parsed).toString();
            } catch (e) {
              reject(e);
              return;
            }
            fetchText(nextUrl, redirectsLeft - 1).then(resolve, reject);
            return;
          }
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            if (res.statusCode >= 400) {
              reject(new Error(`HTTP ${res.statusCode}`));
              return;
            }
            resolve(raw);
          });
        }
      );
    req.on('timeout', () => req.destroy(new Error(`Timeout fetching ${url}`)));
    req.on('error', reject);
  });
}

let cachedHorizonTree = null;
let cachedHorizonTreeAt = 0;
const parsedHorizonModCache = new Map();
function setHorizonModCache(key, val) {
  if (parsedHorizonModCache.size >= 100) {
    const oldest = parsedHorizonModCache.keys().next().value;
    if (oldest !== undefined) parsedHorizonModCache.delete(oldest);
  }
  parsedHorizonModCache.set(key, val);
}

function unquoteTomlValue(raw) {
  const s = String(raw || '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  }
  return s;
}

function parseHorizonModToml(text) {
  const out = {
    id: '',
    kind: 'mod',
    name: '',
    summary: '',
    authors: [],
    icon: '',
    categories: [],
    versions: []
  };
  const lines = String(text || '').split(/\r?\n/);
  let inTriple = false;
  let currentVer = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (inTriple) {
      if (line.includes('"""')) {
        inTriple = false;
      }
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (trimmed === '[[versions]]') {
      currentVer = {};
      out.versions.push(currentVer);
      continue;
    }
    if (trimmed.startsWith('[')) {
      currentVer = null;
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const valRaw = trimmed.slice(eqIdx + 1).trim();

    if (valRaw.startsWith('"""')) {
      const rest = valRaw.slice(3);
      if (!rest.includes('"""')) inTriple = true;
      continue;
    }

    if (currentVer) {
      if (key === 'version' || key === 'published' || key === 'game' || key === 'file' || key === 'sha256') {
        currentVer[key] = unquoteTomlValue(valRaw);
      }
      continue;
    }

    if (key === 'id' || key === 'kind' || key === 'name' || key === 'summary' || key === 'icon') {
      out[key] = unquoteTomlValue(valRaw);
    } else if ((key === 'authors' || key === 'categories') && valRaw.startsWith('[')) {
      const items = [...valRaw.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      out[key] = items;
    }
  }
  return out;
}

const HORIZON_PRIORITY_SLUGS = [
  'horizon_atlas',
  'horizon_worldmap',
  'appleskin_horizon',
  'accel_torch',
  'wayfarer_stones',
  'accelerateddecay',
  'accurate_placement',
  'ambientsounds',
  'additional_lights',
  'actuallyadditions',
  'ae2',
  'abelha_skull',
  'amidrunk',
  'alvorada'
];

async function getHorizonModTreeEntries() {
  if (cachedHorizonTree && Date.now() - cachedHorizonTreeAt < 600_000) {
    return cachedHorizonTree;
  }
  try {
    const tree = await fetchJson('https://api.github.com/repos/horizon-rust/horizon-mods/git/trees/HEAD?recursive=1');
    const paths = (tree?.tree || [])
      .filter((x) => x.type === 'blob' && x.path.startsWith('mods/') && x.path.endsWith('.toml'))
      .map((x) => x.path);
    if (paths.length > 0) {
      cachedHorizonTree = paths;
      cachedHorizonTreeAt = Date.now();
      return paths;
    }
  } catch {
    // Fallback list if GitHub API rate-limits anonymous calls
  }
  return HORIZON_PRIORITY_SLUGS.map((s) => `mods/${s}.toml`);
}

async function fetchParsedHorizonMod(repoPath) {
  const existing = parsedHorizonModCache.get(repoPath);
  if (existing && Date.now() - existing.at < 600_000) return existing.data;
  try {
    const raw = await fetchText(`https://raw.githubusercontent.com/horizon-rust/horizon-mods/main/${repoPath}`);
    const parsed = parseHorizonModToml(raw);
    if (parsed.id) {
      setHorizonModCache(repoPath, { at: Date.now(), data: parsed });
      return parsed;
    }
  } catch {
    // ignore broken/missing entry
  }
  return null;
}

async function searchHorizonMods({ query = '', projectType = 'mod', mcVersion = '' } = {}) {
  const q = String(query || '').trim().toLowerCase();
  const cleanType = ['mod', 'shader', 'resourcepack', 'modpack'].includes(projectType) ? projectType : 'mod';
  const cleanMc = String(mcVersion || '').trim();
  const hasSpecificMcBranch = /^\d+\.\d+/.test(cleanMc) && cleanMc !== '1.0';

  const allPaths = await getHorizonModTreeEntries();
  const priorityPaths = HORIZON_PRIORITY_SLUGS.map((s) => `mods/${s}.toml`).filter((p) => allPaths.includes(p));
  const restPaths = allPaths.filter((p) => !priorityPaths.includes(p));
  const ordered = [...priorityPaths, ...restPaths];

  let candidates;
  if (q) {
    const slugMatches = ordered.filter((p) => p.toLowerCase().includes(q));
    const cachedTextMatches = [];
    for (const [repoPath, entry] of parsedHorizonModCache.entries()) {
      const d = entry.data;
      const hay = `${d.id} ${d.name} ${d.summary} ${(d.categories || []).join(' ')}`.toLowerCase();
      if (hay.includes(q)) cachedTextMatches.push(repoPath);
    }
    candidates = Array.from(new Set([...slugMatches, ...cachedTextMatches, ...ordered])).slice(0, 96);
  } else {
    candidates = ordered.slice(0, cleanType === 'mod' ? 36 : 96);
  }

  const hits = [];
  for (let i = 0; i < candidates.length && hits.length < 24; i += 24) {
    const chunk = candidates.slice(i, i + 24);
    const loaded = (await Promise.all(chunk.map((p) => fetchParsedHorizonMod(p)))).filter(Boolean);
    for (const mod of loaded) {
      const k = String(mod.kind || '').toLowerCase();
      const matchesKind =
        cleanType === 'mod'
          ? k === 'mod' || k === 'native-mod' || k === 'wasm-mod'
          : cleanType === 'resourcepack'
            ? k === 'resourcepack'
            : cleanType === 'shader'
              ? k === 'shader'
              : k === 'modpack';
      if (!matchesKind) continue;

      if (q) {
        const hay = `${mod.id} ${mod.name} ${mod.summary} ${(mod.authors || []).join(' ')} ${(mod.categories || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const vers = Array.isArray(mod.versions) ? mod.versions.filter((v) => v.version && v.file) : [];
      if (vers.length === 0) continue;

      let chosen = null;
      if (hasSpecificMcBranch) {
        const exact = vers.filter((v) => v.game === cleanMc);
        chosen = exact.length > 0 ? exact[exact.length - 1] : vers[vers.length - 1];
      } else {
        chosen = vers[vers.length - 1];
      }

      const dlUrl = `https://github.com/horizon-rust/horizon-mods/releases/download/${encodeURIComponent(`${mod.id}-${chosen.version}`)}/${encodeURIComponent(chosen.file)}`;
      const iconUrl = mod.icon
        ? `https://raw.githubusercontent.com/horizon-rust/horizon-mods/main/${mod.icon.replace(/^\/+/, '')}`
        : '';

      hits.push({
        project_id: `hz-${mod.id}`,
        slug: mod.id,
        title: mod.name || mod.id,
        description: mod.summary || '',
        author: (mod.authors && mod.authors[0]) || 'Horizon',
        downloads: 0,
        icon_url: iconUrl,
        categories: mod.categories || [],
        project_type: cleanType,
        versions: Array.from(new Set(vers.map((v) => v.game).filter(Boolean))),
        source: 'horizon',
        directDownloadUrl: dlUrl,
        directFileName: chosen.file,
        ...(chosen.sha256 ? { sha256: chosen.sha256 } : {})
      });
      if (hits.length >= 24) break;
    }
  }

  return hits.slice(0, 24);
}

module.exports = {
  fetchHorizonReleases,
  ensureHorizonInstalled,
  ensurePreparedResources,
  getInstalledHorizonTags,
  launchHorizon,
  searchHorizonMods
};
