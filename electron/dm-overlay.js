let currentPeer = '';
let durationMs = 5000;
let remainingMs = 5000;
let lastTick = 0;
let paused = false;
let rafId = 0;

const HINTS = {
  ru: 'Нажмите, чтобы открыть чат',
  uk: 'Натисніть, щоб відкрити чат',
  en: 'Click to open chat'
};

function stopTimer() {
  if (rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function tick(now) {
  const bar = document.getElementById('progressBar');
  if (!lastTick) lastTick = now;
  const dt = Math.min(200, Math.max(0, now - lastTick));
  lastTick = now;
  if (!paused) {
    remainingMs = Math.max(0, remainingMs - dt);
    const ratio = durationMs > 0 ? remainingMs / durationMs : 0;
    bar.style.transform = `scaleX(${ratio})`;
    if (remainingMs <= 0) {
      stopTimer();
      window.reitOverlayAPI.action({ action: 'close-dm', peer: currentPeer });
      return;
    }
  }
  rafId = requestAnimationFrame(tick);
}

function startTimer(ms) {
  stopTimer();
  durationMs = Math.max(1500, ms || 5000);
  remainingMs = durationMs;
  lastTick = 0;
  paused = false;
  document.getElementById('progressBar').style.transform = 'scaleX(1)';
  rafId = requestAnimationFrame(tick);
}

function applyPayload(payload) {
  if (!payload) return;
  document.documentElement.dataset.surface = payload.surfaceTheme || 'graphite';
  document.documentElement.dataset.theme = payload.accentTheme || 'brat';
  currentPeer = String(payload.peer || '');

  const card = document.getElementById('card');
  const avEl = document.getElementById('avatar');
  const nameEl = document.getElementById('name');
  const msgEl = document.getElementById('msg');
  const hintEl = document.getElementById('hint');
  const badgeEl = document.getElementById('badge');

  const displayName = String(payload.displayName || currentPeer || 'Ree ID');
  nameEl.textContent = displayName;
  badgeEl.textContent = payload.badge || 'Reit';
  msgEl.textContent = String(payload.preview || '');
  hintEl.textContent = HINTS[payload.lang] || HINTS.ru;

  avEl.innerHTML = '';
  const avatarUrl = String(payload.avatarUrl || '');
  if (avatarUrl) {
    const img = document.createElement('img');
    img.src = avatarUrl;
    img.alt = '';
    img.onerror = () => {
      avEl.textContent = displayName.slice(0, 2).toUpperCase();
    };
    avEl.appendChild(img);
  } else {
    avEl.textContent = displayName.slice(0, 2).toUpperCase();
  }

  requestAnimationFrame(() => {
    card.classList.add('visible');
  });
  startTimer(payload.durationMs || 5000);
}

const card = document.getElementById('card');
card.addEventListener('mouseenter', () => {
  paused = true;
  window.reitOverlayAPI.action({ action: 'pause-dm', paused: true });
});
card.addEventListener('mouseleave', () => {
  paused = false;
  lastTick = 0;
  window.reitOverlayAPI.action({ action: 'pause-dm', paused: false, remainingMs: Math.round(remainingMs) });
});
card.addEventListener('click', (e) => {
  if (e.target && e.target.closest && e.target.closest('#closeBtn')) return;
  stopTimer();
  window.reitOverlayAPI.action({ action: 'open-dm', peer: currentPeer });
});
document.getElementById('closeBtn').addEventListener('click', (e) => {
  e.stopPropagation();
  stopTimer();
  window.reitOverlayAPI.action({ action: 'close-dm', peer: currentPeer });
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    stopTimer();
    window.reitOverlayAPI.action({ action: 'close-dm', peer: currentPeer });
  }
});

window.reitOverlayAPI.onHide?.(() => stopTimer());
window.reitOverlayAPI.onPayload(applyPayload);
window.reitOverlayAPI.getPayload().then(applyPayload);
