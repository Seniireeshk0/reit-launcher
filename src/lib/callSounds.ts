let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  type: OscillatorType,
  peakGain: number
): void {
  const start = ctx.currentTime + startOffsetSec;
  const end = start + durationSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(end + 0.02);
}

export function playCallSound(kind: 'accepted' | 'ended'): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (kind === 'accepted') {
      playTone(ctx, 523.25, 0, 0.14, 'sine', 0.14);
      playTone(ctx, 783.99, 0.09, 0.18, 'sine', 0.14);
      playTone(ctx, 1046.5, 0.09, 0.16, 'triangle', 0.04);
    } else {
      playTone(ctx, 587.33, 0, 0.13, 'sine', 0.14);
      playTone(ctx, 392.0, 0.1, 0.19, 'sine', 0.14);
    }
  } catch {
    // non-fatal if audio output is unavailable
  }
}

// ---------------------------------------------------------------------------
// Reit Amethyst Chime — custom crystalline incoming ringtone (obsidian/amethyst/lime)
// ---------------------------------------------------------------------------
let ringtoneTimer: number | null = null;
let ringtoneMasterGain: GainNode | null = null;
let ringtoneNodes: OscillatorNode[] = [];
let ringtoneActive = false;

function scheduleAmethystCycle(ctx: AudioContext, dest: AudioNode): OscillatorNode[] {
  const created: OscillatorNode[] = [];
  const t0 = ctx.currentTime + 0.03;

  // Soft feedback shimmer echo (240 ms) reminiscent of Minecraft amethyst clusters
  const delay = ctx.createDelay(0.6);
  delay.delayTime.setValueAtTime(0.24, t0);
  const fb = ctx.createGain();
  fb.gain.setValueAtTime(0.28, t0);
  const delayFilter = ctx.createBiquadFilter();
  delayFilter.type = 'lowpass';
  delayFilter.frequency.setValueAtTime(2400, t0);
  const delayWet = ctx.createGain();
  delayWet.gain.setValueAtTime(0.32, t0);

  delay.connect(delayFilter);
  delayFilter.connect(fb);
  fb.connect(delay);
  delayFilter.connect(delayWet);
  delayWet.connect(dest);

  // Warm lowpass-filtered amethyst pad chord (D3 + A3 + F4)
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = 'lowpass';
  padFilter.frequency.setValueAtTime(920, t0);
  padFilter.connect(dest);

  const padFreqs = [146.83, 220.0, 349.23];
  for (const freq of padFreqs) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.042, t0 + 0.35);
    g.gain.setValueAtTime(0.036, t0 + 1.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.35);
    osc.connect(g);
    g.connect(padFilter);
    osc.start(t0);
    osc.stop(t0 + 2.4);
    created.push(osc);
  }

  // Sparkling crystalline bell arpeggio (D5 → F5 → A5 → C6 → A5 → G5 → F5 → E5)
  const melody: Array<[number, number, number]> = [
    [587.33, 0.0, 0.42],
    [698.46, 0.16, 0.42],
    [880.0, 0.32, 0.48],
    [1046.5, 0.5, 0.58],
    [880.0, 0.78, 0.44],
    [783.99, 0.96, 0.42],
    [698.46, 1.14, 0.48],
    [659.25, 1.34, 0.72]
  ];

  for (const [freq, off, dur] of melody) {
    const start = t0 + off;
    const end = start + dur;

    const body = ctx.createOscillator();
    const bodyG = ctx.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(freq, start);
    bodyG.gain.setValueAtTime(0.0001, start);
    bodyG.gain.linearRampToValueAtTime(0.11, start + 0.015);
    bodyG.gain.exponentialRampToValueAtTime(0.0001, end);
    body.connect(bodyG);
    bodyG.connect(dest);
    bodyG.connect(delay);
    body.start(start);
    body.stop(end + 0.03);
    created.push(body);

    // Subtle glassy overtone (2x harmonic) for amethyst bell sparkle
    const spark = ctx.createOscillator();
    const sparkG = ctx.createGain();
    spark.type = 'triangle';
    spark.frequency.setValueAtTime(freq * 2, start);
    sparkG.gain.setValueAtTime(0.0001, start);
    sparkG.gain.linearRampToValueAtTime(0.028, start + 0.012);
    sparkG.gain.exponentialRampToValueAtTime(0.0001, start + Math.min(dur * 0.75, 0.36));
    spark.connect(sparkG);
    sparkG.connect(dest);
    sparkG.connect(delay);
    spark.start(start);
    spark.stop(start + Math.min(dur * 0.75, 0.36) + 0.03);
    created.push(spark);
  }

  return created;
}

