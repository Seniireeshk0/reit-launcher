import { GiftCatalogItem, LimitedSupplyClaim, LiveAppUpdateConfig, LivePromoCode, LiveStoreConfig, ResolvedAppUpdate } from '../types/launcher';
import { getInboxTopic } from './friendsRelay';
import { GIFT_CATALOG, isGiftUpgradable } from './reeCoins';
import { callReitWorker } from './workerConfig';

// Public-only ECDSA P-256 verification key (verify-only; private key stays DPAPI-sealed on owner PC)
export const OWNER_LIVE_PUBLIC_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'EnPWYO--00AGy7xKQp4Hzrd3YFVNNE-acGs7o3rdhvA',
  y: 'x5El8NPDfs3H76uBUyPSO_uZPKaZKCDBA8TvcXL2dPw',
  ext: true
};

export const LIVE_STORE_TOPIC = 'reit_live_store_v2_9f4b2c7e';
export const PROMO_CLAIMS_TOPIC = 'reit_promo_claims_v2_6e1a8d3c';
const LIVE_STORE_CACHE_KEY = 'reit_live_store_cache_v1';

export const DEFAULT_LIVE_STORE_CONFIG: LiveStoreConfig = {
  v: 0,
  priceOverrides: {},
  hiddenGiftIds: [],
  customGifts: [],
  promoCodes: [],
  updatedAt: ''
};

const enc = new TextEncoder();

function b64UrlToBytes(b64u: string): Uint8Array<ArrayBuffer> {
  const padLen = (4 - (b64u.length % 4)) % 4;
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

let cachedVerifyKey: CryptoKey | null = null;
async function getVerifyCryptoKey(): Promise<CryptoKey> {
  if (cachedVerifyKey) return cachedVerifyKey;
  cachedVerifyKey = await crypto.subtle.importKey(
    'jwk',
    OWNER_LIVE_PUBLIC_JWK,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['verify']
  );
  return cachedVerifyKey;
}

export async function verifyOwnerLiveSignature(canonicalStr: string, sigB64Url: string): Promise<boolean> {
  try {
    if (!sigB64Url || typeof sigB64Url !== 'string') return false;
    const sigBytes = b64UrlToBytes(sigB64Url.trim());
    if (sigBytes.length !== 64) return false;
    const pubKey = await getVerifyCryptoKey();
    return await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      sigBytes,
      enc.encode(canonicalStr)
    );
  } catch {
    return false;
  }
}

function sanitizeCustomGift(raw: unknown): GiftCatalogItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Partial<GiftCatalogItem>;
  const id = typeof g.id === 'string' ? g.id.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) : '';
  if (!id) return null;
  const rawImg = typeof g.imageUrl === 'string' ? g.imageUrl.trim() : '';
  const safeImg =
    (rawImg.startsWith('./') && !rawImg.includes('..') && !/\.svg(\?|$)/i.test(rawImg)) ||
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(rawImg)
      ? rawImg
      : undefined;
  const price = Math.max(1, Math.min(10000000, Math.floor(Number(g.price) || 100)));
  const titleRu = String(g.titleRu || 'Подарок Reit').slice(0, 48);
  const titleUk = String(g.titleUk || titleRu).slice(0, 48);
  const titleEn = String(g.titleEn || titleRu).slice(0, 48);
  const descRu = String(g.descRu || 'Эксклюзивный подарок от администратора Reit.').slice(0, 140);
  const descUk = String(g.descUk || descRu).slice(0, 140);
  const descEn = String(g.descEn || descRu).slice(0, 140);
  return {
    id,
    category:
      g.category === 'realseals' || g.category === 'limited' || g.category === 'seals' || g.category === 'classics'
        ? g.category
        : 'limited',
    rarity:
      g.rarity === 'common' || g.rarity === 'rare' || g.rarity === 'epic' || g.rarity === 'legendary'
        ? g.rarity
        : 'epic',
    price,
    ...(g.limitedSupply && Number(g.limitedSupply) > 0
      ? { limitedSupply: Math.max(1, Math.floor(Number(g.limitedSupply))) }
      : {}),
    titleRu,
    titleUk,
    titleEn,
    descRu,
    descUk,
    descEn,
    ...(safeImg ? { imageUrl: safeImg } : {}),
    ...(!safeImg && typeof g.emoji === 'string' ? { emoji: g.emoji.slice(0, 6) } : {}),
    accentColor: typeof g.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(g.accentColor) ? g.accentColor : '#8ACE00',
    ...(typeof g.cardBg === 'string' && !/url\s*\(/i.test(g.cardBg) && /^(linear|radial)-gradient\([^;{}]{1,220}\)$|^#[0-9a-fA-F]{3,8}$/i.test(g.cardBg.trim())
      ? { cardBg: g.cardBg.trim() }
      : {}),
    ...(typeof g.patternGlyph === 'string' ? { patternGlyph: g.patternGlyph.slice(0, 6) } : {}),
    ...(g.effectStyle === 'none' || g.effectStyle === 'glow' || g.effectStyle === 'neon' || g.effectStyle === 'gold' || g.effectStyle === 'holo'
      ? { effectStyle: g.effectStyle }
      : {}),
    upgradable: typeof g.upgradable === 'boolean' ? g.upgradable : undefined,
    isCustomAdmin: true
  };
}

