import { CollectibleGiftTraits, GiftCatalogItem, LanguageCode, LimitedSupplyClaim, PersistedState, ReceivedGift, ReeCoinsState } from '../types/launcher';
import { DEFAULT_REE_COINS } from '../data/defaults';
import { callReitWorker } from './workerConfig';

const LEGACY_VERIFIED_CLAIM_IDS = new Set([
  'claim-mxobq6b2-5wt8f',
  'claim-mxq6maow-ofdwe',
  'claim-mxq6mbko-psn08',
  'claim-mxq6mcru-4enoq',
  'claim-mxq6mdx9-ynr5s',
  'claim-mxq6mepe-syot6'
]);

const enc = new TextEncoder();

function claimBytesToB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function claimB64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.trim();
  const norm = clean.includes('-') || clean.includes('_')
    ? clean.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (clean.length % 4)) % 4)
    : clean;
  const bin = atob(norm);
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function signLimitedStockClaim(
  claim: LimitedSupplyClaim,
  keys?: { ecdsaPubJwk?: Record<string, unknown>; ecdsaPrivJwk?: string } | null
): Promise<Record<string, unknown>> {
  const canonicalObj = {
    type: 'reit_limited_claim',
    claimId: String(claim.claimId),
    giftId: String(claim.giftId),
    serial: Math.max(1, Number(claim.serial) || 1),
    buyer: String(claim.buyer || 'Player').slice(0, 32),
    ts: String(claim.ts || new Date().toISOString())
  };
  if (keys?.ecdsaPrivJwk && keys?.ecdsaPubJwk && keys.ecdsaPrivJwk.startsWith('{')) {
    try {
      const priv = await crypto.subtle.importKey(
        'jwk',
        JSON.parse(keys.ecdsaPrivJwk) as JsonWebKey,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign']
      );
      const sigBuf = await crypto.subtle.sign(
        { name: 'ECDSA', hash: 'SHA-256' },
        priv,
        enc.encode(JSON.stringify(canonicalObj))
      );
      return {
        ...canonicalObj,
        serial: claim.serial,
        ownerPubJwk: keys.ecdsaPubJwk,
        sig: claimBytesToB64(new Uint8Array(sigBuf))
      };
    } catch {
      // fall through cleanly
    }
  }
  return { ...canonicalObj, serial: claim.serial };
}

const PINNED_OWNER_PUBLIC_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'EnPWYO--00AGy7xKQp4Hzrd3YFVNNE-acGs7o3rdhvA',
  y: 'x5El8NPDfs3H76uBUyPSO_uZPKaZKCDBA8TvcXL2dPw',
  ext: true
};

export async function verifyLimitedStockClaimPacket(raw: unknown): Promise<LimitedSupplyClaim | null> {
  if (!raw || typeof raw !== 'object') return null;
  const item = raw as Record<string, unknown>;
  if (!item.claimId || !item.giftId) return null;
  const claimId = String(item.claimId);
  const giftId = String(item.giftId);
  const buyer = String(item.buyer || 'Player').slice(0, 32);
  const ts = String(item.ts || new Date().toISOString());
  const serial = Math.max(1, Number(item.serial) || 1);

  if (typeof item.sig === 'string') {
    try {
      // Trust only the pinned owner key for ntfy claim packets (authoritative stock lives on Worker D1 /stock)
      const pub = await crypto.subtle.importKey(
        'jwk',
        PINNED_OWNER_PUBLIC_JWK,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      const canonicalWithSerial = JSON.stringify({
        type: 'reit_limited_claim',
        claimId,
        giftId,
        serial,
        buyer,
        ts
      });
      const sigBytes = claimB64ToBytes(item.sig);
      let ok = await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        pub,
        sigBytes,
        enc.encode(canonicalWithSerial)
      );
      if (!ok && LEGACY_VERIFIED_CLAIM_IDS.has(claimId)) {
        const legacyCanonical = JSON.stringify({
          type: 'reit_limited_claim',
          claimId,
          giftId,
          buyer,
          ts
        });
        ok = await crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          pub,
          sigBytes,
          enc.encode(legacyCanonical)
        );
      }
      if (!ok) return null;
      return { claimId, giftId, serial, buyer, ts };
    } catch {
      return null;
    }
  }

  if (LEGACY_VERIFIED_CLAIM_IDS.has(claimId)) {
    return { claimId, giftId, serial, buyer, ts };
  }
  return null;
}

export const CLICKS_PER_COIN = 5;
export const DAILY_CLICKER_COIN_LIMIT = 500;
export const GIFT_SELL_FEE_PCT = 5;
export const LIMITED_STOCK_TOPIC = 'reit_limited_stock_v2_7c3d9a5b';

/**
 * Return the first non-empty gifts array so `[]` never hides populated gifts.
 */
export function resolveGiftsList(primary?: ReceivedGift[] | null, fallback?: ReceivedGift[] | null): ReceivedGift[] {
  if (Array.isArray(primary) && primary.length > 0) return primary;
  if (Array.isArray(fallback) && fallback.length > 0) return fallback;
  return Array.isArray(primary) ? primary : Array.isArray(fallback) ? fallback : [];
}

/**
 * Compute resale value for a gift back to Ree Coins after a 5% commission.
 */
export function computeGiftSellInfo(
  gift?: ReceivedGift | null,
  meta?: GiftCatalogItem | null
): { canSell: boolean; grossValue: number; fee: number; refund: number } {
  if (!gift) return { canSell: false, grossValue: 0, fee: 0, refund: 0 };
  const baseValue =
    typeof gift.price === 'number' && Number.isFinite(gift.price) && gift.price > 0
      ? Math.floor(gift.price)
      : Math.max(0, Math.floor(Number(meta?.price) || 0));
  const upgradeValue = gift.upgraded
    ? typeof gift.upgradeCost === 'number' && Number.isFinite(gift.upgradeCost)
      ? Math.max(0, Math.floor(gift.upgradeCost))
      : !gift.id.startsWith('adm-') && !gift.id.startsWith('promo-')
        ? getGiftUpgradeCost(meta)
        : 0
    : 0;
  const grossValue = baseValue + upgradeValue;
  const refund = grossValue > 0 ? Math.floor(grossValue * (100 - GIFT_SELL_FEE_PCT) / 100) : 0;
  const fee = Math.max(0, grossValue - refund);
  return {
    canSell: refund > 0,
    grossValue,
    fee,
    refund
  };
}

export function mergeLimitedClaims(
  existing: LimitedSupplyClaim[] = [],
  incoming: LimitedSupplyClaim[] = [],
  maxSupply = 100
): LimitedSupplyClaim[] {
  const byId = new Map<string, LimitedSupplyClaim>();
  for (const item of [...existing, ...incoming]) {
    if (!item || !item.claimId || !item.giftId) continue;
    const prev = byId.get(item.claimId);
    if (!prev || (item.serial > 0 && (!prev.serial || item.serial < prev.serial))) {
      byId.set(item.claimId, item);
    }
  }
  const sorted = Array.from(byId.values())
    .sort((a, b) => {
      const sa = a.serial > 0 ? a.serial : Number.POSITIVE_INFINITY;
      const sb = b.serial > 0 ? b.serial : Number.POSITIVE_INFINITY;
      if (sa !== sb) return sa - sb;
      return String(a.ts || '').localeCompare(String(b.ts || '')) || a.claimId.localeCompare(b.claimId);
    })
    .slice(0, maxSupply);
  const usedSerials = new Set<number>();
  let nextFallback = 1;
  return sorted.map((item) => {
    let serial = item.serial > 0 && !usedSerials.has(item.serial) ? item.serial : 0;
    if (!serial) {
      while (usedSerials.has(nextFallback)) nextFallback += 1;
      serial = nextFallback;
    }
    usedSerials.add(serial);
    return { ...item, serial };
  });
}

