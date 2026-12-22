import { FriendMessage, ReceivedGift, ReeIdProfile } from '../types/launcher';
import { getBadgeDisplayMeta } from './achievements';
import { isOwnerBadgeId } from './admin';
import { sortGiftsForDisplay } from './reeCoins';
import { callReitWorker } from './workerConfig';

export type E2eeKeyBundle = NonNullable<ReeIdProfile['e2eeKeys']>;

export interface E2eePairContext {
  aesKey: CryptoKey;
  privateTopic: string;
  safetyNumber: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getInboxTopic(username: string): Promise<string> {
  const hex = await sha256Hex(`reit-inbox-v3:${username.trim().toLowerCase()}`);
  return `reit_in3_${hex.slice(0, 24)}`;
}

export async function ensureMyE2eeIdentity(existing?: ReeIdProfile['e2eeKeys']): Promise<E2eeKeyBundle> {
  if (
    existing &&
    existing.ecdhPubJwk &&
    typeof existing.ecdhPrivJwk === 'string' &&
    existing.ecdhPrivJwk.startsWith('{') &&
    existing.ecdsaPubJwk &&
    typeof existing.ecdsaPrivJwk === 'string' &&
    existing.ecdsaPrivJwk.startsWith('{')
  ) {
    return existing;
  }

  const ecdhPair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ecdsaPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);

  const [ecdhPubJwk, ecdhPrivObj, ecdsaPubJwk, ecdsaPrivObj] = await Promise.all([
    crypto.subtle.exportKey('jwk', ecdhPair.publicKey),
    crypto.subtle.exportKey('jwk', ecdhPair.privateKey),
    crypto.subtle.exportKey('jwk', ecdsaPair.publicKey),
    crypto.subtle.exportKey('jwk', ecdsaPair.privateKey)
  ]);

  return {
    ecdhPubJwk: ecdhPubJwk as Record<string, unknown>,
    ecdhPrivJwk: JSON.stringify(ecdhPrivObj),
    ecdsaPubJwk: ecdsaPubJwk as Record<string, unknown>,
    ecdsaPrivJwk: JSON.stringify(ecdsaPrivObj)
  };
}

export async function computeSafetyNumber(
  pubA: Record<string, unknown>,
  pubB: Record<string, unknown>
): Promise<string> {
  const pair = [`${pubA.x || ''}:${pubA.y || ''}`, `${pubB.x || ''}:${pubB.y || ''}`].sort().join('|');
  const hex = await sha256Hex(`reit-safety-v2:${pair}`);
  return `${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8, 12)}`.toUpperCase();
}

export async function buildSignedKeyHello(username: string, keys: E2eeKeyBundle): Promise<{
  packet: Record<string, unknown>;
  inviteToken: string;
}> {
  const ts = new Date().toISOString();
  const nonce = bytesToB64(crypto.getRandomValues(new Uint8Array(12)));
  const cleanUser = username.trim().toLowerCase();
  const canonical = JSON.stringify({
    v: 2,
    from: cleanUser,
    ecdhPubJwk: keys.ecdhPubJwk,
    ecdsaPubJwk: keys.ecdsaPubJwk,
    ts,
    nonce
  });
  const privSignKey = await crypto.subtle.importKey(
    'jwk',
    JSON.parse(keys.ecdsaPrivJwk) as JsonWebKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privSignKey, enc.encode(canonical));
  const sig = bytesToB64(new Uint8Array(sigBuf));

  const packet = {
    type: 'reit_key_hello',
    v: 2,
    from: cleanUser,
    ecdhPubJwk: keys.ecdhPubJwk,
    ecdsaPubJwk: keys.ecdsaPubJwk,
    ts,
    nonce,
    sig
  };
  const inviteToken = `REITKEY1.${bytesToB64(enc.encode(JSON.stringify(packet)))}`;
  return { packet, inviteToken };
}

async function readResponseTextLimited(resp: Response, maxBytes = 650_000): Promise<string | null> {
  const cl = Number(resp.headers.get('content-length') || 0);
  if (cl > maxBytes) return null;
  if (!resp.body) {
    const txt = await resp.text();
    return txt.length <= maxBytes ? txt : null;
  }
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return dec.decode(merged);
}

const lastKeyHelloTsByUser = new Map<string, number>();

export async function verifySignedKeyHello(
  pkt: Record<string, unknown>,
  myEcdhPubJwk?: Record<string, unknown>
): Promise<{
  ok: boolean;
  from: string;
  ecdhPubJwk: Record<string, unknown>;
  ecdsaPubJwk: Record<string, unknown>;
  safetyNumber: string;
} | null> {
  try {
    if (pkt.type !== 'reit_key_hello' || pkt.v !== 2) return null;
    const from = typeof pkt.from === 'string' ? pkt.from.trim().toLowerCase() : '';
    const ecdhPubJwk = pkt.ecdhPubJwk as Record<string, unknown> | undefined;
    const ecdsaPubJwk = pkt.ecdsaPubJwk as Record<string, unknown> | undefined;
    const ts = typeof pkt.ts === 'string' ? pkt.ts : '';
    const nonce = typeof pkt.nonce === 'string' ? pkt.nonce.trim() : '';
    const sig = typeof pkt.sig === 'string' ? pkt.sig : '';
    if (!from || !nonce || nonce.length < 8 || !ecdhPubJwk?.x || !ecdhPubJwk?.y || !ecdsaPubJwk?.x || !ecdsaPubJwk?.y || !sig) return null;
    if (ecdhPubJwk.kty !== 'EC' || ecdhPubJwk.crv !== 'P-256' || ecdsaPubJwk.kty !== 'EC' || ecdsaPubJwk.crv !== 'P-256') return null;
    const tsMs = Date.parse(ts);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 7 * 24 * 60 * 60 * 1000) return null;
    const prevTs = lastKeyHelloTsByUser.get(from) || 0;
    if (tsMs < prevTs) return null;

    const canonical = JSON.stringify({ v: 2, from, ecdhPubJwk, ecdsaPubJwk, ts, nonce });
    const pubVerifyKey = await importEcdsaVerifyKey(ecdsaPubJwk);
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubVerifyKey,
      b64ToBytes(sig),
      enc.encode(canonical)
    );
    if (!ok) return null;
    if (lastKeyHelloTsByUser.size > 400) lastKeyHelloTsByUser.clear();
    lastKeyHelloTsByUser.set(from, tsMs);

    const safetyNumber = myEcdhPubJwk ? await computeSafetyNumber(myEcdhPubJwk, ecdhPubJwk) : 'VERIFIED';
    return { ok: true, from, ecdhPubJwk, ecdsaPubJwk, safetyNumber };
  } catch {
    return null;
  }
}