function sanitizePromo(raw: unknown): LivePromoCode | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<LivePromoCode>;
  const code = typeof p.code === 'string' ? p.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 32) : '';
  if (!code) return null;
  const maxUses = p.maxUses === null || p.maxUses === undefined
    ? null
    : Math.max(1, Math.min(1000000, Math.floor(Number(p.maxUses) || 1)));
  return {
    code,
    coinsReward: Math.max(0, Math.min(10000000, Math.floor(Number(p.coinsReward) || 0))),
    giftId: typeof p.giftId === 'string' && p.giftId.trim() ? p.giftId.trim().slice(0, 48) : undefined,
    giftSerial: p.giftSerial ? Math.max(1, Math.floor(Number(p.giftSerial))) : undefined,
    giftUpgraded: Boolean(p.giftUpgraded),
    giftNote: typeof p.giftNote === 'string' ? p.giftNote.slice(0, 120) : undefined,
    maxUses,
    active: p.active !== false,
    ...(typeof (p as { expiresAt?: unknown }).expiresAt === 'string' && (p as { expiresAt: string }).expiresAt
      ? { expiresAt: (p as { expiresAt: string }).expiresAt.slice(0, 40) }
      : {}),
    createdAt: String(p.createdAt || new Date().toISOString()),
    updatedAt: String(p.updatedAt || new Date().toISOString())
  };
}

function sanitizeSafeHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const s = raw.trim();
  if (!s || s.length > 500) return undefined;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:') return undefined;
    const host = u.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '127.0.0.1' || host === '::1') return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
}

export function normalizeSemverTag(raw: unknown): string {
  const s = String(raw || '').trim().replace(/^v/i, '');
  const m = s.match(/^(\d+\.\d+\.\d+)/);
  return m ? m[1] : '';
}

export function compareSemver(aRaw: string, bRaw: string): number {
  const aStr = normalizeSemverTag(aRaw);
  const bStr = normalizeSemverTag(bRaw);
  if (!aStr && !bStr) return 0;
  if (!aStr) return -1;
  if (!bStr) return 1;
  const pa = aStr.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = bStr.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
  }
  return 0;
}

function sanitizeAppUpdate(raw: unknown): LiveAppUpdateConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const u = raw as Partial<LiveAppUpdateConfig>;
  const version = normalizeSemverTag(u.version);
  const githubRepo =
    typeof u.githubRepo === 'string' && /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(u.githubRepo.trim())
      ? u.githubRepo.trim()
      : undefined;
  const active = Boolean(u.active && version);
  const downloadUrl = sanitizeSafeHttpsUrl(u.downloadUrl);
  const releaseUrl = sanitizeSafeHttpsUrl(u.releaseUrl);
  const title = typeof u.title === 'string' ? u.title.trim().slice(0, 100) : undefined;
  const notes = typeof u.notes === 'string' ? u.notes.trim().slice(0, 1500) : undefined;
  const publishedAt = typeof u.publishedAt === 'string' ? u.publishedAt.slice(0, 40) : undefined;
  if (!version && !githubRepo && !active) return undefined;
  return {
    active,
    version,
    ...(title ? { title } : {}),
    ...(notes ? { notes } : {}),
    ...(downloadUrl ? { downloadUrl } : {}),
    ...(releaseUrl ? { releaseUrl } : {}),
    ...(githubRepo ? { githubRepo } : {}),
    ...(publishedAt ? { publishedAt } : {})
  };
}