async function readStockJsonLimited(resp: Response, maxBytes = 650_000): Promise<Record<string, unknown> | null> {
  const cl = Number(resp.headers.get('content-length') || 0);
  if (cl > maxBytes) return null;
  if (!resp.body) {
    const txt = await resp.text();
    if (txt.length > maxBytes) return null;
    return JSON.parse(txt) as Record<string, unknown>;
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
  return JSON.parse(new TextDecoder().decode(merged)) as Record<string, unknown>;
}

export async function fetchLimitedStockClaims(): Promise<LimitedSupplyClaim[]> {
  const byId = new Map<string, LimitedSupplyClaim>();
  try {
    const wResp = await callReitWorker<{ ok?: boolean; claims?: Array<Record<string, unknown>> }>({
      endpoint: '/stock',
      method: 'GET'
    });
    if (wResp.ok && wResp.data?.ok && Array.isArray(wResp.data.claims)) {
      for (const c of wResp.data.claims) {
        if (!c?.claimId || !c?.giftId) continue;
        const id = String(c.claimId);
        byId.set(id, {
          claimId: id,
          giftId: String(c.giftId),
          serial: Math.max(1, Number(c.serial) || 1),
          buyer: String(c.buyer || 'Player').slice(0, 32),
          ts: String(c.ts || new Date().toISOString())
        });
      }
    }
  } catch {
    // fall through to ntfy backup cleanly
  }

  try {
    const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(LIMITED_STOCK_TOPIC)}/json?poll=1&since=all`, {
      cache: 'no-store'
    });
    if (resp.ok) {
      const text = await resp.text();
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const wrapper = JSON.parse(line);
          if (wrapper.event !== 'message') continue;
          let inner: Record<string, unknown> | null = null;
          if (typeof wrapper.message === 'string' && wrapper.message.trim().startsWith('{')) {
            inner = JSON.parse(wrapper.message);
          } else if (
            wrapper.attachment &&
            typeof wrapper.attachment.url === 'string' &&
            /^https:\/\/ntfy\.sh\/file\//i.test(wrapper.attachment.url)
          ) {
            try {
              const attResp = await fetch(String(wrapper.attachment.url), {
                cache: 'no-store',
                signal: AbortSignal.timeout(8000)
              });
              if (attResp.ok) inner = await readStockJsonLimited(attResp, 650_000);
            } catch {
              // ignore attachment failure
            }
          }
          if (!inner) continue;
          if (inner.type === 'reit_limited_claim') {
            const verified = await verifyLimitedStockClaimPacket(inner);
            if (verified && !byId.has(verified.claimId)) byId.set(verified.claimId, verified);
          } else if (inner.type === 'reit_limited_claims_snapshot' && Array.isArray(inner.claims)) {
            for (const c of inner.claims) {
              const verified = await verifyLimitedStockClaimPacket(c);
              if (verified && !byId.has(verified.claimId)) byId.set(verified.claimId, verified);
            }
          }
        } catch {
          // ignore invalid lines
        }
      }
    }
  } catch {
    // ignore network errors
  }
  return Array.from(byId.values());
}

export function subscribeLimitedStock(onClaim: (claim: LimitedSupplyClaim) => void): () => void {
  const url = `https://ntfy.sh/${encodeURIComponent(LIMITED_STOCK_TOPIC)}/sse`;
  let active = true;
  let es: EventSource | null = null;
  let reconnectTimer: number | null = null;

  const handleParsed = async (inner: Record<string, unknown> | null) => {
    if (!inner || !active) return;
    if (inner.type === 'reit_limited_claim') {
      const verified = await verifyLimitedStockClaimPacket(inner);
      if (verified && active) onClaim(verified);
    } else if (inner.type === 'reit_limited_claims_snapshot' && Array.isArray(inner.claims)) {
      for (const raw of inner.claims) {
        const verified = await verifyLimitedStockClaimPacket(raw);
        if (verified && active) onClaim(verified);
      }
    }
  };

  const connect = () => {
    if (!active) return;
    try {
      es = new EventSource(url);
      es.onmessage = (ev) => {
        try {
          const wrapper = JSON.parse(ev.data);
          if (wrapper.event !== 'message') return;
          if (typeof wrapper.message === 'string' && wrapper.message.trim().startsWith('{')) {
            const inner = JSON.parse(wrapper.message);
            void handleParsed(inner);
          } else if (
            wrapper.attachment &&
            typeof wrapper.attachment.url === 'string' &&
            /^https:\/\/ntfy\.sh\/file\//i.test(wrapper.attachment.url)
          ) {
            void fetch(String(wrapper.attachment.url), {
              cache: 'no-store',
              signal: AbortSignal.timeout(8000)
            })
              .then((r) => (r.ok ? readStockJsonLimited(r, 650_000) : null))
              .then((json) => {
                if (json) void handleParsed(json);
              })
              .catch(() => {});
          }
        } catch {
          // ignore
        }
      };
      es.onerror = () => {
        if (es && es.readyState === EventSource.CLOSED && active) {
          try {
            es.close();
          } catch {
            // ignore
          }
          es = null;
          if (reconnectTimer === null) {
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              connect();
            }, 5000);
          }
        }
      };
    } catch {
      if (active && reconnectTimer === null) {
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 5000);
      }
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
  };
}

export async function submitLimitedStockClaim(
  claim: LimitedSupplyClaim,
  _keys?: { ecdsaPubJwk?: Record<string, unknown>; ecdsaPrivJwk?: string } | null
): Promise<{ ok: boolean; soldOut?: boolean; claim: LimitedSupplyClaim }> {
  // Authoritative limited stock claims are executed server-side via authenticated /economy/action buy-gift.
  void _keys;
  return { ok: true, claim };
}

export async function publishLimitedStockClaim(
  claim: LimitedSupplyClaim,
  keys?: { ecdsaPubJwk?: Record<string, unknown>; ecdsaPrivJwk?: string } | null
): Promise<boolean> {
  const res = await submitLimitedStockClaim(claim, keys);
  return res.ok;
}