export function parseInviteKeyToken(token: string): Record<string, unknown> | null {
  try {
    const clean = token.trim();
    if (!clean.startsWith('REITKEY1.')) return null;
    const json = dec.decode(b64ToBytes(clean.slice('REITKEY1.'.length)));
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const pairContextCache = new Map<string, Promise<E2eePairContext>>();
const ecdsaSignKeyCache = new Map<string, Promise<CryptoKey>>();
const ecdsaVerifyKeyCache = new Map<string, Promise<CryptoKey>>();
const parsedAttachmentCache = new Map<string, Record<string, unknown> | null>();

function importEcdsaVerifyKey(jwk: Record<string, unknown>): Promise<CryptoKey> {
  if (jwk?.kty !== 'EC' || jwk?.crv !== 'P-256' || typeof jwk?.x !== 'string' || typeof jwk?.y !== 'string') {
    return Promise.reject(new Error('Invalid ECDSA JWK'));
  }
  const safeJwk: JsonWebKey = { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y, ext: true };
  const key = `${safeJwk.x}|${safeJwk.y}`;
  const existing = ecdsaVerifyKeyCache.get(key);
  if (existing) return existing;
  const task = crypto.subtle
    .importKey('jwk', safeJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    .catch((err) => {
      ecdsaVerifyKeyCache.delete(key);
      throw err;
    });
  if (ecdsaVerifyKeyCache.size > 160) ecdsaVerifyKeyCache.clear();
  ecdsaVerifyKeyCache.set(key, task);
  return task;
}

export async function derivePrivatePairContext(args: {
  myKeys: E2eeKeyBundle;
  peerEcdhPubJwk: Record<string, unknown>;
  myUsername: string;
  peerUsername: string;
}): Promise<E2eePairContext> {
  const { myKeys, peerEcdhPubJwk, myUsername, peerUsername } = args;
  const cacheKey = `${String(myKeys.ecdhPubJwk?.x || '')}:${String(myKeys.ecdhPubJwk?.y || '')}|${String(peerEcdhPubJwk?.x || '')}:${String(peerEcdhPubJwk?.y || '')}|${myUsername.trim().toLowerCase()}|${peerUsername.trim().toLowerCase()}`;
  const cached = pairContextCache.get(cacheKey);
  if (cached) return cached;

  const task = (async (): Promise<E2eePairContext> => {
    const myPrivEcdh = await crypto.subtle.importKey(
      'jwk',
      JSON.parse(myKeys.ecdhPrivJwk) as JsonWebKey,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveBits']
    );
    if (
      peerEcdhPubJwk?.kty !== 'EC' ||
      peerEcdhPubJwk?.crv !== 'P-256' ||
      typeof peerEcdhPubJwk?.x !== 'string' ||
      typeof peerEcdhPubJwk?.y !== 'string'
    ) {
      throw new Error('Invalid peer ECDH JWK');
    }
    const safePeerEcdhJwk: JsonWebKey = {
      kty: 'EC',
      crv: 'P-256',
      x: peerEcdhPubJwk.x,
      y: peerEcdhPubJwk.y,
      ext: true
    };
    const peerPubEcdh = await crypto.subtle.importKey(
      'jwk',
      safePeerEcdhJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );

    const sharedBits = await crypto.subtle.deriveBits({ name: 'ECDH', public: peerPubEcdh }, myPrivEcdh, 256);
    const hkdfBase = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveKey', 'deriveBits']);
    const sortedPair = [myUsername.trim().toLowerCase(), peerUsername.trim().toLowerCase()].sort().join('::');
    const salt = await crypto.subtle.digest('SHA-256', enc.encode(`reit-salt-v2|${sortedPair}`));

    const aesKey = await crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('reit-aes-gcm-v2') },
      hkdfBase,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    const topicBits = await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('reit-opaque-topic-v3') },
      hkdfBase,
      256
    );
    const topicHex = Array.from(new Uint8Array(topicBits))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');

    const safetyNumber = await computeSafetyNumber(myKeys.ecdhPubJwk, peerEcdhPubJwk);
    return {
      aesKey,
      privateTopic: `reit_e2ee3_${topicHex.slice(0, 28)}`,
      safetyNumber
    };
  })().catch((err) => {
    pairContextCache.delete(cacheKey);
    throw err;
  });

  if (pairContextCache.size > 120) pairContextCache.clear();
  pairContextCache.set(cacheKey, task);
  return task;
}

export async function encryptSignedDmPacket(args: {
  pairCtx: E2eePairContext;
  myUsername: string;
  myKeys: E2eeKeyBundle;
  payload: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const { pairCtx, myUsername, myKeys, payload } = args;
  const from = myUsername.trim().toLowerCase();
  const ts = new Date().toISOString();
  const ivBytes = crypto.getRandomValues(new Uint8Array(12));
  const aad = enc.encode(`reit-dm-v2|${from}|${pairCtx.privateTopic}`);
  const plainBytes = enc.encode(JSON.stringify(payload));
  const cipherBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes, additionalData: aad },
    pairCtx.aesKey,
    plainBytes
  );
  const iv = bytesToB64(ivBytes);
  const ct = bytesToB64(new Uint8Array(cipherBuf));

  const signCacheKey = String(myKeys.ecdsaPubJwk?.x || '') + '|' + String(myKeys.ecdsaPubJwk?.y || '');
  let privSignTask = ecdsaSignKeyCache.get(signCacheKey);
  if (!privSignTask) {
    privSignTask = crypto.subtle.importKey(
      'jwk',
      JSON.parse(myKeys.ecdsaPrivJwk) as JsonWebKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    ).catch((err) => {
      ecdsaSignKeyCache.delete(signCacheKey);
      throw err;
    });
    if (ecdsaSignKeyCache.size > 32) ecdsaSignKeyCache.clear();
    ecdsaSignKeyCache.set(signCacheKey, privSignTask);
  }
  const privSignKey = await privSignTask;
  const sigInput = enc.encode(`v2|${from}|${ts}|${iv}|${ct}`);
  const sigBuf = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privSignKey, sigInput);
  return {
    type: 'reit_e2ee_v2',
    v: 2,
    from,
    ts,
    iv,
    ct,
    sig: bytesToB64(new Uint8Array(sigBuf))
  };
}