function normalizeLiveStoreConfig(raw: unknown): LiveStoreConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<LiveStoreConfig>;
  const priceOverrides: Record<string, number> = {};
  if (obj.priceOverrides && typeof obj.priceOverrides === 'object') {
    for (const [k, val] of Object.entries(obj.priceOverrides)) {
      const n = Math.floor(Number(val));
      if (k && Number.isFinite(n) && n > 0 && n <= 10000000) {
        priceOverrides[k.slice(0, 48)] = n;
      }
    }
  }
  const hiddenGiftIds = Array.isArray(obj.hiddenGiftIds)
    ? Array.from(new Set(obj.hiddenGiftIds.filter((x): x is string => typeof x === 'string').slice(0, 100)))
    : [];
  const customGifts = Array.isArray(obj.customGifts)
    ? obj.customGifts.map(sanitizeCustomGift).filter((x): x is GiftCatalogItem => Boolean(x)).slice(0, 40)
    : [];
  const promoCodes = Array.isArray(obj.promoCodes)
    ? obj.promoCodes.map(sanitizePromo).filter((x): x is LivePromoCode => Boolean(x)).slice(0, 60)
    : [];
  const appUpdate = sanitizeAppUpdate(obj.appUpdate);
  return {
    v: Math.max(0, Math.floor(Number(obj.v) || 0)),
    priceOverrides,
    hiddenGiftIds,
    customGifts,
    promoCodes,
    ...(appUpdate ? { appUpdate } : {}),
    updatedAt: String(obj.updatedAt || '')
  };
}

function canonicalLiveConfigJson(cfg: LiveStoreConfig): string {
  return JSON.stringify({
    v: cfg.v,
    priceOverrides: cfg.priceOverrides,
    hiddenGiftIds: cfg.hiddenGiftIds || [],
    customGifts: cfg.customGifts,
    promoCodes: cfg.promoCodes,
    ...(cfg.appUpdate ? { appUpdate: cfg.appUpdate } : {}),
    updatedAt: cfg.updatedAt
  });
}

