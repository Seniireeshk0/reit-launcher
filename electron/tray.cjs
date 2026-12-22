const path = require('path');
const fs = require('fs');
const { Tray, BrowserWindow, ipcMain, screen, nativeImage, nativeTheme } = require('electron');

const POPUP_WIDTH = 320;

function calcPopupHeight(snapshot) {
  const instCount = Array.isArray(snapshot.instances) ? Math.min(3, snapshot.instances.length) : 0;
  const profilesHeight = instCount > 0 ? 22 + instCount * 46 : 42;
  const runningExtra = snapshot.running ? 46 : 0;
  return 358 + profilesHeight + runningExtra;
}

const TOOLTIP_STRINGS = {
  ru: { ready: 'Готов к запуску', inGame: 'В игре' },
  uk: { ready: 'Готовий до запуску', inGame: 'У грі' },
  en: { ready: 'Ready to play', inGame: 'Playing' }
};

function createTrayManager({ onShowWindow, onDispatchAction, onQuit }) {
  let tray = null;
  let popupWindow = null;
  let idleDestroyTimer = null;
  let wantShowOnLoad = false;
  let lastBlurAt = 0;
  let ipcRegistered = false;
  let snapshot = {
    lang: 'ru',
    accountName: 'Player',
    activeInstanceId: '',
    instances: [],
    running: false,
    runningInstanceName: '',
    settings: {
      closeOnLaunch: true,
      restoreOnGameExit: true,
      minimizeToTrayOnClose: false,
      fullscreen: false,
      showConsoleOnLaunch: false,
      skipIntroAnimation: false,
      surfaceTheme: 'graphite',
      accentTheme: 'brat'
    }
  };

  function resolveTrayIcon() {
    const icoPath = path.join(__dirname, '..', 'build', 'icon.ico');
    const pngPath = path.join(__dirname, '..', 'build', 'icon.png');
    if (process.platform === 'win32' && fs.existsSync(icoPath)) {
      const img = nativeImage.createFromPath(icoPath);
      if (!img.isEmpty()) return img;
    }
    if (fs.existsSync(pngPath)) {
      const img = nativeImage.createFromPath(pngPath);
      if (!img.isEmpty()) {
        const size = process.platform === 'darwin' ? 18 : 22;
        return img.resize({ width: process.platform === 'win32' ? 16 : size, height: process.platform === 'win32' ? 16 : size });
      }
    }
    return nativeImage.createEmpty();
  }

  function ensurePopupWindow() {
    if (popupWindow && !popupWindow.isDestroyed()) return popupWindow;
    popupWindow = new BrowserWindow({
      width: POPUP_WIDTH,
      height: calcPopupHeight(snapshot),
      frame: false,
      transparent: true,
      hasShadow: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'tray-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        enableWebSQL: false,
        webgl: false,
        backgroundThrottling: true
      }
    });
    popupWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    popupWindow.webContents.on('will-navigate', (ev) => ev.preventDefault());
    popupWindow.loadFile(path.join(__dirname, 'tray-popup.html'));
    const cancelDestroy = () => {
      if (idleDestroyTimer) {
        clearTimeout(idleDestroyTimer);
        idleDestroyTimer = null;
      }
    };
    popupWindow.on('show', cancelDestroy);
    popupWindow.on('blur', () => {
      lastBlurAt = Date.now();
      wantShowOnLoad = false;
      if (popupWindow && !popupWindow.isDestroyed()) {
        popupWindow.hide();
        cancelDestroy();
        idleDestroyTimer = setTimeout(() => {
          if (popupWindow && !popupWindow.isDestroyed() && !popupWindow.isVisible()) {
            popupWindow.destroy();
            popupWindow = null;
          }
        }, 12000);
      }
    });
    popupWindow.webContents.on('did-finish-load', () => {
      if (wantShowOnLoad && popupWindow && !popupWindow.isDestroyed()) {
        wantShowOnLoad = false;
        popupWindow.webContents.send('tray-popup:state', snapshot);
        popupWindow.show();
        popupWindow.focus();
      }
    });
    popupWindow.on('closed', () => {
      cancelDestroy();
      wantShowOnLoad = false;
      popupWindow = null;
    });
    return popupWindow;
  }

  function togglePopupAtCursor() {
    if (Date.now() - lastBlurAt < 220) {
      return;
    }
    const win = ensurePopupWindow();
    if (win.isVisible()) {
      win.hide();
      return;
    }

    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const wa = display.workArea;
    const popupH = calcPopupHeight(snapshot);

    // Anchor cleanly near cursor / tray icon (works for top OR bottom taskbar), clamped inside workArea
    let x = Math.round(cursor.x - POPUP_WIDTH / 2);
    let y = Math.round(cursor.y - popupH - 12);
    if (x + POPUP_WIDTH > wa.x + wa.width - 8) x = wa.x + wa.width - POPUP_WIDTH - 8;
    if (x < wa.x + 8) x = wa.x + 8;
    if (y < wa.y + 8) y = Math.min(wa.y + wa.height - popupH - 8, cursor.y + 16);
    y = Math.max(wa.y + 8, Math.min(wa.y + wa.height - popupH - 8, y));

    win.setBounds({ x, y, width: POPUP_WIDTH, height: popupH });
    if (win.webContents.isLoading()) {
      wantShowOnLoad = true;
    } else {
      wantShowOnLoad = false;
      win.webContents.send('tray-popup:state', snapshot);
      win.show();
      win.focus();
    }
  }

  function registerPopupIpc() {
    if (ipcRegistered) return;
    ipcRegistered = true;
    ipcMain.handle('tray-popup:getState', (event) => {
      if (!popupWindow || popupWindow.isDestroyed() || event.sender !== popupWindow.webContents) return null;
      return snapshot;
    });
    ipcMain.on('tray-popup:close', (event) => {
      if (!popupWindow || popupWindow.isDestroyed() || event.sender !== popupWindow.webContents) return;
      popupWindow.hide();
    });
    ipcMain.on('tray-popup:action', (event, action) => {
      if (!popupWindow || popupWindow.isDestroyed() || event.sender !== popupWindow.webContents) return;
      if (!action || typeof action !== 'object') return;
      if (action.type === 'showWindow') {
        onShowWindow();
        return;
      }
      if (action.type === 'quit') {
        onQuit();
        return;
      }
      onDispatchAction(action);
    });
  }

  let lastTooltip = '';
  let lastThemeSource = '';
  function refresh() {
    if (!tray || tray.isDestroyed()) return;
    const t = TOOLTIP_STRINGS[snapshot.lang] || TOOLTIP_STRINGS.ru;
    const statusText = snapshot.running
      ? `${t.inGame}: ${snapshot.runningInstanceName || 'Minecraft'}`
      : t.ready;
    const nextTooltip = `Reit Launcher — ${statusText}`;
    if (nextTooltip !== lastTooltip) {
      lastTooltip = nextTooltip;
      tray.setToolTip(nextTooltip);
    }
    const nextTheme = snapshot.settings?.surfaceTheme === 'white' ? 'light' : 'dark';
    if (nextTheme !== lastThemeSource) {
      lastThemeSource = nextTheme;
      nativeTheme.themeSource = nextTheme;
    }
    if (popupWindow && !popupWindow.isDestroyed() && !popupWindow.webContents.isLoading()) {
      if (popupWindow.isVisible()) {
        const nextH = calcPopupHeight(snapshot);
        const bounds = popupWindow.getBounds();
        if (Math.abs(bounds.height - nextH) > 2) {
          const wa = screen.getDisplayMatching(bounds).workArea;
          const clampedY = Math.max(wa.y + 8, Math.min(wa.y + wa.height - nextH - 8, bounds.y + (bounds.height - nextH)));
          popupWindow.setBounds({ x: bounds.x, y: clampedY, width: POPUP_WIDTH, height: nextH });
        }
      }
      popupWindow.webContents.send('tray-popup:state', snapshot);
    }
  }

  function ensure() {
    registerPopupIpc();
    if (tray && !tray.isDestroyed()) return tray;
    nativeTheme.themeSource = snapshot.settings?.surfaceTheme === 'white' ? 'light' : 'dark';
    tray = new Tray(resolveTrayIcon());
    tray.setToolTip('Reit Launcher');
    tray.on('click', () => {
      togglePopupAtCursor();
    });
    tray.on('right-click', () => {
      togglePopupAtCursor();
    });
    tray.on('double-click', () => {
      if (popupWindow && !popupWindow.isDestroyed()) popupWindow.hide();
      onShowWindow();
    });
    refresh();
    return tray;
  }

  let isDestroyed = false;
  function syncSnapshot(next) {
    if (isDestroyed || !next || typeof next !== 'object') return;
    snapshot = {
      ...snapshot,
      ...next,
      settings: {
        ...snapshot.settings,
        ...(next.settings || {})
      }
    };
    ensure();
    refresh();
  }

  function shouldMinimizeOnClose() {
    return Boolean(snapshot.settings && snapshot.settings.minimizeToTrayOnClose);
  }

  function destroy() {
    isDestroyed = true;
    wantShowOnLoad = false;
    if (idleDestroyTimer) {
      clearTimeout(idleDestroyTimer);
      idleDestroyTimer = null;
    }
    try {
      if (popupWindow && !popupWindow.isDestroyed()) {
        popupWindow.destroy();
      }
      popupWindow = null;
      if (tray && !tray.isDestroyed()) {
        tray.destroy();
      }
      tray = null;
    } catch {}
  }

  function getSnapshot() {
    return snapshot;
  }

  return {
    ensure,
    syncSnapshot,
    getSnapshot,
    togglePopupAtCursor,
    shouldMinimizeOnClose,
    destroy
  };
}

module.exports = { createTrayManager };
