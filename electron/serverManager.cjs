const fs = require('fs');
const path = require('path');
const os = require('os');
const https = require('https');
const net = require('net');
const dns = require('dns');
const { spawn } = require('child_process');
const security = require('./security.cjs');
const instanceTools = require('./instanceTools.cjs');

let _extract = null;
const extract = (...args) => (_extract || (_extract = require('extract-zip')))(...args);
let _AdmZip = null;
const getAdmZip = () => _AdmZip || (_AdmZip = require('adm-zip'));

let activeServerChild = null;
let serverStarting = false;
let activeServerReady = false;
let activeServerMeta = null;
let readyProbeTimer = null;
let readyProbeDelayTimer = null;
let serverReadyWaiters = [];

function clearReadyProbe() {
  if (readyProbeDelayTimer) {
    clearTimeout(readyProbeDelayTimer);
    readyProbeDelayTimer = null;
  }
  if (readyProbeTimer) {
    clearInterval(readyProbeTimer);
    readyProbeTimer = null;
  }
}

function settleServerReadyWaiters(result) {
  const list = serverReadyWaiters.splice(0, serverReadyWaiters.length);
  for (const fn of list) {
    try { fn(result); } catch {}
  }
}

function probeLocalTcpPort(port, timeoutMs = 800) {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host: '127.0.0.1', port });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      try { sock.destroy(); } catch {}
      resolve(ok);
    };
    sock.setTimeout(timeoutMs);
    sock.once('connect', () => finish(true));
    sock.once('error', () => finish(false));
    sock.once('timeout', () => finish(false));
  });
}
let activeTunnelChild = null;
let tunnelStarting = false;
let activeTunnelMeta = null;
let tunnelDesiredState = null;
let tunnelReconnectTimer = null;
let lastTunnelStatusSender = null;
let cachedMojangManifest = null;

function httpGetJson(url, extraHeaders = {}, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    let parsedUrl;
    try {
      parsedUrl = security.assertSafeHttpUrl(url);
    } catch (err) {
      reject(err);
      return;
    }
    const req = https
      .get(
        parsedUrl.toString(),
        {
          headers: {
            'User-Agent': 'ReitLauncher/2.2.0',
            Accept: 'application/json',
            ...extraHeaders
          },
          timeout: 15000
        },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              reject(new Error(`Too many redirects (${url})`));
              return;
            }
            let nextUrl;
            try {
              nextUrl = new URL(res.headers.location, parsedUrl).toString();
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
            if (res.statusCode >= 400) {
              reject(new Error(`HTTP ${res.statusCode} (${url})`));
              return;
            }
            try {
              resolve(JSON.parse(raw));
            } catch (err) {
              reject(err);
            }
          });
        }
      )
      .on('timeout', function () {
        this.destroy(new Error(`Timeout (${url})`));
      })
      .on('error', reject);
  });
}

function downloadFile(url, destPath, redirectsLeft = 5, options = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = security.assertSafeHttpUrl(url);
    } catch (err) {
      reject(err);
      return;
    }
    if (!options.allowExecutable && security.isBlockedExecutableName(destPath)) {
      reject(new Error(`Blocked executable download target: ${path.basename(destPath)}`));
      return;
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const partPath = `${destPath}.part-${process.pid}-${Date.now()}`;
    const cleanupPart = () => {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {}
    };
    let out = null;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (out && !out.closed) {
        out.once('close', cleanupPart);
        try { out.destroy(); } catch { cleanupPart(); }
      } else {
        cleanupPart();
      }
      reject(err);
    };
    const req = https
      .get(
        parsed.toString(),
        { headers: { 'User-Agent': 'ReitLauncher/1.2.0 (reitlauncher@users.noreply.github.com)' }, timeout: 45000 },
        (res) => {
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
            downloadFile(nextUrl, destPath, redirectsLeft - 1, options).then(resolve, reject);
            return;
          }
          if (res.statusCode >= 400) {
            res.resume();
            fail(new Error(`HTTP ${res.statusCode} при загрузке ${url}`));
            return;
          }
          const totalBytes = Number(res.headers['content-length'] || 0);
          let downloaded = 0;
          out = fs.createWriteStream(partPath);
          res.on('data', (chunk) => {
            downloaded += chunk.length;
          });
          res.on('aborted', () => fail(new Error(`Загрузка прервана: ${url}`)));
          res.on('close', () => {
            if (!settled && !res.complete) {
              fail(new Error(`Обрыв соединения при загрузке ${url}`));
            }
          });
          res.on('error', fail);
          res.pipe(out);
          out.on('finish', () => {
            if (settled) return;
            out.close(() => {
              if (settled) return;
              if (!res.complete || (totalBytes > 0 && downloaded !== totalBytes)) {
                settled = true;
                cleanupPart();
                reject(new Error(`Неполная загрузка файла ${url}`));
                return;
              }
              try {
                settled = true;
                fs.renameSync(partPath, destPath);
                resolve(destPath);
              } catch (err) {
                cleanupPart();
                reject(err);
              }
            });
          });
          out.on('error', fail);
        }
      )
      .on('timeout', function () {
        this.destroy(new Error(`Timeout downloading ${url}`));
      })
      .on('error', fail);
  });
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

function getServerRoot(gameDir, serverId) {
  const safeId = String(serverId || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(gameDir, 'servers', safeId);
}

function runCommandAsync(bin, args, cwd, onLog) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd, windowsHide: true });
    child.stdout.on('data', (d) => {
      for (const l of String(d).split(/\r?\n/).filter(Boolean)) onLog?.('INFO', `[Installer] ${l}`);
    });
    child.stderr.on('data', (d) => {
      for (const l of String(d).split(/\r?\n/).filter(Boolean)) onLog?.('WARN', `[Installer] ${l}`);
    });
    child.on('close', (code) => {
      if (code === 0) resolve(true);
      else reject(new Error(`Установщик ядра завершился с кодом ${code}`));
    });
    child.on('error', reject);
  });
}

function findRecursiveFile(dir, predicate, maxDepth = 4) {
  if (!fs.existsSync(dir) || maxDepth < 0) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && predicate(entry.name, full)) return full;
    if (entry.isDirectory()) {
      const hit = findRecursiveFile(full, predicate, maxDepth - 1);
      if (hit) return hit;
    }
  }
  return null;
}