function saveLiveStoreCache(cfg: LiveStoreConfig): void {
  try {
    if (cfg.v <= 0) return;
    localStorage.setItem(LIVE_STORE_CACHE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore quota errors cleanly
  }
}

export function loadCachedLiveStoreConfig(): LiveStoreConfig {
  try {
    const raw = localStorage.getItem(LIVE_STORE_CACHE_KEY);
    if (!raw) return DEFAULT_LIVE_STORE_CONFIG;
    return normalizeLiveStoreConfig(JSON.parse(raw));
  } catch {
    return DEFAULT_LIVE_STORE_CONFIG;
  }
}

export function pickBestAvailableUpdate(args: {
  currentVersion: string;
  liveConfig?: LiveStoreConfig | null;
  githubRelease?: {
    version: string;
    title?: string;
    notes?: string;
    downloadUrl?: string;
    releaseUrl?: string;
    publishedAt?: string;
  } | null;
}): ResolvedAppUpdate | null {
  const cur = normalizeSemverTag(args.currentVersion);
  if (!cur) return null;
  const candidates: ResolvedAppUpdate[] = [];
  const adm = args.liveConfig?.appUpdate;
  if (adm?.active && adm.version && compareSemver(adm.version, cur) > 0) {
    candidates.push({
      version: adm.version,
      currentVersion: cur,
      title: adm.title || `Reit Launcher ${adm.version}`,
      notes: adm.notes || '',
      downloadUrl: adm.downloadUrl,
      releaseUrl: adm.releaseUrl,
      source: 'admin',
      publishedAt: adm.publishedAt
    });
  }
  const gh = args.githubRelease;
  if (gh?.version && compareSemver(gh.version, cur) > 0) {
    candidates.push({
      version: normalizeSemverTag(gh.version) || gh.version,
      currentVersion: cur,
      title: gh.title || `Reit Launcher ${gh.version}`,
      notes: gh.notes || '',
      downloadUrl: gh.downloadUrl,
      releaseUrl: gh.releaseUrl,
      source: 'github',
      publishedAt: gh.publishedAt
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => compareSemver(b.version, a.version));
  if (candidates.length > 1 && compareSemver(candidates[0].version, candidates[1].version) === 0) {
    // Prefer GitHub release if both announce the exact same version and GitHub has binary asset
    const ghCand = candidates.find((c) => c.source === 'github' && c.downloadUrl);
    if (ghCand) return ghCand;
  }
  return candidates[0];
}

async function parseVerifiedConfigEnvelope(msgStr: string): Promise<LiveStoreConfig | null> {
  try {
    const inner = JSON.parse(msgStr);
    if (!inner || inner.type !== 'reit_live_store_v1' || typeof inner.sig !== 'string' || !inner.config) {
      return null;
    }
    const cleanCfg = normalizeLiveStoreConfig(inner.config);
    const ok = await verifyOwnerLiveSignature(canonicalLiveConfigJson(cleanCfg), inner.sig);
    if (!ok) return null;
    return cleanCfg;
  } catch {
    return null;
  }
}

async function extractEnvelopeString(wrapper: { event?: string; message?: unknown; attachment?: { url?: string } }): Promise<string | null> {
  if (wrapper.event !== 'message') return null;
  if (typeof wrapper.message === 'string' && wrapper.message.trim().startsWith('{')) {
    return wrapper.message;
  }
  const attUrl = wrapper.attachment?.url;
  if (typeof attUrl === 'string' && /^https:\/\/ntfy\.sh\/file\//i.test(attUrl)) {
    try {
      const r = await fetch(attUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (r.ok) {
        const cl = Number(r.headers.get('content-length') || 0);
        if (cl > 650000) return null;
        if (!r.body) {
          const txt = await r.text();
          return txt.length <= 650000 ? txt : null;
        }
        const reader = r.body.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value) continue;
          total += value.byteLength;
          if (total > 650000) {
            try { await reader.cancel(); } catch {}
            return null;
          }
          chunks.push(value);
        }
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        return new TextDecoder().decode(merged);
      }
    } catch {}
  }
  return null;
}

export async function fetchLiveStoreConfig(): Promise<LiveStoreConfig> {
  let bestCfg: LiveStoreConfig | null = null as LiveStoreConfig | null;
  try {
    const wResp = await callReitWorker<{ ok?: boolean; config?: unknown; sig?: string }>({
      endpoint: '/store',
      method: 'GET'
    });
    if (wResp.ok && wResp.data?.ok && wResp.data.config && typeof wResp.data.sig === 'string') {
      const verified = await parseVerifiedConfigEnvelope(
        JSON.stringify({ type: 'reit_live_store_v1', config: wResp.data.config, sig: wResp.data.sig })
      );
      if (verified && (!bestCfg || verified.v > bestCfg.v)) {
        bestCfg = verified;
      }
    }
  } catch {
    // fall through to ntfy
  }

  try {
    const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(LIVE_STORE_TOPIC)}/json?poll=1&since=all`, {
      cache: 'no-store'
    });
    if (resp.ok) {
      const text = await resp.text();
      const candidates: Array<{ v: number; wrapper: { event?: string; message?: unknown; attachment?: { url?: string } } }> = [];
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const wrapper = JSON.parse(line);
          if (wrapper.event !== 'message') continue;
          let v = 0;
          if (typeof wrapper.message === 'string' && wrapper.message.trim().startsWith('{')) {
            try {
              const p = JSON.parse(wrapper.message);
              v = Number(p?.config?.v || 0);
            } catch {}
          } else if (wrapper.attachment?.url) {
            v = Number(wrapper.time || 1) * 1000;
          }
          candidates.push({ v, wrapper });
        } catch {
          // ignore invalid line
        }
      }
      candidates.sort((a, b) => b.v - a.v);
      let checked = 0;
      for (const cand of candidates) {
        if (bestCfg && checked >= 4) break;
        checked++;
        const msgStr = await extractEnvelopeString(cand.wrapper);
        if (!msgStr) continue;
        const cfg = await parseVerifiedConfigEnvelope(msgStr);
        if (cfg && (!bestCfg || cfg.v > bestCfg.v)) {
          bestCfg = cfg;
        }
      }
    }
    const cached = loadCachedLiveStoreConfig();
    if (bestCfg) {
      if (bestCfg.v >= cached.v) {
        saveLiveStoreCache(bestCfg);
        return bestCfg;
      }
      return cached;
    }
    return cached;
  } catch {
    return bestCfg || loadCachedLiveStoreConfig();
  }
}

export function subscribeLiveStoreConfig(onUpdate: (cfg: LiveStoreConfig) => void): () => void {
  const url = `https://ntfy.sh/${encodeURIComponent(LIVE_STORE_TOPIC)}/sse`;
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
          void extractEnvelopeString(wrapper).then(async (msgStr) => {
            if (!msgStr || !active) return;
            const cfg = await parseVerifiedConfigEnvelope(msgStr);
            if (cfg && active) {
              const cached = loadCachedLiveStoreConfig();
              if (cfg.v >= cached.v) {
                saveLiveStoreCache(cfg);
              }
              onUpdate(cfg);
            }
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
            }, 5000);
          }
        }
      };
    } catch {}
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
    } catch {}
    es = null;
  };
}

