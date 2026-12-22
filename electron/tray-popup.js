const I18N = {
  ru: {
    ready: 'Готов к запуску',
    inGame: 'В игре',
    open: 'Открыть',
    stop: 'Остановить Minecraft',
    launch: 'Быстрый запуск',
    noProfiles: 'Сборок пока нет',
    quick: 'Быстрые настройки',
    hideOnLaunch: 'Скрывать в трей после запуска',
    restoreOnExit: 'Открывать окно после выхода',
    minimizeOnClose: 'Сворачивать по крестику (×)',
    fullscreen: 'На весь экран',
    showConsole: 'Консоль при запуске',
    theme: 'Тема оформления',
    tGraphite: 'Графит',
    tWhite: 'Белая',
    tAmoled: 'AMOLED',
    tGray: 'Серая',
    skins: 'Скины',
    servers: 'Серверы',
    settings: 'Настройки',
    quit: 'Выйти'
  },
  uk: {
    ready: 'Готовий до запуску',
    inGame: 'У грі',
    open: 'Відкрити',
    stop: 'Зупинити Minecraft',
    launch: 'Швидкий запуск',
    noProfiles: 'Збірок ще немає',
    quick: 'Швидкі налаштування',
    hideOnLaunch: 'Ховати в трей після запуску',
    restoreOnExit: 'Повертати вікно після гри',
    minimizeOnClose: 'Згортати по хрестику (×)',
    fullscreen: 'Повноекранний режим',
    showConsole: 'Консоль при запуску',
    theme: 'Тема оформлення',
    tGraphite: 'Графіт',
    tWhite: 'Біла',
    tAmoled: 'AMOLED',
    tGray: 'Сіра',
    skins: 'Скіни',
    servers: 'Сервери',
    settings: 'Налаштування',
    quit: 'Вийти'
  },
  en: {
    ready: 'Ready to play',
    inGame: 'Playing',
    open: 'Open',
    stop: 'Stop Minecraft',
    launch: 'Quick launch',
    noProfiles: 'No profiles yet',
    quick: 'Quick settings',
    hideOnLaunch: 'Hide to tray on launch',
    restoreOnExit: 'Restore after game exits',
    minimizeOnClose: 'Minimize to tray on ×',
    fullscreen: 'Fullscreen mode',
    showConsole: 'Open console on launch',
    theme: 'Surface theme',
    tGraphite: 'Graphite',
    tWhite: 'White',
    tAmoled: 'AMOLED',
    tGray: 'Gray',
    skins: 'Skins',
    servers: 'Servers',
    settings: 'Settings',
    quit: 'Quit'
  }
};

