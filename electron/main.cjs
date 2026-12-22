const { app, BrowserWindow, ipcMain, dialog, shell, protocol, session, globalShortcut, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL, fileURLToPath } = require('url');
const { execFile } = require('child_process');
const {
  assertSafeHttpUrl,
  assertTrustedIpcEvent,
  isBlockedExecutableName,
  sanitizeSingleSegment,
  sealSecret,
  unsealSecret,
  transformStateSecrets
} = require('./security.cjs');
const { createTrayManager } = require('./tray.cjs');
let destroyOverlays = () => {};

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'reit-media',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
  }
]);

// Balanced low-RAM startup switches without breaking DWM/UI or Cloud World ZIP backups
require('v8').setFlagsFromString('--max-old-space-size=256 --optimize-for-size');
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=256 --optimize-for-size');
app.commandLine.appendSwitch('renderer-process-limit', '1');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('num-raster-threads', '1');
app.commandLine.appendSwitch('enable-low-end-device-mode');
app.commandLine.appendSwitch(
  'disable-features',
  'CalculateNativeWinOcclusion,SpareRendererForSitePerProcess,BackForwardCache,AudioServiceOutOfProcess,MediaRouter,DialMediaRouteProvider,OptimizationHints,TranslateUI,InterestFeedContentSuggestions'
);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('disable-default-apps');
app.commandLine.appendSwitch('disable-sync');
app.commandLine.appendSwitch('disable-extensions');
app.commandLine.appendSwitch('disable-speech-api');
app.commandLine.appendSwitch('disable-spell-checking');
app.commandLine.appendSwitch('disable-print-preview');
app.commandLine.appendSwitch('disable-domain-reliability');
app.commandLine.appendSwitch('disable-breakpad');
app.commandLine.appendSwitch('no-pings');
app.commandLine.appendSwitch('disk-cache-size', '1048576');
app.commandLine.appendSwitch('media-cache-size', '1048576');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-gpu-program-cache');

process.on('uncaughtException', (err) => {
  const code = err && typeof err === 'object' ? err.code : '';
  if (code === 'EMFILE' || code === 'ENFILE' || code === 'ECONNRESET' || code === 'EPIPE') {
    console.warn('[Reit] Recovered non-fatal IO error:', err.message);
    return;
  }
  console.error('[Reit] Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.warn('[Reit] Unhandled promise rejection:', reason);
});

const isDev = process.env.ELECTRON_DEV === '1';
let mainWindow = null;
let isQuitting = false;
let trayManager = null;
let verifiedOwnerSession = false;
const startupTimers = [];

function isOwnerSessionVerified() {
  return Boolean(verifiedOwnerSession);
}

function setOwnerSessionVerified(flag) {
  verifiedOwnerSession = Boolean(flag);
}

function verifyTokenAgainstMojangProfile(accessToken) {
  return new Promise((resolve) => {
    if (!accessToken || typeof accessToken !== 'string') {
      resolve(false);
      return;
    }
    const https = require('https');
    const req = https.get(
      'https://api.minecraftservices.com/minecraft/profile',
      {
        headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'ReitLauncher/1.0' },
        timeout: 6000
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          try {
            if (res.statusCode !== 200) {
              resolve(false);
              return;
            }
            const parsed = JSON.parse(raw || '{}');
            resolve(String(parsed.name || '').trim().toLowerCase() === 'seniiree');
          } catch {
            resolve(false);
          }
        });
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      try { req.destroy(); } catch {}
      resolve(false);
    });
  });
}

if (process.defaultApp && process.argv.length >= 2) {
  app.setAsDefaultProtocolClient('reitlauncher', process.execPath, [path.resolve(process.argv[1])]);
} else {
  app.setAsDefaultProtocolClient('reitlauncher');
}

function focusMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.setAlwaysOnTop(true);
  mainWindow.focus();
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setAlwaysOnTop(false);
  }, 280);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusMainWindow();
  });
}

async function cleanupStaleTempDirs() {
  try {
    const tmpRoot = os.tmpdir();
    const now = Date.now();
    const currentExecDir = path.dirname(process.execPath).toLowerCase();
    const entries = await fs.promises.readdir(tmpRoot, { withFileTypes: true });
    for (const entry of entries) {
      const name = entry.name;
      const isReit = /^(reit-|obsidian-mrpack-|playit-)/i.test(name);
      // Clean leftover electron-builder portable extraction folders (6+ char t-XXXXXX containing Reit Launcher.exe) when inactive
      const isPortableLeftover = entry.isDirectory() && /^t-[A-Za-z0-9]{6}$/.test(name);
      if (!isReit && !isPortableLeftover) continue;
      const full = path.join(tmpRoot, name);
      if (full.toLowerCase() === currentExecDir) continue;
      try {
        const st = await fs.promises.stat(full);
        if (isPortableLeftover) {
          const ageMs = now - st.mtimeMs;
          const looksLikeReit =
            fs.existsSync(path.join(full, 'Reit Launcher.exe')) ||
            fs.existsSync(path.join(full, 'resources', 'app.asar'));
          if (!looksLikeReit || ageMs < 15 * 60 * 1000) continue;
        }
        await fs.promises.rm(full, { recursive: true, force: true });
      } catch {
        // ignore locked active temp dirs
      }
    }
    for (const dirRoot of getConfiguredGameDirs()) {
      const localTmp = path.join(dirRoot, 'runtime', '_tmp');
      if (!fs.existsSync(localTmp)) continue;
      try {
        const tmpEntries = await fs.promises.readdir(localTmp, { withFileTypes: true });
        const cutoffMs = Date.now() - 15 * 60 * 1000;
        for (const ent of tmpEntries) {
          const itemPath = path.join(localTmp, ent.name);
          try {
            const st = await fs.promises.stat(itemPath);
            if (st.mtimeMs < cutoffMs) {
              await fs.promises.rm(itemPath, { recursive: true, force: true }).catch(() => {});
            }
          } catch {}
        }
      } catch {}
    }
  } catch {
    // ignore cleanup failures
  }
}

function getStateFilePath() {
  return path.join(app.getPath('userData'), 'reit-state.json');
}

function getDefaultGameDir() {
  return path.join(app.getPath('appData'), '.reit-minecraft');
}

let cachedJavaList = null;

function getJavaCachePath() {
  return path.join(app.getPath('userData'), 'java-cache.json');
}

function invalidateJavaCache() {
  cachedJavaList = null;
  try {
    const cacheFile = getJavaCachePath();
    if (fs.existsSync(cacheFile)) fs.rmSync(cacheFile, { force: true });
  } catch {
    // ignore
  }
}

function getConfiguredGameDirs() {
  const dirs = new Set([getDefaultGameDir()]);
  try {
    const filePath = getStateFilePath();
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      const customDir = parsed?.settings?.gameDir;
      if (typeof customDir === 'string' && customDir.trim()) {
        dirs.add(path.resolve(customDir.trim()));
      }
    }
  } catch {
    // ignore state parse errors
  }
  return Array.from(dirs);
}

function getJavaVersion(javaExe) {
  return new Promise((resolve) => {
    execFile(javaExe, ['-version'], { timeout: 3000 }, (_err, stdout, stderr) => {
      const output = `${stderr || ''}\n${stdout || ''}`.trim();
      const match = output.match(/version\s+"([^"]+)"/i);
      resolve(match ? match[1] : null);
    });
  });
}