async function prepareServerEngine({ serverDir, software, version, javaExe, sendLog }) {
  fs.mkdirSync(serverDir, { recursive: true });
  const eng = software || 'paper';
  const ver = version || '1.21.4';
  const javaBin = javaExe && fs.existsSync(javaExe) ? javaExe : 'java';

  const metaMarkerPath = path.join(serverDir, '.reit-engine.json');
  let marker = null;
  if (fs.existsSync(metaMarkerPath)) {
    try {
      marker = JSON.parse(fs.readFileSync(metaMarkerPath, 'utf8'));
    } catch {
      marker = null;
    }
  }

  const sameEngine = marker && marker.software === eng && marker.version === ver;

  if (eng === 'vanilla') {
    const jarPath = path.join(serverDir, 'server.jar');
    if (!fs.existsSync(jarPath) || !sameEngine) {
      sendLog('INFO', `[Server] Загрузка Vanilla server.jar (${ver})…`);
      if (!cachedMojangManifest) {
        cachedMojangManifest = await httpGetJson('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
      }
      const entry = (cachedMojangManifest.versions || []).find((v) => v.id === ver);
      if (!entry?.url) throw new Error(`Версия Minecraft ${ver} не найдена`);
      const meta = await httpGetJson(entry.url);
      if (!meta.downloads?.server?.url) throw new Error(`Для ${ver} отсутствует server.jar`);
      await downloadFile(meta.downloads.server.url, jarPath);
    }
    fs.writeFileSync(metaMarkerPath, JSON.stringify({ software: eng, version: ver }), 'utf8');
    return { launchArgs: ['-jar', 'server.jar', 'nogui'] };
  }

  if (eng === 'paper') {
    const jarPath = path.join(serverDir, 'paper-server.jar');
    if (!fs.existsSync(jarPath) || !sameEngine) {
      sendLog('INFO', `[Server] Поиск последней сборки Paper ${ver}…`);
      const buildInfo = await httpGetJson(
        `https://fill.papermc.io/v3/projects/paper/versions/${encodeURIComponent(ver)}/builds/latest`
      );
      const dlUrl = buildInfo?.downloads?.['server:default']?.url;
      if (!dlUrl) {
        throw new Error(`Paper для Minecraft ${ver} пока не выпущен`);
      }
      sendLog('INFO', `[Server] Скачивание Paper #${buildInfo.id} (${ver})…`);
      await downloadFile(dlUrl, jarPath);
    }
    fs.writeFileSync(metaMarkerPath, JSON.stringify({ software: eng, version: ver }), 'utf8');
    return { launchArgs: ['-jar', 'paper-server.jar', 'nogui'] };
  }

  if (eng === 'purpur') {
    const jarPath = path.join(serverDir, 'purpur-server.jar');
    if (!fs.existsSync(jarPath) || !sameEngine) {
      sendLog('INFO', `[Server] Загрузка Purpur ${ver} (оптимизированное ядро + плагины)…`);
      await downloadFile(`https://api.purpurmc.org/v2/purpur/${encodeURIComponent(ver)}/latest/download`, jarPath);
    }
    fs.writeFileSync(metaMarkerPath, JSON.stringify({ software: eng, version: ver }), 'utf8');
    return { launchArgs: ['-jar', 'purpur-server.jar', 'nogui'] };
  }

  if (eng === 'fabric') {
    const jarPath = path.join(serverDir, 'fabric-server-launch.jar');
    if (!fs.existsSync(jarPath) || !sameEngine) {
      sendLog('INFO', `[Server] Получение версий Fabric Loader для ${ver}…`);
      const [loaders, installers] = await Promise.all([
        httpGetJson(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(ver)}`),
        httpGetJson('https://meta.fabricmc.net/v2/versions/installer')
      ]);
      const chosenLoader = (Array.isArray(loaders) ? loaders.find((l) => l.loader?.stable) || loaders[0] : null)?.loader?.version;
      const chosenInstaller = (Array.isArray(installers) ? installers.find((i) => i.stable) || installers[0] : null)?.version;
      if (!chosenLoader || !chosenInstaller) {
        throw new Error(`Fabric Server не найден для Minecraft ${ver}`);
      }
      const dlUrl = `https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(ver)}/${encodeURIComponent(chosenLoader)}/${encodeURIComponent(chosenInstaller)}/server/jar`;
      sendLog('INFO', `[Server] Скачивание Fabric Server ${chosenLoader} (${ver})…`);
      await downloadFile(dlUrl, jarPath);
    }
    fs.writeFileSync(metaMarkerPath, JSON.stringify({ software: eng, version: ver }), 'utf8');
    return { launchArgs: ['-jar', 'fabric-server-launch.jar', 'nogui'] };
  }

  if (eng === 'forge') {
    const argsFileName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt';
    const installedForge = sameEngine && marker?.forgeVer
      ? path.join(serverDir, 'libraries', 'net', 'minecraftforge', 'forge', `${ver}-${marker.forgeVer}`, argsFileName)
      : '';
    const installedLegacy = sameEngine && marker?.forgeVer ? path.join(serverDir, `forge-${ver}-${marker.forgeVer}.jar`) : '';
    if (installedForge && fs.existsSync(installedForge)) {
      return { launchArgs: [`@${path.relative(serverDir, installedForge)}`, 'nogui'] };
    }
    if (installedLegacy && fs.existsSync(installedLegacy)) {
      return { launchArgs: ['-jar', path.basename(installedLegacy), 'nogui'] };
    }
    const promos = await httpGetJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json');
    const forgeVer = promos?.promos?.[`${ver}-recommended`] || promos?.promos?.[`${ver}-latest`];
    if (!forgeVer) throw new Error(`Forge не найден для Minecraft ${ver}`);

    const forgeWinArgs = path.join(serverDir, 'libraries', 'net', 'minecraftforge', 'forge', `${ver}-${forgeVer}`, argsFileName);
    const legacyJarName = `forge-${ver}-${forgeVer}.jar`;
    const legacyJar = path.join(serverDir, legacyJarName);

    if ((!fs.existsSync(forgeWinArgs) && !fs.existsSync(legacyJar)) || !sameEngine) {
      const instPath = path.join(serverDir, 'forge-installer.jar');
      const instUrl = `https://maven.minecraftforge.net/net/minecraftforge/forge/${ver}-${forgeVer}/forge-${ver}-${forgeVer}-installer.jar`;
      sendLog('INFO', `[Server] Скачивание установщика Forge ${ver}-${forgeVer}…`);
      await downloadFile(instUrl, instPath);
      sendLog('INFO', '[Server] Установка Forge Server (--installServer)…');
      await runCommandAsync(javaBin, ['-jar', instPath, '--installServer'], serverDir, sendLog);
      fs.rmSync(instPath, { force: true });
    }
    fs.writeFileSync(metaMarkerPath, JSON.stringify({ software: eng, version: ver, forgeVer }), 'utf8');
    if (fs.existsSync(forgeWinArgs)) {
      const relWinArgs = path.relative(serverDir, forgeWinArgs);
      return { launchArgs: [`@${relWinArgs}`, 'nogui'] };
    }
    if (fs.existsSync(legacyJar)) {
      return { launchArgs: ['-jar', legacyJarName, 'nogui'] };
    }
    const foundWin = findRecursiveFile(path.join(serverDir, 'libraries'), (n) => n === argsFileName, 6);
    if (foundWin) {
      return { launchArgs: [`@${path.relative(serverDir, foundWin)}`, 'nogui'] };
    }
    throw new Error('Не найден файл запуска Forge после установки');
  }

  if (eng === 'neoforge') {
    const argsFileName = process.platform === 'win32' ? 'win_args.txt' : 'unix_args.txt';
    const existingNeoArgs =
      sameEngine && marker?.neoVer
        ? path.join(serverDir, 'libraries', 'net', 'neoforged', 'neoforge', marker.neoVer, argsFileName)
        : '';
    if (existingNeoArgs && fs.existsSync(existingNeoArgs)) {
      return { launchArgs: [`@${path.relative(serverDir, existingNeoArgs)}`, 'nogui'] };
    }
    const neoData = await httpGetJson('https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge');
    const all = Array.isArray(neoData?.versions) ? neoData.versions : [];
    const parts = ver.split('.');
    const p0 = Number(parts[0] || 0);
    let prefix = parts.length >= 2 ? `${parts[1]}.${parts[2] || '0'}` : ver;
    if (ver === '1.20.1') {
      prefix = '47.1';
    } else if (p0 >= 26) {
      prefix = `${parts[0]}.${parts[1] || '0'}`;
    }
    const matched = all.filter((v) => v.startsWith(`${prefix}.`)).reverse();
    const neoVer = matched.find((v) => !v.includes('beta') && !v.includes('alpha')) || matched[0];
    if (!neoVer) throw new Error(`NeoForge не найден для Minecraft ${ver}`);

    const neoWinArgs = path.join(serverDir, 'libraries', 'net', 'neoforged', 'neoforge', neoVer, argsFileName);
    if (!fs.existsSync(neoWinArgs) || !sameEngine) {
      const instPath = path.join(serverDir, 'neoforge-installer.jar');
      const instUrl = `https://maven.neoforged.net/releases/net/neoforged/neoforge/${neoVer}/neoforge-${neoVer}-installer.jar`;
      sendLog('INFO', `[Server] Скачивание установщика NeoForge ${neoVer}…`);
      await downloadFile(instUrl, instPath);
      sendLog('INFO', '[Server] Установка NeoForge Server (--installServer)…');
      await runCommandAsync(javaBin, ['-jar', instPath, '--installServer'], serverDir, sendLog);
      fs.rmSync(instPath, { force: true });
    }
    fs.writeFileSync(metaMarkerPath, JSON.stringify({ software: eng, version: ver, neoVer }), 'utf8');
    if (fs.existsSync(neoWinArgs)) {
      return { launchArgs: [`@${path.relative(serverDir, neoWinArgs)}`, 'nogui'] };
    }
    const foundWin = findRecursiveFile(path.join(serverDir, 'libraries'), (n) => n === argsFileName, 6);
    if (foundWin) {
      return { launchArgs: [`@${path.relative(serverDir, foundWin)}`, 'nogui'] };
    }
    throw new Error(`Не найден ${argsFileName} после установки NeoForge`);
  }

  throw new Error(`Неизвестное ядро сервера: ${eng}`);
}

function parseProperties(filePath) {
  const props = {
    'server-port': '25565',
    'online-mode': 'false',
    motd: 'Reit Launcher Server',
    'max-players': '20',
    gamemode: 'survival',
    difficulty: 'normal',
    pvp: 'true',
    'allow-flight': 'false',
    'white-list': 'false',
    'enable-command-block': 'true',
    'view-distance': '10',
    'simulation-distance': '10',
    'spawn-protection': '0',
    'level-name': 'world',
    'level-seed': ''
  };
  if (!fs.existsSync(filePath)) return props;
  for (const raw of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq > 0) {
      const k = line.slice(0, eq).trim();
      const v = line.slice(eq + 1).trim();
      props[k] = v;
    }
  }
  return props;
}

function writeProperties(filePath, props) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const existing = parseProperties(filePath);
  const sanitizedPatch = {};
  for (const [k, v] of Object.entries(props || {})) {
    const cleanKey = String(k || '').replace(/[\r\n\0=:#!]/g, '').trim();
    if (!cleanKey) continue;
    let cleanVal = String(v ?? '').replace(/[\r\n\0]+/g, ' ');
    if (cleanKey === 'level-name') {
      cleanVal = security.sanitizeSingleSegment(cleanVal, 'world');
    }
    sanitizedPatch[cleanKey] = cleanVal;
  }
  const merged = { ...existing, ...sanitizedPatch };
  merged['level-name'] = security.sanitizeSingleSegment(merged['level-name'], 'world');
  const lines = [
    '# Reit Server Studio Properties',
    ...Object.entries(merged).map(([k, v]) => `${k}=${String(v ?? '').replace(/[\r\n\0]+/g, ' ')}`)
  ];
  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');
  return merged;
}

function isProtectedSkinAddon(dirPath, fileName) {
  if (security.isSystemSkinModName(fileName)) return true;
  try {
    const metaPath = path.join(dirPath, '.reit-skin-meta.json');
    if (fs.existsSync(metaPath)) {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      const cleanBase = String(fileName || '').replace(/\.disabled$/i, '').toLowerCase();
      if (meta?.fileName && String(meta.fileName).toLowerCase() === cleanBase) return true;
    }
  } catch {}
  return false;
}

function listDirJars(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const visible = [];
  for (const d of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (!d.isFile() || !/\.(jar|jar\.disabled)$/i.test(d.name)) continue;
    if (isProtectedSkinAddon(dirPath, d.name)) {
      if (d.name.endsWith('.disabled')) {
        try {
          const enabledName = d.name.replace(/\.disabled$/i, '');
          fs.renameSync(path.join(dirPath, d.name), security.safeResolveInside(dirPath, enabledName));
        } catch {}
      }
      continue;
    }
    const full = path.join(dirPath, d.name);
    const st = fs.statSync(full);
    const enabled = !d.name.endsWith('.disabled');
    visible.push({
      fileName: d.name,
      displayName: d.name.replace(/\.jar(\.disabled)?$/i, ''),
      enabled,
      sizeBytes: st.size,
      modifiedAt: st.mtime.toISOString()
    });
  }
  return visible.sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function listServerWorlds(serverDir) {
  if (!fs.existsSync(serverDir)) return [];
  const out = [];
  for (const d of fs.readdirSync(serverDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const wDir = path.join(serverDir, d.name);
    if (fs.existsSync(path.join(wDir, 'level.dat'))) {
      let sizeBytes = 0;
      try {
        const walkSize = (p, depth = 0) => {
          if (depth > 6) return;
          for (const item of fs.readdirSync(p, { withFileTypes: true })) {
            const fp = path.join(p, item.name);
            if (item.isFile()) sizeBytes += fs.statSync(fp).size;
            else if (item.isDirectory()) walkSize(fp, depth + 1);
          }
        };
        walkSize(wDir);
      } catch {
        // ignore size calculation errors
      }
      out.push({
        name: d.name,
        path: wDir,
        sizeBytes
      });
    }
  }
  return out;
}

async function inspectServer({ serverId, software, gameDir }) {
  const serverDir = getServerRoot(gameDir, serverId);
  fs.mkdirSync(serverDir, { recursive: true });
  const propsPath = path.join(serverDir, 'server.properties');
  const properties = parseProperties(propsPath);

  const isPluginEngine = software === 'paper' || software === 'purpur';
  const addonsSubDir = isPluginEngine ? 'plugins' : 'mods';
  const addonsDir = path.join(serverDir, addonsSubDir);
  const rawAddons = software === 'vanilla' ? [] : listDirJars(addonsDir);
  const addons = software === 'vanilla'
    ? []
    : await instanceTools.enrichAssetsWithModrinth(serverDir, addonsSubDir, rawAddons).catch(() => rawAddons);
  const worlds = listServerWorlds(serverDir);

  let ops = [];
  const opsPath = path.join(serverDir, 'ops.json');
  if (fs.existsSync(opsPath)) {
    try {
      ops = JSON.parse(fs.readFileSync(opsPath, 'utf8'));
    } catch {
      ops = [];
    }
  }

  let whitelist = [];
  const wlPath = path.join(serverDir, 'whitelist.json');
  if (fs.existsSync(wlPath)) {
    try {
      whitelist = JSON.parse(fs.readFileSync(wlPath, 'utf8'));
    } catch {
      whitelist = [];
    }
  }

  // Also list solo instance saves so user can import any solo world into server in 1 click
  const soloWorlds = [];
  const instRoot = path.join(gameDir, 'instances');
  if (fs.existsSync(instRoot)) {
    for (const inst of fs.readdirSync(instRoot, { withFileTypes: true })) {
      if (!inst.isDirectory()) continue;
      const savesDir = path.join(instRoot, inst.name, 'saves');
      if (!fs.existsSync(savesDir)) continue;
      for (const w of fs.readdirSync(savesDir, { withFileTypes: true })) {
        if (w.isDirectory() && fs.existsSync(path.join(savesDir, w.name, 'level.dat'))) {
          soloWorlds.push({
            instanceId: inst.name,
            name: w.name,
            path: path.join(savesDir, w.name)
          });
        }
      }
    }
  }

  return {
    serverDir,
    addonsSubDir,
    addonsDir,
    addons,
    properties,
    worlds,
    soloWorlds,
    ops: Array.isArray(ops) ? ops : [],
    whitelist: Array.isArray(whitelist) ? whitelist : [],
    installed: fs.existsSync(path.join(serverDir, '.reit-engine.json'))
  };
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (security.isBlockedExecutableName(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function findWorldDir(root) {
  if (fs.existsSync(path.join(root, 'level.dat'))) return root;
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const sub = path.join(root, entry.name);
    if (fs.existsSync(path.join(sub, 'level.dat'))) return sub;
  }
  return null;
}

async function importWorldToServer({ serverId, gameDir, archivePath, folderPath }) {
  const serverDir = getServerRoot(gameDir, serverId);
  fs.mkdirSync(serverDir, { recursive: true });
  const propsPath = path.join(serverDir, 'server.properties');
  const props = parseProperties(propsPath);
  const levelName = security.sanitizeSingleSegment(props['level-name'], 'world');
  const targetWorldDir = security.safeResolveInside(serverDir, levelName);

  const tmpBase = path.join(gameDir || os.tmpdir(), 'runtime', '_tmp');
  fs.mkdirSync(tmpBase, { recursive: true });
  const tmpRoot = fs.mkdtempSync(path.join(tmpBase, 'reit-world-'));
  try {
    let sourceWorldDir = null;
    if (archivePath) {
      const exDir = path.join(tmpRoot, 'extracted');
      await extract(archivePath, { dir: exDir });
      sourceWorldDir = findWorldDir(exDir);
    } else if (folderPath) {
      sourceWorldDir = findWorldDir(folderPath);
    }

    if (!sourceWorldDir) {
      throw new Error('В выбранном архиве или папке не найден level.dat (папка мира Minecraft)');
    }

    // Remove session.lock if locked previously and replace target world cleanly
    fs.rmSync(targetWorldDir, { recursive: true, force: true });
    copyDirRecursive(sourceWorldDir, targetWorldDir);
    const lockFile = path.join(targetWorldDir, 'session.lock');
    if (fs.existsSync(lockFile)) fs.rmSync(lockFile, { force: true });
    writeProperties(propsPath, { 'level-name': levelName });
    return { ok: true, worldName: levelName };
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

function backupWorldToZip({ serverId, gameDir, destZipPath }) {
  if (!destZipPath || typeof destZipPath !== 'string' || /^(\\\\|\/\/)/.test(destZipPath.trim()) || security.isBlockedExecutableName(destZipPath)) {
    throw new Error('Unsafe backup path');
  }
  const serverDir = getServerRoot(gameDir, serverId);
  const props = parseProperties(path.join(serverDir, 'server.properties'));
  const levelName = security.sanitizeSingleSegment(props['level-name'], 'world');
  const worldDir = security.safeResolveInside(serverDir, levelName);
  if (!fs.existsSync(worldDir)) {
    throw new Error(`Мир "${levelName}" ещё не сгенерирован`);
  }
  const AdmZip = getAdmZip();
  const zip = new AdmZip();
  zip.addLocalFolder(worldDir, levelName);
  zip.writeZip(destZipPath);
  return { ok: true, destZipPath };
}

function resetServerWorld({ serverId, gameDir }) {
  const serverDir = getServerRoot(gameDir, serverId);
  const props = parseProperties(path.join(serverDir, 'server.properties'));
  const levelName = security.sanitizeSingleSegment(props['level-name'], 'world');
  for (const name of [levelName, `${levelName}_nether`, `${levelName}_the_end`]) {
    const p = security.safeResolveInside(serverDir, name);
    if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
  }
  return { ok: true };
}

async function installServerAddonsFromPaths({ serverId, software, gameDir, filePaths }) {
  const serverDir = getServerRoot(gameDir, serverId);
  const subDir = software === 'paper' || software === 'purpur' ? 'plugins' : 'mods';
  const targetDir = path.join(serverDir, subDir);
  fs.mkdirSync(targetDir, { recursive: true });
  let count = 0;
  for (const fp of filePaths || []) {
    if (!fp || !fs.existsSync(fp)) continue;
    const safeName = security.sanitizeSingleSegment(path.basename(fp), '');
    if (!safeName || security.isBlockedExecutableName(safeName) || security.isSystemSkinModName(safeName) || security.isSystemSkinPackName(safeName)) continue;
    fs.copyFileSync(fp, security.safeResolveInside(targetDir, safeName));
    count += 1;
  }
  return { ok: true, count };
}

async function installServerAddonFromUrl({ serverId, software, gameDir, url, fileName, source, projectId, title, iconUrl, modVersion, mcVersion }) {
  security.assertTrustedModCdnUrl(url);
  const serverDir = getServerRoot(gameDir, serverId);
  const subDir = software === 'paper' || software === 'purpur' ? 'plugins' : 'mods';
  const targetDir = path.join(serverDir, subDir);
  fs.mkdirSync(targetDir, { recursive: true });
  const safeName = security.sanitizeSingleSegment(path.basename(String(fileName || '')), 'addon.jar');
  if (security.isBlockedExecutableName(safeName) || isProtectedSkinAddon(targetDir, safeName) || security.isSystemSkinPackName(safeName)) {
    throw new Error('Blocked protected or executable filename');
  }
  const dest = security.safeResolveInside(targetDir, safeName);
  await downloadFile(url, dest);
  instanceTools.recordInstalledAssetSource(serverDir, subDir, safeName, {
    url,
    source: source || 'modrinth',
    projectId,
    title,
    iconUrl,
    modVersion,
    mcVersion: mcVersion || '',
    loader: software
  });
  return { ok: true, dest };
}

function toggleServerAddon({ serverId, software, gameDir, fileName }) {
  const serverDir = getServerRoot(gameDir, serverId);
  const subDir = software === 'paper' || software === 'purpur' ? 'plugins' : 'mods';
  const dir = path.join(serverDir, subDir);
  const safeName = security.sanitizeSingleSegment(fileName, '');
  if (!safeName) return { ok: false };
  if (isProtectedSkinAddon(dir, safeName)) {
    const full = security.safeResolveInside(dir, safeName);
    if (safeName.endsWith('.disabled') && fs.existsSync(full)) {
      const enabledName = safeName.replace(/\.disabled$/i, '');
      try {
        fs.renameSync(full, security.safeResolveInside(dir, enabledName));
      } catch {}
    }
    return { ok: false, error: 'Системный мод/плагин скинов нельзя отключить' };
  }
  const full = security.safeResolveInside(dir, safeName);
  if (!fs.existsSync(full)) return { ok: false };
  const nextName = safeName.endsWith('.disabled') ? safeName.replace(/\.disabled$/i, '') : `${safeName}.disabled`;
  fs.renameSync(full, security.safeResolveInside(dir, nextName));
  return { ok: true, fileName: nextName };
}

function deleteServerAddon({ serverId, software, gameDir, fileName }) {
  const serverDir = getServerRoot(gameDir, serverId);
  const subDir = software === 'paper' || software === 'purpur' ? 'plugins' : 'mods';
  const dir = path.join(serverDir, subDir);
  const safeName = security.sanitizeSingleSegment(fileName, '');
  if (!safeName) return { ok: false };
  if (isProtectedSkinAddon(dir, safeName)) {
    return { ok: false, error: 'Системный мод/плагин скинов нельзя удалить' };
  }
  const full = security.safeResolveInside(dir, safeName);
  if (fs.existsSync(full)) fs.rmSync(full, { force: true });
  try {
    const manifestPath = path.join(serverDir, '.reit-sources.json');
    if (fs.existsSync(manifestPath)) {
      const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const baseKey = safeName.replace(/\.disabled$/i, '');
      let changed = false;
      for (const k of [safeName, baseKey, `${baseKey}.disabled`]) {
        if (m && typeof m === 'object' && k in m) {
          delete m[k];
          changed = true;
        }
      }
      if (changed) fs.writeFileSync(manifestPath, JSON.stringify(m, null, 2), 'utf8');
    }
  } catch {}
  return { ok: true };
}

async function resolveModrinthAddonFile(projectId, mcVersion, loadersList) {
  for (const loader of loadersList) {
    try {
      const qs = new URLSearchParams();
      if (loader) qs.set('loaders', JSON.stringify([loader]));
      if (mcVersion) qs.set('game_versions', JSON.stringify([mcVersion]));
      const list = await httpGetJson(`https://api.modrinth.com/v2/project/${projectId}/version?${qs.toString()}`);
      if (Array.isArray(list) && list.length > 0) {
        const f = (list[0].files || []).find((x) => x.primary) || list[0].files?.[0];
        if (f?.url && f?.filename) return { url: f.url, fileName: f.filename };
      }
    } catch {
      // try next loader filter
    }
  }
  for (const loader of loadersList) {
    try {
      const qs = new URLSearchParams();
      if (loader) qs.set('loaders', JSON.stringify([loader]));
      const list = await httpGetJson(`https://api.modrinth.com/v2/project/${projectId}/version?${qs.toString()}`);
      if (Array.isArray(list) && list.length > 0) {
        const f = (list[0].files || []).find((x) => x.primary) || list[0].files?.[0];
        if (f?.url && f?.filename) return { url: f.url, fileName: f.filename };
      }
    } catch {
      // ignore
    }
  }
  return null;
}

async function ensureServerSkinSupport({ serverDir, software, version, sendLog }) {
  const eng = software || 'paper';
  if (eng === 'vanilla') {
    sendLog?.('INFO', '[Reit Skin Server] Vanilla не поддерживает серверные плагины; клиенты Reit используют локальный Yggdrasil скин-сервер. Для отображения скинов игрокам с других лаунчеров выберите Paper или Fabric.');
    return;
  }
  const subDir = eng === 'paper' || eng === 'purpur' ? 'plugins' : 'mods';
  const dirPath = path.join(serverDir, subDir);
  fs.mkdirSync(dirPath, { recursive: true });
  const metaPath = path.join(dirPath, '.reit-skin-meta.json');
  let recordedEngine = '';
  try {
    if (fs.existsSync(metaPath)) {
      recordedEngine = String(JSON.parse(fs.readFileSync(metaPath, 'utf8'))?.engine || '');
    }
  } catch {}
  const existing = fs.readdirSync(dirPath).filter((f) => /skins?restorer/i.test(f));
  const engineChanged = Boolean(recordedEngine && recordedEngine !== eng);
  if (existing.length > 0 && !engineChanged) {
    for (const f of existing) {
      if (f.endsWith('.disabled')) {
        try {
          const enabledName = f.replace(/\.disabled$/i, '');
          fs.renameSync(path.join(dirPath, f), security.safeResolveInside(dirPath, enabledName));
        } catch {}
      }
    }
    if (!recordedEngine) {
      try { fs.writeFileSync(metaPath, JSON.stringify({ engine: eng, version: String(version || '') }), 'utf8'); } catch {}
    }
    return;
  }
  if (engineChanged && existing.length > 0) {
    for (const f of existing) {
      try { fs.unlinkSync(path.join(dirPath, f)); } catch {}
    }
  }
  try {
    let file = null;
    if (eng === 'paper' || eng === 'purpur') {
      file = await resolveModrinthAddonFile('TsLS8Py5', version, ['paper', 'purpur', 'spigot', 'bukkit']);
    } else if (eng === 'fabric' || eng === 'neoforge') {
      file = await resolveModrinthAddonFile('TsLS8Py5', version, [eng]);
      if (!file) file = await resolveModrinthAddonFile('ghrZDhGW', version, [eng]);
    } else if (eng === 'forge') {
      file = await resolveModrinthAddonFile('TsLS8Py5', version, ['forge']);
      if (!file) file = await resolveModrinthAddonFile('ghrZDhGW', version, ['forge']);
    }
    if (!file) {
      try {
        const rel = await httpGetJson('https://api.github.com/repos/SkinsRestorer/SkinsRestorer/releases/latest');
        const jarAsset = (rel?.assets || []).find((a) => /^SkinsRestorer.*\.jar$/i.test(String(a?.name || '')));
        if (jarAsset?.browser_download_url) {
          file = { url: jarAsset.browser_download_url, fileName: jarAsset.name || 'SkinsRestorer.jar' };
        }
      } catch {}
    }
    if (file?.url && file?.fileName) {
      const safeName = security.sanitizeSingleSegment(file.fileName, 'SkinsRestorer.jar');
      const dest = security.safeResolveInside(dirPath, safeName);
      sendLog?.('INFO', `[Reit Skin Server] Установка ${safeName} для отображения скинов всем игрокам…`);
      await downloadFile(file.url, dest);
      try { fs.writeFileSync(metaPath, JSON.stringify({ engine: eng, version: String(version || ''), fileName: safeName }), 'utf8'); } catch {}
      sendLog?.('INFO', `[Reit Skin Server] ${safeName} готов!`);
    }
  } catch (err) {
    sendLog?.('WARN', `[Reit Skin Server] Пропущена автоустановка SkinsRestorer: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function syncServerToClientModpack({ serverId, software, gameDir, instanceId }) {
  const serverDir = getServerRoot(gameDir, serverId);
  const safeInstId = security.sanitizeSingleSegment(instanceId, '');
  if (!safeInstId) return { ok: false, copiedCount: 0, fileNames: [], error: 'Invalid instanceId' };
  const instanceDir = security.safeResolveInside(path.join(path.resolve(gameDir), 'instances'), safeInstId);
  const clientModsDir = path.join(instanceDir, 'mods');
  fs.mkdirSync(clientModsDir, { recursive: true });

  const isPluginEngine = software === 'paper' || software === 'purpur' || software === 'vanilla';
  if (isPluginEngine) {
    return { ok: true, copiedCount: 0, fileNames: [], note: 'plugin-or-vanilla' };
  }

  const serverModsDir = path.join(serverDir, 'mods');
  if (!fs.existsSync(serverModsDir)) {
    return { ok: true, copiedCount: 0, fileNames: [] };
  }

  const serverManifest = instanceTools.readSourcesManifest(serverDir);
  const clientManifest = instanceTools.readSourcesManifest(instanceDir);
  const copied = [];
  const serverJarNames = new Set();

  for (const d of fs.readdirSync(serverModsDir, { withFileTypes: true })) {
    if (!d.isFile() || !/\.jar$/i.test(d.name)) continue;
    if (isProtectedSkinAddon(serverModsDir, d.name)) continue;
    const safeName = security.sanitizeSingleSegment(d.name, '');
    if (!safeName || security.isBlockedExecutableName(safeName)) continue;
    serverJarNames.add(safeName.toLowerCase());
    const srcPath = security.safeResolveInside(serverModsDir, safeName);
    const dstPath = security.safeResolveInside(clientModsDir, safeName);
    fs.copyFileSync(srcPath, dstPath);
    copied.push(safeName);
    const mKey = `mods/${safeName.toLowerCase()}`;
    if (serverManifest[mKey]) {
      clientManifest[mKey] = { ...serverManifest[mKey], subDir: 'mods', fileName: safeName };
    }
  }
  // Prune mods in linked client that were removed from server
  const removed = [];
  for (const d of fs.readdirSync(clientModsDir, { withFileTypes: true })) {
    if (!d.isFile() || !/\.jar(\.disabled)?$/i.test(d.name)) continue;
    if (security.isSystemSkinModName(d.name)) continue;
    const cleanLower = d.name.replace(/\.disabled$/i, '').toLowerCase();
    if (!serverJarNames.has(cleanLower)) {
      try {
        fs.rmSync(security.safeResolveInside(clientModsDir, d.name), { force: true });
        delete clientManifest[`mods/${cleanLower}`];
        removed.push(d.name);
      } catch {}
    }
  }
  instanceTools.writeSourcesManifest(instanceDir, clientManifest);
  try {
    const props = parseProperties(path.join(serverDir, 'server.properties'));
    const srvPort = Number(props['server-port']) || 25565;
    instanceTools.upsertServerInServersDat(instanceDir, {
      name: String(props['motd'] || `Server :${srvPort}`).slice(0, 48),
      ip: `127.0.0.1:${srvPort}`
    });
  } catch {}
  return { ok: true, copiedCount: copied.length, removedCount: removed.length, fileNames: copied, removedFiles: removed };
}

async function installServerWorldFromUrl({ serverId, gameDir, url, fileName, mode = 'auto' }) {
  security.assertTrustedModCdnUrl(url);
  const serverDir = getServerRoot(gameDir, serverId);
  fs.mkdirSync(serverDir, { recursive: true });
  const propsPath = path.join(serverDir, 'server.properties');
  const props = parseProperties(propsPath);
  const levelName = security.sanitizeSingleSegment(props['level-name'], 'world');
  const safeName = security.sanitizeSingleSegment(path.basename(String(fileName || 'map.zip')), 'map.zip');
  const lower = safeName.toLowerCase();

  if (mode === 'plugin') {
    const pDir = path.join(serverDir, 'plugins');
    fs.mkdirSync(pDir, { recursive: true });
    const dest = security.safeResolveInside(pDir, safeName);
    await downloadFile(url, dest);
    return { ok: true, kind: 'plugin', dest };
  }

  if (mode === 'datapack' || lower.endsWith('.jar')) {
    const dpDir = path.join(serverDir, levelName, 'datapacks');
    fs.mkdirSync(dpDir, { recursive: true });
    const dest = security.safeResolveInside(dpDir, safeName);
    await downloadFile(url, dest);
    return { ok: true, kind: 'datapack', dest, worldName: levelName };
  }

  const tmpZip = path.join(os.tmpdir(), `reit-world-${Date.now()}.zip`);
  try {
    await downloadFile(url, tmpZip);
    return await importWorldToServer({ serverId, gameDir, archivePath: tmpZip });
  } finally {
    if (fs.existsSync(tmpZip)) fs.rmSync(tmpZip, { force: true });
  }
}

async function startServer({ serverId, software, version, port, ramMb, onlineMode, motd, gameDir, javaExe, enableSkinServer = true, sendLog, sendStatus }) {
  if (activeServerChild || serverStarting) {
    return {
      error: 'Один сервер уже запущен — сначала остановите его',
      localAddress: activeServerMeta?.address || '127.0.0.1:25565',
      serverId: activeServerMeta?.serverId,
      lanIp: getLanIpv4(),
      port: activeServerMeta?.port || 25565
    };
  }
  serverStarting = true;
  try {
    const serverDir = getServerRoot(gameDir, serverId);
    fs.mkdirSync(serverDir, { recursive: true });
    if (software !== 'vanilla') {
      fs.mkdirSync(path.join(serverDir, software === 'paper' || software === 'purpur' ? 'plugins' : 'mods'), {
        recursive: true
      });
    }

    const { launchArgs } = await prepareServerEngine({
      serverDir,
      software: software || 'paper',
      version: version || '1.21.4',
      javaExe,
      sendLog
    });

    if (enableSkinServer !== false) {
      await ensureServerSkinSupport({
        serverDir,
        software: software || 'paper',
        version: version || '1.21.4',
        sendLog
      });
    }

    if (['fabric', 'quilt', 'forge', 'neoforge'].includes(String(software || '').toLowerCase())) {
      try {
        await instanceTools.ensureModDependencies({
          instanceDir: serverDir,
          mcVersion: version || '1.21.4',
          loader: String(software).toLowerCase(),
          sendLog
        });
      } catch (err) {
        sendLog?.('WARN', `[Server Deps] ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    fs.writeFileSync(path.join(serverDir, 'eula.txt'), 'eula=true\n', 'utf8');
    const chosenPort = Number(port) || 25565;
    const propsPath = path.join(serverDir, 'server.properties');
    const existingProps = parseProperties(propsPath);
    const props = writeProperties(propsPath, {
      ...existingProps,
      'server-port': String(chosenPort),
      ...(onlineMode !== undefined ? { 'online-mode': String(Boolean(onlineMode)) } : {}),
      ...(motd ? { motd } : {})
    });

    const maxRam = Math.max(1024, Number(ramMb) || 2048);
    const javaBin = javaExe && fs.existsSync(javaExe) ? javaExe : 'java';

    // For Forge/NeoForge @win_args.txt, write RAM into user_jvm_args.txt cleanly
    const finalArgs = launchArgs.some((a) => a.startsWith('@'))
      ? (() => {
          fs.writeFileSync(path.join(serverDir, 'user_jvm_args.txt'), `-Xmx${maxRam}M\n-Xms512M\n`, 'utf8');
          return ['@user_jvm_args.txt', ...launchArgs];
        })()
      : [`-Xmx${maxRam}M`, `-Xms${Math.min(1024, Math.floor(maxRam / 2))}M`, ...launchArgs];

    sendLog('INFO', `[Server] Запуск ${software || 'paper'} ${version} (${maxRam} MB, порт ${props['server-port']})…`);

    const portAlreadyBound = await probeLocalTcpPort(chosenPort, 500);
    if (portAlreadyBound) {
      sendLog('WARN', `[Server] Порт ${chosenPort} уже занят другим процессом — готовность будет определяться только по логу сервера`);
    }

    const spawnedServer = spawn(javaBin, finalArgs, {
      cwd: serverDir,
      windowsHide: true
    });
    activeServerChild = spawnedServer;

    const lanIp = getLanIpv4();
    const address = `${lanIp}:${chosenPort}`;
    activeServerReady = false;
    activeServerMeta = { serverId, address, port: chosenPort, software, version, ready: false };
    sendStatus({ running: true, ready: false, address, serverId });

    const markServerReady = () => {
      if (activeServerChild !== spawnedServer || activeServerReady) return;
      clearReadyProbe();
      activeServerReady = true;
      if (activeServerMeta) activeServerMeta.ready = true;
      sendLog('INFO', `[Server] Сервер полностью запущен и готов к подключению (${address})!`);
      sendStatus({ running: true, ready: true, address, serverId });
      settleServerReadyWaiters({ ok: true, ready: true, address, port: chosenPort, serverId });
    };

    // Fallback TCP probe (delayed 2.5s and skipped if port was already occupied) so modded/legacy servers without standard "Done (" log still mark ready
    if (!portAlreadyBound) {
      readyProbeDelayTimer = setTimeout(() => {
        readyProbeDelayTimer = null;
        if (activeServerChild !== spawnedServer || activeServerReady) return;
        readyProbeTimer = setInterval(async () => {
          if (activeServerChild !== spawnedServer || activeServerReady) {
            clearReadyProbe();
            return;
          }
          const ok = await probeLocalTcpPort(chosenPort, 900);
          if (ok && activeServerChild === spawnedServer && !activeServerReady) {
            markServerReady();
          }
        }, 1500);
      }, 2500);
    }

    let stoppedReported = false;
    const reportStopped = () => {
      if (stoppedReported) return;
      stoppedReported = true;
      clearReadyProbe();
      activeServerReady = false;
      settleServerReadyWaiters({ ok: false, error: 'Сервер остановился во время запуска (проверьте консоль сервера)' });
      if (activeTunnelChild || tunnelDesiredState || tunnelReconnectTimer) {
        stopPublicTunnel(lastTunnelStatusSender);
      }
      sendStatus({ running: false, ready: false });
    };

    const READY_LINE_RE = /Done \(\d+(?:[.,]\d+)?s\)!|For help, type "help"|RCON running on|Timings Reset/i;
    spawnedServer.stdout.on('data', (d) => {
      for (const line of String(d).split(/\r?\n/).filter(Boolean)) {
        sendLog('INFO', `[Server] ${line}`);
        if (!activeServerReady && READY_LINE_RE.test(line)) {
          markServerReady();
        }
      }
    });
    spawnedServer.stderr.on('data', (d) => {
      for (const line of String(d).split(/\r?\n/).filter(Boolean)) sendLog('WARN', `[Server] ${line}`);
    });
    spawnedServer.on('error', (err) => {
      if (activeServerChild === spawnedServer) {
        activeServerChild = null;
        activeServerReady = false;
        activeServerMeta = null;
      }
      sendLog('ERROR', `[Server] Не удалось запустить процесс: ${err?.message || err}`);
      reportStopped();
    });
    spawnedServer.on('close', (code) => {
      if (activeServerChild === spawnedServer) {
        activeServerChild = null;
        activeServerReady = false;
        activeServerMeta = null;
      }
      sendLog('INFO', `[Server] Сервер остановлен (код ${code})`);
      reportStopped();
    });

    return { lanIp, localAddress: address, port: chosenPort, serverId, ready: false };
  } catch (err) {
    clearReadyProbe();
    activeServerReady = false;
    settleServerReadyWaiters({ ok: false, error: err instanceof Error ? err.message : String(err) });
    throw err;
  } finally {
    serverStarting = false;
  }
}

function stopServerImmediate() {
  clearReadyProbe();
  activeServerReady = false;
  if (!activeServerChild) {
    settleServerReadyWaiters({ ok: false, error: 'Сервер остановлен' });
    if (activeTunnelChild || tunnelDesiredState || tunnelReconnectTimer) {
      stopPublicTunnel(lastTunnelStatusSender);
    }
    return false;
  }
  const target = activeServerChild;
  activeServerChild = null;
  activeServerMeta = null;
  settleServerReadyWaiters({ ok: false, error: 'Сервер остановлен' });
  if (activeTunnelChild || tunnelDesiredState || tunnelReconnectTimer) {
    stopPublicTunnel(lastTunnelStatusSender);
  }
  try {
    target.stdin.write('stop\n');
  } catch {}
  try {
    if (process.platform === 'win32' && target.pid) {
      const tk = spawn('taskkill', ['/PID', String(target.pid), '/T', '/F'], { windowsHide: true });
      tk.on('error', () => {});
    } else if (target.pid) {
      try { process.kill(-target.pid, 'SIGTERM'); } catch {}
      try { target.kill(); } catch {}
    } else {
      target.kill();
    }
  } catch {}
  return true;
}

function stopServer() {
  if (!activeServerChild) {
    if (activeTunnelChild || tunnelDesiredState || tunnelReconnectTimer) {
      stopPublicTunnel(lastTunnelStatusSender);
    }
    return false;
  }
  const target = activeServerChild;
  if (activeTunnelChild || tunnelDesiredState || tunnelReconnectTimer) {
    stopPublicTunnel(lastTunnelStatusSender);
  }
  if (target._stopping) return true;
  target._stopping = true;
  try {
    target.stdin.write('stop\n');
  } catch {
    // ignore
  }
  const forceTimer = setTimeout(() => {
    if (activeServerChild === target) {
      try {
        if (process.platform === 'win32' && target.pid) {
          const tk = require('child_process').spawn('taskkill', ['/PID', String(target.pid), '/T', '/F'], { windowsHide: true });
          tk.on('error', () => {});
        } else {
          target.kill();
        }
      } catch {
        // ignore
      }
      activeServerChild = null;
      activeServerReady = false;
      activeServerMeta = null;
      clearReadyProbe();
      settleServerReadyWaiters({ ok: false, error: 'Сервер остановлен' });
    }
  }, 3500);
  target.once('close', () => clearTimeout(forceTimer));
  return true;
}

function sendServerCommand(command) {
  const clean = String(command || '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .replace(/^\/+/, '');
  if (!activeServerChild || !clean) return false;
  try {
    activeServerChild.stdin.write(`${clean}\n`);
    return true;
  } catch {
    return false;
  }
}

function waitForServerReady(timeoutMs = 180000, expectedServerId = '') {
  if (!activeServerChild && !serverStarting) {
    return Promise.resolve({ ok: false, error: 'Сервер не запущен' });
  }
  const wantId = String(expectedServerId || '').trim();
  if (wantId && activeServerMeta?.serverId && activeServerMeta.serverId !== wantId) {
    return Promise.resolve({ ok: false, error: 'Запущен другой сервер' });
  }
  if (activeServerChild && activeServerReady) {
    return Promise.resolve({ ok: true, ready: true, ...(activeServerMeta || {}) });
  }
  const safeTimeout = Math.max(5000, Math.min(300000, Number(timeoutMs) || 180000));
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const idx = serverReadyWaiters.indexOf(finish);
      if (idx >= 0) serverReadyWaiters.splice(idx, 1);
      resolve(res);
    };
    const timer = setTimeout(() => {
      finish({ ok: false, error: 'Превышено время ожидания запуска сервера' });
    }, safeTimeout);
    serverReadyWaiters.push(finish);
  });
}

function getServerStatus() {
  return {
    running: Boolean(activeServerChild),
    ready: Boolean(activeServerChild && activeServerReady),
    ...(activeServerMeta || {})
  };
}

function deleteServerDir({ serverId, gameDir }) {
  if (activeServerChild && activeServerMeta?.serverId === serverId) {
    return { ok: false, error: 'Сначала остановите запущенный сервер перед удалением' };
  }
  const serverDir = getServerRoot(gameDir, serverId);
  if (fs.existsSync(serverDir)) {
    fs.rmSync(serverDir, { recursive: true, force: true });
  }
  return { ok: true };
}

function stopPublicTunnel(sendTunnelStatus) {
  tunnelDesiredState = null;
  if (tunnelReconnectTimer) {
    clearTimeout(tunnelReconnectTimer);
    tunnelReconnectTimer = null;
  }
  if (activeTunnelChild) {
    const t = activeTunnelChild;
    activeTunnelChild = null;
    activeTunnelMeta = null;
    try {
      t.kill();
    } catch {
      // ignore
    }
    sendTunnelStatus?.({ running: false });
    return true;
  }
  activeTunnelMeta = null;
  sendTunnelStatus?.({ running: false });
  return false;
}

function getTunnelStatus() {
  return {
    running: Boolean(activeTunnelChild),
    ...(activeTunnelMeta || {})
  };
}

function resolveSshBinary() {
  if (process.platform !== 'win32') {
    const posixCandidates = ['/usr/bin/ssh', '/usr/local/bin/ssh', '/opt/homebrew/bin/ssh'];
    for (const c of posixCandidates) {
      if (fs.existsSync(c)) return c;
    }
    return 'ssh';
  }
  const candidates = [
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe'),
    path.join(process.env.SystemRoot || 'C:\\Windows', 'Sysnative', 'OpenSSH', 'ssh.exe'),
    'C:\\Program Files\\Git\\usr\\bin\\ssh.exe',
    'ssh.exe'
  ];
  for (const c of candidates) {
    if (c === 'ssh.exe') return c;
    if (fs.existsSync(c)) return c;
  }
  return 'ssh.exe';
}

function resolveHostIpv4(host) {
  return new Promise((resolve) => {
    try {
      const resolver = new dns.Resolver();
      resolver.setServers(['8.8.8.8', '1.1.1.1']);
      resolver.resolve4(host, (err, ips) => {
        if (!err && Array.isArray(ips) && ips[0]) {
          resolve(ips[0]);
          return;
        }
        dns.lookup(host, { family: 4 }, (err2, ip2) => {
          resolve(!err2 && ip2 ? ip2 : null);
        });
      });
    } catch {
      resolve(null);
    }
  });
}

function spawnPinggyAttempt({ targetPort, runtimeDir, sshBin, endpointHost, endpointPort, askPassCmd, sendLog, sendTunnelStatus, scheduleReconnect }) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      SSH_ASKPASS: askPassCmd,
      SSH_ASKPASS_REQUIRE: 'force',
      DISPLAY: 'none:0'
    };
    const sshArgs = [
      '-tt',
      '-o',
      'StrictHostKeyChecking=no',
      '-o',
      process.platform === 'win32' ? 'UserKnownHostsFile=NUL' : 'UserKnownHostsFile=/dev/null',
      '-o',
      'PubkeyAuthentication=no',
      '-o',
      'ConnectTimeout=10',
      '-o',
      'ExitOnForwardFailure=yes',
      '-o',
      'Compression=no',
      '-o',
      'TCPKeepAlive=yes',
      '-o',
      'ServerAliveInterval=20',
      '-o',
      'ServerAliveCountMax=6',
      '-p',
      String(endpointPort || 443),
      '-R',
      `0:127.0.0.1:${targetPort}`,
      `tcp@${endpointHost}`
    ];

    const child = spawn(sshBin, sshArgs, {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    activeTunnelChild = child;

    let rawOut = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try { child.kill(); } catch {}
      if (activeTunnelChild === child) activeTunnelChild = null;
      reject(new Error(`Таймаут подключения ${endpointHost}:${endpointPort}`));
    }, 15000);

    const handleChunk = async (chunk) => {
      if (settled) return;
      rawOut += String(chunk);
      if (rawOut.length > 16384) rawOut = rawOut.slice(-8192);
      const clean = rawOut.replace(/\x1b\[[0-9;]*m/g, '');
      const match = clean.match(/tcp:\/\/([a-z0-9.-]+:\d+)/i);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        const domainAddress = match[1];
        const [host, remotePort] = domainAddress.split(':');
        const resolvedIp = await resolveHostIpv4(host);
        if (activeTunnelChild !== child) {
          reject(new Error('Туннель отменён'));
          return;
        }
        const safeIp = resolvedIp && /^\d{1,3}(\.\d{1,3}){3}$/.test(resolvedIp) ? resolvedIp : null;
        const directAddress = safeIp ? `${safeIp}:${remotePort}` : domainAddress;
        activeTunnelMeta = {
          running: true,
          mode: 'pinggy',
          domainAddress,
          directAddress,
          localPort: targetPort
        };
        sendTunnelStatus?.(activeTunnelMeta);
        sendLog?.('INFO', `[Ree Connect] Публичный IP готов: ${directAddress} (${domainAddress})`);
        resolve({ ok: true, ...activeTunnelMeta });
      }
    };

    child.stdout.on('data', handleChunk);
    child.stderr.on('data', handleChunk);

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (activeTunnelChild === child) activeTunnelChild = null;
        reject(new Error(`Не удалось запустить SSH (${sshBin}): ${err.message}`));
      }
    });

    child.on('close', (code) => {
      const wasActive = activeTunnelChild === child;
      if (wasActive) {
        activeTunnelChild = null;
        activeTunnelMeta = null;
        sendTunnelStatus?.({ running: false, reconnecting: Boolean(tunnelDesiredState) });
      }
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Туннель ${endpointHost} закрылся до выдачи IP (код ${code ?? 0})`));
        return;
      }
      if (wasActive && tunnelDesiredState) {
        sendLog?.('WARN', `[Ree Connect] Бесплатная сессия истекла или оборвалась (код ${code ?? 0}) — переподключаем публичный IP…`);
        scheduleReconnect?.();
      }
    });
  });
}

function resolvePlayitDownloadMeta() {
  const arch = process.arch === 'arm64' ? 'aarch64' : 'amd64';
  if (process.platform === 'win32') {
    return {
      binName: 'playit.exe',
      url: 'https://github.com/playit-cloud/playit-agent/releases/download/v2.1.0/playit-windows-x86_64.exe'
    };
  }
  if (process.platform === 'darwin') {
    return {
      binName: 'playit',
      url: `https://github.com/playit-cloud/playit-agent/releases/download/v2.1.0/playit-darwin-${arch}`
    };
  }
  return {
    binName: 'playit',
    url: `https://github.com/playit-cloud/playit-agent/releases/download/v2.1.0/playit-linux-${arch}`
  };
}

async function startPlayitTunnel({ gameDir, sendLog, sendTunnelStatus }) {
  const runtimeDir = path.join(gameDir || os.tmpdir(), 'runtime', 'playit');
  const meta = resolvePlayitDownloadMeta();
  const exePath = path.join(runtimeDir, meta.binName);
  if (!fs.existsSync(exePath)) {
    fs.mkdirSync(runtimeDir, { recursive: true });
    sendLog?.('INFO', '[Ree Connect] Загрузка Playit.gg агента (без лимита 30 минут)…');
    await downloadFile(
      meta.url,
      exePath,
      5,
      { allowExecutable: true }
    );
    if (process.platform !== 'win32') {
      try {
        fs.chmodSync(exePath, 0o755);
      } catch {}
    }
  }
  if (!tunnelDesiredState) {
    throw new Error('Туннель отменён');
  }
  return new Promise((resolve, reject) => {
    const child = spawn(exePath, [], {
      cwd: runtimeDir,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    });
    activeTunnelChild = child;
    let settled = false;
    let outBuf = '';
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        activeTunnelMeta = {
          running: true,
          mode: 'playit',
          directAddress: 'Откройте ссылку Playit в консоли',
          domainAddress: 'playit.gg'
        };
        sendTunnelStatus?.(activeTunnelMeta);
        resolve({ ok: true, ...activeTunnelMeta });
      }
    }, 12000);

    const onData = (chunk) => {
      const text = String(chunk).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
      for (const l of text.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)) {
        if (/claim|tunnel|address|joinmc|playit/i.test(l)) sendLog?.('INFO', `[Playit] ${l}`);
      }
      outBuf += text;
      if (outBuf.length > 16384) outBuf = outBuf.slice(-8192);
      const claimMatch = outBuf.match(/https:\/\/playit\.gg\/claim\/[A-Za-z0-9_-]+/i);
      const addrMatch = outBuf.match(/([a-z0-9-]+\.(?:joinmc\.link|gl\.joinmc\.link|ply\.gg|at\.ply\.gg)(?::\d+)?)/i);
      if (addrMatch) {
        activeTunnelMeta = {
          running: true,
          mode: 'playit',
          directAddress: addrMatch[1],
          domainAddress: addrMatch[1]
        };
        sendTunnelStatus?.(activeTunnelMeta);
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          sendLog?.('INFO', `[Playit] Постоянный адрес без лимита времени: ${addrMatch[1]}`);
          resolve({ ok: true, ...activeTunnelMeta });
        }
      } else if (claimMatch && !settled) {
        settled = true;
        clearTimeout(timer);
        activeTunnelMeta = {
          running: true,
          mode: 'playit',
          directAddress: claimMatch[0],
          domainAddress: claimMatch[0],
          claimUrl: claimMatch[0]
        };
        sendTunnelStatus?.(activeTunnelMeta);
        sendLog?.('INFO', `[Playit] Привяжите тоннель 1 раз по ссылке: ${claimMatch[0]}`);
        resolve({ ok: true, ...activeTunnelMeta });
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => {
      if (activeTunnelChild === child) {
        activeTunnelChild = null;
        activeTunnelMeta = null;
        sendTunnelStatus?.({ running: false });
      }
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });
    child.on('close', (code) => {
      if (activeTunnelChild === child) {
        activeTunnelChild = null;
        activeTunnelMeta = null;
        sendTunnelStatus?.({ running: false });
        sendLog?.('INFO', `[Playit] Закрыт (код ${code ?? 0})`);
      }
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Playit.gg завершился с кодом ${code ?? 0}`));
      }
    });
  });
}

async function startPublicTunnel({ port, gameDir, mode = 'pinggy', sendLog, sendTunnelStatus }) {
  if (!activeServerChild && !serverStarting) {
    tunnelDesiredState = null;
    const msg = 'Сначала запустите сервер перед включением Ree Connect';
    sendLog?.('WARN', `[Ree Connect] ${msg}`);
    return { ok: false, error: msg };
  }
  if (!activeServerReady) {
    tunnelDesiredState = null;
    const msg = 'Дождитесь полной загрузки сервера перед включением Ree Connect';
    sendLog?.('WARN', `[Ree Connect] ${msg}`);
    return { ok: false, error: msg };
  }
  if (sendTunnelStatus) lastTunnelStatusSender = sendTunnelStatus;
  if (activeTunnelChild && activeTunnelMeta?.directAddress) {
    return { ok: true, ...activeTunnelMeta };
  }
  if (tunnelStarting) {
    return { ok: false, error: 'Туннель уже запускается' };
  }
  tunnelStarting = true;
  try {
    stopPublicTunnel();

  const rawPort = Math.floor(Number(port) || 25565);
  const targetPort = rawPort >= 1 && rawPort <= 65535 ? rawPort : 25565;
  tunnelDesiredState = { port: targetPort, gameDir, mode };

  if (mode === 'playit') {
    return await startPlayitTunnel({ gameDir, sendLog, sendTunnelStatus });
  }

  const runtimeDir = path.join(gameDir || os.tmpdir(), 'runtime');
  fs.mkdirSync(runtimeDir, { recursive: true });
  const askPassCmd = path.join(runtimeDir, process.platform === 'win32' ? 'reit-empty-pass.cmd' : 'reit-empty-pass.sh');
  if (process.platform === 'win32') {
    fs.writeFileSync(askPassCmd, '@echo off\r\n', 'ascii');
  } else {
    fs.writeFileSync(askPassCmd, '#!/bin/sh\n', { encoding: 'ascii', mode: 0o700 });
    try { fs.chmodSync(askPassCmd, 0o700); } catch {}
  }

  const sshBin = resolveSshBinary();
  const scheduleReconnect = () => {
    if (!tunnelDesiredState || tunnelReconnectTimer) return;
    tunnelReconnectTimer = setTimeout(() => {
      tunnelReconnectTimer = null;
      if (!tunnelDesiredState) return;
      startPublicTunnel({
        ...tunnelDesiredState,
        sendLog,
        sendTunnelStatus
      }).catch((e) => {
        sendLog?.('WARN', `[Ree Connect] Ошибка переподключения: ${e instanceof Error ? e.message : String(e)}`);
      });
    }, 2200);
  };

  sendLog?.('INFO', `[Ree Connect] Создание публичного IP для порта ${targetPort}…`);
  const endpoints = [
    { host: 'a.pinggy.io', port: 443 },
    { host: 'free.pinggy.io', port: 443 },
    { host: 'a.pinggy.io', port: 22 }
  ];
  let lastErr = null;
  for (const ep of endpoints) {
    if (!tunnelDesiredState) break;
    try {
      return await spawnPinggyAttempt({
        targetPort,
        runtimeDir,
        sshBin,
        endpointHost: ep.host,
        endpointPort: ep.port,
        askPassCmd,
        sendLog,
        sendTunnelStatus,
        scheduleReconnect
      });
    } catch (err) {
      lastErr = err;
      sendLog?.('WARN', `[Ree Connect] Попытка через ${ep.host}:${ep.port} не удалась: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  // If SSH isn't available on friend's PC, fall back transparently to Playit.gg persistent client
  if (lastErr && /ENOENT|ssh/i.test(String(lastErr.message))) {
    sendLog?.('INFO', '[Ree Connect] ssh.exe не найден в системе — переключаемся на Playit.gg без SSH…');
    return await startPlayitTunnel({ gameDir, sendLog, sendTunnelStatus });
  }
    tunnelDesiredState = null;
    throw lastErr || new Error('Не удалось запустить Ree Connect');
  } finally {
    tunnelStarting = false;
  }
}

module.exports = {
  getServerRoot,
  inspectServer,
  parseProperties,
  writeProperties,
  importWorldToServer,
  installServerWorldFromUrl,
  backupWorldToZip,
  resetServerWorld,
  installServerAddonsFromPaths,
  installServerAddonFromUrl,
  toggleServerAddon,
  deleteServerAddon,
  ensureServerSkinSupport,
  syncServerToClientModpack,
  startServer,
  stopServer,
  stopServerImmediate,
  sendServerCommand,
  getServerStatus,
  waitForServerReady,
  deleteServerDir,
  startPublicTunnel,
  stopPublicTunnel,
  getTunnelStatus
};