function esc(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function render(state) {
  if (!state) return;
  const t = I18N[state.lang] || I18N.ru;
  const s = state.settings || {};
  document.documentElement.dataset.surface = s.surfaceTheme || 'graphite';
  document.documentElement.dataset.theme = s.accentTheme || 'brat';

  document.getElementById('brandTitle').textContent = state.accountName
    ? `Reit · ${state.accountName}`
    : 'Reit Launcher';
  const dot = document.getElementById('statusDot');
  dot.className = state.running ? 'dot running' : 'dot';
  document.getElementById('statusText').textContent = state.running
    ? `${t.inGame}: ${state.runningInstanceName || 'Minecraft'}`
    : t.ready;
  document.getElementById('btnOpen').textContent = t.open;
  document.getElementById('lblLaunch').textContent = t.launch;
  document.getElementById('lblQuick').textContent = t.quick;
  document.getElementById('lblTheme').textContent = t.theme;
  document.getElementById('btnQuit').textContent = t.quit;

  const runningBox = document.getElementById('runningBox');
  runningBox.style.display = state.running ? 'block' : 'none';
  document.getElementById('stopLabel').textContent = `${t.stop} (${state.runningInstanceName || 'Minecraft'})`;

  const listEl = document.getElementById('profilesList');
  listEl.innerHTML = '';
  const instances = Array.isArray(state.instances) ? state.instances.slice(0, 3) : [];
  if (instances.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'profile-sub';
    empty.textContent = t.noProfiles;
    listEl.appendChild(empty);
  } else {
    instances.forEach((inst) => {
      const row = document.createElement('div');
      row.className = 'profile-row' + (state.running ? ' disabled' : '');
      const isAct = inst.id === state.activeInstanceId;
      row.innerHTML = `
        <div class="profile-left">
          <div class="profile-badge ${isAct ? 'active' : ''}">${esc((inst.name || 'MC').slice(0, 2).toUpperCase())}</div>
          <div style="min-width:0">
            <div class="profile-name">${esc(inst.name || 'Minecraft')}</div>
            <div class="profile-sub">${esc(inst.version || '')} · ${esc(inst.loader || 'vanilla')}</div>
          </div>
        </div>
        <div class="play-pill">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l14 8-14 8V4z"/></svg>
        </div>
      `;
      if (!state.running) {
        row.onclick = () => window.reitTrayAPI.action({ type: 'launch', instanceId: inst.id });
      }
      listEl.appendChild(row);
    });
  }

  const togglesBox = document.getElementById('togglesBox');
  togglesBox.innerHTML = '';
  const toggleDefs = [
    { key: 'closeOnLaunch', label: t.hideOnLaunch, val: Boolean(s.closeOnLaunch) },
    { key: 'restoreOnGameExit', label: t.restoreOnExit, val: s.restoreOnGameExit !== false },
    { key: 'minimizeToTrayOnClose', label: t.minimizeOnClose, val: Boolean(s.minimizeToTrayOnClose) },
    { key: 'fullscreen', label: t.fullscreen, val: Boolean(s.fullscreen) },
    { key: 'showConsoleOnLaunch', label: t.showConsole, val: Boolean(s.showConsoleOnLaunch) }
  ];
  toggleDefs.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'toggle-row';
    row.innerHTML = `
      <span class="toggle-label">${item.label}</span>
      <span class="switch ${item.val ? 'on' : ''}"></span>
    `;
    row.onclick = () => window.reitTrayAPI.action({ type: 'toggleSetting', key: item.key });
    togglesBox.appendChild(row);
  });

  const themesRow = document.getElementById('themesRow');
  themesRow.innerHTML = '';
  const activeSurf = s.surfaceTheme || 'graphite';
  [
    { id: 'graphite', label: t.tGraphite },
    { id: 'white', label: t.tWhite },
    { id: 'amoled', label: 'AMOLED' },
    { id: 'gray', label: t.tGray }
  ].forEach((th) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-btn' + (activeSurf === th.id ? ' active' : '');
    btn.textContent = th.label;
    btn.onclick = () => window.reitTrayAPI.action({ type: 'setSurfaceTheme', value: th.id });
    themesRow.appendChild(btn);
  });

  const navPills = document.getElementById('navPills');
  navPills.innerHTML = '';
  [
    { tab: 'skins', label: t.skins },
    { tab: 'servers', label: t.servers },
    { tab: 'settings', label: t.settings }
  ].forEach((nv) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'nav-btn';
    btn.textContent = nv.label;
    btn.onclick = () => {
      window.reitTrayAPI.action({ type: 'navigate', tab: nv.tab });
      window.reitTrayAPI.closePopup();
    };
    navPills.appendChild(btn);
  });
}

document.getElementById('btnOpen').onclick = () => {
  window.reitTrayAPI.action({ type: 'showWindow' });
  window.reitTrayAPI.closePopup();
};
document.getElementById('btnStopGame').onclick = () => {
  window.reitTrayAPI.action({ type: 'killGame' });
};
document.getElementById('btnQuit').onclick = () => {
  window.reitTrayAPI.action({ type: 'quit' });
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.reitTrayAPI.closePopup();
});

window.reitTrayAPI.onState(render);
window.reitTrayAPI.getState().then(render);