async function detectJavaInstallations(force = false) {
  if (!force && Array.isArray(cachedJavaList) && cachedJavaList.length > 0) {
    return cachedJavaList;
  }
  if (!force) {
    try {
      const cacheFile = getJavaCachePath();
      if (fs.existsSync(cacheFile)) {
        const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : [];
        const ageMs = typeof parsed?.ts === 'number' ? Date.now() - parsed.ts : Number.MAX_SAFE_INTEGER;
        if (list.length > 0 && ageMs < 5 * 60 * 1000) {
          const valid = list.filter((x) => x?.path && fs.existsSync(x.path));
          if (valid.length > 0) {
            cachedJavaList = valid;
            return valid;
          }
        }
      }
    } catch {
      // fallback to scan
    }
  }
  const candidates = new Set();
  const javaBin = process.platform === 'win32' ? 'java.exe' : 'java';
  const addJavaHomeCandidate = (homeDir) => {
    if (!homeDir) return;
    candidates.add(path.join(homeDir, 'bin', javaBin));
    if (process.platform === 'darwin') {
      candidates.add(path.join(homeDir, 'Contents', 'Home', 'bin', javaBin));
    }
  };

  for (const gameRoot of getConfiguredGameDirs()) {
    const cachedRuntimeDir = path.join(gameRoot, 'runtime');
    for (const jreName of ['jre21', 'jre17', 'jre25', 'jre8']) {
      addJavaHomeCandidate(path.join(cachedRuntimeDir, jreName));
    }
    if (fs.existsSync(cachedRuntimeDir)) {
      try {
        for (const entry of fs.readdirSync(cachedRuntimeDir, { withFileTypes: true })) {
          if (entry.isDirectory() && /^jre\d+$/i.test(entry.name)) {
            addJavaHomeCandidate(path.join(cachedRuntimeDir, entry.name));
          }
        }
      } catch {
        // ignore unreadable runtime dir
      }
    }
  }
  if (process.resourcesPath) {
    addJavaHomeCandidate(path.join(process.resourcesPath, 'runtime', 'jre21'));
  }
  addJavaHomeCandidate(path.join(__dirname, '..', 'runtime', 'jre21'));

  if (process.env.JAVA_HOME) {
    addJavaHomeCandidate(process.env.JAVA_HOME);
  }

  const scanJavaBaseDirs = [];
  if (process.platform === 'win32') {
    const programRoots = [
      process.env['ProgramFiles'] || 'C:\\Program Files',
      process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
    ];
    const vendors = ['Java', 'Eclipse Adoptium', 'Temurin', 'AdoptOpenJDK', 'Zulu', 'Microsoft', 'BellSoft', 'Amazon Corretto'];
    for (const root of programRoots) {
      for (const vendor of vendors) {
        scanJavaBaseDirs.push(path.join(root, vendor));
      }
    }
  } else if (process.platform === 'darwin') {
    scanJavaBaseDirs.push(
      '/Library/Java/JavaVirtualMachines',
      path.join(os.homedir(), 'Library', 'Java', 'JavaVirtualMachines'),
      '/opt/homebrew/opt',
      '/usr/local/opt'
    );
  } else {
    scanJavaBaseDirs.push(
      '/usr/lib/jvm',
      '/usr/lib64/jvm',
      '/opt/java',
      path.join(os.homedir(), '.sdkman', 'candidates', 'java')
    );
    candidates.add('/usr/bin/java');
  }
  scanJavaBaseDirs.push(path.join(os.homedir(), '.jdks'));

  for (const base of scanJavaBaseDirs) {
    if (!fs.existsSync(base)) continue;
    try {
      const entries = fs.readdirSync(base, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory() || entry.isSymbolicLink()) {
          addJavaHomeCandidate(path.join(base, entry.name));
          if (process.platform === 'darwin') {
            addJavaHomeCandidate(path.join(base, entry.name, 'libexec', 'openjdk.jdk'));
          }
        }
      }
    } catch {
      // ignore unreadable directories
    }
  }

  // Also check PATH
  const pathEnv = process.env.PATH || '';
  for (const seg of pathEnv.split(path.delimiter)) {
    if (seg) {
      candidates.add(path.join(seg, javaBin));
    }
  }

  const existing = Array.from(candidates).filter((exePath) => fs.existsSync(exePath));
  const results = await Promise.all(
    existing.map(async (exePath) => {
      const version = await getJavaVersion(exePath);
      return version ? { path: exePath, version } : null;
    })
  );

  const filtered = results.filter(Boolean);
  cachedJavaList = filtered;
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getJavaCachePath(), JSON.stringify({ ts: Date.now(), items: filtered }), 'utf8');
  } catch {
    // ignore cache write error
  }
  return filtered;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 780,
    minHeight: 540,
    frame: false,
    show: false,
    backgroundColor: '#0B0B0D',
    title: 'Reit Launcher',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      sandbox: true,
      spellcheck: false,
      enableWebSQL: false,
      webgl: false,
      backgroundThrottling: false
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized', false);
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (!app.isPackaged || isOwnerSessionVerified()) return;
    const key = String(input.key || '').toUpperCase();
    const isF12 = key === 'F12';
    const isDevToolsCombo = (input.control || input.meta) && input.shift && (key === 'I' || key === 'J' || key === 'C');
    if (isF12 || isDevToolsCombo) {
      event.preventDefault();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = assertSafeHttpUrl(url, { allowPublicHttp: true });
      shell.openExternal(parsed.toString());
    } catch {
      // deny unsafe schemes cleanly
    }
    return { action: 'deny' };
  });

  const allowedDistHref = pathToFileURL(path.join(__dirname, '..', 'dist', 'index.html')).href.toLowerCase();
  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const u = new URL(String(targetUrl || ''));
      if (isDev && u.origin === 'http://localhost:5173') return;
      if (!isDev && u.protocol === 'file:') {
        const normalizedHref = pathToFileURL(fileURLToPath(u)).href.toLowerCase();
        if (normalizedHref === allowedDistHref) return;
      }
    } catch {
      // block invalid navigation
    }
    event.preventDefault();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && trayManager && trayManager.shouldMinimizeOnClose()) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    try { destroyOverlays(); } catch {}
    if (!isQuitting && trayManager && !trayManager.shouldMinimizeOnClose()) {
      try { trayManager.destroy(); } catch {}
    }
    mainWindow = null;
  });

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