export async function decryptAndVerifyDmPacket(args: {
  pkt: Record<string, unknown>;
  pairCtx: E2eePairContext;
  myUsername: string;
  peerUsername: string;
  peerEcdsaPubJwk?: Record<string, unknown>;
  myEcdsaPubJwk?: Record<string, unknown>;
}): Promise<{ sender: string; payload: Record<string, unknown> } | null> {
  try {
    const { pkt, pairCtx, myUsername, peerUsername, peerEcdsaPubJwk, myEcdsaPubJwk } = args;
    if (pkt.type !== 'reit_e2ee_v2' || pkt.v !== 2) return null;
    const from = typeof pkt.from === 'string' ? pkt.from.trim().toLowerCase() : '';
    const ts = typeof pkt.ts === 'string' ? pkt.ts : '';
    const iv = typeof pkt.iv === 'string' ? pkt.iv : '';
    const ct = typeof pkt.ct === 'string' ? pkt.ct : '';
    const sig = typeof pkt.sig === 'string' ? pkt.sig : '';
    if (!from || !ts || !iv || !ct || !sig) return null;
    const tsMs = Date.parse(ts);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 365 * 24 * 60 * 60 * 1000) return null;

    const myLower = myUsername.trim().toLowerCase();
    const peerLower = peerUsername.trim().toLowerCase();
    const verifyJwk = from === myLower ? myEcdsaPubJwk : from === peerLower ? peerEcdsaPubJwk : undefined;
    if (!verifyJwk) return null;

    const pubVerifyKey = await importEcdsaVerifyKey(verifyJwk);
    const sigOk = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubVerifyKey,
      b64ToBytes(sig),
      enc.encode(`v2|${from}|${ts}|${iv}|${ct}`)
    );
    if (!sigOk) return null;

    const aad = enc.encode(`reit-dm-v2|${from}|${pairCtx.privateTopic}`);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(iv), additionalData: aad },
      pairCtx.aesKey,
      b64ToBytes(ct)
    );
    const payload = JSON.parse(dec.decode(new Uint8Array(plainBuf)));
    if (!payload || typeof payload !== 'object') return null;
    return { sender: from, payload: payload as Record<string, unknown> };
  } catch {
    return null;
  }
}

export type RelayActivityMode = 'call_handshake' | 'chat_active' | 'idle';

const relayCursors = new Map<string, number>();
const relaySubscribers = new Map<string, Set<(packet: Record<string, unknown>) => void>>();
const relayInitialSince = new Map<string, number>();
let relayPollTimer: number | null = null;
let relayPollScheduledAt = 0;
let relayPollInFlight = false;
let relayMode: RelayActivityMode = 'idle';
let relayLastActivityAt = Date.now();
let relayFocusListenersBound = false;
let workerRelayUnavailable: boolean | null = null;

function computeNextPollDelayMs(): number {
  if (relayMode === 'call_handshake') return 1800;
  if (typeof document !== 'undefined' && document.hidden) return 25_000;
  if (relayMode === 'chat_active' || Date.now() - relayLastActivityAt < 60_000) return 3500;
  return 12_000;
}

function scheduleNextWorkerPoll(overrideDelayMs?: number): void {
  if (relaySubscribers.size === 0 || workerRelayUnavailable === true) return;
  const delay = overrideDelayMs !== undefined ? Math.max(0, overrideDelayMs) : computeNextPollDelayMs();
  const targetAt = Date.now() + delay;
  if (relayPollTimer !== null && relayPollScheduledAt <= targetAt + 50) return;
  if (relayPollTimer !== null) {
    window.clearTimeout(relayPollTimer);
    relayPollTimer = null;
  }
  relayPollScheduledAt = targetAt;
  relayPollTimer = window.setTimeout(() => {
    relayPollTimer = null;
    relayPollScheduledAt = 0;
    void flushWorkerRelayPoll();
  }, delay);
}

function bindRelayFocusListeners(): void {
  if (relayFocusListenersBound || typeof window === 'undefined' || typeof document === 'undefined') return;
  relayFocusListenersBound = true;
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && relaySubscribers.size > 0) {
      bumpRelayActivity(true);
    }
  });
  window.addEventListener('focus', () => {
    if (relaySubscribers.size > 0) {
      bumpRelayActivity(true);
    }
  });
}

export function setRelayActivityMode(mode: RelayActivityMode): void {
  if (relayMode === mode) return;
  const prevDelay = computeNextPollDelayMs();
  relayMode = mode;
  const nextDelay = computeNextPollDelayMs();
  if (nextDelay < prevDelay && relaySubscribers.size > 0) {
    scheduleNextWorkerPoll(mode === 'call_handshake' ? 150 : Math.min(nextDelay, 800));
  }
}

export function bumpRelayActivity(immediatePoll = false): void {
  relayLastActivityAt = Date.now();
  if (relaySubscribers.size === 0) return;
  if (immediatePoll && !relayPollInFlight) {
    scheduleNextWorkerPoll(80);
  } else {
    scheduleNextWorkerPoll();
  }
}

function parseSinceToMs(since = '12h'): number {
  const s = String(since || '12h').trim().toLowerCase();
  const m = s.match(/^(\d+)\s*([smhd])$/);
  if (m) {
    const val = Number(m[1]);
    const mult = m[2] === 's' ? 1000 : m[2] === 'm' ? 60_000 : m[2] === 'h' ? 3_600_000 : 86_400_000;
    return Date.now() - Math.min(86_400_000, Math.max(5_000, val * mult));
  }
  const asNum = Number(s);
  if (Number.isFinite(asNum) && asNum > 1_600_000_000) {
    return asNum < 10_000_000_000 ? asNum * 1000 : asNum;
  }
  return Date.now() - 12 * 3_600_000;
}

async function flushWorkerRelayPoll(): Promise<void> {
  if (relayPollInFlight || relaySubscribers.size === 0) return;
  if (workerRelayUnavailable === true) return;
  relayPollInFlight = true;
  try {
    const cursors: Record<string, number> = {};
    let earliestSince = Date.now() - 10_000;
    for (const topic of relaySubscribers.keys()) {
      const cur = relayCursors.get(topic) || 0;
      cursors[topic] = cur;
      if (cur === 0) {
        const initMs = relayInitialSince.get(topic) ?? (Date.now() - 10_000);
        if (initMs < earliestSince) earliestSince = initMs;
      }
    }
    const res = await callReitWorker<{
      ok?: boolean;
      packets?: Array<{ id: number; topic: string; payload: Record<string, unknown>; createdAtMs: number }>;
    }>({
      endpoint: '/relay/poll',
      method: 'POST',
      body: { cursors, sinceMs: earliestSince }
    });
    if (res.status === 0 || res.status === 503) {
      workerRelayUnavailable = true;
      return;
    }
    if (!res.ok || !Array.isArray(res.data?.packets)) return;
    workerRelayUnavailable = false;
    if (res.data.packets.length > 0) {
      relayLastActivityAt = Date.now();
    }
    for (const pkt of res.data.packets) {
      if (!pkt || typeof pkt.topic !== 'string' || !pkt.payload || typeof pkt.payload !== 'object') continue;
      const prevCur = relayCursors.get(pkt.topic) || 0;
      const pktId = Number(pkt.id || 0);
      if (pktId > prevCur) relayCursors.set(pkt.topic, pktId);
      const wrapped: Record<string, unknown> = {
        ...pkt.payload,
        _ntfyTimeSec: Math.floor((Number(pkt.createdAtMs) || Date.now()) / 1000)
      };
      const listeners = relaySubscribers.get(pkt.topic);
      if (listeners) {
        for (const cb of Array.from(listeners)) {
          try { cb(wrapped); } catch {}
        }
      }
    }
  } finally {
    relayPollInFlight = false;
    if (relaySubscribers.size > 0 && workerRelayUnavailable !== true) {
      scheduleNextWorkerPoll();
    }
  }
}