export async function publishLiveStoreConfig(nextConfig: LiveStoreConfig): Promise<{ ok: boolean; config?: LiveStoreConfig }> {
  if (!window.obsidianAPI?.auth?.signAdminPayload) {
    throw new Error('Owner desktop signing API unavailable');
  }
  const cleanCfg = normalizeLiveStoreConfig({
    ...nextConfig,
    v: Math.max(Date.now(), (nextConfig.v || 0) + 1),
    updatedAt: new Date().toISOString()
  });
  const canonical = canonicalLiveConfigJson(cleanCfg);
  const sig = await window.obsidianAPI.auth.signAdminPayload(canonical);
  let workerOk = false;
  try {
    const wResp = await callReitWorker({
      endpoint: '/store',
      method: 'POST',
      body: { config: cleanCfg, sig }
    });
    workerOk = wResp.ok;
  } catch {
    // ignore worker network failure
  }
  let ntfyOk = false;
  try {
    const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(LIVE_STORE_TOPIC)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: JSON.stringify({
        type: 'reit_live_store_v1',
        config: cleanCfg,
        sig
      })
    });
    ntfyOk = resp.ok;
  } catch {
    // ignore ntfy failure when Worker mirror succeeded
  }
  if (ntfyOk || workerOk) {
    saveLiveStoreCache(cleanCfg);
    return { ok: true, config: cleanCfg };
  }
  return { ok: false };
}

export async function seedWorkerLimitedClaims(claims: LimitedSupplyClaim[]): Promise<boolean> {
  if (!claims.length || !window.obsidianAPI?.auth?.signAdminPayload) return false;
  const ts = new Date().toISOString();
  const canonical = JSON.stringify({
    type: 'reit_limited_seed_v1',
    claims,
    ts
  });
  const ownerSig = await window.obsidianAPI.auth.signAdminPayload(canonical);
  const resp = await callReitWorker({
    endpoint: '/stock/seed',
    method: 'POST',
    body: { claims, ts, ownerSig }
  });
  return resp.ok;
}

export interface PromoUsageSummary {
  count: number;
  claimers: string[];
}

export async function fetchPromoClaimStats(): Promise<Record<string, PromoUsageSummary>> {
  const out: Record<string, PromoUsageSummary> = {};
  try {
    const wResp = await callReitWorker<{ ok?: boolean; stats?: Record<string, { count?: number; claimers?: string[] }> }>({
      endpoint: '/promo/stats',
      method: 'GET'
    });
    if (wResp.ok && wResp.data?.ok && wResp.data.stats) {
      for (const [code, summary] of Object.entries(wResp.data.stats)) {
        out[code] = {
          count: Math.max(0, Number(summary?.count) || 0),
          claimers: Array.isArray(summary?.claimers) ? summary.claimers.map(String) : []
        };
      }
    }
  } catch {
    // ignore worker errors
  }
  return out;
}

export async function publishPromoClaim(code: string, claimerUsername: string, authToken?: string): Promise<boolean> {
  const cleanCode = code.trim().toUpperCase();
  const cleanUser = claimerUsername.trim().toLowerCase();
  const ts = new Date().toISOString();
  let workerOk = false;
  try {
    const wResp = await callReitWorker({
      endpoint: '/promo/claim',
      method: 'POST',
      body: { code: cleanCode, username: cleanUser, ts },
      ...(authToken ? { authToken } : {})
    });
    if (wResp.status === 409 || wResp.status === 410) return false;
    workerOk = wResp.ok;
  } catch {
    // ignore transient network failure
  }
  try {
    const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(PROMO_CLAIMS_TOPIC)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      body: JSON.stringify({
        type: 'reit_promo_claim_v1',
        code: cleanCode,
        claimer: cleanUser,
        ts
      })
    });
    return resp.ok || workerOk;
  } catch {
    return workerOk;
  }
}