if (gotSingleInstanceLock) app.whenReady().then(() => {
  // Harden permissions and runtime CSP in production
  const allowedPermissions = new Set(['media', 'audioCapture', 'videoCapture', 'clipboard-sanitized-write']);
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(allowedPermissions.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission);
  });
  // Electron file:// (or localhost) renderer attaches Origin header to cross-origin POSTs,
  // which ntfy.sh edge rejects with HTTP 403 {"code":40399,"error":"blocked","origin":"ntlb"}.
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://ntfy.sh/*'] }, (details, callback) => {
    const headers = { ...details.requestHeaders };
    for (const key of Object.keys(headers)) {
      const lower = key.toLowerCase();
      if (lower === 'origin' || lower === 'referer' || lower.startsWith('sec-fetch-')) {
        delete headers[key];
      }
    }
    callback({ requestHeaders: headers });
  });
  if (!isDev) {
    session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
      if (details.url.startsWith('file://')) {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https: reit-media:; media-src 'self' blob: mediastream: data: reit-media:; connect-src 'self' https: wss: reit-media:; font-src 'self' data: https://fonts.gstatic.com; object-src 'none'; base-uri 'self'"
            ]
          }
        });
      } else {
        callback({ responseHeaders: details.responseHeaders });
      }
    });
  }

  const mediaDir = path.join(app.getPath('userData'), 'media');
  const resolveSafeMediaPath = (rawUrl) => {
    const parsed = new URL(rawUrl);
    const safeName = path.basename(decodeURIComponent(parsed.pathname || '')).replace(/[^a-zA-Z0-9._-]/g, '');
    if (!safeName) return null;
    const targetPath = path.join(mediaDir, safeName);
    const cmpTarget = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
    const cmpMediaPrefix = process.platform === 'win32' ? (mediaDir + path.sep).toLowerCase() : mediaDir + path.sep;
    if (!cmpTarget.startsWith(cmpMediaPrefix) || !fs.existsSync(targetPath)) return null;
    return { safeName, targetPath };
  };
  if (typeof protocol.handle === 'function') {
    protocol.handle('reit-media', async (request) => {
      try {
        const hit = resolveSafeMediaPath(request.url);
        if (!hit) return new Response('Not found', { status: 404 });
        const ext = path.extname(hit.safeName).toLowerCase();
        const mimeMap = {
          '.gif': 'image/gif',
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.webp': 'image/webp',
          '.avif': 'image/avif'
        };
        const buf = await fs.promises.readFile(hit.targetPath);
        return new Response(buf, {
          status: 200,
          headers: {
            'content-type': mimeMap[ext] || 'application/octet-stream',
            'cache-control': 'public, max-age=31536000, immutable'
          }
        });
      } catch {
        return new Response('Bad request', { status: 400 });
      }
    });
  } else if (typeof protocol.registerFileProtocol === 'function') {
    protocol.registerFileProtocol('reit-media', (request, callback) => {
      try {
        const hit = resolveSafeMediaPath(request.url);
        if (!hit) {
          callback({ error: -6 });
          return;
        }
        callback({ path: hit.targetPath });
      } catch {
        callback({ error: -2 });
      }
    });
  }

  trayManager = createTrayManager({
    onShowWindow: () => focusMainWindow(),
    onDispatchAction: (action) => {
      if (action && action.type === 'navigate') {
        focusMainWindow();
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('tray:action', action);
      }
    },
    onQuit: () => {
      isQuitting = true;
      app.quit();
    }
  });
  trayManager.ensure();
  createWindow();

  // Window & Tray IPC
  const getLiveMainWin = () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined);
  ipcMain.handle('window:minimize', (event) => {
    assertTrustedIpcEvent(event);
    getLiveMainWin()?.minimize();
  });
  ipcMain.handle('window:maximize', (event) => {
    assertTrustedIpcEvent(event);
    const win = getLiveMainWin();
    if (!win) return false;
    if (win.isMaximized()) {
      win.unmaximize();
      return false;
    }
    win.maximize();
    return true;
  });
  ipcMain.handle('window:close', (event) => {
    assertTrustedIpcEvent(event);
    getLiveMainWin()?.close();
  });
  ipcMain.handle('window:hideToTray', (event) => {
    assertTrustedIpcEvent(event);
    trayManager?.ensure();
    const win = getLiveMainWin();
    if (win) win.hide();
    return true;
  });
  ipcMain.handle('window:showFromTray', (event) => {
    assertTrustedIpcEvent(event);
    focusMainWindow();
    return true;
  });
  ipcMain.on('tray:syncState', (event, snapshot) => {
    try { assertTrustedIpcEvent(event); } catch { return; }
    trayManager?.syncSnapshot(snapshot);
  });
  ipcMain.handle('window:isMaximized', (event) => {
    assertTrustedIpcEvent(event);
    return Boolean(getLiveMainWin()?.isMaximized());
  });
  ipcMain.handle('window:toggleDevTools', (event) => {
    assertTrustedIpcEvent(event);
    if (app.isPackaged && !isOwnerSessionVerified()) {
      return false;
    }
    const win = getLiveMainWin();
    if (win) {
      if (win.webContents.isDevToolsOpened()) {
        win.webContents.closeDevTools();
      } else {
        win.webContents.openDevTools({ mode: 'detach' });
      }
    }
    return true;
  });

  // System & Store IPC
  ipcMain.handle('system:info', async (event, forceRefresh = false) => {
    assertTrustedIpcEvent(event);
    const force =
      typeof forceRefresh === 'object' && forceRefresh !== null
        ? Boolean(forceRefresh.force)
        : Boolean(forceRefresh);
    const totalRamGb = Math.max(4, Math.round(os.totalmem() / (1024 * 1024 * 1024)));
    const javaList = await detectJavaInstallations(force);
    return {
      platform: process.platform,
      osRelease: os.release(),
      totalRamGb,
      appVersion: app.getVersion(),
      defaultGameDir: getDefaultGameDir(),
      javaInstallations: javaList
    };
  });

  const GITHUB_UPDATE_REPO = 'Seniireeshk0/reit-launcher';
  const GITHUB_UPDATE_HOSTS = new Set([
    'github.com',
    'api.github.com',
    'objects.githubusercontent.com',
    'release-assets.githubusercontent.com',
    'codeload.github.com'
  ]);
  let lastVerifiedUpdateAssetUrl = '';

  function assertUpdateUrl(rawUrl, githubOnly = true) {
    const parsed = assertSafeHttpUrl(rawUrl);
    if (githubOnly) {
      const host = parsed.hostname.toLowerCase();
      if (!GITHUB_UPDATE_HOSTS.has(host)) {
        throw new Error(`Untrusted update host: ${host}`);
      }
    }
    return parsed;
  }

  let updateDownloadInProgress = false;

  function httpsFetchJsonWithTimeout(targetUrl, headers = {}, redirectsLeft = 5) {
    return new Promise((resolve, reject) => {
      if (redirectsLeft <= 0) {
        reject(new Error('Too many update redirects'));
        return;
      }
      assertUpdateUrl(targetUrl, true);
      const httpsMod = require('https');
      const req = httpsMod.get(
        targetUrl,
        { headers: { 'User-Agent': 'Reit-Launcher', ...headers } },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            try {
              const next = new URL(res.headers.location, targetUrl).toString();
              assertUpdateUrl(next, true);
              httpsFetchJsonWithTimeout(next, headers, redirectsLeft - 1).then(resolve, reject);
            } catch (e) {
              reject(e);
            }
            return;
          }
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            if (body.length < 1024 * 1024) body += chunk;
          });
          res.on('end', () => {
            if (res.statusCode === 404) {
              resolve({ __notFound: true });
              return;
            }
            if (res.statusCode < 200 || res.statusCode >= 300) {
              reject(new Error(`HTTP ${res.statusCode}`));
              return;
            }
            try {
              resolve(JSON.parse(body));
            } catch (e) {
              reject(e);
            }
          });
        }
      );
      req.setTimeout(9000, () => {
        req.destroy(new Error('Update check timeout'));
      });
      req.on('error', reject);
    });
  }

  function downloadHttpsInstallerWithProgress(urlStr, destPath, redirects = 0, onProgress) {
    return new Promise((resolve, reject) => {
      if (redirects > 6) {
        reject(new Error('Too many redirects'));
        return;
      }
      assertUpdateUrl(urlStr, true);
      const httpsMod = require('https');
      let ws = null;
      let tmpPart = '';
      let finished = false;
      const cleanupPart = () => {
        if (tmpPart) {
          try { if (fs.existsSync(tmpPart)) fs.unlinkSync(tmpPart); } catch {}
        }
      };
      const fail = (err) => {
        if (finished) return;
        finished = true;
        if (ws && !ws.closed) {
          ws.once('close', cleanupPart);
          try { ws.destroy(); } catch { cleanupPart(); }
        } else {
          cleanupPart();
        }
        reject(err);
      };
      const req = httpsMod.get(
        urlStr,
        { headers: { 'User-Agent': 'Reit-Launcher', Accept: 'application/octet-stream,*/*' } },
        (res) => {
          if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
            res.resume();
            try {
              const next = new URL(res.headers.location, urlStr).toString();
              assertUpdateUrl(next, true);
              finished = true;
              downloadHttpsInstallerWithProgress(next, destPath, redirects + 1, onProgress).then(resolve, reject);
            } catch (e) {
              fail(e);
            }
            return;
          }
          if (res.statusCode < 200 || res.statusCode >= 300) {
            res.resume();
            fail(new Error(`Download failed (HTTP ${res.statusCode})`));
            return;
          }
          const totalBytes = Number(res.headers['content-length'] || 0);
          if (totalBytes > 400 * 1024 * 1024) {
            res.destroy();
            fail(new Error('Installer file exceeds 400 MB safety limit'));
            return;
          }
          let receivedBytes = 0;
          let lastEmitMs = 0;
          tmpPart = `${destPath}.part-${process.pid}-${Date.now()}`;
          ws = fs.createWriteStream(tmpPart);
          res.on('data', (chunk) => {
            receivedBytes += chunk.length;
            if (receivedBytes > 400 * 1024 * 1024) {
              res.destroy();
              fail(new Error('Installer file exceeds 400 MB safety limit'));
              return;
            }
            const now = Date.now();
            if (now - lastEmitMs >= 100) {
              lastEmitMs = now;
              const pct = totalBytes > 0 ? Math.min(99, Math.round((receivedBytes / totalBytes) * 100)) : 0;
              onProgress?.({
                percent: pct,
                receivedMb: Math.round((receivedBytes / (1024 * 1024)) * 10) / 10,
                totalMb: totalBytes > 0 ? Math.round((totalBytes / (1024 * 1024)) * 10) / 10 : 0
              });
            }
          });
          res.pipe(ws);
          ws.on('finish', () => {
            if (finished) return;
            finished = true;
            ws.close(() => {
              if (!res.complete || (totalBytes > 0 && receivedBytes !== totalBytes)) {
                try { fs.unlinkSync(tmpPart); } catch {}
                reject(new Error('Incomplete installer download'));
                return;
              }
              let fd = -1;
              try {
                if (process.platform === 'win32') {
                  fd = fs.openSync(tmpPart, 'r');
                  const hdr = Buffer.alloc(2);
                  fs.readSync(fd, hdr, 0, 2, 0);
                  fs.closeSync(fd);
                  fd = -1;
                  if (hdr[0] !== 0x4d || hdr[1] !== 0x5a) {
                    try { fs.unlinkSync(tmpPart); } catch {}
                    reject(new Error('Downloaded file is not a valid Windows executable (.exe)'));
                    return;
                  }
                }
                if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
                fs.renameSync(tmpPart, destPath);
                if (process.platform === 'linux' && /\.AppImage$/i.test(destPath)) {
                  try { fs.chmodSync(destPath, 0o755); } catch {}
                }
              onProgress?.({
                percent: 100,
                receivedMb: Math.round((receivedBytes / (1024 * 1024)) * 10) / 10,
                totalMb: Math.round((receivedBytes / (1024 * 1024)) * 10) / 10
              });
              resolve(destPath);
              } catch (e) {
                if (fd >= 0) {
                  try { fs.closeSync(fd); } catch {}
                }
                try { fs.unlinkSync(tmpPart); } catch {}
                reject(e);
              }
            });
          });
          ws.on('error', fail);
          res.on('error', fail);
          res.on('aborted', () => fail(new Error('Download aborted')));
        }
      );
      req.setTimeout(120000, () => {
        req.destroy(new Error('Download timed out'));
      });
      req.on('error', reject);
    });
  }

  ipcMain.handle('app:checkGithubUpdate', async (event) => {
    assertTrustedIpcEvent(event);
    const repo = GITHUB_UPDATE_REPO;
    try {
      const data = await httpsFetchJsonWithTimeout(`https://api.github.com/repos/${repo}/releases/latest`, {
        Accept: 'application/vnd.github+json'
      });
      if (!data || data.__notFound || data.draft) {
        return { ok: true, release: null };
      }
      const rawTag = String(data.tag_name || data.name || '').trim();
      const verMatch = rawTag.replace(/^v/i, '').match(/^(\d+\.\d+\.\d+)/);
      if (!verMatch) return { ok: true, release: null };
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const setupAsset =
        process.platform === 'darwin'
          ? assets.find((a) => /\.(dmg|pkg)$/i.test(String(a.name || ''))) ||
            assets.find((a) => /mac.*\.zip$/i.test(String(a.name || '')))
          : process.platform === 'linux'
            ? assets.find((a) => /\.AppImage$/i.test(String(a.name || ''))) ||
              assets.find((a) => /\.(deb|tar\.gz)$/i.test(String(a.name || '')))
            : assets.find((a) => /reit.*setup.*\.exe$/i.test(String(a.name || ''))) ||
              assets.find((a) => /\.exe$/i.test(String(a.name || '')));
      const dlUrl = setupAsset?.browser_download_url ? String(setupAsset.browser_download_url) : '';
      if (dlUrl && dlUrl.toLowerCase().startsWith(`https://github.com/${GITHUB_UPDATE_REPO.toLowerCase()}/releases/download/`)) {
        lastVerifiedUpdateAssetUrl = dlUrl;
      }
      return {
        ok: true,
        release: {
          version: verMatch[1],
          title: String(data.name || rawTag).slice(0, 120),
          notes: String(data.body || '').slice(0, 2000),
          downloadUrl: dlUrl && dlUrl === lastVerifiedUpdateAssetUrl ? dlUrl : undefined,
          releaseUrl: data.html_url ? String(data.html_url) : undefined,
          publishedAt: data.published_at ? String(data.published_at) : undefined
        }
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err), release: null };
    }
  });

  ipcMain.handle('app:downloadAndInstallUpdate', async (event, payload = {}) => {
    assertTrustedIpcEvent(event);
    if (updateDownloadInProgress) {
      return { ok: false, error: 'Загрузка обновления уже выполняется' };
    }
    const urlStr = String(payload?.url || '').trim();
    const expectedPrefix = `https://github.com/${GITHUB_UPDATE_REPO.toLowerCase()}/releases/download/`;
    if (!urlStr || !urlStr.toLowerCase().startsWith(expectedPrefix) || (lastVerifiedUpdateAssetUrl && urlStr !== lastVerifiedUpdateAssetUrl)) {
      return { ok: false, error: 'Недоверенный адрес обновления' };
    }
    const ver = String(payload?.version || 'latest').replace(/[^0-9A-Za-z._-]/g, '').slice(0, 24) || 'latest';
    updateDownloadInProgress = true;
    try {
      assertUpdateUrl(urlStr, true);
      let fileExt = '.exe';
      try {
        const m = new URL(urlStr).pathname.match(/\.(exe|AppImage|deb|dmg|pkg|tar\.gz|zip)$/i);
        if (m) fileExt = m[0];
        else if (process.platform === 'darwin') fileExt = '.dmg';
        else if (process.platform === 'linux') fileExt = '.AppImage';
      } catch {}
      const destDir = process.platform === 'win32' ? os.tmpdir() : app.getPath('downloads');
      const destPath = path.join(destDir, `ReitLauncher-${ver}${fileExt}`);
      const liveWin = getLiveMainWin();
      await downloadHttpsInstallerWithProgress(urlStr, destPath, 0, (prog) => {
        if (liveWin && !liveWin.isDestroyed()) {
          liveWin.webContents.send('update:downloadProgress', prog);
        }
      });
      if (process.platform === 'win32' || /\.AppImage$/i.test(destPath)) {
        const { spawn } = require('child_process');
        const child = spawn(destPath, [], { detached: true, stdio: 'ignore' });
        child.on('error', () => {});
        child.unref();
        setTimeout(() => {
          app.quit();
        }, 450);
      } else {
        await shell.openPath(destPath);
        shell.showItemInFolder(destPath);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    } finally {
      updateDownloadInProgress = false;
    }
  });

  ipcMain.handle('dialog:pickJava', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: process.platform === 'win32' ? 'Выбор java.exe' : 'Выбор исполняемого файла Java',
      filters: process.platform === 'win32' ? [{ name: 'Java Executable', extensions: ['exe'] }] : undefined,
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const chosen = result.filePaths[0];
    const version = await getJavaVersion(chosen);
    return { path: chosen, version: version || 'custom' };
  });

  ipcMain.handle('dialog:pickDir', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Выбор папки игры',
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:pickExecutable', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: process.platform === 'win32' ? 'Выбор локального клиента / лаунчера (.exe)' : 'Выбор локального клиента / лаунчера',
      filters:
        process.platform === 'win32'
          ? [{ name: 'Windows Executable', extensions: ['exe'] }]
          : process.platform === 'darwin'
            ? [{ name: 'Applications', extensions: ['app'] }]
            : undefined,
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  const MAX_PICK_IMAGE_BYTES = 10 * 1024 * 1024;
  ipcMain.handle('dialog:pickSkin', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Выбор файла скина (.png)',
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    const st = await fs.promises.stat(filePath);
    if (st.size > MAX_PICK_IMAGE_BYTES) {
      throw new Error('Skin PNG file exceeds 10 MB limit');
    }
    const data = await fs.promises.readFile(filePath);
    return {
      fileName: path.basename(filePath),
      dataUrl: `data:image/png;base64,${data.toString('base64')}`
    };
  });

  ipcMain.handle('dialog:pickImage', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Выбор изображения (PNG/JPG/WEBP/GIF)',
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    const st = await fs.promises.stat(filePath);
    if (st.size > MAX_PICK_IMAGE_BYTES) {
      throw new Error('Image file exceeds 10 MB limit');
    }
    const data = await fs.promises.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'png';
    const mime = ext === 'jpg' || ext === 'jpeg' ? 'jpeg' : ext === 'gif' ? 'gif' : ext === 'webp' ? 'webp' : 'png';
    return {
      fileName: path.basename(filePath),
      dataUrl: `data:image/${mime};base64,${data.toString('base64')}`
    };
  });

  ipcMain.handle('system:readMediaAsDataUrl', async (event, rawUrl) => {
    assertTrustedIpcEvent(event);
    const val = String(rawUrl || '').trim();
    if (!val.startsWith('reit-media://')) return null;
    try {
      const parsed = new URL(val);
      const safeName = path.basename(decodeURIComponent(parsed.pathname || '')).replace(/[^a-zA-Z0-9._-]/g, '');
      if (!safeName) return null;
      const mDir = path.join(app.getPath('userData'), 'media');
      const targetPath = path.join(mDir, safeName);
      const cmpTarget = process.platform === 'win32' ? targetPath.toLowerCase() : targetPath;
      const cmpPrefix = process.platform === 'win32' ? (mDir + path.sep).toLowerCase() : mDir + path.sep;
      if (!cmpTarget.startsWith(cmpPrefix) || !fs.existsSync(targetPath)) return null;
      const st = await fs.promises.stat(targetPath);
      if (st.size > 6 * 1024 * 1024) return null;
      const buf = await fs.promises.readFile(targetPath);
      const ext = path.extname(safeName).toLowerCase();
      const mimeMap = {
        '.gif': 'image/gif',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.webp': 'image/webp',
        '.avif': 'image/avif'
      };
      return `data:${mimeMap[ext] || 'image/png'};base64,${buf.toString('base64')}`;
    } catch {
      return null;
    }
  });

  // Private Main-Process proxy for economy & signed registry sync (endpoint loaded from env or gitignored local config)
  let cachedEconomyOrigin = null;
  const resolveEconomyOrigin = () => {
    if (cachedEconomyOrigin !== null) return cachedEconomyOrigin;
    const fromEnv = String(process.env.REIT_ECONOMY_ORIGIN || '').trim().replace(/\/+$/, '');
    if (fromEnv) {
      cachedEconomyOrigin = fromEnv;
      return cachedEconomyOrigin;
    }
    try {
      const cfgPath = path.join(__dirname, 'workerEndpoint.local.json');
      if (fs.existsSync(cfgPath)) {
        const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (raw && typeof raw.origin === 'string' && raw.origin.trim()) {
          cachedEconomyOrigin = raw.origin.trim().replace(/\/+$/, '');
          return cachedEconomyOrigin;
        }
        if (raw && Array.isArray(raw.k) && Array.isArray(raw.b) && raw.k.length > 0) {
          cachedEconomyOrigin = Buffer.from(raw.b.map((v, i) => v ^ raw.k[i % raw.k.length]))
            .toString('utf8')
            .trim()
            .replace(/\/+$/, '');
          return cachedEconomyOrigin;
        }
      }
    } catch {
      // Unconfigured in open-source local builds
    }
    cachedEconomyOrigin = '';
    return cachedEconomyOrigin;
  };
  const ALLOWED_ECONOMY_ENDPOINT_RE =
    /^\/(health|stock|stock\/claim|stock\/seed|store|promo\/stats|promo\/claim|grants|grants\/redeem|economy\/me|economy\/action|economy\/admin-grant|relay\/publish|relay\/poll|profile|profile\/[a-zA-Z0-9._%-]+)$/;
  const ALLOWED_INTERNAL_ENDPOINT_RE =
    /^\/(health|oauth\/google\/exchange|oauth\/google\/refresh|stock|stock\/claim|stock\/seed|store|promo\/stats|promo\/claim|grants|grants\/redeem|economy\/me|economy\/action|economy\/admin-grant|relay\/publish|relay\/poll|profile|profile\/[a-zA-Z0-9._%-]+)$/;

  const workerCallInternal = async ({ endpoint, method = 'GET', body, authToken }, allowInternal = false) => {
    try {
      const cleanEp = String(endpoint || '').trim();
      const cleanMethod = String(method || 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
      const re = allowInternal ? ALLOWED_INTERNAL_ENDPOINT_RE : ALLOWED_ECONOMY_ENDPOINT_RE;
      if (!re.test(cleanEp)) {
        return { ok: false, status: 400, data: null };
      }
      if (cleanEp.includes('%')) {
        try {
          const decoded = decodeURIComponent(cleanEp);
          if (decoded.includes('..') || decoded.includes('\\') || decoded.split('/').length !== cleanEp.split('/').length) {
            return { ok: false, status: 400, data: null };
          }
        } catch {
          return { ok: false, status: 400, data: null };
        }
      }
      const economyOrigin = resolveEconomyOrigin();
      if (!economyOrigin) {
        return { ok: false, status: 503, data: null };
      }
      const https = require('https');
      const targetUrl = new URL(`${economyOrigin}${cleanEp}`);
      const bodyStr =
        cleanMethod === 'POST' && body !== undefined
          ? typeof body === 'string'
            ? body
            : JSON.stringify(body)
          : '';
      const cleanAuth = typeof authToken === 'string' && authToken.trim().length > 10 ? authToken.trim() : '';
      return await new Promise((resolve) => {
        const req = https.request(
          {
            hostname: targetUrl.hostname,
            port: 443,
            path: `${targetUrl.pathname}${targetUrl.search}`,
            method: cleanMethod,
            headers: {
              'User-Agent': 'ReitLauncher/Beta',
              'X-Reit-Client-Version': app.getVersion(),
              'X-Reit-Protocol': '3',
              Accept: 'application/json',
              ...(cleanAuth ? { Authorization: `Bearer ${cleanAuth}` } : {}),
              ...(cleanMethod === 'POST'
                ? {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(bodyStr, 'utf8')
                  }
                : {})
            },
            timeout: 12000
          },
          (res) => {
            let raw = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
              if (raw.length < 1024 * 1024) raw += chunk;
            });
            res.on('end', () => {
              let data = null;
              try {
                data = raw ? JSON.parse(raw) : null;
              } catch {
                data = null;
              }
              const status = Number(res.statusCode || 500);
              if (status === 426 || (data && typeof data === 'object' && data.blocked === true)) {
                try {
                  const win = getLiveMainWin();
                  if (win && !win.isDestroyed()) {
                    const minVer = (data && typeof data.minVersion === 'string' && data.minVersion) || '2.2.0';
                    win.webContents.send('app:versionBlocked', minVer);
                  }
                } catch {}
              }
              resolve({ ok: status >= 200 && status < 300, status, data });
            });
          }
        );
        req.on('timeout', () => {
          try { req.destroy(); } catch {}
          resolve({ ok: false, status: 504, data: null });
        });
        req.on('error', () => {
          resolve({ ok: false, status: 502, data: null });
        });
        if (cleanMethod === 'POST' && bodyStr) {
          req.write(bodyStr);
        }
        req.end();
      });
    } catch {
      return { ok: false, status: 500, data: null };
    }
  };

  ipcMain.handle('economy:workerCall', async (event, payload) => {
    assertTrustedIpcEvent(event);
    return workerCallInternal(payload || {}, false);
  });

  ipcMain.handle('dialog:pickMrpack', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Выбор сборки (.mrpack)',
      filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack', 'zip'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:pickAnyArchive', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Импорт сборки (Modrinth / CurseForge / Prism / MultiMC)',
      filters: [{ name: 'Modpack Archive', extensions: ['mrpack', 'zip'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:saveExportFile', async (event, defaultName) => {
    assertTrustedIpcEvent(event);
    const cleanName = sanitizeSingleSegment(defaultName, 'reit-modpack');
    const result = await dialog.showSaveDialog(getLiveMainWin(), {
      title: 'Экспорт сборки (.mrpack)',
      defaultPath: `${cleanName}.mrpack`,
      filters: [{ name: 'Modrinth Modpack', extensions: ['mrpack'] }]
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  });

  ipcMain.handle('dialog:pickWorldArchive', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Выбор архива мира Minecraft (.zip)',
      filters: [{ name: 'World Archive', extensions: ['zip'] }],
      properties: ['openFile']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:pickWorldDir', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Выбор папки мира (содержит level.dat)',
      properties: ['openDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('dialog:pickServerJars', async (event) => {
    assertTrustedIpcEvent(event);
    const result = await dialog.showOpenDialog(getLiveMainWin(), {
      title: 'Выбор плагинов или модов (.jar)',
      filters: [{ name: 'Minecraft Jar', extensions: ['jar'] }],
      properties: ['openFile', 'multiSelections']
    });
    if (result.canceled || result.filePaths.length === 0) return [];
    return result.filePaths;
  });

  ipcMain.handle('dialog:saveWorldBackup', async (event, defaultName) => {
    assertTrustedIpcEvent(event);
    const cleanName = sanitizeSingleSegment(defaultName, 'server-world-backup');
    const result = await dialog.showSaveDialog(getLiveMainWin(), {
      title: 'Сохранить бэкап мира (.zip)',
      defaultPath: `${cleanName}.zip`,
      filters: [{ name: 'ZIP Archive', extensions: ['zip'] }]
    });
    if (result.canceled || !result.filePath) return null;
    return result.filePath;
  });

  ipcMain.handle('shell:openPath', async (event, targetPath) => {
    assertTrustedIpcEvent(event);
    if (!targetPath || typeof targetPath !== 'string') return false;
    const rawTrim = targetPath.trim();
    if (!rawTrim || /^(\\\\|\/\/)/.test(rawTrim)) return false;
    const resolved = path.resolve(rawTrim);
    if (/^(\\\\|\/\/)/.test(resolved)) return false;
    if (
      isBlockedExecutableName(resolved) ||
      /\.(js|jse|jar|url|scf|msc|chm|iso|img|vhdx?|appx|msixbundle|library-ms|search-ms)[\s.]*$/i.test(resolved)
    ) {
      return false;
    }
    const low = resolved.toLowerCase().replace(/\\/g, '/');
    if (
      low.includes('/windows/') ||
      low.includes('/system32/') ||
      low.includes('/syswow64/') ||
      /^\/(etc|bin|sbin|usr\/bin|usr\/sbin|boot|proc|sys)(\/|$)/.test(low)
    ) {
      return false;
    }
    if (!fs.existsSync(resolved)) {
      if (path.extname(resolved)) return false;
      // Only auto-create clean game/instance subfolders, never arbitrary root folders
      const appDataBase = path.resolve(app.getPath('appData'));
      const appDataWithSep = appDataBase.endsWith(path.sep) ? appDataBase : appDataBase + path.sep;
      const cmpResolved = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
      const cmpAppDataWithSep = process.platform === 'win32' ? appDataWithSep.toLowerCase() : appDataWithSep;
      if (!cmpResolved.startsWith(cmpAppDataWithSep)) return false;
      fs.mkdirSync(resolved, { recursive: true });
    }
    await shell.openPath(resolved);
    return true;
  });

  ipcMain.handle('shell:openExternal', async (event, url) => {
    assertTrustedIpcEvent(event);
    try {
      const parsed = assertSafeHttpUrl(url, { allowPublicHttp: true });
      await shell.openExternal(parsed.toString());
      return true;
    } catch {
      return false;
    }
  });

  function offloadDataImageToMedia(value, userDataDir) {
    if (typeof value !== 'string' || value.length <= 8192 || !value.startsWith('data:image/')) {
      return { value, changed: false };
    }
    const m = value.match(/^data:image\/(png|jpe?g|gif|webp|avif);base64,(.+)$/i);
    if (!m) return { value, changed: false };
    const ext = m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase();
    const buf = Buffer.from(m[2], 'base64');
    if (!buf.length) return { value, changed: false };
    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16);
    const fileName = `${hash}.${ext}`;
    const mDir = path.join(userDataDir, 'media');
    const outPath = path.join(mDir, fileName);
    try {
      if (!fs.existsSync(outPath)) {
        fs.mkdirSync(mDir, { recursive: true });
        fs.writeFileSync(outPath, buf);
      }
      return { value: `reit-media://local/${fileName}`, changed: true };
    } catch {
      return { value, changed: false };
    }
  }

  function compactProfileMedia(profile, userDataDir) {
    if (!profile || typeof profile !== 'object') return { profile, changed: false };
    let changed = false;
    let next = profile;
    for (const field of ['bannerImage', 'avatarUrl']) {
      if (typeof profile[field] === 'string' && profile[field].length > 8192 && profile[field].startsWith('data:image/')) {
        const off = offloadDataImageToMedia(profile[field], userDataDir);
        if (off.changed) {
          if (next === profile) next = { ...profile };
          next[field] = off.value;
          changed = true;
        }
      }
    }
    return { profile: next, changed };
  }

  function offloadAndCompactState(rawState, userDataDir) {
    if (!rawState || typeof rawState !== 'object') return { state: rawState, changed: false };
    let changed = false;
    const next = { ...rawState };
    if (next.reeId && typeof next.reeId === 'object') {
      const r = compactProfileMedia(next.reeId, userDataDir);
      if (r.changed) { next.reeId = r.profile; changed = true; }
    }
    if (Array.isArray(next.reeAccounts)) {
      const seenAccIds = new Set();
      const cleaned = [];
      let arrChanged = false;
      for (const acc of next.reeAccounts) {
        if (!acc || typeof acc !== 'object') { arrChanged = true; continue; }
        const id = String(acc.id || '').trim();
        if (id && seenAccIds.has(id)) { arrChanged = true; continue; }
        if (id) seenAccIds.add(id);
        let item = acc;
        if (typeof acc.avatarUrl === 'string' && acc.avatarUrl.length > 8192 && acc.avatarUrl.startsWith('data:image/')) {
          const off = offloadDataImageToMedia(acc.avatarUrl, userDataDir);
          if (off.changed) { item = { ...item, avatarUrl: off.value }; arrChanged = true; }
        }
        if (item.profile && typeof item.profile === 'object') {
          const r = compactProfileMedia(item.profile, userDataDir);
          if (r.changed) { item = { ...item, profile: r.profile }; arrChanged = true; }
        }
        cleaned.push(item);
      }
      if (arrChanged || cleaned.length !== next.reeAccounts.length) {
        next.reeAccounts = cleaned;
        changed = true;
      }
    }
    if (next.settings?.fun && typeof next.settings.fun === 'object') {
      const nextFun = { ...next.settings.fun };
      let funChanged = false;
      for (const fKey of ['tilkaioCustomPng', 'sealCustomPng', 'penguinCustomPng']) {
        if (typeof nextFun[fKey] === 'string' && nextFun[fKey].length > 8192 && nextFun[fKey].startsWith('data:image/')) {
          const off = offloadDataImageToMedia(nextFun[fKey], userDataDir);
          if (off.changed) { nextFun[fKey] = off.value; funChanged = true; }
        }
      }
      if (funChanged) {
        next.settings = { ...next.settings, fun: nextFun };
        changed = true;
      }
    }
    if (Array.isArray(next.friends)) {
      let frChanged = false;
      const cleanedFriends = next.friends.map((fr) => {
        if (fr && typeof fr.avatarUrl === 'string' && fr.avatarUrl.length > 8192 && fr.avatarUrl.startsWith('data:image/')) {
          const off = offloadDataImageToMedia(fr.avatarUrl, userDataDir);
          if (off.changed) { frChanged = true; return { ...fr, avatarUrl: off.value }; }
        }
        return fr;
      });
      if (frChanged) {
        next.friends = cleanedFriends;
        changed = true;
      }
    }
    if (next.reeIdVault && typeof next.reeIdVault === 'object' && !Array.isArray(next.reeIdVault)) {
      const vaultOut = {};
      let vChanged = false;
      const entries = Object.entries(next.reeIdVault);
      const oauthUsers = new Set();
      const byProviderLongest = new Map();
      for (const [k, v] of entries) {
        if (!v || typeof v !== 'object') continue;
        const uLow = String(v.username || '').trim().toLowerCase();
        if (uLow) {
          const prov = String(v.provider || 'local');
          const curBest = byProviderLongest.get(prov) || '';
          if (uLow.length > curBest.length) byProviderLongest.set(prov, uLow);
        }
        if (!k.startsWith('user:') && v.username) {
          oauthUsers.add(uLow);
        }
      }
      const seenAccKey = new Set();
      for (const [k, v] of entries) {
        if (!v || typeof v !== 'object') { vChanged = true; continue; }
        const uLow = String(v.username || '').trim().toLowerCase();
        const prov = String(v.provider || 'local');
        const longestForProv = byProviderLongest.get(prov) || '';
        const hasLinks = v.linkedProviders && Object.keys(v.linkedProviders).length > 0;
        // Purge broken/empty-username draft entries (keep distinct usernames & linked accounts intact)
        if (!uLow) {
          vChanged = true;
          continue;
        }
        if (k.startsWith('user:') && oauthUsers.has(uLow)) {
          vChanged = true;
          continue;
        }
        if (v.accountKey) {
          const akKey = `${v.accountKey}`;
          if (seenAccKey.has(akKey)) { vChanged = true; continue; }
          seenAccKey.add(akKey);
        }
        const r = compactProfileMedia(v, userDataDir);
        if (r.changed) vChanged = true;
        vaultOut[k] = r.profile;
      }
      if (vChanged) {
        next.reeIdVault = vaultOut;
        changed = true;
      }
    }
    return { state: next, changed };
  }

  let pendingSavePromise = Promise.resolve();
  let cachedOwnerReceipt = '';
  let storeSaveSeq = 0;
  let queuedSavePayload = null;
  let queuedWaiters = [];
  let saveInFlight = false;

  const hasValidOwnerAccountInState = (st) => {
    const list = [
      ...(Array.isArray(st?.accounts) ? st.accounts : []),
      ...Object.values(st?.reeWorkspaces && typeof st.reeWorkspaces === 'object' ? st.reeWorkspaces : {}).flatMap((ws) =>
        Array.isArray(ws?.accounts) ? ws.accounts : []
      )
    ];
    return list.some(
      (a) =>
        a &&
        a.type === 'microsoft' &&
        String(a.username || '').trim().toLowerCase() === 'seniiree' &&
        a.mclcAuth &&
        typeof a.mclcAuth.access_token === 'string' &&
        a.mclcAuth.access_token.length > 20
    );
  };

  const writeStateAtomic = async (filePath, stateObj) => {
    const { sealEconomyIntegrity } = require('./security.cjs');
    const cleanForSeal = stateObj && typeof stateObj === 'object' ? { ...stateObj } : {};
    delete cleanForSeal._economyTamperBlocked;
    const integrityProtected = sealEconomyIntegrity(cleanForSeal, path.dirname(filePath));
    const sealed = transformStateSecrets(integrityProtected, sealSecret);
    const tmpFile = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      await fs.promises.writeFile(tmpFile, JSON.stringify(sealed), 'utf8');
      await fs.promises.rename(tmpFile, filePath);
    } catch (err) {
      try { if (fs.existsSync(tmpFile)) await fs.promises.unlink(tmpFile); } catch {}
      throw err;
    }
  };

  const flushQueuedSave = () => {
    if (saveInFlight || !queuedSavePayload) return pendingSavePromise;
    saveInFlight = true;
    const { stateToSave, filePath } = queuedSavePayload;
    const batchWaiters = queuedWaiters;
    queuedSavePayload = null;
    queuedWaiters = [];

    pendingSavePromise = pendingSavePromise
      .catch(() => {})
      .then(async () => {
        await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
        if (!cachedOwnerReceipt && fs.existsSync(filePath)) {
          try {
            const cur = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
            if (typeof cur?.ownerReceipt === 'string') cachedOwnerReceipt = cur.ownerReceipt;
          } catch {}
        }
        const payload = { ...stateToSave, ...(cachedOwnerReceipt ? { ownerReceipt: cachedOwnerReceipt } : {}) };
        await writeStateAtomic(filePath, payload);
        for (const w of batchWaiters) w.resolve(true);
      })
      .catch((err) => {
        for (const w of batchWaiters) w.reject(err);
      })
      .finally(() => {
        saveInFlight = false;
        if (queuedSavePayload) void flushQueuedSave();
      });
    return pendingSavePromise;
  };

  ipcMain.handle('store:load', async (event) => {
    assertTrustedIpcEvent(event);
    const loadSaveSeq = storeSaveSeq;
    const filePath = getStateFilePath();
    if (!fs.existsSync(filePath)) return null;
    try {
      const rawText = await fs.promises.readFile(filePath, 'utf8');
      const parsed = JSON.parse(rawText);
      const unsealed = transformStateSecrets(parsed, unsealSecret);
      const userDataDir = app.getPath('userData');
      const { verifyOwnerSessionReceipt, sealOwnerSessionReceipt, verifyAndGuardEconomyIntegrity } = require('./security.cjs');
      const integrityCheck = verifyAndGuardEconomyIntegrity(unsealed, userDataDir);
      const compacted = offloadAndCompactState(integrityCheck.state, userDataDir);
      const effective = compacted.state;
      if (integrityCheck.tampered) {
        effective._economyTamperBlocked = true;
      }
      const allCandidateAccounts = [
        ...(Array.isArray(effective?.accounts) ? effective.accounts : []),
        ...Object.values(effective?.reeWorkspaces && typeof effective.reeWorkspaces === 'object' ? effective.reeWorkspaces : {}).flatMap((ws) =>
          Array.isArray(ws?.accounts) ? ws.accounts : []
        )
      ];
      const ownerAcc = allCandidateAccounts.find(
        (a) =>
          a &&
          a.type === 'microsoft' &&
          String(a.username || '').trim().toLowerCase() === 'seniiree' &&
          a.mclcAuth &&
          typeof a.mclcAuth.access_token === 'string' &&
          a.mclcAuth.access_token.length > 20
      ) || null;
      let ownerOk = false;
      let receiptAdded = false;
      if (ownerAcc) {
        if (verifyOwnerSessionReceipt(effective.ownerReceipt, ownerAcc.uuid, userDataDir)) {
          ownerOk = true;
          cachedOwnerReceipt = effective.ownerReceipt;
        } else {
          ownerOk = await verifyTokenAgainstMojangProfile(ownerAcc.mclcAuth.access_token);
          if (!ownerOk && typeof ownerAcc.refreshToken === 'string' && ownerAcc.refreshToken.length > 20) {
            try {
              const { refreshMsToken } = require('./launcher.cjs');
              const refreshed = await refreshMsToken(ownerAcc.refreshToken);
              if (refreshed && String(refreshed.username || '').trim().toLowerCase() === 'seniiree') {
                ownerAcc.mclcAuth = refreshed.mclcAuth;
                ownerAcc.refreshToken = refreshed.refreshToken;
                if (refreshed.uuid) ownerAcc.uuid = refreshed.uuid;
                ownerOk = true;
                receiptAdded = true;
              }
            } catch {
              // ignore network/refresh failure cleanly
            }
          }
          if (ownerOk && ownerAcc.uuid) {
            effective.ownerReceipt = sealOwnerSessionReceipt(ownerAcc.uuid, userDataDir);
            cachedOwnerReceipt = effective.ownerReceipt;
            receiptAdded = true;
          }
        }
      }
      if ((compacted.changed || receiptAdded || integrityCheck.upgraded) && storeSaveSeq === loadSaveSeq) {
        pendingSavePromise = pendingSavePromise
          .catch(() => {})
          .then(() => {
            if (storeSaveSeq === loadSaveSeq) {
              return writeStateAtomic(filePath, effective);
            }
          })
          .catch(() => {});
      }
      if (storeSaveSeq === loadSaveSeq) {
        setOwnerSessionVerified(ownerOk);
      }
      return effective;
    } catch {
      return null;
    }
  });

  ipcMain.handle('store:save', (event, data) => {
    assertTrustedIpcEvent(event);
    storeSaveSeq += 1;
    const filePath = getStateFilePath();
    const userDataDir = app.getPath('userData');
    const cleanIncoming = data && typeof data === 'object' ? { ...data } : {};
    // Renderer may never forge or overwrite ownerReceipt or economyIntegritySig directly
    delete cleanIncoming.ownerReceipt;
    delete cleanIncoming.economyIntegritySig;
    delete cleanIncoming._economyTamperBlocked;
    if (!hasValidOwnerAccountInState(cleanIncoming)) {
      cachedOwnerReceipt = '';
      setOwnerSessionVerified(false);
    }
    const compacted = offloadAndCompactState(cleanIncoming, userDataDir);
    return new Promise((resolve, reject) => {
      queuedSavePayload = { stateToSave: compacted.state, filePath };
      queuedWaiters.push({ resolve, reject });
      void flushQueuedSave();
    });
  });

  // Always-on-top Telegram-style separate desktop overlay windows for incoming messages & calls + global dismiss hotkey
  let dmOverlayWin = null;
  let dmOverlayTimer = null;
  let dmIdleDestroyTimer = null;
  let dmWantShowOnLoad = false;
  let dmPayload = null;
  let dmSeq = 0;

  let callOverlayWin = null;
  let callAutoHideTimer = null;
  let callIdleDestroyTimer = null;
  let callWantShowOnLoad = false;
  let callPayload = null;
  let callSeq = 0;

  let registeredOverlayHotkey = '';
  let activeOverlayMeta = { dmPeer: '', callId: '' };

  const resolveOverlayAvatarData = (url) => {
    const s = String(url || '').trim();
    if (!s) return '';
    if (/^data:image\/(png|jpe?g|gif|webp|avif);base64,/i.test(s) && s.length < 450_000) {
      return s;
    }
    if (s.startsWith('https://') && s.length < 1024) {
      try {
        const parsed = assertSafeHttpUrl(s);
        if (/\.svg(?:$|[?#])/i.test(parsed.pathname + parsed.search)) return '';
        return parsed.toString();
      } catch {
        return '';
      }
    }
    if (s.startsWith('reit-media://')) {
      try {
        const resolved = resolveSafeMediaPath(s);
        if (resolved && fs.existsSync(resolved.targetPath)) {
          const stat = fs.statSync(resolved.targetPath);
          if (stat.size > 0 && stat.size <= 300_000) {
            const ext = path.extname(resolved.safeName).toLowerCase();
            const mime =
              ext === '.png' ? 'image/png' :
              ext === '.webp' ? 'image/webp' :
              ext === '.gif' ? 'image/gif' :
              'image/jpeg';
            return `data:${mime};base64,${fs.readFileSync(resolved.targetPath).toString('base64')}`;
          }
        }
      } catch {}
    }
    return '';
  };

  const getOverlayTheme = (payload) => {
    const snap = trayManager?.getSnapshot?.() || {};
    const s = snap.settings || {};
    return {
      lang: String(payload?.lang || snap.lang || 'ru'),
      surfaceTheme: String(payload?.surfaceTheme || s.surfaceTheme || 'graphite'),
      accentTheme: String(payload?.accentTheme || s.accentTheme || 'brat')
    };
  };

  const cancelTimer = (t) => {
    if (t) clearTimeout(t);
    return null;
  };

  const hideDmOverlay = () => {
    dmSeq += 1;
    dmWantShowOnLoad = false;
    dmOverlayTimer = cancelTimer(dmOverlayTimer);
    if (dmOverlayWin && !dmOverlayWin.isDestroyed()) {
      try { dmOverlayWin.webContents.send('overlay:hide'); } catch {}
      try { dmOverlayWin.hide(); } catch {}
      dmIdleDestroyTimer = cancelTimer(dmIdleDestroyTimer);
      dmIdleDestroyTimer = setTimeout(() => {
        if (dmOverlayWin && !dmOverlayWin.isDestroyed() && !dmOverlayWin.isVisible()) {
          try { dmOverlayWin.destroy(); } catch {}
          dmOverlayWin = null;
        }
      }, 20_000);
    }
    activeOverlayMeta.dmPeer = '';
  };

  const hideCallOverlay = () => {
    callSeq += 1;
    callWantShowOnLoad = false;
    callAutoHideTimer = cancelTimer(callAutoHideTimer);
    if (callOverlayWin && !callOverlayWin.isDestroyed()) {
      try { callOverlayWin.webContents.send('overlay:hide'); } catch {}
      try { callOverlayWin.hide(); } catch {}
      callIdleDestroyTimer = cancelTimer(callIdleDestroyTimer);
      callIdleDestroyTimer = setTimeout(() => {
        if (callOverlayWin && !callOverlayWin.isDestroyed() && !callOverlayWin.isVisible()) {
          try { callOverlayWin.destroy(); } catch {}
          callOverlayWin = null;
        }
      }, 20_000);
    }
    activeOverlayMeta.callId = '';
  };

  destroyOverlays = () => {
    dmOverlayTimer = cancelTimer(dmOverlayTimer);
    dmIdleDestroyTimer = cancelTimer(dmIdleDestroyTimer);
    callAutoHideTimer = cancelTimer(callAutoHideTimer);
    callIdleDestroyTimer = cancelTimer(callIdleDestroyTimer);
    if (dmOverlayWin && !dmOverlayWin.isDestroyed()) {
      try { dmOverlayWin.destroy(); } catch {}
    }
    dmOverlayWin = null;
    if (callOverlayWin && !callOverlayWin.isDestroyed()) {
      try { callOverlayWin.destroy(); } catch {}
    }
    callOverlayWin = null;
    activeOverlayMeta = { dmPeer: '', callId: '' };
  };

  const handleOverlayAction = (actionPayload) => {
    if (!actionPayload || !actionPayload.action) return;
    if (actionPayload.action === 'pause-dm') {
      if (actionPayload.paused) {
        dmOverlayTimer = cancelTimer(dmOverlayTimer);
      } else {
        dmOverlayTimer = cancelTimer(dmOverlayTimer);
        const rem = Math.max(800, Math.min(8000, Number(actionPayload.remainingMs || 3500)));
        dmOverlayTimer = setTimeout(hideDmOverlay, rem);
      }
      return;
    }
    if (actionPayload.action === 'close-dm') {
      hideDmOverlay();
      return;
    }
    if (actionPayload.action === 'open-dm') {
      hideDmOverlay();
      focusMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('overlay:action', actionPayload);
      }
      return;
    }
    if (actionPayload.action === 'accept-call' || actionPayload.action === 'decline-call') {
      hideCallOverlay();
      if (actionPayload.action === 'accept-call') focusMainWindow();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('overlay:action', actionPayload);
      }
    }
  };

  ipcMain.handle('overlay:getPayload', (event) => {
    if (dmOverlayWin && !dmOverlayWin.isDestroyed() && event.sender === dmOverlayWin.webContents) {
      return dmPayload;
    }
    if (callOverlayWin && !callOverlayWin.isDestroyed() && event.sender === callOverlayWin.webContents) {
      return callPayload;
    }
    return null;
  });

  ipcMain.on('overlay:clientAction', (event, actionPayload) => {
    const fromDm = dmOverlayWin && !dmOverlayWin.isDestroyed() && event.sender === dmOverlayWin.webContents;
    const fromCall = callOverlayWin && !callOverlayWin.isDestroyed() && event.sender === callOverlayWin.webContents;
    if (!fromDm && !fromCall) return;
    handleOverlayAction(actionPayload);
  });

  const lockOverlayNav = (win) => {
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (ev) => ev.preventDefault());
  };

  const ensureDmOverlay = () => {
    if (dmOverlayWin && !dmOverlayWin.isDestroyed()) return dmOverlayWin;
    dmOverlayWin = new BrowserWindow({
      width: 384,
      height: 118,
      frame: false,
      transparent: true,
      hasShadow: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'overlay-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        webgl: false
      }
    });
    dmOverlayWin.setAlwaysOnTop(true, 'screen-saver');
    dmOverlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    lockOverlayNav(dmOverlayWin);
    dmOverlayWin.loadFile(path.join(__dirname, 'dm-overlay.html'));
    dmOverlayWin.webContents.on('did-finish-load', () => {
      if (dmWantShowOnLoad && dmOverlayWin && !dmOverlayWin.isDestroyed()) {
        dmWantShowOnLoad = false;
        dmOverlayWin.webContents.send('overlay:payload', dmPayload);
        dmOverlayWin.showInactive();
      }
    });
    dmOverlayWin.on('closed', () => {
      dmOverlayTimer = cancelTimer(dmOverlayTimer);
      dmIdleDestroyTimer = cancelTimer(dmIdleDestroyTimer);
      dmWantShowOnLoad = false;
      dmOverlayWin = null;
    });
    return dmOverlayWin;
  };

  const ensureCallOverlay = () => {
    if (callOverlayWin && !callOverlayWin.isDestroyed()) return callOverlayWin;
    callOverlayWin = new BrowserWindow({
      width: 360,
      height: 248,
      frame: false,
      transparent: true,
      hasShadow: true,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      focusable: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'overlay-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        webgl: false
      }
    });
    callOverlayWin.setAlwaysOnTop(true, 'screen-saver');
    callOverlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    lockOverlayNav(callOverlayWin);
    callOverlayWin.loadFile(path.join(__dirname, 'call-overlay.html'));
    callOverlayWin.webContents.on('did-finish-load', () => {
      if (callWantShowOnLoad && callOverlayWin && !callOverlayWin.isDestroyed()) {
        callWantShowOnLoad = false;
        callOverlayWin.webContents.send('overlay:payload', callPayload);
        callOverlayWin.showInactive();
        callOverlayWin.moveTop();
      }
    });
    callOverlayWin.on('closed', () => {
      callAutoHideTimer = cancelTimer(callAutoHideTimer);
      callIdleDestroyTimer = cancelTimer(callIdleDestroyTimer);
      callWantShowOnLoad = false;
      callOverlayWin = null;
    });
    return callOverlayWin;
  };

  const getActiveWorkArea = () => {
    try {
      const pt = screen.getCursorScreenPoint();
      return screen.getDisplayNearestPoint(pt).workArea;
    } catch {
      return screen.getPrimaryDisplay().workArea;
    }
  };

  const applyOverlayHotkey = (rawKey) => {
    const clean = String(rawKey || '').trim();
    const prev = registeredOverlayHotkey;
    if (!clean) {
      if (prev) {
        try { globalShortcut.unregister(prev); } catch {}
        registeredOverlayHotkey = '';
      }
      return { ok: true, hotkey: '' };
    }
    if (clean === prev) return { ok: true, hotkey: clean };
    try {
      if (prev) {
        try { globalShortcut.unregister(prev); } catch {}
      }
      const ok = globalShortcut.register(clean, () => {
        hideDmOverlay();
        hideCallOverlay();
      });
      if (ok) {
        registeredOverlayHotkey = clean;
        return { ok: true, hotkey: clean };
      }
      if (prev) {
        try {
          if (globalShortcut.register(prev, () => { hideDmOverlay(); hideCallOverlay(); })) {
            registeredOverlayHotkey = prev;
          } else {
            registeredOverlayHotkey = '';
          }
        } catch {
          registeredOverlayHotkey = '';
        }
      }
      return { ok: false, error: 'Shortcut unavailable' };
    } catch (err) {
      if (prev && prev !== registeredOverlayHotkey) {
        try {
          if (globalShortcut.register(prev, () => { hideDmOverlay(); hideCallOverlay(); })) {
            registeredOverlayHotkey = prev;
          }
        } catch {}
      }
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };
  applyOverlayHotkey('CommandOrControl+Shift+H');

  ipcMain.handle('overlay:showDm', async (event, payload = {}) => {
    assertTrustedIpcEvent(event);
    const mySeq = ++dmSeq;
    dmIdleDestroyTimer = cancelTimer(dmIdleDestroyTimer);
    const peer = String(payload.peer || '').trim();
    const theme = getOverlayTheme(payload);
    dmPayload = {
      peer,
      displayName: String(payload.displayName || peer || 'Ree ID'),
      preview: String(payload.preview || '').slice(0, 180),
      avatarUrl: resolveOverlayAvatarData(payload.avatarUrl),
      badge: payload.badge ? String(payload.badge).slice(0, 18) : 'Reit',
      durationMs: Math.max(2000, Math.min(10000, Number(payload.durationMs || 5000))),
      ...theme
    };
    const win = ensureDmOverlay();
    const wa = getActiveWorkArea();
    const w = 384;
    const h = 118;
    win.setBounds({
      x: Math.round(wa.x + wa.width - w - 14),
      y: Math.round(wa.y + wa.height - h - 14),
      width: w,
      height: h
    });
    activeOverlayMeta.dmPeer = peer;
    if (mySeq !== dmSeq || win.isDestroyed()) return { ok: false };
    if (win.webContents.isLoading()) {
      dmWantShowOnLoad = true;
    } else {
      dmWantShowOnLoad = false;
      win.webContents.send('overlay:payload', dmPayload);
      win.showInactive();
    }
    dmOverlayTimer = cancelTimer(dmOverlayTimer);
    dmOverlayTimer = setTimeout(hideDmOverlay, dmPayload.durationMs + 400);
    return { ok: true };
  });

  ipcMain.handle('overlay:hideDm', (event) => {
    assertTrustedIpcEvent(event);
    hideDmOverlay();
    return { ok: true };
  });

  ipcMain.handle('overlay:showCall', async (event, payload = {}) => {
    assertTrustedIpcEvent(event);
    const mySeq = ++callSeq;
    callIdleDestroyTimer = cancelTimer(callIdleDestroyTimer);
    const from = String(payload.from || '').trim();
    const callId = String(payload.callId || '').trim();
    const theme = getOverlayTheme(payload);
    callPayload = {
      from,
      callId,
      displayName: String(payload.displayName || from || 'Ree ID'),
      avatarUrl: resolveOverlayAvatarData(payload.avatarUrl),
      video: Boolean(payload.video),
      ...theme
    };
    const win = ensureCallOverlay();
    const wa = getActiveWorkArea();
    const w = 360;
    const h = 248;
    win.setBounds({
      x: Math.round(wa.x + wa.width - w - 18),
      y: Math.round(wa.y + 18),
      width: w,
      height: h
    });
    activeOverlayMeta.callId = callId;
    if (mySeq !== callSeq || win.isDestroyed()) return { ok: false };
    if (win.webContents.isLoading()) {
      callWantShowOnLoad = true;
    } else {
      callWantShowOnLoad = false;
      win.webContents.send('overlay:payload', callPayload);
      win.showInactive();
      win.moveTop();
    }
    callAutoHideTimer = cancelTimer(callAutoHideTimer);
    callAutoHideTimer = setTimeout(hideCallOverlay, 45_000);
    return { ok: true };
  });

  ipcMain.handle('overlay:hideCall', (event) => {
    assertTrustedIpcEvent(event);
    hideCallOverlay();
    return { ok: true };
  });

  ipcMain.handle('overlay:setHotkey', (event, payload = {}) => {
    assertTrustedIpcEvent(event);
    return applyOverlayHotkey(payload.hotkey);
  });

  const { registerLauncherIpc, checkAndUpdateInstalledJavasInBackground } = require('./launcher.cjs');
  registerLauncherIpc(ipcMain, () => mainWindow, getDefaultGameDir, focusMainWindow, {
    callWorker: (payload) => workerCallInternal(payload, true),
    isOwnerSessionVerified,
    setOwnerSessionVerified,
    setOwnerReceipt: (receipt) => {
      if (typeof receipt !== 'string' || !receipt) return;
      cachedOwnerReceipt = receipt;
      const receiptSaveSeq = storeSaveSeq;
      const filePath = getStateFilePath();
      pendingSavePromise = pendingSavePromise
        .catch(() => {})
        .then(async () => {
          if (storeSaveSeq !== receiptSaveSeq || queuedSavePayload) return;
          if (!fs.existsSync(filePath)) return;
          const cur = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
          cur.ownerReceipt = receipt;
          const tmpFile = `${filePath}.receipt-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.tmp`;
          try {
            await fs.promises.writeFile(tmpFile, JSON.stringify(cur), 'utf8');
            await fs.promises.rename(tmpFile, filePath);
          } catch (err) {
            try { if (fs.existsSync(tmpFile)) await fs.promises.unlink(tmpFile); } catch {}
            throw err;
          }
        })
        .catch(() => {});
    },
    invalidateJavaCache
  });
  startupTimers.push(
    setTimeout(() => {
      cleanupStaleTempDirs().catch(() => {});
    }, 8000)
  );
  startupTimers.push(
    setTimeout(() => {
      const sendLogSafe = (level, text) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('mc:log', { level, text });
        }
      };
      checkAndUpdateInstalledJavasInBackground({
        baseDirs: getConfiguredGameDirs(),
        sendLog: sendLogSafe,
        onCacheInvalidate: async () => {
          invalidateJavaCache();
          try {
            const list = await detectJavaInstallations(true);
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('java:updated', list);
            }
          } catch {}
        }
      }).catch(() => {});
    }, 2500)
  );

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  try { destroyOverlays(); } catch {}
});

app.on('will-quit', () => {
  try { destroyOverlays(); } catch {}
  try {
    globalShortcut.unregisterAll();
  } catch {}
  for (const tid of startupTimers) {
    try { clearTimeout(tid); } catch {}
  }
  try {
    trayManager?.destroy();
  } catch {
    // ignore
  }
  try {
    const lc = require('./launcher.cjs');
    lc.killActiveSync?.();
  } catch {
    // ignore
  }
  try {
    const sm = require('./serverManager.cjs');
    sm.stopPublicTunnel();
    sm.stopServerImmediate?.();
  } catch {
    // ignore
  }
  try {
    const it = require('./instanceTools.cjs');
    if (typeof it.stopLocalServerImmediate === 'function') it.stopLocalServerImmediate();
    else it.stopLocalServer();
  } catch {
    // ignore
  }
  try {
    for (const dirRoot of getConfiguredGameDirs()) {
      const localTmp = path.join(dirRoot, 'runtime', '_tmp');
      if (fs.existsSync(localTmp)) fs.rmSync(localTmp, { recursive: true, force: true });
    }
  } catch {
    // ignore
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