function ensureWorkerPollLoop(): void {
  bindRelayFocusListeners();
  if (relaySubscribers.size === 0) return;
  if (!relayPollInFlight && relayPollTimer === null) {
    scheduleNextWorkerPoll(120);
  }
}

function stopWorkerPollLoopIfIdle(): void {
  if (relaySubscribers.size === 0 && relayPollTimer !== null) {
    window.clearTimeout(relayPollTimer);
    relayPollTimer = null;
    relayPollScheduledAt = 0;
  }
}

export async function sendRelayPacket(topic: string, payload: Record<string, unknown>): Promise<boolean> {
  // Primary: Reit Cloudflare Worker + D1 E2EE relay (no ntfy.sh daily quota)
  if (workerRelayUnavailable !== true) {
    const retryWaits = [500, 1200];
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await callReitWorker<{ ok?: boolean; id?: number }>({
        endpoint: '/relay/publish',
        method: 'POST',
        body: { topic, payload }
      });
      if (res.ok && res.data?.ok) {
        workerRelayUnavailable = false;
        relayLastActivityAt = Date.now();
        return true;
      }
      if (res.status === 0 || res.status === 503) {
        workerRelayUnavailable = true;
        break;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 429) {
        return false;
      }
      if (attempt < retryWaits.length) {
        await new Promise((r) => setTimeout(r, retryWaits[attempt]));
      }
    }
    if (workerRelayUnavailable !== true) return false;
  }

  // Fallback for open-source builds without a configured Worker backend
  const body = JSON.stringify(payload);
  const url = `https://ntfy.sh/${encodeURIComponent(topic)}`;
  const backoffs = [700, 1600, 3000];
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body
      });
      if (resp.ok) return true;
      if (resp.status >= 400 && resp.status < 500 && resp.status !== 429) return false;
      if (resp.status === 429 && attempt < backoffs.length) {
        const retryAfter = Number(resp.headers.get('Retry-After') || '0');
        const waitMs = retryAfter > 0 ? Math.min(8000, retryAfter * 1000) : backoffs[attempt];
        await new Promise((r) => setTimeout(r, waitMs));
        continue;
      }
    } catch {
      // retry on transient network error
    }
    if (attempt < backoffs.length) {
      await new Promise((r) => setTimeout(r, backoffs[attempt]));
    }
  }
  return false;
}

const sentKeyHelloAt = new Map<string, number>();

export async function sendEncryptedChatMessage(args: {
  msg: FriendMessage;
  pairCtx: E2eePairContext;
  myKeys: E2eeKeyBundle;
}): Promise<boolean> {
  const { msg, pairCtx, myKeys } = args;
  const encryptedPacket = await encryptSignedDmPacket({
    pairCtx,
    myUsername: msg.from,
    myKeys,
    payload: { kind: 'reit_chat_msg', message: msg }
  });
  const ok = await sendRelayPacket(pairCtx.privateTopic, encryptedPacket);

  // Throttle signed public key hello to once per 5 min per pair (avoids extra sign+POST per message)
  const helloKey = `${msg.from.trim().toLowerCase()}->${msg.to.trim().toLowerCase()}`;
  const lastHelloAt = sentKeyHelloAt.get(helloKey) || 0;
  if (Date.now() - lastHelloAt > 300_000) {
    sentKeyHelloAt.set(helloKey, Date.now());
    const { packet: helloPkt } = await buildSignedKeyHello(msg.from, myKeys);
    const inboxTopic = await getInboxTopic(msg.to);
    void sendRelayPacket(inboxTopic, helloPkt).catch(() => false);
  }
  return ok;
}

async function extractNtfyWrapperPayload(
  wrapper: {
    event?: unknown;
    message?: unknown;
    attachment?: { url?: unknown };
    time?: unknown;
  },
  attachTime = false
): Promise<Record<string, unknown> | null> {
  if (!wrapper || wrapper.event !== 'message') return null;
  let inner: Record<string, unknown> | null = null;
  if (typeof wrapper.message === 'string' && wrapper.message.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(wrapper.message);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        inner = parsed as Record<string, unknown>;
      }
    } catch {
      inner = null;
    }
  }
  const attUrl = typeof wrapper.attachment?.url === 'string' ? wrapper.attachment.url : '';
  if (!inner && attUrl.startsWith('https://ntfy.sh/file/')) {
    if (parsedAttachmentCache.has(attUrl)) {
      const cachedInner = parsedAttachmentCache.get(attUrl);
      inner = cachedInner ? { ...cachedInner } : null;
    } else {
      try {
        const attResp = await fetch(attUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        if (attResp.ok) {
          const txt = await readResponseTextLimited(attResp, 650_000);
          if (txt && txt.trim().startsWith('{')) {
            const parsed = JSON.parse(txt);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              inner = parsed as Record<string, unknown>;
              if (parsedAttachmentCache.size > 400) parsedAttachmentCache.clear();
              parsedAttachmentCache.set(attUrl, { ...inner });
            }
          }
        }
      } catch {
        return null;
      }
    }
  }
  if (!inner) return null;
  if (attachTime && typeof wrapper.time === 'number' && typeof inner._ntfyTimeSec !== 'number') {
    inner._ntfyTimeSec = wrapper.time;
  }
  return inner;
}