export function startIncomingRingtone(): void {
  if (ringtoneActive) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    ringtoneActive = true;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.9, ctx.currentTime);
    master.connect(ctx.destination);
    ringtoneMasterGain = master;

    const playLoop = () => {
      if (!ringtoneActive || !ringtoneMasterGain) return;
      try {
        ringtoneNodes = scheduleAmethystCycle(ctx, ringtoneMasterGain);
      } catch {
        // ignore transient audio error
      }
    };
    playLoop();
    ringtoneTimer = window.setInterval(playLoop, 3600);
  } catch {
    ringtoneActive = false;
  }
}

export function stopIncomingRingtone(): void {
  ringtoneActive = false;
  if (ringtoneTimer !== null) {
    window.clearInterval(ringtoneTimer);
    ringtoneTimer = null;
  }
  const master = ringtoneMasterGain;
  const nodes = ringtoneNodes;
  ringtoneMasterGain = null;
  ringtoneNodes = [];
  try {
    if (master && sharedAudioCtx) {
      const now = sharedAudioCtx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(0.0001, now, 0.015);
      window.setTimeout(() => {
        for (const osc of nodes) {
          try { osc.stop(); } catch {}
        }
        try { master.disconnect(); } catch {}
      }, 90);
    } else {
      for (const osc of nodes) {
        try { osc.stop(); } catch {}
      }
    }
  } catch {
    // ignore cleanup error
  }
}

// ---------------------------------------------------------------------------
// Outgoing Ringback — gentle modern double-pulse while waiting for answer
// ---------------------------------------------------------------------------
let ringbackTimer: number | null = null;
let ringbackMasterGain: GainNode | null = null;
let ringbackActive = false;

function scheduleRingbackPulse(ctx: AudioContext, dest: AudioNode): void {
  const t0 = ctx.currentTime + 0.02;
  const pulses = [0, 0.25];
  const freqs = [440.0, 554.37];
  for (const off of pulses) {
    const start = t0 + off;
    const end = start + 0.18;
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(0.035, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(g);
      g.connect(dest);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  }
}

export function startOutgoingRingback(): void {
  if (ringbackActive) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    ringbackActive = true;
    const master = ctx.createGain();
    master.gain.setValueAtTime(1.0, ctx.currentTime);
    master.connect(ctx.destination);
    ringbackMasterGain = master;

    const tick = () => {
      if (!ringbackActive || !ringbackMasterGain) return;
      try {
        scheduleRingbackPulse(ctx, ringbackMasterGain);
      } catch {}
    };
    tick();
    ringbackTimer = window.setInterval(tick, 2600);
  } catch {
    ringbackActive = false;
  }
}

export function stopOutgoingRingback(): void {
  ringbackActive = false;
  if (ringbackTimer !== null) {
    window.clearInterval(ringbackTimer);
    ringbackTimer = null;
  }
  const master = ringbackMasterGain;
  ringbackMasterGain = null;
  try {
    if (master && sharedAudioCtx) {
      const now = sharedAudioCtx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(0.0001, now, 0.015);
      window.setTimeout(() => {
        try { master.disconnect(); } catch {}
      }, 80);
    }
  } catch {
    // ignore cleanup error
  }
}
