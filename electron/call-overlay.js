let currentCallId = '';
let currentFrom = '';
let startedAt = 0;
let timerHandle = null;

const LABELS = {
  ru: { voice: 'Голосовой звонок', video: 'Видеозвонок', accept: 'Принять', decline: 'Отклонить' },
  uk: { voice: 'Голосовий дзвінок', video: 'Відеодзвінок', accept: 'Прийняти', decline: 'Відхилити' },
  en: { voice: 'Voice call', video: 'Video call', accept: 'Accept', decline: 'Decline' }
};

function stopClock() {
  if (timerHandle) {
    clearInterval(timerHandle);
    timerHandle = null;
  }
}

function updateClock() {
  const sec = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  document.getElementById('timer').textContent = `${m}:${s}`;
}

function applyPayload(payload) {
  if (!payload) return;
  document.documentElement.dataset.surface = payload.surfaceTheme || 'graphite';
  document.documentElement.dataset.theme = payload.accentTheme || 'brat';
  const loc = LABELS[payload.lang] || LABELS.ru;
  currentCallId = String(payload.callId || '');
  currentFrom = String(payload.from || '');

  const displayName = String(payload.displayName || currentFrom || 'Ree ID');
  document.getElementById('callPill').textContent = payload.video ? loc.video : loc.voice;
  document.getElementById('name').textContent = displayName;
  document.getElementById('sub').textContent = currentFrom ? `@${currentFrom}` : 'Ree ID';
  document.getElementById('acceptLabel').textContent = loc.accept;
  document.getElementById('declineLabel').textContent = loc.decline;

  const avEl = document.getElementById('avatar');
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

  startedAt = Date.now();
  updateClock();
  stopClock();
  timerHandle = setInterval(updateClock, 1000);

  requestAnimationFrame(() => {
    document.getElementById('card').classList.add('visible');
  });
}

document.getElementById('acceptBtn').addEventListener('click', () => {
  stopClock();
  window.reitOverlayAPI.action({ action: 'accept-call', callId: currentCallId, peer: currentFrom });
});
document.getElementById('declineBtn').addEventListener('click', () => {
  stopClock();
  window.reitOverlayAPI.action({ action: 'decline-call', callId: currentCallId, peer: currentFrom });
});

window.reitOverlayAPI.onHide?.(() => stopClock());
window.reitOverlayAPI.onPayload(applyPayload);
window.reitOverlayAPI.getPayload().then(applyPayload);