export async function fetchTopicHistory(topic: string, since = '12h'): Promise<Record<string, unknown>[]> {
  if (workerRelayUnavailable !== true) {
    const sinceMs = parseSinceToMs(since);
    const res = await callReitWorker<{
      ok?: boolean;
      packets?: Array<{ id: number; topic: string; payload: Record<string, unknown>; createdAtMs: number }>;
    }>({
      endpoint: '/relay/poll',
      method: 'POST',
      body: { cursors: { [topic]: 0 }, sinceMs }
    });
    if (res.status === 0 || res.status === 503) {
      workerRelayUnavailable = true;
    } else if (res.ok && Array.isArray(res.data?.packets)) {
      workerRelayUnavailable = false;
      let maxId = relayCursors.get(topic) || 0;
      const out: Record<string, unknown>[] = [];
      for (const pkt of res.data.packets) {
        if (!pkt || !pkt.payload || typeof pkt.payload !== 'object') continue;
        const pid = Number(pkt.id || 0);
        if (pid > maxId) maxId = pid;
        out.push({
          ...pkt.payload,
          _ntfyTimeSec: Math.floor((Number(pkt.createdAtMs) || Date.now()) / 1000)
        });
      }
      if (maxId > 0) relayCursors.set(topic, maxId);
      return out;
    } else {
      return [];
    }
  }

  try {
    const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}/json?poll=1&since=${encodeURIComponent(since)}`, {
      cache: 'no-store'
    });
    if (!resp.ok) return [];
    const text = await resp.text();
    const wrappers: Record<string, unknown>[] = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const wrapper = JSON.parse(line);
        if (wrapper && typeof wrapper === 'object') wrappers.push(wrapper as Record<string, unknown>);
      } catch {
        // ignore non-json notices
      }
    }
    const parsedList: Array<Record<string, unknown> | null> = [];
    const CONCURRENCY = 6;
    for (let i = 0; i < wrappers.length; i += CONCURRENCY) {
      const batch = wrappers.slice(i, i + CONCURRENCY);
      const batchRes = await Promise.all(
        batch.map((w) =>
          extractNtfyWrapperPayload(w as { event?: unknown; message?: unknown; attachment?: { url?: unknown }; time?: unknown }, true)
        )
      );
      parsedList.push(...batchRes);
    }
    return parsedList.filter((x): x is Record<string, unknown> => Boolean(x));
  } catch {
    return [];
  }
}

export function subscribeTopicSse(
  topic: string,
  onPacket: (packet: Record<string, unknown>) => void,
  since?: string
): () => void {
  // Primary: shared batched Cloudflare Worker + D1 poller
  if (workerRelayUnavailable !== true) {
    let set = relaySubscribers.get(topic);
    if (!set) {
      set = new Set();
      relaySubscribers.set(topic, set);
    }
    set.add(onPacket);
    if (!relayCursors.has(topic) && !relayInitialSince.has(topic)) {
      relayInitialSince.set(topic, since ? parseSinceToMs(since) : Date.now() - 10_000);
    }
    ensureWorkerPollLoop();

    let unsubscribed = false;
    return () => {
      if (unsubscribed) return;
      unsubscribed = true;
      const curSet = relaySubscribers.get(topic);
      if (curSet) {
        curSet.delete(onPacket);
        if (curSet.size === 0) {
          relaySubscribers.delete(topic);
          relayInitialSince.delete(topic);
        }
      }
      stopWorkerPollLoopIfIdle();
    };
  }

  // Fallback SSE for open-source forks without Worker backend
  const qs = since ? `?since=${encodeURIComponent(since)}` : '';
  const url = `https://ntfy.sh/${encodeURIComponent(topic)}/sse${qs}`;
  let active = true;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;

  const connect = () => {
    if (!active) return;
    try {
      es = new EventSource(url);
      es.onmessage = (ev) => {
        try {
          const wrapper = JSON.parse(ev.data);
          void extractNtfyWrapperPayload(wrapper, true).then((inner) => {
            if (inner && active) onPacket(inner);
          });
        } catch {
          // ignore
        }
      };
      es.onerror = () => {
        if (!active) return;
        if (es && es.readyState === EventSource.CLOSED) {
          try { es.close(); } catch {}
          es = null;
          if (reconnectTimer === null) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              connect();
            }, 4000);
          }
        }
      };
    } catch {
      // ignore
    }
  };
  connect();

  return () => {
    active = false;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    try {
      es?.close();
    } catch {
      // ignore
    }
    es = null;
  };
}

export async function downscaleImageDataUrl(rawUrl: string, maxDim = 640, maxChars = 0, preserveAlpha = false): Promise<string> {
  let loadSrc = rawUrl;
  let objectUrlToRevoke = '';
  try {
    if (
      typeof window !== 'undefined' &&
      (rawUrl.startsWith('reit-media://') || rawUrl.startsWith('./') || isAllowedModAssetUrl(rawUrl))
    ) {
      const resp = await fetch(rawUrl);
      if (resp.ok) {
        const blob = await resp.blob();
        objectUrlToRevoke = URL.createObjectURL(blob);
        loadSrc = objectUrlToRevoke;
      }
    }
  } catch {
    // fallback to loading rawUrl directly
  }

  return await new Promise((resolve) => {
    const cleanup = () => {
      if (objectUrlToRevoke) {
        try {
          URL.revokeObjectURL(objectUrlToRevoke);
        } catch {
          // ignore
        }
      }
    };
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        let dim = maxDim;
        let smallestDataUrl = '';
        for (let pass = 0; pass < 4; pass++) {
          const scale = Math.min(1, dim / Math.max(img.width || 1, img.height || 1));
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const cv = document.createElement('canvas');
          cv.width = w;
          cv.height = h;
          const ctx = cv.getContext('2d');
          if (!ctx) {
            cleanup();
            resolve(smallestDataUrl || rawUrl);
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const qualities = preserveAlpha ? [1] : maxChars > 0 ? [0.92, 0.82, 0.68] : [0.88];
          for (const q of qualities) {
            const data = preserveAlpha
              ? cv.toDataURL('image/png')
              : cv.toDataURL('image/jpeg', q);
            if (!smallestDataUrl || data.length < smallestDataUrl.length) {
              smallestDataUrl = data;
            }
            if (!maxChars || data.length <= maxChars) {
              cleanup();
              resolve(data);
              return;
            }
          }
          dim = Math.max(64, Math.round(dim * 0.75));
        }
        cleanup();
        resolve(smallestDataUrl || rawUrl);
      } catch {
        cleanup();
        resolve(rawUrl);
      }
    };
    img.onerror = () => {
      cleanup();
      resolve(rawUrl);
    };
    img.src = loadSrc;
  });
}