export async function sendAdminGiftDrop(params: {
  targetUsername: string;
  gift: GiftCatalogItem;
  serial: number;
  upgraded: boolean;
  note?: string;
}): Promise<boolean> {
  if (!window.obsidianAPI?.auth?.signAdminPayload) {
    throw new Error('Owner desktop signing API unavailable');
  }
  const cleanTarget = params.targetUsername.trim().replace(/^@/, '').toLowerCase();
  if (!cleanTarget) throw new Error('Recipient @username required');
  const dropId = `drop-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const ts = new Date().toISOString();
  const serial = Math.max(1, Math.floor(Number(params.serial) || 1));
  const upgraded = Boolean(params.upgraded && isGiftItemUpgradableEffective(params.gift));
  const payloadObj = {
    type: 'reit_admin_gift_drop_v1',
    dropId,
    to: cleanTarget,
    giftId: params.gift.id,
    serial,
    upgraded,
    note: params.note ? params.note.trim().slice(0, 140) : '',
    customGift: params.gift.isCustomAdmin ? params.gift : undefined,
    ts
  };
  const canonical = JSON.stringify(payloadObj);
  const sig = await window.obsidianAPI.auth.signAdminPayload(canonical);
  const topic = await getInboxTopic(cleanTarget);
  const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(topic)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    body: JSON.stringify({ ...payloadObj, sig })
  });
  return resp.ok;
}

export async function verifyIncomingAdminGiftDrop(
  pkt: Record<string, unknown>,
  myUsername: string
): Promise<{
  dropId: string;
  giftId: string;
  serial: number;
  upgraded: boolean;
  note?: string;
  customGift?: GiftCatalogItem;
  ts: string;
} | null> {
  try {
    if (pkt.type !== 'reit_admin_gift_drop_v1' || typeof pkt.sig !== 'string') return null;
    const to = typeof pkt.to === 'string' ? pkt.to.trim().toLowerCase() : '';
    if (!to || to !== myUsername.trim().toLowerCase()) return null;
    const tsStr = String(pkt.ts || '');
    const tsMs = Date.parse(tsStr);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 30 * 24 * 60 * 60 * 1000) return null;
    const payloadObj = {
      type: 'reit_admin_gift_drop_v1',
      dropId: String(pkt.dropId || ''),
      to,
      giftId: String(pkt.giftId || ''),
      serial: Math.max(1, Math.floor(Number(pkt.serial) || 1)),
      upgraded: Boolean(pkt.upgraded),
      note: typeof pkt.note === 'string' ? pkt.note : '',
      customGift: pkt.customGift,
      ts: tsStr
    };
    const ok = await verifyOwnerLiveSignature(JSON.stringify(payloadObj), pkt.sig);
    if (!ok) return null;
    const safeCustom = pkt.customGift ? sanitizeCustomGift(pkt.customGift) || undefined : undefined;
    return {
      dropId: payloadObj.dropId,
      giftId: payloadObj.giftId,
      serial: payloadObj.serial,
      upgraded: payloadObj.upgraded,
      note: payloadObj.note || undefined,
      customGift: safeCustom,
      ts: payloadObj.ts
    };
  } catch {
    return null;
  }
}

export function isGiftItemUpgradableEffective(gift?: GiftCatalogItem | null): boolean {
  if (!gift) return false;
  if (typeof gift.upgradable === 'boolean') return gift.upgradable;
  return isGiftUpgradable(gift);
}

export function getEffectiveGiftCatalog(liveConfig?: LiveStoreConfig | null): GiftCatalogItem[] {
  const overrides = liveConfig?.priceOverrides || {};
  const hiddenSet = new Set(liveConfig?.hiddenGiftIds || []);
  const customList = liveConfig?.customGifts || [];
  const merged: GiftCatalogItem[] = [];
  const seen = new Set<string>();

  for (const base of GIFT_CATALOG) {
    if (hiddenSet.has(base.id)) continue;
    const overridePrice = overrides[base.id];
    merged.push(
      overridePrice && overridePrice > 0
        ? { ...base, price: overridePrice }
        : base
    );
    seen.add(base.id);
  }
  for (const cg of customList) {
    if (hiddenSet.has(cg.id) || seen.has(cg.id)) continue;
    const overridePrice = overrides[cg.id];
    merged.push(
      overridePrice && overridePrice > 0
        ? { ...cg, price: overridePrice }
        : cg
    );
    seen.add(cg.id);
  }
  return merged;
}