export async function publishLimitedStockSnapshot(
  claimsByGift: Record<string, LimitedSupplyClaim[]>,
  keys?: { ecdsaPubJwk?: Record<string, unknown>; ecdsaPrivJwk?: string } | null
): Promise<boolean> {
  try {
    const flat: Record<string, unknown>[] = [];
    for (const [giftId, arr] of Object.entries(claimsByGift || {})) {
      if (!Array.isArray(arr) || arr.length === 0) continue;
      for (const item of arr) {
        if (item?.claimId && (item.giftId || giftId)) {
          const cleanClaim: LimitedSupplyClaim = {
            claimId: String(item.claimId),
            giftId: String(item.giftId || giftId),
            serial: Math.max(1, Number(item.serial) || 1),
            buyer: String(item.buyer || 'Player').slice(0, 32),
            ts: String(item.ts || new Date().toISOString())
          };
          if (LEGACY_VERIFIED_CLAIM_IDS.has(cleanClaim.claimId)) {
            flat.push(cleanClaim as unknown as Record<string, unknown>);
          } else {
            flat.push(await signLimitedStockClaim(cleanClaim, keys));
          }
        }
      }
    }
    if (flat.length === 0) return false;
    const body = JSON.stringify({
      type: 'reit_limited_claims_snapshot',
      updatedAt: new Date().toISOString(),
      claims: flat
    });
    if (body.length <= 3600) {
      const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(LIMITED_STOCK_TOPIC)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        body
      });
      return resp.ok;
    }
    const resp = await fetch(`https://ntfy.sh/${encodeURIComponent(LIMITED_STOCK_TOPIC)}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        Filename: 'reit-limited-stock.json'
      },
      body
    });
    return resp.ok;
  } catch {
    return false;
  }
}

export function getTodayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getCurrentIsoWeek(): string {
  const d = new Date();
  const tmp = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = tmp.getUTCDay() || 7;
  tmp.setUTCDate(tmp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(tmp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((tmp.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${tmp.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function normalizeReeCoinsState(raw?: Partial<ReeCoinsState> | null): ReeCoinsState {
  const today = getTodayIsoDate();
  const week = getCurrentIsoWeek();
  const base: ReeCoinsState = {
    ...DEFAULT_REE_COINS,
    ...(raw || {})
  };
  const sameClickDay = base.dailyClickerDate === today;
  const sameQuestDay = base.dailyQuestsDate === today;
  const sameWeek = base.weeklyQuestWeek === week;
  const sameAntiBotDay = (base.antiBotDateKey || '') === today;
  return {
    balance: Math.max(0, Math.floor(Number(base.balance) || 0)),
    totalEarned: Math.max(0, Math.floor(Number(base.totalEarned) || 0)),
    totalClicks: Math.max(0, Math.floor(Number(base.totalClicks) || 0)),
    clickRemainder: Math.max(0, Math.min(CLICKS_PER_COIN - 1, Math.floor(Number(base.clickRemainder) || 0))),
    dailyClickerDate: today,
    dailyClickerEarned: sameClickDay
      ? Math.max(0, Math.min(DAILY_CLICKER_COIN_LIMIT, Math.floor(Number(base.dailyClickerEarned) || 0)))
      : 0,
    dailyClicksToday: sameQuestDay ? Math.max(0, Math.floor(Number(base.dailyClicksToday) || 0)) : 0,
    dailyLaunchesToday: sameQuestDay ? Math.max(0, Math.floor(Number(base.dailyLaunchesToday) || 0)) : 0,
    dailyMessagesToday: sameQuestDay ? Math.max(0, Math.floor(Number(base.dailyMessagesToday) || 0)) : 0,
    dailyGiftsToday: sameQuestDay ? Math.max(0, Math.floor(Number(base.dailyGiftsToday) || 0)) : 0,
    dailyModsToday: sameQuestDay ? Math.max(0, Math.floor(Number(base.dailyModsToday) || 0)) : 0,
    dailyQuestsDate: today,
    weeklyQuestWeek: week,
    weeklyClicksCount: sameWeek ? Math.max(0, Math.floor(Number(base.weeklyClicksCount) || 0)) : 0,
    weeklyLaunchesCount: sameWeek ? Math.max(0, Math.floor(Number(base.weeklyLaunchesCount) || 0)) : 0,
    weeklyMessagesCount: sameWeek ? Math.max(0, Math.floor(Number(base.weeklyMessagesCount) || 0)) : 0,
    weeklyGiftsCount: sameWeek ? Math.max(0, Math.floor(Number(base.weeklyGiftsCount) || 0)) : 0,
    weeklyModsCount: sameWeek ? Math.max(0, Math.floor(Number(base.weeklyModsCount) || 0)) : 0,
    claimedQuests: Array.isArray(base.claimedQuests) ? Array.from(new Set(base.claimedQuests)) : [],
    claimedDailyQuests:
      sameQuestDay && Array.isArray(base.claimedDailyQuests)
        ? Array.from(new Set(base.claimedDailyQuests))
        : [],
    claimedWeeklyQuests:
      sameWeek && Array.isArray(base.claimedWeeklyQuests)
        ? Array.from(new Set(base.claimedWeeklyQuests))
        : [],
    antiBotDateKey: today,
    antiBotStrikesToday: sameAntiBotDay
      ? Math.max(0, Math.floor(Number(base.antiBotStrikesToday) || 0))
      : Math.max(0, Math.floor(Number(base.antiBotCooldownUntil) || 0)) > Date.now()
        ? 1
        : 0,
    antiBotCooldownUntil:
      sameAntiBotDay || Math.max(0, Math.floor(Number(base.antiBotCooldownUntil) || 0)) > Date.now()
        ? Math.max(0, Math.floor(Number(base.antiBotCooldownUntil) || 0))
        : 0,
    redeemedPromos: Array.isArray(base.redeemedPromos)
      ? Array.from(new Set(base.redeemedPromos.map((x) => String(x).trim().toUpperCase()).filter(Boolean)))
      : []
  };
}

export function formatReeCoins(amount: number): string {
  return Math.max(0, Math.floor(amount || 0)).toLocaleString('ru-RU');
}

export const GIFT_CATALOG: GiftCatalogItem[] = [
  // Настоящие Тюленчики (10 вариантов на основе оригинального фото)
  {
    id: 'real-seal-original',
    category: 'realseals',
    rarity: 'legendary',
    price: 5000,
    limitedSupply: 100,
    titleRu: 'Оригинальный Тюлень',
    titleUk: 'Оригінальний Тюлень',
    titleEn: 'Original Seal',
    descRu: 'Лимитированный коллекционный маскот! Всего 100 экземпляров на весь мир Reit.',
    descUk: 'Лімітований колекційний маскот! Всього 100 примірників на весь Reit.',
    descEn: 'Limited edition original fat seal! Strictly 100 pieces worldwide.',
    imageUrl: './seals/orig.png',
    accentColor: '#8ACE00'
  },
  {
    id: 'real-seal-watermelon',
    category: 'realseals',
    rarity: 'common',
    price: 220,
    titleRu: 'Арбузный Тюленчик',
    titleUk: 'Кавуновий Тюленчик',
    titleEn: 'Watermelon Seal',
    descRu: 'Полосатый сочный тюленчик для летнего профиля.',
    descUk: 'Смугастий соковитий тюленчик для літнього профілю.',
    descEn: 'Juicy striped watermelon seal.',
    imageUrl: './seals/watermelon.png',
    accentColor: '#8ACE00'
  },
  {
    id: 'real-seal-sausage',
    category: 'realseals',
    rarity: 'rare',
    price: 270,
    titleRu: 'Колбасный Тюленчик',
    titleUk: 'Ковбасний Тюленчик',
    titleEn: 'Sausage Seal',
    descRu: 'Перевязанный верёвкой варёный батончик-тюлень.',
    descUk: 'Перевʼязаний мотузкою ковбасний батончик-тюлень.',
    descEn: 'Salami-styled plump loaf seal.',
    imageUrl: './seals/sausage.png',
    accentColor: '#F59E0B'
  },
  {
    id: 'real-seal-taco',
    category: 'realseals',
    rarity: 'rare',
    price: 320,
    titleRu: 'Тако-Тюленчик',
    titleUk: 'Тако-Тюленчик',
    titleEn: 'Taco Seal',
    descRu: 'Уютно завернулся в хрустящую тортилью с зеленью.',
    descUk: 'Затишно загорнувся у хрустку тортилью.',
    descEn: 'Cozy seal wrapped inside a crispy taco.',
    imageUrl: './seals/taco.png',
    accentColor: '#FB923C'
  },
  {
    id: 'real-seal-snow',
    category: 'realseals',
    rarity: 'rare',
    price: 360,
    titleRu: 'Снежный Тюленчик',
    titleUk: 'Сніговий Тюленчик',
    titleEn: 'Snow Seal',
    descRu: 'Морозный арктический тюлень со снежинками.',
    descUk: 'Морозний арктичний тюлень зі сніжинками.',
    descEn: 'Frosty arctic seal with snowfall.',
    imageUrl: './seals/snow.png',
    accentColor: '#38BDF8'
  },
  {
    id: 'real-seal-santa',
    category: 'realseals',
    rarity: 'epic',
    price: 480,
    titleRu: 'Санта-Тюленчик',
    titleUk: 'Санта-Тюленчик',
    titleEn: 'Santa Seal',
    descRu: 'Приносит подарки и красный колпак в любое время года.',
    descUk: 'Приносить подарунки у червоному ковпаку.',
    descEn: 'Festive seal wearing a Santa hat.',
    imageUrl: './seals/santa.png',
    accentColor: '#EF4444'
  },
  {
    id: 'real-seal-alien',
    category: 'realseals',
    rarity: 'epic',
    price: 650,
    titleRu: 'Тюлень-Пришелец',
    titleUk: 'Тюлень-Прибулець',
    titleEn: 'Alien Seal',
    descRu: 'Сияющий неоновый гость с двумя антеннами.',
    descUk: 'Сяючий неоновий гість із двома антенами.',
    descEn: 'Glowing neon visitor with alien antennae.',
    imageUrl: './seals/alien.png',
    accentColor: '#22C55E'
  },
  {
    id: 'real-seal-swag',
    category: 'realseals',
    rarity: 'epic',
    price: 820,
    titleRu: 'Стильный Тюленчик',
    titleUk: 'Стильний Тюленчик',
    titleEn: 'Swag Seal',
    descRu: 'В тёмных очках и золотой цепи — сама крутость.',
    descUk: 'У темних окулярах і золотому ланцюгу.',
    descEn: 'Pixel shades and a golden chain.',
    imageUrl: './seals/swag.png',
    accentColor: '#A855F7'
  },
  {
    id: 'real-seal-cyber',
    category: 'realseals',
    rarity: 'epic',
    price: 1250,
    titleRu: 'Кибер-Тюленчик',
    titleUk: 'Кібер-Тюленчик',
    titleEn: 'Cyber Seal',
    descRu: 'Аметистовый кибер-тюлень с неоновым визором.',
    descUk: 'Аметистовий кібер-тюлень із неоновим візором.',
    descEn: 'Amethyst cybernetic seal with neon visor.',
    imageUrl: './seals/cyber.png',
    accentColor: '#892CDC'
  },
  {
    id: 'real-seal-royal',
    category: 'realseals',
    rarity: 'legendary',
    price: 2400,
    titleRu: 'Королевский Тюлень',
    titleUk: 'Королівський Тюлень',
    titleEn: 'Royal Seal',
    descRu: 'Золотой правитель арктических морей в короне с рубином.',
    descUk: 'Золотий правитель арктичних морів у короні.',
    descEn: 'Golden ruler of the seas wearing a jeweled crown.',
    imageUrl: './seals/royal.png',
    accentColor: '#FACC15'
  },
  {
    id: 'real-seal-whitepup',
    category: 'realseals',
    rarity: 'epic',
    price: 780,
    titleRu: 'Пухлый Белёк',
    titleUk: 'Пухкий Білок',
    titleEn: 'Chubby White Seal',
    descRu: 'Очень пухлый белоснежный малыш-тюлень с огромными глазами.',
    descUk: 'Дуже пухкий білосніжний малюк-тюлень із великими очима.',
    descEn: 'Chubby snow-white harp seal pup facing forward.',
    imageUrl: './seals/whitepup.png',
    accentColor: '#E2E8F0'
  },
  {
    id: 'real-seal-spotted',
    category: 'realseals',
    rarity: 'epic',
    price: 540,
    titleRu: 'Пятнистый Пухляш',
    titleUk: 'Плямистий Пухляш',
    titleEn: 'Round Spotted Seal',
    descRu: 'Круглый упитанный пятнистый тюлень крупным планом.',
    descUk: 'Круглий вгодований плямистий тюлень крупним планом.',
    descEn: 'Round chubby spotted seal portrait.',
    imageUrl: './seals/spotted.png',
    accentColor: '#94A3B8'
  },
  {
    id: 'real-seal-penguin-chick',
    category: 'realseals',
    rarity: 'rare',
    price: 450,
    titleRu: 'Императорский Пингвинёнок',
    titleUk: 'Імператорське Пінгвіненя',
    titleEn: 'Emperor Penguin Chick',
    descRu: 'Пушистый серебристый пингвинёнок из Антарктиды.',
    descUk: 'Пухнасте сріблясте пінгвіненя з Антарктиди.',
    descEn: 'Fluffy silver-gray Emperor penguin chick.',
    imageUrl: './seals/penguin_chick.png',
    accentColor: '#60A5FA'
  },
  {
    id: 'real-seal-penguin-crested',
    category: 'realseals',
    rarity: 'epic',
    price: 690,
    titleRu: 'Хохлатый Пингвин',
    titleUk: 'Чубатий Пінгвін',
    titleEn: 'Crested Penguin',
    descRu: 'Стильный королевский хохлатый пингвин с золотыми перьями.',
    descUk: 'Стильний королівський чубатий пінгвін із золотим пірʼям.',
    descEn: 'Dapper crested penguin with bright golden plumes.',
    imageUrl: './seals/penguin_crested.png',
    accentColor: '#F59E0B'
  },

  // Необычные лимитированные подарки
  {
    id: 'limited-singularity',
    category: 'limited',
    rarity: 'legendary',
    price: 3600,
    limitedSupply: 50,
    titleRu: 'Сингулярность Reit',
    titleUk: 'Сингулярність Reit',
    titleEn: 'Reit Singularity',
    descRu: 'Миниатюрная чёрная дыра с аккреционным диском. Всего 50 штук на всё сообщество.',
    descUk: 'Мініатюрна чорна діра з акреційним диском. Всього 50 штук.',
    descEn: 'Miniature black hole with plasma accretion disk. Strictly 50 total.',
    imageUrl: './limited/singularity.png',
    accentColor: '#A855F7'
  },
  {
    id: 'limited-t1000',
    category: 'limited',
    rarity: 'legendary',
    price: 3200,
    limitedSupply: 120,
    titleRu: 'Ртутный Тюлень T-1000',
    titleUk: 'Ртутний Тюлень T-1000',
    titleEn: 'Liquid Chrome Seal T-1000',
    descRu: 'Жидкометаллический тюлень-киборг ограниченного тиража (120 шт.).',
    descUk: 'Рідкометалевий тюлень-кіборг лімітованого тиражу (120 шт.).',
    descEn: 'Liquid-metal chrome seal of limited 120 supply.',
    imageUrl: './limited/t1000.png',
    accentColor: '#38BDF8'
  },
  {
    id: 'limited-glitch',
    category: 'limited',
    rarity: 'epic',
    price: 2700,
    limitedSupply: 75,
    titleRu: 'Глючный Монолит',
    titleUk: 'Глючний Моноліт',
    titleEn: 'Glitch Monolith',
    descRu: 'Артефакт из битого сектора реальности с RGB-сдвигом. Тираж 75 шт.',
    descUk: 'Артефакт із битого сектора реальності. Тираж 75 шт.',
    descEn: 'Chromatic reality-glitch monolith. 75 editions.',
    imageUrl: './limited/glitch.png',
    accentColor: '#22D3EE'
  },
  {
    id: 'limited-ender-heart',
    category: 'limited',
    rarity: 'epic',
    price: 2100,
    limitedSupply: 150,
    titleRu: 'Сердце Края',
    titleUk: 'Серце Краю',
    titleEn: 'Heart of the End',
    descRu: 'Кристаллизованная энергия измерения Края (150 шт.).',
    descUk: 'Кристалізована енергія виміру Краю (150 шт.).',
    descEn: 'Crystallized Ender energy core (150 supply).',
    imageUrl: './limited/ender_heart.png',
    accentColor: '#892CDC'
  },
  {
    id: 'limited-cartridge',
    category: 'limited',
    rarity: 'rare',
    price: 1150,
    limitedSupply: 250,
    titleRu: 'Голо-Картридж 2009',
    titleUk: 'Голо-Картридж 2009',
    titleEn: 'Holo Cartridge 2009',
    descRu: 'Ретро-картридж с самой первой альфой внутри. Лимит 250 шт.',
    descUk: 'Ретро-картридж із першою альфою всередині. Ліміт 250 шт.',
    descEn: 'Retro holographic cartridge holding the first alpha (250 supply).',
    imageUrl: './limited/cartridge.png',
    accentColor: '#8ACE00'
  },

  // Тилкайо (используют реальные арты из public/tilkaio/*.png)
  {
    id: 'seal-default',
    category: 'seals',
    rarity: 'common',
    price: 150,
    titleRu: 'Тилкайо Классик',
    titleUk: 'Тілкайо Класік',
    titleEn: 'Classic Tilkaio',
    descRu: 'Оригинальный упитанный Тилкайо и маскот экрана.',
    descUk: 'Оригінальний вгодований Тілкайо та маскот екрана.',
    descEn: 'The original plump Tilkaio mascot.',
    imageUrl: './tilkaio/default.png',
    accentColor: '#892CDC'
  },
  {
    id: 'seal-watermelon',
    category: 'seals',
    rarity: 'common',
    price: 220,
    titleRu: 'Арбузный Тилкайо',
    titleUk: 'Кавуновий Тілкайо',
    titleEn: 'Watermelon Tilkaio',
    descRu: 'Сочный полосатый Тилкайо для самых летних профилей.',
    descUk: 'Соковитий смугастий Тілкайо для літнього настрою.',
    descEn: 'Juicy striped watermelon Tilkaio for cozy profiles.',
    imageUrl: './tilkaio/watermelon.png',
    accentColor: '#8ACE00'
  },
  {
    id: 'seal-sausage',
    category: 'seals',
    rarity: 'rare',
    price: 260,
    titleRu: 'Колбасный Тилкайо',
    titleUk: 'Ковбасний Тілкайо',
    titleEn: 'Sausage Tilkaio',
    descRu: 'Легендарный варёный батончик с кроличьими ушками.',
    descUk: 'Легендарний ковбасний батончик із вушками.',
    descEn: 'The legendary sausage loaf Tilkaio.',
    imageUrl: './tilkaio/sausage.png',
    accentColor: '#F59E0B'
  },
  {
    id: 'seal-taco',
    category: 'seals',
    rarity: 'rare',
    price: 300,
    titleRu: 'Тако-Тилкайо',
    titleUk: 'Тако-Тілкайо',
    titleEn: 'Taco Tilkaio',
    descRu: 'Хрустящий перекус с двойной порцией уюта и шарма.',
    descUk: 'Хрусткий перекус із подвійною порцією затишку.',
    descEn: 'Crunchy snack packed with Tilkaio charm.',
    imageUrl: './tilkaio/taco.png',
    accentColor: '#FB923C'
  },
  {
    id: 'seal-snow',
    category: 'seals',
    rarity: 'rare',
    price: 340,
    titleRu: 'Снежный Тилкайо',
    titleUk: 'Сніговий Тілкайо',
    titleEn: 'Snow Tilkaio',
    descRu: 'Пятнистый зимний Тилкайо прямиком из снежного биома.',
    descUk: 'Плямистий зимовий Тілкайо прямо із засніженого біому.',
    descEn: 'Spotted winter Tilkaio straight from snowy biomes.',
    imageUrl: './tilkaio/snow.png',
    accentColor: '#38BDF8'
  },
  {
    id: 'seal-santa',
    category: 'seals',
    rarity: 'epic',
    price: 450,
    titleRu: 'Санта-Тилкайо',
    titleUk: 'Санта-Тілкайо',
    titleEn: 'Santa Tilkaio',
    descRu: 'Приносит лут и поздравляет друзей в любое время года.',
    descUk: 'Приносить лут і вітає друзів у будь-яку пору року.',
    descEn: 'Brings festive loot and cheer year-round.',
    imageUrl: './tilkaio/santa.png',
    accentColor: '#EF4444'
  },
  {
    id: 'seal-alien',
    category: 'seals',
    rarity: 'epic',
    price: 600,
    titleRu: 'Инопланетный Тилкайо',
    titleUk: 'Інопланетний Тілкайо',
    titleEn: 'Alien Tilkaio',
    descRu: 'Прилетел с орбиты Края проверить ваши FPS.',
    descUk: 'Прилетів з орбіти Краю перевірити ваші FPS.',
    descEn: 'Arrived from orbit to inspect your framerate.',
    imageUrl: './tilkaio/alien.png',
    accentColor: '#22C55E'
  },
  {
    id: 'seal-rapper',
    category: 'seals',
    rarity: 'epic',
    price: 750,
    titleRu: 'Стильный Тилкайо',
    titleUk: 'Стильний Тілкайо',
    titleEn: 'Swag Tilkaio',
    descRu: 'Тёмные очки, цепь и максимальная харизма в Ree ID.',
    descUk: 'Темні окуляри, ланцюг і максимальна харизма.',
    descEn: 'Shades, chain, and maximum profile drip.',
    imageUrl: './tilkaio/rapper.png',
    accentColor: '#A855F7'
  },
  {
    id: 'seal-flawless',
    category: 'seals',
    rarity: 'legendary',
    price: 1400,
    titleRu: 'Безупречный Тилкайо',
    titleUk: 'Бездоганний Тілкайо',
    titleEn: 'Flawless Tilkaio',
    descRu: 'Сверхредкий коллекционный Тилкайо высшего грейда.',
    descUk: 'Надрідкісний колекційний Тілкайо вищого грейду.',
    descEn: 'Ultra-rare collector Tilkaio of flawless grade.',
    imageUrl: './tilkaio/flawless.png',
    accentColor: '#EAB308'
  },
  {
    id: 'seal-royal',
    category: 'seals',
    rarity: 'legendary',
    price: 2500,
    titleRu: 'Королевский Тилкайо',
    titleUk: 'Королівський Тілкайо',
    titleEn: 'Royal Tilkaio',
    descRu: 'Император всех Тилкайо в золотой короне.',
    descUk: 'Імператор усіх Тілкайо в золотій короні.',
    descEn: 'Emperor of all Tilkaio wearing a golden crown.',
    imageUrl: './tilkaio/royal.png',
    accentColor: '#FACC15'
  },

  // Классические подарки с 3D-иллюстрациями (цены в 2-5x выше Telegram Stars, т.к. Ree Coins бесплатные)
  {
    id: 'gift-rose',
    category: 'classics',
    rarity: 'common',
    price: 60,
    titleRu: 'Алая роза',
    titleUk: 'Червона троянда',
    titleEn: 'Red Rose',
    descRu: 'Тёплый знак внимания без лишних слов.',
    descUk: 'Теплий знак уваги без зайвих слів.',
    descEn: 'A classic gesture of appreciation.',
    imageUrl: './gifts/rose.png',
    accentColor: '#F43F5E'
  },
  {
    id: 'gift-bouquet',
    category: 'classics',
    rarity: 'common',
    price: 140,
    titleRu: 'Букет цветов',
    titleUk: 'Букет квітів',
    titleEn: 'Flower Bouquet',
    descRu: 'Яркий праздничный букет для настроения в профиле.',
    descUk: 'Яскравий святковий букет для настрою в профілі.',
    descEn: 'Vibrant bouquet to brighten any profile.',
    imageUrl: './gifts/bouquet.png',
    accentColor: '#EC4899'
  },
  {
    id: 'gift-bear',
    category: 'classics',
    rarity: 'common',
    price: 180,
    titleRu: 'Плюшевый мишка',
    titleUk: 'Плюшевий ведмедик',
    titleEn: 'Plush Bear',
    descRu: 'Классический плюшевый друг для любимого тиммейта.',
    descUk: 'Класичний плюшевий друг для улюбленого тіммейта.',
    descEn: 'A cozy plushie for your favorite teammate.',
    imageUrl: './gifts/teddy.png',
    accentColor: '#D97706'
  },
  {
    id: 'gift-choco',
    category: 'classics',
    rarity: 'rare',
    price: 210,
    titleRu: 'Коробка трюфелей',
    titleUk: 'Коробка трюфелів',
    titleEn: 'Truffle Box',
    descRu: 'Праздничный набор шоколадных конфет с золотым бантом.',
    descUk: 'Святковий набір шоколадних цукерок із золотим бантом.',
    descEn: 'Luxury golden ribbon truffle chocolate box.',
    imageUrl: './gifts/choco.png',
    accentColor: '#B45309'
  },
  {
    id: 'gift-cake',
    category: 'classics',
    rarity: 'rare',
    price: 250,
    titleRu: 'Праздничный торт',
    titleUk: 'Святковий торт',
    titleEn: 'Celebration Cake',
    descRu: 'Свечи зажжены — повод отметить победу или вайп.',
    descUk: 'Свічки запалені — привід відсвяткувати перемогу.',
    descEn: 'Candles lit — time to celebrate a victory.',
    imageUrl: './gifts/cake.png',
    accentColor: '#F97316'
  },
  {
    id: 'gift-cocktail',
    category: 'classics',
    rarity: 'rare',
    price: 310,
    titleRu: 'Лаймовый коктейль',
    titleUk: 'Лаймовий коктейль',
    titleEn: 'Neon Cocktail',
    descRu: 'Освежающий фирменный напиток в стиле Reit.',
    descUk: 'Освіжаючий фірмовий напій у стилі Reit.',
    descEn: 'Refreshing signature Reit lime cocktail.',
    imageUrl: './gifts/cocktail.png',
    accentColor: '#10B981'
  },
  {
    id: 'gift-star',
    category: 'classics',
    rarity: 'rare',
    price: 420,
    titleRu: 'Сияющая звезда',
    titleUk: 'Сяюча зірка',
    titleEn: 'Shining Star',
    descRu: 'Знак яркого игрока сообщества Reit.',
    descUk: 'Знак яскравого гравця спільноти Reit.',
    descEn: 'Mark of a standout Reit player.',
    imageUrl: './gifts/star.png',
    accentColor: '#FACC15'
  },
  {
    id: 'gift-champagne',
    category: 'classics',
    rarity: 'epic',
    price: 540,
    titleRu: 'Золотое игристое',
    titleUk: 'Золоте ігристе',
    titleEn: 'Festive Champagne',
    descRu: 'Бутылка с салютом золотых искр для особых побед.',
    descUk: 'Пляшка із салютом золотих іскор для особливих перемог.',
    descEn: 'Golden celebratory bottle with sparkles.',
    imageUrl: './gifts/champagne.png',
    accentColor: '#EAB308'
  },
  {
    id: 'gift-lotus',
    category: 'classics',
    rarity: 'epic',
    price: 620,
    titleRu: 'Неоновый лотос',
    titleUk: 'Неоновий лотос',
    titleEn: 'Crystal Lotus',
    descRu: 'Кристальный цветок с аметистовым сиянием.',
    descUk: 'Кришталева квітка з аметистовим сяйвом.',
    descEn: 'Luminous crystal lotus flower.',
    imageUrl: './gifts/lotus.png',
    accentColor: '#D946EF'
  },
  {
    id: 'gift-trophy',
    category: 'classics',
    rarity: 'epic',
    price: 700,
    titleRu: 'Золотой кубок',
    titleUk: 'Золотий кубок',
    titleEn: 'Golden Trophy',
    descRu: 'За безупречные рейды, постройки и PvP-клатчи.',
    descUk: 'За бездоганні рейди, будівлі та PvP-клатчі.',
    descEn: 'For legendary raids, builds, and clutches.',
    imageUrl: './gifts/trophy.png',
    accentColor: '#EAB308'
  },
  {
    id: 'gift-ring',
    category: 'classics',
    rarity: 'epic',
    price: 1100,
    titleRu: 'Кольцо с кристаллом',
    titleUk: 'Каблучка з кристалом',
    titleEn: 'Crystal Ring',
    descRu: 'Драгоценный символ крепкого союза тиммейтов.',
    descUk: 'Дорогоцінний символ міцного союзу друзів.',
    descEn: 'Precious symbol of an unbreakable squad.',
    imageUrl: './gifts/ring.png',
    accentColor: '#A855F7'
  },
  {
    id: 'gift-diamond',
    category: 'classics',
    rarity: 'legendary',
    price: 2800,
    titleRu: 'Алмаз Reit',
    titleUk: 'Діамант Reit',
    titleEn: 'Reit Diamond',
    descRu: 'Самый престижный коллекционный подарок в Ree ID.',
    descUk: 'Найпрестижніший колекційний подарунок у Ree ID.',
    descEn: 'The most prestigious collectible gift in Ree ID.',
    imageUrl: './gifts/diamond.png',
    accentColor: '#06B6D4'
  }
];

export function getGiftById(giftId: string): GiftCatalogItem | undefined {
  return GIFT_CATALOG.find((g) => g.id === giftId);
}

export function getGiftTitle(gift: GiftCatalogItem, lang: LanguageCode): string {
  if (lang === 'uk') return gift.titleUk;
  if (lang === 'ru') return gift.titleRu;
  return gift.titleEn;
}

export function getGiftDesc(gift: GiftCatalogItem, lang: LanguageCode): string {
  if (lang === 'uk') return gift.descUk;
  if (lang === 'ru') return gift.descRu;
  return gift.descEn;
}

export function isGiftUpgradable(gift?: GiftCatalogItem | null): boolean {
  if (!gift) return false;
  if (gift.category === 'realseals') return true;
  return gift.category !== 'classics' && gift.price >= 500;
}

export function getGiftUpgradeCost(gift?: GiftCatalogItem | null): number {
  if (!gift) return 350;
  if (gift.price >= 2000) return 750;
  if (gift.price >= 500) return 450;
  return 250;
}

interface WeightedOption<T> {
  weight: number;
  rarityPct: number;
  data: T;
}

const MODEL_VARIANTS: WeightedOption<{
  ru: string;
  uk: string;
  en: string;
  filterCss: string;
}>[] = [
  { weight: 32, rarityPct: 14.5, data: { ru: 'Оригинал+', uk: 'Оригінал+', en: 'Original+', filterCss: 'contrast(1.08) saturate(1.18)' } },
  { weight: 22, rarityPct: 6.5, data: { ru: 'Неон-Лайм', uk: 'Неон-Лайм', en: 'Neon Lime', filterCss: 'hue-rotate(38deg) saturate(1.45) drop-shadow(0 0 8px rgba(138,206,0,0.65))' } },
  { weight: 18, rarityPct: 4.8, data: { ru: 'Аметист', uk: 'Аметист', en: 'Amethyst', filterCss: 'hue-rotate(-45deg) saturate(1.38) drop-shadow(0 0 8px rgba(137,44,220,0.7))' } },
  { weight: 12, rarityPct: 3.0, data: { ru: 'Лунный Опал', uk: 'Місячний Опал', en: 'Moon Opal', filterCss: 'saturate(0.35) brightness(1.18) contrast(1.12) drop-shadow(0 0 8px rgba(186,230,253,0.7))' } },
  { weight: 8, rarityPct: 1.9, data: { ru: 'Обсидиан-Хром', uk: 'Обсидіан-Хром', en: 'Obsidian Chrome', filterCss: 'contrast(1.35) brightness(0.92) drop-shadow(0 0 9px rgba(168,85,247,0.8))' } },
  { weight: 5, rarityPct: 1.2, data: { ru: 'Солнечное Золото', uk: 'Сонячне Золото', en: 'Solar Gold', filterCss: 'sepia(0.65) saturate(2.1) brightness(1.08) drop-shadow(0 0 10px rgba(250,204,21,0.75))' } },
  { weight: 3, rarityPct: 0.7, data: { ru: 'Радужная Голограмма', uk: 'Райдужна Голограма', en: 'Prismatic Holo', filterCss: 'hue-rotate(190deg) saturate(1.7) drop-shadow(0 0 10px rgba(56,189,248,0.85))' } }
];

const BACKDROP_VARIANTS: WeightedOption<{
  ru: string;
  uk: string;
  en: string;
  gradient: string;
}>[] = [
  { weight: 25, rarityPct: 8.2, data: { ru: 'Ночной Обсидиан', uk: 'Нічний Обсидіан', en: 'Night Obsidian', gradient: 'radial-gradient(circle at 30% 20%, #3b2667 0%, #171324 72%)' } },
  { weight: 22, rarityPct: 5.4, data: { ru: 'Кислотный Лайм', uk: 'Кислотний Лайм', en: 'Acid Lime', gradient: 'radial-gradient(circle at 25% 20%, #5a8c00 0%, #162409 78%)' } },
  { weight: 18, rarityPct: 3.6, data: { ru: 'Аметистовая Ночь', uk: 'Аметистова Ніч', en: 'Amethyst Dusk', gradient: 'linear-gradient(135deg, #6d28d9 0%, #1e1038 100%)' } },
  { weight: 14, rarityPct: 2.5, data: { ru: 'Северное Сияние', uk: 'Північне Сяйво', en: 'Aurora Borealis', gradient: 'linear-gradient(135deg, #0ea5e9 0%, #4c1d95 55%, #16a34a 100%)' } },
  { weight: 10, rarityPct: 1.8, data: { ru: 'Кровавый Закат', uk: 'Кривавий Захід', en: 'Crimson Dusk', gradient: 'linear-gradient(135deg, #e11d48 0%, #3b0a24 100%)' } },
  { weight: 7, rarityPct: 1.2, data: { ru: 'Сапфировая Бездна', uk: 'Сапфірова Безодня', en: 'Sapphire Abyss', gradient: 'linear-gradient(135deg, #2563eb 0%, #09132e 100%)' } },
  { weight: 4, rarityPct: 0.8, data: { ru: 'Слиток Золота', uk: 'Злиток Золота', en: 'Pure Gold', gradient: 'linear-gradient(135deg, #ca8a04 0%, #422006 100%)' } }
];

const SYMBOL_VARIANTS: WeightedOption<{
  glyph: string;
  ru: string;
  uk: string;
  en: string;
}>[] = [
  { weight: 24, rarityPct: 6.0, data: { glyph: '✦', ru: 'Искра', uk: 'Іскра', en: 'Sparkle' } },
  { weight: 20, rarityPct: 4.2, data: { glyph: '⚡', ru: 'Молния', uk: 'Блискавка', en: 'Bolt' } },
  { weight: 16, rarityPct: 3.1, data: { glyph: '❄', ru: 'Снежинка', uk: 'Сніжинка', en: 'Snowflake' } },
  { weight: 14, rarityPct: 2.6, data: { glyph: '🌙', ru: 'Полумесяц', uk: 'Півмісяць', en: 'Crescent' } },
  { weight: 10, rarityPct: 1.9, data: { glyph: '🔥', ru: 'Пламя', uk: 'Полумʼя', en: 'Flame' } },
  { weight: 8, rarityPct: 1.4, data: { glyph: '🍀', ru: 'Клевер', uk: 'Конюшина', en: 'Clover' } },
  { weight: 5, rarityPct: 1.0, data: { glyph: '💎', ru: 'Кристалл', uk: 'Кристал', en: 'Crystal' } },
  { weight: 3, rarityPct: 0.6, data: { glyph: '👑', ru: 'Корона', uk: 'Корона', en: 'Crown' } }
];

function pickWeighted<T>(list: WeightedOption<T>[]): WeightedOption<T> {
  const total = list.reduce((acc, x) => acc + x.weight, 0);
  let roll = Math.random() * total;
  for (const item of list) {
    roll -= item.weight;
    if (roll <= 0) return item;
  }
  return list[0];
}

export function rollCollectibleTraits(preferredNumber?: number): CollectibleGiftTraits {
  const model = pickWeighted(MODEL_VARIANTS);
  const backdrop = pickWeighted(BACKDROP_VARIANTS);
  const symbol = pickWeighted(SYMBOL_VARIANTS);
  return {
    collectibleNumber: preferredNumber && preferredNumber > 0 ? preferredNumber : 1 + Math.floor(Math.random() * 999),
    modelNameRu: model.data.ru,
    modelNameUk: model.data.uk,
    modelNameEn: model.data.en,
    modelRarityPct: model.rarityPct,
    modelFilterCss: model.data.filterCss,
    backdropNameRu: backdrop.data.ru,
    backdropNameUk: backdrop.data.uk,
    backdropNameEn: backdrop.data.en,
    backdropGradient: backdrop.data.gradient,
    backdropRarityPct: backdrop.rarityPct,
    symbolGlyph: symbol.data.glyph,
    symbolNameRu: symbol.data.ru,
    symbolNameUk: symbol.data.uk,
    symbolNameEn: symbol.data.en,
    symbolRarityPct: symbol.rarityPct
  };
}

export function getGiftEffectFilter(style?: string, glowColor?: string): string | undefined {
  if (style === 'neon') return `drop-shadow(0 0 10px ${glowColor || '#8ACE00'}) drop-shadow(0 0 4px #ffffffaa)`;
  if (style === 'gold') return 'drop-shadow(0 0 10px rgba(250, 204, 21, 0.85)) brightness(1.06)';
  if (style === 'holo') return 'drop-shadow(0 0 8px rgba(168, 85, 247, 0.85)) saturate(1.25)';
  if (style === 'glow') return `drop-shadow(0 4px 10px ${glowColor || 'rgba(0,0,0,0.45)'})`;
  return undefined;
}

export type QuestCadence = 'daily' | 'weekly' | 'milestone';

export interface CoinQuestEvalContext {
  coins: ReturnType<typeof normalizeReeCoinsState>;
  sentMessagesCount?: number;
}

export interface CoinQuest {
  id: string;
  reward: number;
  cadence: QuestCadence;
  target: number;
  titleRu: string;
  titleUk: string;
  titleEn: string;
  descRu: string;
  descUk: string;
  descEn: string;
  getCurrent: (state: PersistedState, ctx?: CoinQuestEvalContext) => number;
}

export const COIN_QUESTS: CoinQuest[] = [
  // ЕЖЕДНЕВНЫЕ (6 заданий, сбрасываются каждый день)
  {
    id: 'daily-warmup-clicks',
    reward: 25,
    cadence: 'daily',
    target: 50,
    titleRu: 'Утренняя разминка',
    titleUk: 'Ранкова розминка',
    titleEn: 'Daily Warmup',
    descRu: 'Сделайте 50 кликов по монете за сегодня.',
    descUk: 'Зробіть 50 кліків по монеті за сьогодні.',
    descEn: 'Tap the Ree Coin 50 times today.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).dailyClicksToday || 0
  },
  {
    id: 'quest-daily-clicks',
    reward: 45,
    cadence: 'daily',
    target: 100,
    titleRu: 'Дневной разгон кликера',
    titleUk: 'Денний розгін клікера',
    titleEn: 'Daily Clicker Sprint',
    descRu: 'Накликайте 100 Ree Коинов за сегодня.',
    descUk: 'Наклікайте 100 Ree Коїнів за сьогодні.',
    descEn: 'Earn 100 Ree Coins in the clicker today.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).dailyClickerEarned
  },
  {
    id: 'daily-click-300',
    reward: 115,
    cadence: 'daily',
    target: 300,
    titleRu: 'Ударная смена',
    titleUk: 'Ударна зміна',
    titleEn: 'Clicker Overdrive',
    descRu: 'Накликайте 300 Ree Коинов в кликере за сегодня.',
    descUk: 'Наклікайте 300 Ree Коїнів у клікері за сьогодні.',
    descEn: 'Earn 300 clicker Ree Coins today.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).dailyClickerEarned
  },
  {
    id: 'daily-play-once',
    reward: 35,
    cadence: 'daily',
    target: 1,
    titleRu: 'Дневная катка',
    titleUk: 'Денна катка',
    titleEn: 'Daily Session',
    descRu: 'Запустите Minecraft хотя бы 1 раз сегодня (любая версия и сборка).',
    descUk: 'Запустіть Minecraft хоча б 1 раз сьогодні (будь-яка версія та збірка).',
    descEn: 'Launch Minecraft at least once today (any version or build).',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).dailyLaunchesToday || 0
  },
  {
    id: 'daily-chat-3',
    reward: 40,
    cadence: 'daily',
    target: 3,
    titleRu: 'На связи сегодня',
    titleUk: 'На звʼязку сьогодні',
    titleEn: 'Daily Chat Check-in',
    descRu: 'Отправьте 3 сообщения друзьям за сегодня.',
    descUk: 'Надішліть 3 повідомлення друзям за сьогодні.',
    descEn: 'Send 3 chat messages to friends today.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).dailyMessagesToday || 0
  },
  {
    id: 'daily-mod-1',
    reward: 40,
    cadence: 'daily',
    target: 1,
    titleRu: 'Свежий контент',
    titleUk: 'Свіжий контент',
    titleEn: 'Fresh Pack',
    descRu: 'Установите 1 мод, шейдер или ресурс-пак сегодня.',
    descUk: 'Встановіть 1 мод, шейдер або ресурс-пак сьогодні.',
    descEn: 'Install 1 mod, shader, or resource pack today.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).dailyModsToday || 0
  },

  // НЕДЕЛЬНЫЕ (6 заданий, обновляются каждый понедельник)
  {
    id: 'weekly-clicks-1500',
    reward: 160,
    cadence: 'weekly',
    target: 1500,
    titleRu: 'Недельный клик-марафон',
    titleUk: 'Тижневий клік-марафон',
    titleEn: 'Weekly Click Marathon',
    descRu: 'Нажмите на монету 1 500 раз за текущую неделю.',
    descUk: 'Натисніть на монету 1 500 разів за поточний тиждень.',
    descEn: 'Tap the Ree Coin 1,500 times this week.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).weeklyClicksCount || 0
  },
  {
    id: 'weekly-launches-10',
    reward: 185,
    cadence: 'weekly',
    target: 10,
    titleRu: 'Завсегдатай миров',
    titleUk: 'Завсегдатай світів',
    titleEn: 'Weekly Gamer',
    descRu: 'Запустите игру 10 раз в течение этой недели.',
    descUk: 'Запустіть гру 10 разів протягом цього тижня.',
    descEn: 'Launch the game 10 times this week.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).weeklyLaunchesCount || 0
  },
  {
    id: 'weekly-mods-10',
    reward: 200,
    cadence: 'weekly',
    target: 10,
    titleRu: 'Сборщик недели',
    titleUk: 'Збирач тижня',
    titleEn: 'Weekly Curator',
    descRu: 'Установите 10 модов, шейдеров или ресурс-паков за неделю.',
    descUk: 'Встановіть 10 модів, шейдерів або ресурс-паків за тиждень.',
    descEn: 'Install 10 mods or packs this week.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).weeklyModsCount || 0
  },
  {
    id: 'weekly-chat-20',
    reward: 175,
    cadence: 'weekly',
    target: 20,
    titleRu: 'Главный собеседник',
    titleUk: 'Головний співрозмовник',
    titleEn: 'Weekly Socializer',
    descRu: 'Отправьте 20 зашифрованных сообщений друзьям за неделю.',
    descUk: 'Надішліть 20 повідомлень друзям за тиждень.',
    descEn: 'Send 20 messages to friends this week.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).weeklyMessagesCount || 0
  },
  {
    id: 'weekly-gifts-2',
    reward: 250,
    cadence: 'weekly',
    target: 2,
    titleRu: 'Меценат недели',
    titleUk: 'Меценат тижня',
    titleEn: 'Weekly Patron',
    descRu: 'Подарите 2 подарка друзьям в чате на этой неделе.',
    descUk: 'Подаруйте 2 подарунки друзям у чаті цього тижня.',
    descEn: 'Send 2 gifts to friends in chat this week.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).weeklyGiftsCount || 0
  },
  {
    id: 'weekly-clicks-3500',
    reward: 320,
    cadence: 'weekly',
    target: 3500,
    titleRu: 'Легенда недели',
    titleUk: 'Легенда тижня',
    titleEn: 'Weekly Click Legend',
    descRu: 'Соберите 3 500 кликов по монете за текущую неделю.',
    descUk: 'Зберіть 3 500 кліків по монеті за цей тиждень.',
    descEn: 'Reach 3,500 coin clicks this week.',
    getCurrent: (s, ctx) => (ctx?.coins || normalizeReeCoinsState(s.reeCoins)).weeklyClicksCount || 0
  },

  // ПОСТОЯННЫЕ ВЕХИ (Достижения и этапы)
  {
    id: 'quest-first-game',
    reward: 40,
    cadence: 'milestone',
    target: 1,
    titleRu: 'Первый вход в игру',
    titleUk: 'Перший вхід у гру',
    titleEn: 'First Game Launch',
    descRu: 'Запустите любую сборку Minecraft или Horizon из лаунчера.',
    descUk: 'Запустіть будь-яку збірку Minecraft або Horizon.',
    descEn: 'Launch any Minecraft or Horizon profile.',
    getCurrent: (s) => Math.max(s.stats?.launches || 0, s.instances.some((i) => i.lastPlayed) ? 1 : 0)
  },
  {
    id: 'quest-5-launches',
    reward: 110,
    cadence: 'milestone',
    target: 5,
    titleRu: 'Постоянный игрок',
    titleUk: 'Постійний гравець',
    titleEn: 'Frequent Player',
    descRu: 'Выполните 5 запусков игры через Reit Launcher.',
    descUk: 'Виконайте 5 запусків гри через Reit Launcher.',
    descEn: 'Complete 5 game launches in Reit Launcher.',
    getCurrent: (s) => s.stats?.launches || 0
  },
  {
    id: 'quest-2-builds',
    reward: 60,
    cadence: 'milestone',
    target: 2,
    titleRu: 'Коллекция сборок',
    titleUk: 'Колекція збірок',
    titleEn: 'Profile Collector',
    descRu: 'Создайте или импортируйте минимум 2 сборки.',
    descUk: 'Створіть або імпортуйте щонайменше 2 збірки.',
    descEn: 'Create or import at least 2 profiles.',
    getCurrent: (s) => s.instances.length
  },
  {
    id: 'quest-mods-3',
    reward: 75,
    cadence: 'milestone',
    target: 3,
    titleRu: 'Мастер модов',
    titleUk: 'Майстер модів',
    titleEn: 'Mod Enthusiast',
    descRu: 'Установите 3 мода, шейдера или ресурс-пака.',
    descUk: 'Встановіть 3 моди, шейдери або ресурс-паки.',
    descEn: 'Install 3 mods, shaders, or resource packs.',
    getCurrent: (s) => Math.max(s.stats?.modsInstalled || 0, s.instances.reduce((a, i) => a + (i.modsCount || 0), 0))
  },
  {
    id: 'quest-ach-3',
    reward: 85,
    cadence: 'milestone',
    target: 3,
    titleRu: 'Первые победы',
    titleUk: 'Перші перемоги',
    titleEn: 'First Milestones',
    descRu: 'Откройте 3 достижения лаунчера.',
    descUk: 'Відкрийте 3 досягнення лаунчера.',
    descEn: 'Unlock 3 launcher achievements.',
    getCurrent: (s) => s.stats?.unlockedAchievements?.length || 0
  },
  {
    id: 'quest-ach-8',
    reward: 220,
    cadence: 'milestone',
    target: 8,
    titleRu: 'Охотник за трофеями',
    titleUk: 'Мисливець за трофеями',
    titleEn: 'Trophy Hunter',
    descRu: 'Откройте 8 достижений лаунчера.',
    descUk: 'Відкрийте 8 досягнень лаунчера.',
    descEn: 'Unlock 8 launcher achievements.',
    getCurrent: (s) => s.stats?.unlockedAchievements?.length || 0
  },
  {
    id: 'quest-ach-15',
    reward: 480,
    cadence: 'milestone',
    target: 15,
    titleRu: 'Легенда Reit',
    titleUk: 'Легенда Reit',
    titleEn: 'Reit Legend',
    descRu: 'Откройте 15 достижений лаунчера.',
    descUk: 'Відкрийте 15 досягнень лаунчера.',
    descEn: 'Unlock 15 launcher achievements.',
    getCurrent: (s) => s.stats?.unlockedAchievements?.length || 0
  },
  {
    id: 'quest-skins-2',
    reward: 55,
    cadence: 'milestone',
    target: 2,
    titleRu: 'Дизайнер образов',
    titleUk: 'Дизайнер образів',
    titleEn: 'Skin Stylist',
    descRu: 'Сохраните 2 скина или плаща в свою библиотеку.',
    descUk: 'Збережіть 2 скіни або плащі в бібліотеку.',
    descEn: 'Save 2 skins or capes in your library.',
    getCurrent: (s) => (s.savedSkins?.length || 0) + (s.savedCapes?.length || 0)
  },
  {
    id: 'quest-add-friend',
    reward: 65,
    cadence: 'milestone',
    target: 1,
    titleRu: 'Надёжный союзник',
    titleUk: 'Надійний союзник',
    titleEn: 'Trusted Ally',
    descRu: 'Добавьте друга в разделе «Друзья и Чаты».',
    descUk: 'Додайте друга у розділі «Друзі та Чати».',
    descEn: 'Add at least 1 friend in Friends & Chat.',
    getCurrent: (s) => s.friends?.length || 0
  },
  {
    id: 'quest-chat-5',
    reward: 90,
    cadence: 'milestone',
    target: 5,
    titleRu: 'Душа чата',
    titleUk: 'Душа чату',
    titleEn: 'Active Chatter',
    descRu: 'Отправьте 5 сообщений друзьям в приватном чате.',
    descUk: 'Надішліть 5 повідомлень друзям у чаті.',
    descEn: 'Send 5 encrypted messages to friends.',
    getCurrent: (s, ctx) => {
      if (typeof ctx?.sentMessagesCount === 'number') return ctx.sentMessagesCount;
      const me = (s.reeId?.username || '').trim().toLowerCase();
      if (!me || !s.friendMessages) return 0;
      let count = 0;
      for (const msgs of Object.values(s.friendMessages)) {
        for (const m of msgs || []) {
          if (m.from.trim().toLowerCase() === me) count += 1;
        }
      }
      return count;
    }
  },
  {
    id: 'quest-send-gift',
    reward: 130,
    cadence: 'milestone',
    target: 1,
    titleRu: 'Щедрый даритель',
    titleUk: 'Щедрий дарувальник',
    titleEn: 'Generous Gifter',
    descRu: 'Подарите хотя бы 1 подарок другу в чате.',
    descUk: 'Подаруйте хоча б 1 подарунок другу в чаті.',
    descEn: 'Send at least 1 gift to a friend in chat.',
    getCurrent: (s) => s.stats?.giftsSent || 0
  },
  {
    id: 'quest-host-server',
    reward: 95,
    cadence: 'milestone',
    target: 1,
    titleRu: 'Архитектор миров',
    titleUk: 'Архітектор світів',
    titleEn: 'World Architect',
    descRu: 'Создайте свой сервер во вкладке «Серверы».',
    descUk: 'Створіть власний сервер у вкладці «Сервери».',
    descEn: 'Create a hosted server in the Servers tab.',
    getCurrent: (s) => Math.max(s.hostedServers?.length || 0, s.stats?.serversHosted || 0)
  },
  {
    id: 'quest-cloud-sync',
    reward: 80,
    cadence: 'milestone',
    target: 1,
    titleRu: 'Облачный сейф',
    titleUk: 'Хмарний сейф',
    titleEn: 'Cloud Guardian',
    descRu: 'Войдите в Ree ID и подключите Google синхронизацию.',
    descUk: 'Увійдіть у Ree ID та підключіть Google синхронізацію.',
    descEn: 'Sign into Ree ID and connect Google Drive sync.',
    getCurrent: (s) => {
      const gOk = Boolean(
        (s.reeId?.cloudMirrors?.google?.accessToken || s.reeId?.cloudMirrors?.google?.refreshToken) &&
          !s.reeId?.cloudMirrors?.google?.driveDenied
      );
      const pOk = Boolean(
        s.reeId?.cloudSync &&
          !s.reeId.cloudSync.driveDenied &&
          (s.reeId.cloudSync.accessToken || s.reeId.cloudSync.refreshToken)
      );
      return s.reeId?.connected && (gOk || pOk) ? 1 : 0;
    }
  }
];

export function sortGiftsForDisplay<
  T extends { pinned?: boolean; upgraded?: boolean; sortOrder?: number; receivedAt?: string }
>(gifts: T[]): T[] {
  return [...gifts].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    const hasA = typeof a.sortOrder === 'number';
    const hasB = typeof b.sortOrder === 'number';
    if (hasA && hasB && a.sortOrder !== b.sortOrder) {
      return (a.sortOrder as number) - (b.sortOrder as number);
    }
    if (hasA !== hasB) return hasA ? 1 : -1;
    if (Boolean(a.upgraded) !== Boolean(b.upgraded)) return a.upgraded ? -1 : 1;
    return String(b.receivedAt || '').localeCompare(String(a.receivedAt || ''));
  });
}