async function readLocalMediaAsDataUrl(rawUrl: string): Promise<string | null> {
  if (typeof window === 'undefined' || !rawUrl.startsWith('reit-media://')) return null;
  try {
    const resp = await fetch(rawUrl);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function compactImageForRelay(
  rawUrl: string | undefined,
  maxDim: number,
  maxChars: number
): Promise<string | undefined> {
  if (!rawUrl || typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  if ((trimmed.startsWith('https://') || trimmed.startsWith('./')) && trimmed.length <= 2048) {
    return trimmed;
  }
  if (trimmed.length <= maxChars && isSafeRasterDataUrl(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith('reit-media://')) {
    const originalData = await readLocalMediaAsDataUrl(trimmed);
    if (originalData && originalData.length <= maxChars && isSafeRasterDataUrl(originalData)) {
      return originalData;
    }
  }
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('reit-media://') ||
    trimmed.startsWith('blob:')
  ) {
    const compacted = await downscaleImageDataUrl(trimmed, maxDim, maxChars);
    if (compacted.length <= maxChars && isSafeRasterDataUrl(compacted)) {
      return compacted;
    }
  }
  return undefined;
}

export function isAllowedModAssetUrl(rawUrl?: string): boolean {
  if (!rawUrl) return false;
  try {
    const u = new URL(rawUrl);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'cdn.modrinth.com' ||
        u.hostname === 'mediafilez.forgecdn.net' ||
        u.hostname === 'edge.forgecdn.net' ||
        u.hostname === 'raw.githubusercontent.com' ||
        u.hostname === 'github.com' ||
        u.hostname === 'release-assets.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export function isSafeRasterDataUrl(rawUrl?: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  return /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(rawUrl);
}

export function sanitizePublicBadges(raw?: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item || isOwnerBadgeId(item)) continue;
    if (seen.has(item)) continue;
    if (!getBadgeDisplayMeta(item, 'en')) continue;
    seen.add(item);
    out.push(item);
    if (out.length >= 24) break;
  }
  return out;
}

export interface PublicReeProfileSnapshot {
  type: 'reit_public_profile_v1';
  username: string;
  displayName: string;
  bio: string;
  statusText: string;
  statusEmoji: string;
  pronouns?: string;
  accentColor: string;
  bannerColor: string;
  avatarUrl?: string;
  cardEffect?: string;
  grantedTag?: string;
  badges?: string[];
  badgeOrder?: string[];
  pinnedBadges?: string[];
  gifts: ReceivedGift[];
  memberSince?: string;
  updatedAt: string;
  ecdhPubJwk?: Record<string, unknown>;
  ownerPubJwk?: Record<string, unknown>;
  sig?: string;
}

export async function getPublicProfileTopic(username: string): Promise<string> {
  const clean = username.trim().replace(/^@/, '').toLowerCase();
  const hex = await sha256Hex(`reit-public-profile-v2:${clean}`);
  return `reit_profile_v2_${hex.slice(0, 24)}`;
}

async function signPublicProfilePayload(
  payloadCore: Record<string, unknown>,
  ecdsaPrivJwk: string
): Promise<string | undefined> {
  try {
    const priv = await crypto.subtle.importKey(
      'jwk',
      JSON.parse(ecdsaPrivJwk) as JsonWebKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );
    const sigBuf = await crypto.subtle.sign(
      { name: 'ECDSA', hash: 'SHA-256' },
      priv,
      enc.encode(JSON.stringify(payloadCore))
    );
    return bytesToB64(new Uint8Array(sigBuf));
  } catch {
    return undefined;
  }
}

async function verifyPublicProfileSignature(
  snap: Partial<PublicReeProfileSnapshot>
): Promise<boolean> {
  try {
    if (!snap.ownerPubJwk || typeof snap.sig !== 'string' || !snap.sig) return false;
    const { sig: _s, ownerPubJwk: _k, _ntfyTimeSec: _t, ...core } = snap as Record<string, unknown>;
    const pub = await importEcdsaVerifyKey(snap.ownerPubJwk);
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pub,
      b64ToBytes(snap.sig),
      enc.encode(JSON.stringify(core))
    );
  } catch {
    return false;
  }
}

export async function publishPublicReeProfile(
  reeId: ReeIdProfile,
  fallbackGifts?: ReceivedGift[],
  explicitKeys?: E2eeKeyBundle
): Promise<boolean> {
  try {
    const cleanUsername = (reeId.username || '').trim().replace(/^@/, '');
    if (!cleanUsername) return false;
    const topic = await getPublicProfileTopic(cleanUsername);
    const activeKeys = explicitKeys || reeId.e2eeKeys;
    const allGifts = sortGiftsForDisplay(
      (reeId.gifts && reeId.gifts.length > 0 ? reeId.gifts : fallbackGifts || []).filter((g) => g && !g.hidden)
    ).slice(0, 120);
    const [rawAvatar, rawBanner] = await Promise.all([
      compactImageForRelay(reeId.avatarUrl, 384, 140000),
      compactImageForRelay(reeId.bannerImage, 960, 220000)
    ]);
    const maxStatus = reeId.statusLimit === 0 ? 10000 : (typeof reeId.statusLimit === 'number' && reeId.statusLimit > 0 ? reeId.statusLimit : 30);
    const maxBio = reeId.bioLimit === 0 ? 10000 : (typeof reeId.bioLimit === 'number' && reeId.bioLimit > 0 ? reeId.bioLimit : 300);
    const corePayload: Omit<PublicReeProfileSnapshot, 'ownerPubJwk' | 'sig'> = {
      type: 'reit_public_profile_v1',
      username: cleanUsername,
      displayName: (reeId.displayName || cleanUsername).slice(0, 48),
      bio: (reeId.bio || '').slice(0, maxBio),
      statusText: (reeId.statusText || '').slice(0, maxStatus),
      statusEmoji: (reeId.statusEmoji || '').slice(0, 12),
      pronouns: reeId.pronouns ? String(reeId.pronouns).slice(0, 24) : undefined,
      accentColor: reeId.themeAccent || '#8ACE00',
      bannerColor:
        rawBanner ||
        (typeof reeId.bannerColor === 'string' && reeId.bannerColor.length <= 240000
          ? reeId.bannerColor
          : '#161b26'),
      avatarUrl: rawAvatar,
      cardEffect: reeId.profileEffect || 'none',
      grantedTag: reeId.grantedTag ? String(reeId.grantedTag).slice(0, 40) : undefined,
      badges: sanitizePublicBadges(reeId.badges),
      ...(Array.isArray(reeId.badgeOrder) && reeId.badgeOrder.length > 0 ? { badgeOrder: sanitizePublicBadges(reeId.badgeOrder) } : {}),
      ...(Array.isArray(reeId.pinnedBadges) && reeId.pinnedBadges.length > 0 ? { pinnedBadges: sanitizePublicBadges(reeId.pinnedBadges) } : {}),
      gifts: allGifts,
      memberSince: reeId.connectedAt,
      updatedAt: new Date().toISOString(),
      ...(activeKeys?.ecdhPubJwk ? { ecdhPubJwk: activeKeys.ecdhPubJwk } : {})
    };
    let sig: string | undefined;
    if (activeKeys?.ecdsaPrivJwk && activeKeys?.ecdsaPubJwk && activeKeys.ecdsaPrivJwk.startsWith('{')) {
      sig = await signPublicProfilePayload(corePayload as unknown as Record<string, unknown>, activeKeys.ecdsaPrivJwk);
    }
    const payload: PublicReeProfileSnapshot = {
      ...corePayload,
      ...(sig && activeKeys?.ecdsaPubJwk ? { ownerPubJwk: activeKeys.ecdsaPubJwk, sig } : {})
    };
    const googleAuthToken =
      reeId.cloudMirrors?.google?.accessToken ||
      (reeId.cloudSync?.provider === 'google' ? reeId.cloudSync.accessToken : '') ||
      '';
    if (googleAuthToken) {
      void callReitWorker({
        endpoint: '/profile',
        method: 'POST',
        body: payload,
        authToken: googleAuthToken
      }).catch(() => {});
    }
    return await sendRelayPacket(topic, payload as unknown as Record<string, unknown>);
  } catch {
    return false;
  }
}

function sanitizePublicAccent(raw: unknown): string {
  const s = String(raw || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : '#8ACE00';
}

function sanitizePublicBanner(raw: unknown): string {
  const s = String(raw || '').trim().slice(0, 250000);
  if (!s) return '#161b26';
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (s.length <= 256 && /^(linear|radial)-gradient\([^;{}<>]+\)$/i.test(s) && !/url\s*\(/i.test(s)) return s;
  if (isSafeRasterDataUrl(s)) return s;
  if (s.startsWith('https://') && !/[;"'\s<>()\\]/.test(s) && !/\.svg(\?|$)/i.test(s)) return s;
  if (s.startsWith('./') && !/[;"'\s<>()\\]/.test(s)) return s;
  return '#161b26';
}

function sanitizeGiftCustomImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim().slice(0, 200000);
  if (!s) return undefined;
  if (isSafeRasterDataUrl(s)) return s;
  if (s.startsWith('./') && !s.includes('..') && !/[;"'\s<>()\\]/.test(s) && !/\.svg(\?|$)/i.test(s)) return s;
  if (s.startsWith('https://') && !/[;"'\s<>()\\]/.test(s) && !/\.svg(\?|$)/i.test(s)) return s;
  return undefined;
}

function sanitizeSafeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim().slice(0, 200000);
  if (!s) return undefined;
  if (isSafeRasterDataUrl(s)) return s;
  if (s.startsWith('./') && !s.includes('..') && !/[;"'\s<>()\\]/.test(s) && !/\.svg(\?|$)/i.test(s)) return s;
  if (s.startsWith('https://') && !/[;"'\s<>()\\]/.test(s) && !/\.svg(\?|$)/i.test(s)) return s;
  return undefined;
}

const ALLOWED_CARD_EFFECTS = new Set(['none', 'glow', 'neon', 'gold', 'holo', 'sparkle', 'aurora', 'matrix', 'frost', 'fire', 'retro', 'cosmic', 'prism', 'stars', 'sakura', 'rain', 'snow', 'confetti']);

function sanitizePublicCardEffect(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim().toLowerCase() : 'none';
  return ALLOWED_CARD_EFFECTS.has(s) ? s : 'none';
}

function sanitizePublicGift(g: unknown): ReceivedGift | null {
  if (!g || typeof g !== 'object') return null;
  const raw = g as Partial<ReceivedGift>;
  if (raw.hidden || typeof raw.id !== 'string' || typeof raw.giftId !== 'string') return null;
  const safeBackdrop =
    raw.collectible && typeof raw.collectible.backdropGradient === 'string' &&
    raw.collectible.backdropGradient.length <= 256 &&
    /^(linear|radial)-gradient\([^;{}<>]+\)$/i.test(raw.collectible.backdropGradient) &&
    !/url\s*\(/i.test(raw.collectible.backdropGradient)
      ? raw.collectible.backdropGradient
      : undefined;
  const c = raw.collectible && typeof raw.collectible === 'object' ? raw.collectible : null;
  return {
    id: raw.id.slice(0, 80),
    giftId: raw.giftId.slice(0, 64),
    fromUsername: String(raw.fromUsername || '').slice(0, 36),
    toUsername: String(raw.toUsername || '').slice(0, 36),
    ...(typeof raw.note === 'string' ? { note: raw.note.slice(0, 140) } : {}),
    price: typeof raw.price === 'number' && Number.isFinite(raw.price) ? Math.max(0, Math.floor(raw.price)) : 0,
    ...(typeof raw.serial === 'number' && Number.isFinite(raw.serial) ? { serial: Math.max(1, Math.floor(raw.serial)) } : {}),
    ...(raw.upgraded ? { upgraded: true } : {}),
    ...(typeof raw.upgradeCost === 'number' && Number.isFinite(raw.upgradeCost) ? { upgradeCost: Math.max(0, Math.floor(raw.upgradeCost)) } : {}),
    ...(raw.pinned ? { pinned: true } : {}),
    ...(typeof raw.sortOrder === 'number' && Number.isFinite(raw.sortOrder) ? { sortOrder: raw.sortOrder } : {}),
    receivedAt: String(raw.receivedAt || ''),
    ...(typeof raw.customTitle === 'string' ? { customTitle: raw.customTitle.slice(0, 64) } : {}),
    ...(raw.customImageUrl ? { customImageUrl: sanitizeGiftCustomImageUrl(raw.customImageUrl) } : {}),
    ...(c
      ? {
          collectible: {
            collectibleNumber:
              typeof c.collectibleNumber === 'number' && Number.isFinite(c.collectibleNumber)
                ? Math.max(1, Math.floor(c.collectibleNumber))
                : 1,
            modelNameRu: String(c.modelNameRu || 'Классика').slice(0, 48),
            modelNameUk: String(c.modelNameUk || c.modelNameRu || 'Класика').slice(0, 48),
            modelNameEn: String(c.modelNameEn || c.modelNameRu || 'Classic').slice(0, 48),
            modelRarityPct:
              typeof c.modelRarityPct === 'number' && Number.isFinite(c.modelRarityPct)
                ? Math.max(0, Math.min(100, c.modelRarityPct))
                : 10,
            modelFilterCss:
              typeof c.modelFilterCss === 'string' && c.modelFilterCss.length <= 160 && !/[;{}<>]|url\s*\(/i.test(c.modelFilterCss)
                ? c.modelFilterCss
                : '',
            backdropNameRu: String(c.backdropNameRu || 'Оникс').slice(0, 48),
            backdropNameUk: String(c.backdropNameUk || c.backdropNameRu || 'Онікс').slice(0, 48),
            backdropNameEn: String(c.backdropNameEn || c.backdropNameRu || 'Onyx').slice(0, 48),
            backdropGradient: safeBackdrop || 'radial-gradient(circle at 30% 20%, #3b2667 0%, #171324 72%)',
            backdropRarityPct:
              typeof c.backdropRarityPct === 'number' && Number.isFinite(c.backdropRarityPct)
                ? Math.max(0, Math.min(100, c.backdropRarityPct))
                : 10,
            symbolGlyph: String(c.symbolGlyph || '').slice(0, 8),
            symbolNameRu: String(c.symbolNameRu || '').slice(0, 48),
            symbolNameUk: String(c.symbolNameUk || c.symbolNameRu || '').slice(0, 48),
            symbolNameEn: String(c.symbolNameEn || c.symbolNameRu || '').slice(0, 48),
            symbolRarityPct:
              typeof c.symbolRarityPct === 'number' && Number.isFinite(c.symbolRarityPct)
                ? Math.max(0, Math.min(100, c.symbolRarityPct))
                : 10
          }
        }
      : {})
  };
}

export async function fetchPublicReeProfile(username: string): Promise<PublicReeProfileSnapshot | null> {
  try {
    const clean = username.trim().replace(/^@/, '').toLowerCase();
    if (!clean) return null;
    // Query authenticated Worker D1 FIRST to prevent E2EE bootstrap MITM via public ntfy.sh
    try {
      const wResp = await callReitWorker<{ ok?: boolean; profile?: Partial<PublicReeProfileSnapshot> }>({
        endpoint: `/profile/${encodeURIComponent(clean)}`,
        method: 'GET'
      });
      const wp = wResp.ok ? wResp.data?.profile : undefined;
      if (wp && wp.type === 'reit_public_profile_v1') {
        const sigOk = wp.sig && wp.ownerPubJwk ? await verifyPublicProfileSignature(wp) : false;
        if (sigOk) {
          return {
            type: 'reit_public_profile_v1',
            username: String(wp.username || clean).slice(0, 36),
            displayName: String(wp.displayName || wp.username || clean).slice(0, 48),
            bio: String(wp.bio || '').slice(0, 10000),
            statusText: String(wp.statusText || '').slice(0, 10000),
            statusEmoji: String(wp.statusEmoji || '').slice(0, 12),
            pronouns: wp.pronouns ? String(wp.pronouns).slice(0, 24) : undefined,
            accentColor: sanitizePublicAccent(wp.accentColor),
            bannerColor: sanitizePublicBanner(wp.bannerColor),
            avatarUrl: sanitizeSafeAvatarUrl(wp.avatarUrl),
            cardEffect: sanitizePublicCardEffect(wp.cardEffect),
            grantedTag: wp.grantedTag ? String(wp.grantedTag).slice(0, 40) : undefined,
            badges: sanitizePublicBadges(wp.badges),
            ...(Array.isArray(wp.badgeOrder) && wp.badgeOrder.length > 0 ? { badgeOrder: sanitizePublicBadges(wp.badgeOrder) } : {}),
            ...(Array.isArray(wp.pinnedBadges) && wp.pinnedBadges.length > 0 ? { pinnedBadges: sanitizePublicBadges(wp.pinnedBadges) } : {}),
            gifts: Array.isArray(wp.gifts)
              ? wp.gifts.map(sanitizePublicGift).filter((x): x is ReceivedGift => Boolean(x))
              : [],
            memberSince: wp.memberSince,
            updatedAt: String(wp.updatedAt || new Date().toISOString()),
            ...(wp.ecdhPubJwk && typeof wp.ecdhPubJwk === 'object' ? { ecdhPubJwk: wp.ecdhPubJwk } : {}),
            ...(wp.ownerPubJwk && typeof wp.ownerPubJwk === 'object' ? { ownerPubJwk: wp.ownerPubJwk } : {})
          };
        }
      }
    } catch {
      // fall through to ntfy backup cleanly
    }

    const topic = await getPublicProfileTopic(clean);
    let newestSigned: PublicReeProfileSnapshot | null = null;
    const windows = ['12h', '24h'];

    for (let wIdx = 0; wIdx < windows.length; wIdx++) {
      const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}/json?poll=1&since=${windows[wIdx]}`, {
        cache: 'no-store'
      });
      if (!resp.ok) continue;
      const text = await readResponseTextLimited(resp, 1_500_000);
      if (!text || !text.trim()) {
        if (wIdx < windows.length - 1) await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      let inspectedCount = 0;

      // Iterate newest -> oldest so large (>4 KB) profiles using ntfy attachments resolve without downloading stale snapshots
      for (let i = lines.length - 1; i >= 0; i--) {
        if (newestSigned && inspectedCount >= 3) break;
        try {
          const wrapper = JSON.parse(lines[i]);
          const inner = (await extractNtfyWrapperPayload(wrapper)) as Partial<PublicReeProfileSnapshot> | null;
          if (
            inner &&
            inner.type === 'reit_public_profile_v1' &&
            inner.username &&
            String(inner.username).trim().replace(/^@/, '').toLowerCase() === clean
          ) {
            inspectedCount++;
            const candidateAvatar = sanitizeSafeAvatarUrl(inner.avatarUrl);
            const cleanGifts: ReceivedGift[] = Array.isArray(inner.gifts)
              ? inner.gifts.map(sanitizePublicGift).filter((x): x is ReceivedGift => Boolean(x))
              : [];
            const candidate: PublicReeProfileSnapshot = {
              type: 'reit_public_profile_v1',
              username: String(inner.username).slice(0, 36),
              displayName: String(inner.displayName || inner.username).slice(0, 48),
              bio: String(inner.bio || '').slice(0, 10000),
              statusText: String(inner.statusText || '').slice(0, 10000),
              statusEmoji: String(inner.statusEmoji || '').slice(0, 12),
              pronouns: inner.pronouns ? String(inner.pronouns).slice(0, 24) : undefined,
              accentColor: sanitizePublicAccent(inner.accentColor),
              bannerColor: sanitizePublicBanner(inner.bannerColor),
              avatarUrl: candidateAvatar,
              cardEffect: sanitizePublicCardEffect(inner.cardEffect),
              grantedTag: inner.grantedTag ? String(inner.grantedTag).slice(0, 40) : undefined,
              badges: sanitizePublicBadges(inner.badges),
              ...(Array.isArray(inner.badgeOrder) && inner.badgeOrder.length > 0 ? { badgeOrder: sanitizePublicBadges(inner.badgeOrder) } : {}),
              ...(Array.isArray(inner.pinnedBadges) && inner.pinnedBadges.length > 0 ? { pinnedBadges: sanitizePublicBadges(inner.pinnedBadges) } : {}),
              gifts: cleanGifts,
              memberSince: inner.memberSince,
              updatedAt: String(inner.updatedAt || new Date().toISOString()),
              ...(inner.ecdhPubJwk && typeof inner.ecdhPubJwk === 'object' ? { ecdhPubJwk: inner.ecdhPubJwk } : {}),
              ...(inner.ownerPubJwk && typeof inner.ownerPubJwk === 'object' ? { ownerPubJwk: inner.ownerPubJwk } : {})
            };
            if (inner.sig && inner.ownerPubJwk) {
              const valid = await verifyPublicProfileSignature(inner);
              if (!valid) continue;
              if (!newestSigned || candidate.updatedAt.localeCompare(newestSigned.updatedAt) >= 0) {
                newestSigned = candidate;
              }
            }
          }
        } catch {
          // ignore invalid line
        }
      }
      if (newestSigned) break;
      if (wIdx < windows.length - 1) await new Promise((r) => setTimeout(r, 250));
    }
    return newestSigned;
  } catch {
    return null;
  }
}
