import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Coins,
  Gift,
  Heart,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  Trophy,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import {
  FriendRecord,
  GiftCatalogItem,
  LanguageCode,
  LimitedSupplyClaim,
  PersistedState,
  ReceivedGift
} from '../types/launcher';
import { tr } from '../lib/i18n';
import {
  CLICKS_PER_COIN,
  COIN_QUESTS,
  DAILY_CLICKER_COIN_LIMIT,
  GIFT_CATALOG,
  QuestCadence,
  formatReeCoins,
  getGiftDesc,
  getGiftEffectFilter,
  getGiftTitle,
  normalizeReeCoinsState,
  resolveGiftsList
} from '../lib/reeCoins';
import { isGiftItemUpgradableEffective } from '../lib/liveAdmin';
import { CollectiblePatternBg } from '../components/CollectiblePatternBg';

interface ReeCoinsViewProps {
  state: PersistedState;
  lang: LanguageCode;
  friends: FriendRecord[];
  limitedClaims?: Record<string, LimitedSupplyClaim[]>;
  effectiveCatalog?: GiftCatalogItem[];
  reeIdConnected: boolean;
  onCoinClick: () => { awarded: number; capped: boolean };
  onAntiBotCooldown: () => { strikes: number; cooldownSec: number; cooldownUntil: number };
  onClaimQuest: (questId: string, reward: number, cadence?: QuestCadence) => void;
  onRedeemPromo?: (code: string) => Promise<{ ok: boolean; message: string }>;
  onBuySelfGift: (gift: GiftCatalogItem, note: string) => boolean;
  onSendGiftToFriend: (peerUsername: string, gift: GiftCatalogItem, note: string) => Promise<boolean>;
  onOpenFriends: () => void;
  onOpenReeId: () => void;
}

interface FloatingTap {
  id: number;
  label: string;
  x: number;
  y: number;
  isCoin: boolean;
}

const CooldownNotice: React.FC<{
  cooldownUntil: number;
  guardNotice: string;
  lang: LanguageCode;
  onExpire?: () => void;
}> = React.memo(({ cooldownUntil, guardNotice, lang, onExpire }) => {
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const leftSec = Math.max(0, Math.ceil((cooldownUntil - nowTick) / 1000));

  useEffect(() => {
    if (!cooldownUntil || cooldownUntil <= Date.now()) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      const n = Date.now();
      setNowTick(n);
      if (n >= cooldownUntil) {
        onExpire?.();
        window.clearInterval(id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [cooldownUntil, onExpire]);

  if (leftSec <= 0 && !guardNotice) return null;
  return (
    <div style={{ fontSize: 12, color: 'var(--warning)', textAlign: 'center', fontWeight: 700 }}>
      <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
      {leftSec > 0
        ? tr(lang, {
            ru: `Отдохни ${leftSec} секунд`,
            uk: `Відпочинь ${leftSec} секунд`,
            en: `Rest ${leftSec} seconds`
          })
        : guardNotice}
    </div>
  );
});

export const ReeCoinsView: React.FC<ReeCoinsViewProps> = ({
  state,
  lang,
  friends,
  limitedClaims = {},
  effectiveCatalog,
  reeIdConnected,
  onCoinClick,
  onAntiBotCooldown,
  onClaimQuest,
  onRedeemPromo,
  onBuySelfGift,
  onSendGiftToFriend,
  onOpenFriends,
  onOpenReeId
}) => {
  const [dayRolloverKey, setDayRolloverKey] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  });
  useEffect(() => {
    let timerId: number | null = null;
    const scheduleNextMidnight = () => {
      const now = new Date();
      const nextMid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1);
      const delay = Math.max(1000, nextMid.getTime() - now.getTime());
      timerId = window.setTimeout(() => {
        const d = new Date();
        setDayRolloverKey(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
        scheduleNextMidnight();
      }, delay);
    };
    scheduleNextMidnight();
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);
  const handleCooldownExpire = useCallback(() => setGuardNotice(''), []);

  const coins = useMemo(() => normalizeReeCoinsState(state.reeCoins), [state.reeCoins, dayRolloverKey]);
  const [subTab, setSubTab] = useState<'clicker' | 'shop'>('clicker');
  const [questFilter, setQuestFilter] = useState<'all' | QuestCadence>('all');
  const [shopFilter, setShopFilter] = useState<'all' | 'realseals' | 'limited' | 'seals' | 'classics'>('all');
  const [flipSeq, setFlipSeq] = useState(0);
  const [floatingTaps, setFloatingTaps] = useState<FloatingTap[]>([]);
  const [antiBotGuard, setAntiBotGuard] = useState<{ xPct: number; yPct: number; reason: string } | null>(null);
  const [guardNotice, setGuardNotice] = useState('');
  const cooldownUntil = coins.antiBotCooldownUntil || 0;
  useEffect(() => {
    if (!cooldownUntil || cooldownUntil <= Date.now()) {
      setGuardNotice((prev) => (prev ? '' : prev));
    }
  }, [cooldownUntil]);
  const tapTimersRef = useRef<number[]>([]);
  useEffect(() => {
    return () => {
      for (const tid of tapTimersRef.current) window.clearTimeout(tid);
      tapTimersRef.current = [];
    };
  }, []);
  const lastTapMsRef = useRef<number>(0);
  const recentTapTimesRef = useRef<number[]>([]);
  const recentIntervalsRef = useRef<number[]>([]);
  const recentCoordsRef = useRef<{ x: number; y: number }[]>([]);
  const spamFlagsRef = useRef<number>(0);
  const [giftTargetModal, setGiftTargetModal] = useState<{
    gift: GiftCatalogItem;
    mode: 'friend' | 'self';
  } | null>(null);
  const [selectedFriend, setSelectedFriend] = useState<string>(friends[0]?.username || '');
  const [giftNote, setGiftNote] = useState('');
  const [sendingGift, setSendingGift] = useState(false);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [redeemingPromo, setRedeemingPromo] = useState(false);

  const catalog = useMemo(
    () => (Array.isArray(effectiveCatalog) ? effectiveCatalog : GIFT_CATALOG),
    [effectiveCatalog]
  );
  const realSealsCount = useMemo(() => catalog.filter((g) => g.category === 'realseals').length, [catalog]);
  const tilkaioCount = useMemo(() => catalog.filter((g) => g.category === 'seals').length, [catalog]);

  const clickProgress = coins.clickRemainder;
  const dailyRemaining = Math.max(0, DAILY_CLICKER_COIN_LIMIT - coins.dailyClickerEarned);
  const dailyCapped = dailyRemaining <= 0;

  const sentMessagesCount = useMemo(() => {
    const me = (state.reeId?.username || '').trim().toLowerCase();
    if (!me || !state.friendMessages) return 0;
    let count = 0;
    for (const msgs of Object.values(state.friendMessages)) {
      for (const m of msgs || []) {
        if (m.from.trim().toLowerCase() === me) count += 1;
      }
    }
    return count;
  }, [state.reeId?.username, state.friendMessages]);

  const questCards = useMemo(() => {
    const ctx = { coins, sentMessagesCount };
    return COIN_QUESTS.map((q) => {
      const current = Math.min(q.target, Math.max(0, q.getCurrent(state, ctx)));
      const claimed =
        q.cadence === 'daily'
          ? coins.claimedDailyQuests.includes(q.id)
          : q.cadence === 'weekly'
            ? (coins.claimedWeeklyQuests || []).includes(q.id)
            : coins.claimedQuests.includes(q.id);
      const ready = !claimed && current >= q.target;
      return { quest: q, current, claimed, ready };
    }).sort((a, b) => {
      if (a.ready !== b.ready) return a.ready ? -1 : 1;
      if (a.claimed !== b.claimed) return a.claimed ? 1 : -1;
      return 0;
    });
  }, [state, coins, sentMessagesCount]);

  const filteredQuests = useMemo(() => {
    if (questFilter === 'all') return questCards;
    return questCards.filter((item) => item.quest.cadence === questFilter);
  }, [questCards, questFilter]);

  const readyQuestsCount = useMemo(
    () => questCards.filter((q) => q.ready).length,
    [questCards]
  );

  const filteredGifts = useMemo(() => {
    if (shopFilter === 'all') return catalog;
    if (shopFilter === 'limited') return catalog.filter((g) => Boolean(g.limitedSupply) || g.category === 'limited');
    return catalog.filter((g) => g.category === shopFilter);
  }, [shopFilter, catalog]);

  const requireReeIdAuth = (): boolean => {
    if (reeIdConnected) return true;
    toast.info(
      tr(lang, {
        ru: 'Войдите в Ree ID, чтобы фармить коины, забирать задания и дарить подарки',
        uk: 'Увійдіть у Ree ID, щоб фармити коїни, забирати завдання та дарувати подарунки',
        en: 'Sign in to Ree ID to earn coins, claim quests, and buy or send gifts'
      })
    );
    onOpenReeId();
    return false;
  };

  const handleCoinTap = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!requireReeIdAuth()) return;
    if (antiBotGuard) return;
    const liveCooldownLeftSec = cooldownUntil > Date.now() ? Math.ceil((cooldownUntil - Date.now()) / 1000) : 0;
    if (liveCooldownLeftSec > 0) {
      setGuardNotice(
        tr(lang, {
          ru: `Отдохни ${liveCooldownLeftSec} секунд`,
          uk: `Відпочинь ${liveCooldownLeftSec} секунд`,
          en: `Rest ${liveCooldownLeftSec} seconds`
        })
      );
      return;
    }

    // 1. Block synthetic JS .click() completely
    if (!e.isTrusted) {
      spamFlagsRef.current += 1;
      setGuardNotice(
        tr(lang, {
          ru: 'Похоже на автокликер',
          uk: 'Схоже на автоклікер',
          en: 'Looks like an autoclicker'
        })
      );
      if (spamFlagsRef.current >= 2) {
        spamFlagsRef.current = 0;
        const { cooldownSec } = onAntiBotCooldown();
        setAntiBotGuard({
          xPct: 18 + Math.floor(Math.random() * 64),
          yPct: 22 + Math.floor(Math.random() * 54),
          reason: tr(lang, {
            ru: `Похоже на автокликер (${cooldownSec}с) — нажми на тюленчика!`,
            uk: `Схоже на автоклікер (${cooldownSec}с) — натисни на тюленчика!`,
            en: `Looks like an autoclicker (${cooldownSec}s) — click the seal!`
          })
        });
      }
      return;
    }

    const now = performance.now();
    const dt = lastTapMsRef.current ? now - lastTapMsRef.current : 250;
    lastTapMsRef.current = now;

    // 2. Enforce human CPS limit (max 14 clicks/sec, min 62ms interval)
    const win1s = recentTapTimesRef.current.filter((t) => now - t < 1000);
    if (dt < 62 || win1s.length >= 14) {
      spamFlagsRef.current += 1;
      setGuardNotice(
        tr(lang, {
          ru: 'Похоже на автокликер',
          uk: 'Схоже на автоклікер',
          en: 'Looks like an autoclicker'
        })
      );
      if (spamFlagsRef.current >= 5) {
        spamFlagsRef.current = 0;
        const { cooldownSec } = onAntiBotCooldown();
        setAntiBotGuard({
          xPct: 18 + Math.floor(Math.random() * 64),
          yPct: 22 + Math.floor(Math.random() * 54),
          reason: tr(lang, {
            ru: `Похоже на автокликер (${cooldownSec}с) — нажми на тюленчика!`,
            uk: `Схоже на автоклікер (${cooldownSec}с) — натисни на тюленчика!`,
            en: `Looks like an autoclicker (${cooldownSec}s) — click the seal!`
          })
        });
      }
      return;
    }

    recentTapTimesRef.current = [...win1s, now];
    const intervals = [...recentIntervalsRef.current.slice(-9), dt];
    recentIntervalsRef.current = intervals;
    const coords = [...recentCoordsRef.current.slice(-9), { x: e.clientX, y: e.clientY }];
    recentCoordsRef.current = coords;

    // 3. Detect robotic constant-interval + zero-jitter autoclicker pattern
    if (intervals.length >= 9 && coords.length >= 9) {
      const spanDt = Math.max(...intervals) - Math.min(...intervals);
      const xs = coords.map((c) => c.x);
      const ys = coords.map((c) => c.y);
      const spanDist = Math.max(...xs) - Math.min(...xs) + (Math.max(...ys) - Math.min(...ys));
      if (spanDt <= 5 && spanDist <= 2) {
        spamFlagsRef.current = 0;
        recentTapTimesRef.current = [];
        recentIntervalsRef.current = [];
        recentCoordsRef.current = [];
        lastTapMsRef.current = 0;
        const { cooldownSec } = onAntiBotCooldown();
        setAntiBotGuard({
          xPct: 18 + Math.floor(Math.random() * 64),
          yPct: 22 + Math.floor(Math.random() * 54),
          reason: tr(lang, {
            ru: `Похоже на автокликер (${cooldownSec}с) — нажми на тюленчика!`,
            uk: `Схоже на автоклікер (${cooldownSec}с) — натисни на тюленчика!`,
            en: `Looks like an autoclicker (${cooldownSec}s) — click the seal!`
          })
        });
        return;
      }
    }

    if (guardNotice) setGuardNotice('');
    spamFlagsRef.current = Math.max(0, spamFlagsRef.current - 1);
    setFlipSeq((prev) => prev + 1);
    const res = onCoinClick();

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX ? e.clientX - rect.left : rect.width / 2;
    const relY = e.clientY ? e.clientY - rect.top : rect.height / 2;
    const id = Date.now() + Math.random();
    const label = res.awarded > 0 ? `+${res.awarded}` : res.capped ? `${DAILY_CLICKER_COIN_LIMIT}/${DAILY_CLICKER_COIN_LIMIT}` : '+1/5';
    setFloatingTaps((prev) => [
      ...prev.slice(-5),
      { id, label, x: relX, y: relY, isCoin: res.awarded > 0 }
    ]);
    const tid = window.setTimeout(() => {
      tapTimersRef.current = tapTimersRef.current.filter((t) => t !== tid);
      setFloatingTaps((prev) => prev.filter((item) => item.id !== id));
    }, 650);
    tapTimersRef.current.push(tid);
  };

  const handleOpenGiftModal = (gift: GiftCatalogItem, mode: 'friend' | 'self') => {
    if (!requireReeIdAuth()) return;
    if (mode === 'friend' && friends.length === 0) {
      toast.info(
        tr(lang, {
          ru: 'Сначала добавьте друга во вкладке «Друзья», чтобы дарить подарки в чат.',
          uk: 'Спочатку додайте друга у вкладці «Друзі».',
          en: 'Add a friend in Friends first to send gifts.'
        })
      );
      onOpenFriends();
      return;
    }
    setSelectedFriend((prev) => (friends.some((f) => f.username === prev) ? prev : friends[0]?.username || ''));
    setGiftNote('');
    setGiftTargetModal({ gift, mode });
  };

  const liveModalGift = useMemo(() => {
    if (!giftTargetModal) return null;
    return catalog.find((g) => g.id === giftTargetModal.gift.id) || giftTargetModal.gift;
  }, [giftTargetModal, catalog]);

  const handleConfirmGiftModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!giftTargetModal || !liveModalGift || sendingGift) return;
    const { mode } = giftTargetModal;
    const gift = liveModalGift;
    const noteClean = giftNote.trim().slice(0, 140);
    if (gift.limitedSupply) {
      const claimedCount = (limitedClaims[gift.id] || []).length;
      if (claimedCount >= gift.limitedSupply) {
        toast.error(
          tr(lang, {
            ru: `Тираж «${getGiftTitle(gift, lang)}» (${gift.limitedSupply}/${gift.limitedSupply}) полностью раскуплен!`,
            uk: `Тираж «${getGiftTitle(gift, lang)}» розпродано!`,
            en: `"${getGiftTitle(gift, lang)}" is sold out!`
          })
        );
        return;
      }
    }
    if (coins.balance < gift.price) {
      toast.error(
        tr(lang, {
          ru: `Недостаточно Ree Коинов (нужно ${gift.price})`,
          uk: `Недостатньо Ree Коїнів (потрібно ${gift.price})`,
          en: `Not enough Ree Coins (need ${gift.price})`
        })
      );
      return;
    }

    if (mode === 'self') {
      const ok = onBuySelfGift(gift, noteClean);
      if (ok) {
        toast.success(
          tr(lang, {
            ru: `Подарок «${getGiftTitle(gift, lang)}» добавлен в ваш профиль Ree ID!`,
            uk: `Подарунок «${getGiftTitle(gift, lang)}» додано у ваш профіль Ree ID!`,
            en: `"${getGiftTitle(gift, lang)}" added to your Ree ID profile!`
          })
        );
        setGiftTargetModal(null);
      }
      return;
    }

    if (!selectedFriend) return;
    setSendingGift(true);
    try {
      const ok = await onSendGiftToFriend(selectedFriend, gift, noteClean);
      if (ok) {
        toast.success(
          tr(lang, {
            ru: `Подарок «${getGiftTitle(gift, lang)}» отправлен @${selectedFriend}!`,
            uk: `Подарунок «${getGiftTitle(gift, lang)}» надіслано @${selectedFriend}!`,
            en: `Gift "${getGiftTitle(gift, lang)}" sent to @${selectedFriend}!`
          })
        );
        setGiftTargetModal(null);
      }
    } finally {
      setSendingGift(false);
    }
  };

  const myGifts: ReceivedGift[] = resolveGiftsList(state.reeId?.gifts, state.receivedGifts);

  const rarityLabel = (rarity: GiftCatalogItem['rarity']) => {
    if (rarity === 'legendary') return tr(lang, { ru: 'Легендарный', uk: 'Легендарний', en: 'Legendary' });
    if (rarity === 'epic') return tr(lang, { ru: 'Эпический', uk: 'Епічний', en: 'Epic' });
    if (rarity === 'rare') return tr(lang, { ru: 'Редкий', uk: 'Рідкісний', en: 'Rare' });
    return tr(lang, { ru: 'Обычный', uk: 'Звичайний', en: 'Common' });
  };

  return (
    <div className="view-container">
      {!reeIdConnected && (
        <div
          className="panel"
          style={{
            padding: '12px 16px',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            borderColor: 'rgba(138, 206, 0, 0.32)',
            background: 'rgba(138, 206, 0, 0.08)'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
            <Coins size={18} style={{ color: 'var(--lime)', flexShrink: 0 }} />
            <span>
              {tr(lang, {
                ru: 'Просмотр доступен всем — чтобы фармить Ree Коины, забирать задания и покупать подарки, войдите в Ree ID.',
                uk: 'Перегляд доступний усім — щоб фармити Ree Коїни, забирати завдання та купувати подарунки, увійдіть у Ree ID.',
                en: 'Preview mode — sign in to Ree ID to earn Ree Coins, claim quests, and buy or send gifts.'
              })}
            </span>
          </div>
          <button type="button" className="btn btn-primary" style={{ height: 32, fontSize: 12.5 }} onClick={onOpenReeId}>
            {tr(lang, { ru: 'Войти в Ree ID', uk: 'Увійти в Ree ID', en: 'Sign in to Ree ID' })}
          </button>
        </div>
      )}
      <header className="page-header ree-coins-header">
        <div className="page-title-group">
          <h1 className="page-title">
            {tr(lang, {
              ru: 'Ree Коины',
              uk: 'Ree Коїни',
              en: 'Ree Coins'
            })}
          </h1>
          <p className="page-subtitle">
            {tr(lang, {
              ru: 'Фармите Ree Коины в кликере и заданиях, покупайте тюленчиков и подарки и дарите друзьям в чатах.',
              uk: 'Фарміть Ree Коїни у клікері та завданнях, купуйте тюленчиків і даруйте друзям у чатах.',
              en: 'Earn Ree Coins via clicker & quests, collect seals and gifts, and send them to friends.'
            })}
          </p>
        </div>

        <div className="ree-coins-balance-row">
          <div className="ree-coins-balance-card">
            <img src="./coins/ree-coin-front.png" alt="Ree Coin R" className="ree-coin-mini-img" />
            <div>
              <div className="ree-coins-balance-value tabular">{formatReeCoins(coins.balance)}</div>
              <div className="ree-coins-balance-caption">{tr(lang, { ru: 'Ree Коинов', uk: 'Ree Коїнів', en: 'Ree Coins' })}</div>
            </div>
          </div>

          <button type="button" className="btn btn-secondary" onClick={onOpenReeId}>
            <Gift size={14} style={{ color: 'var(--lime)' }} />
            <span>
              {tr(lang, {
                ru: `Профиль (${myGifts.length})`,
                uk: `Профіль (${myGifts.length})`,
                en: `Profile (${myGifts.length})`
              })}
            </span>
          </button>
        </div>
      </header>

      {/* Sub-navigation: Clicker + Quests | Gift Shop + Promo */}
      <div className="ree-coins-tabs" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className={`btn ${subTab === 'clicker' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('clicker')}
          >
            <Coins size={14} />
            <span>
              {tr(lang, {
                ru: 'Кликер и Задания',
                uk: 'Клікер і Завдання',
                en: 'Clicker & Quests'
              })}
            </span>
            {readyQuestsCount > 0 && <span className="ree-coins-tab-dot">{readyQuestsCount}</span>}
          </button>

          <button
            type="button"
            className={`btn ${subTab === 'shop' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubTab('shop')}
          >
            <Gift size={14} />
            <span>
              {tr(lang, {
                ru: `Магазин подарков (${catalog.length})`,
                uk: `Магазин подарунків (${catalog.length})`,
                en: `Gift Shop (${catalog.length})`
              })}
            </span>
          </button>
        </div>

        {onRedeemPromo && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!requireReeIdAuth()) return;
              const clean = promoCodeInput.trim();
              if (!clean || redeemingPromo) return;
              setRedeemingPromo(true);
              try {
                const res = await onRedeemPromo(clean);
                if (res.ok) {
                  toast.success(res.message);
                  setPromoCodeInput('');
                } else {
                  toast.error(res.message);
                }
              } finally {
                setRedeemingPromo(false);
              }
            }}
            style={{ display: 'flex', gap: 6, alignItems: 'center' }}
          >
            <input
              type="text"
              className="input mono"
              value={promoCodeInput}
              onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
              placeholder={tr(lang, { ru: 'Промокод…', uk: 'Промокод…', en: 'Promo code…' })}
              style={{ height: 34, width: 155, fontSize: 12 }}
            />
            <button
              type="submit"
              className="btn btn-lime-soft"
              style={{ height: 34, fontSize: 12 }}
              disabled={redeemingPromo || !promoCodeInput.trim()}
            >
              <Sparkles size={13} />
              <span>{redeemingPromo ? '…' : tr(lang, { ru: 'Активировать', uk: 'Активувати', en: 'Redeem' })}</span>
            </button>
          </form>
        )}
      </div>

      {subTab === 'clicker' ? (
        <div className="ree-coins-workspace">
          {/* Interactive 3D Seal Coin Clicker */}
          <section className="panel ree-clicker-panel">
            <div className="ree-clicker-top-meta">
              <span className="spec-chip lime">
                {tr(lang, {
                  ru: `${CLICKS_PER_COIN} кликов = +1 коин`,
                  uk: `${CLICKS_PER_COIN} кліків = +1 коїн`,
                  en: `${CLICKS_PER_COIN} clicks = +1 coin`
                })}
              </span>
              <span className={`spec-chip tabular ${dailyCapped ? 'warning' : ''}`}>
                {tr(lang, {
                  ru: `Лимит дня: ${coins.dailyClickerEarned} / ${DAILY_CLICKER_COIN_LIMIT}`,
                  uk: `Ліміт дня: ${coins.dailyClickerEarned} / ${DAILY_CLICKER_COIN_LIMIT}`,
                  en: `Daily cap: ${coins.dailyClickerEarned} / ${DAILY_CLICKER_COIN_LIMIT}`
                })}
              </span>
            </div>

            <div className="ree-coin-stage" style={{ position: 'relative' }}>
              {antiBotGuard ? (
                <div className="ree-antibot-box">
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--warning)', textAlign: 'center', marginBottom: 8 }}>
                    {antiBotGuard.reason}
                  </div>
                  <div className="ree-antibot-arena">
                    <button
                      type="button"
                      className="ree-antibot-target"
                      style={{ left: `${antiBotGuard.xPct}%`, top: `${antiBotGuard.yPct}%` }}
                      onClick={(ev) => {
                        if (!ev.isTrusted) return;
                        setAntiBotGuard(null);
                        const remSec = Math.max(0, Math.ceil((cooldownUntil - Date.now()) / 1000));
                        if (remSec > 0) {
                          const msg = tr(lang, {
                            ru: `Отдохни ${remSec} секунд`,
                            uk: `Відпочинь ${remSec} секунд`,
                            en: `Rest ${remSec} seconds`
                          });
                          setGuardNotice(msg);
                          toast.warning(msg);
                        }
                        spamFlagsRef.current = 0;
                        lastTapMsRef.current = 0;
                        recentTapTimesRef.current = [];
                        recentIntervalsRef.current = [];
                        recentCoordsRef.current = [];
                      }}
                    >
                      <img src="./seals/orig.png" alt="Verify" style={{ width: 42, height: 42, objectFit: 'contain' }} />
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="ree-coin-button"
                  onClick={handleCoinTap}
                  aria-label={tr(lang, { ru: 'Кликнуть Ree Коин', uk: 'Клікнути Ree Коїн', en: 'Click Ree Coin' })}
                >
                  <div
                    className="ree-coin-3d"
                    style={{
                      transform: `rotateY(${flipSeq * 360}deg)`,
                      transition: 'transform 0.52s cubic-bezier(0.22, 1, 0.36, 1)'
                    }}
                  >
                    <img
                      src="./coins/ree-coin-front.png"
                      alt="Ree Coin R"
                      className="ree-coin-face ree-coin-face-front"
                      draggable={false}
                    />
                    <img
                      src="./coins/ree-coin-back.png"
                      alt="Ree Coin Seal"
                      className="ree-coin-face ree-coin-face-back"
                      draggable={false}
                    />
                  </div>

                  {floatingTaps.map((tap) => (
                    <span
                      key={tap.id}
                      className={`ree-coin-float ${tap.isCoin ? 'is-coin' : ''}`}
                      style={{ left: tap.x, top: tap.y }}
                    >
                      {tap.label}
                    </span>
                  ))}
                </button>
              )}
            </div>

            <CooldownNotice
              cooldownUntil={cooldownUntil}
              guardNotice={guardNotice}
              lang={lang}
              onExpire={handleCooldownExpire}
            />

            {/* 5-click charging pips */}
            <div className="ree-clicker-meter">
              <div className="ree-clicker-pips">
                {Array.from({ length: CLICKS_PER_COIN }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`ree-clicker-pip ${idx < clickProgress ? 'filled' : ''}`}
                  />
                ))}
              </div>
              <div className="panel-meta tabular" style={{ fontSize: 12 }}>
                {dailyCapped
                  ? tr(lang, {
                      ru: 'Лимит 500 коинов в кликере на сегодня достигнут — дальше только за задания!',
                      uk: 'Ліміт 500 коїнів на сьогодні вичерпано — далі тільки за завдання!',
                      en: '500/500 daily clicker cap reached — earn more via quests!'
                    })
                  : tr(lang, {
                      ru: `До следующего коина: ${CLICKS_PER_COIN - clickProgress} клик(а) · Всего кликов: ${formatReeCoins(coins.totalClicks)}`,
                      uk: `До наступного коїна: ${CLICKS_PER_COIN - clickProgress} клік(и) · Усього кліків: ${formatReeCoins(coins.totalClicks)}`,
                      en: `${CLICKS_PER_COIN - clickProgress} click(s) to +1 coin · Total clicks: ${formatReeCoins(coins.totalClicks)}`
                    })}
              </div>

              <div className="ree-daily-cap-track">
                <div
                  className="ree-daily-cap-fill"
                  style={{ width: `${Math.min(100, Math.round((coins.dailyClickerEarned / DAILY_CLICKER_COIN_LIMIT) * 100))}%` }}
                />
              </div>
            </div>
          </section>

          {/* Quests Board */}
          <section className="panel ree-quests-panel">
            <div className="panel-header">
              <div>
                <h2 className="panel-title">
                  {tr(lang, { ru: 'Задания для заработка', uk: 'Завдання для заробітку', en: 'Coin Quests' })}
                </h2>
                <div className="panel-meta">
                  {tr(lang, {
                    ru: 'Награды начисляются сверх дневного лимита кликера.',
                    uk: 'Нагороди нараховуються понад денний ліміт клікера.',
                    en: 'Quest rewards bypass the daily clicker limit.'
                  })}
                </div>
              </div>
              <Trophy size={18} style={{ color: 'var(--lime)' }} />
            </div>

            <div className="ree-shop-filters" style={{ marginBottom: 4 }}>
              {(
                [
                  { id: 'all', ru: `Все (${questCards.length})`, uk: `Усі (${questCards.length})`, en: `All (${questCards.length})` },
                  { id: 'daily', ru: 'Дневные', uk: 'Денні', en: 'Daily' },
                  { id: 'weekly', ru: 'Недельные', uk: 'Тижневі', en: 'Weekly' },
                  { id: 'milestone', ru: 'Одноразовые', uk: 'Одноразові', en: 'One-time' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`btn ${questFilter === tab.id ? 'btn-primary' : 'btn-secondary'}`}
                  style={{ height: 28, fontSize: 11.5, padding: '0 10px' }}
                  onClick={() => setQuestFilter(tab.id)}
                >
                  {tr(lang, { ru: tab.ru, uk: tab.uk, en: tab.en })}
                </button>
              ))}
            </div>

            <div className="ree-quests-list">
              {filteredQuests.map(({ quest, current, claimed, ready }) => {
                const title = tr(lang, { ru: quest.titleRu, uk: quest.titleUk, en: quest.titleEn });
                const desc = tr(lang, { ru: quest.descRu, uk: quest.descUk, en: quest.descEn });
                const pct = Math.min(100, Math.round((current / quest.target) * 100));
                return (
                  <div
                    key={quest.id}
                    className={`ree-quest-card ${ready ? 'is-ready' : ''} ${claimed ? 'is-claimed' : ''}`}
                  >
                    <div className="ree-quest-main">
                      <div className="ree-quest-title-row">
                        <span className="ree-quest-title">{title}</span>
                        {quest.cadence === 'daily' && (
                          <span className="spec-chip lime" style={{ fontSize: 10, padding: '1px 6px' }}>
                            {tr(lang, { ru: 'Дневное', uk: 'Денне', en: 'Daily' })}
                          </span>
                        )}
                        {quest.cadence === 'weekly' && (
                          <span className="spec-chip accent" style={{ fontSize: 10, padding: '1px 6px' }}>
                            {tr(lang, { ru: 'Недельное', uk: 'Тижневе', en: 'Weekly' })}
                          </span>
                        )}
                      </div>
                      <div className="panel-meta" style={{ fontSize: 12 }}>{desc}</div>
                      <div className="ree-quest-progress-row">
                        <div className="ree-quest-bar">
                          <div className="ree-quest-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="mono tabular" style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                          {current}/{quest.target}
                        </span>
                      </div>
                    </div>

                    <div className="ree-quest-action">
                      <span className="ree-quest-reward tabular">
                        <img src="./coins/ree-coin-front.png" alt="" style={{ width: 15, height: 15 }} />
                        +{quest.reward}
                      </span>
                      {claimed ? (
                        <span className="spec-chip" style={{ fontSize: 11 }}>
                          <Check size={11} style={{ marginRight: 3, color: 'var(--lime)' }} />
                          {tr(lang, { ru: 'Получено', uk: 'Отримано', en: 'Claimed' })}
                        </span>
                      ) : ready ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ height: 30, fontSize: 12 }}
                          onClick={() => {
                            if (!requireReeIdAuth()) return;
                            onClaimQuest(quest.id, quest.reward, quest.cadence);
                            toast.success(`+${quest.reward} ${tr(lang, { ru: 'Ree Коинов', uk: 'Ree Коїнів', en: 'Ree Coins' })}!`);
                          }}
                        >
                          <Sparkles size={12} />
                          <span>{tr(lang, { ru: 'Забрать', uk: 'Забрати', en: 'Claim' })}</span>
                        </button>
                      ) : (
                        <span className="panel-meta" style={{ fontSize: 11 }}>
                          {tr(lang, { ru: 'В процессе', uk: 'У процесі', en: 'In progress' })}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      ) : (
        <div className="ree-shop-wrap">
          <div className="ree-shop-filters">
            <button
              type="button"
              className={`btn ${shopFilter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ height: 32, fontSize: 12.5 }}
              onClick={() => setShopFilter('all')}
            >
              {tr(lang, { ru: 'Все подарки', uk: 'Усі подарунки', en: 'All Gifts' })}
            </button>
            <button
              type="button"
              className={`btn ${shopFilter === 'realseals' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ height: 32, fontSize: 12.5 }}
              onClick={() => setShopFilter('realseals')}
            >
              {tr(lang, { ru: `Тюленчики (${realSealsCount})`, uk: `Тюленчики (${realSealsCount})`, en: `Seals (${realSealsCount})` })}
            </button>
            <button
              type="button"
              className={`btn ${shopFilter === 'limited' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ height: 32, fontSize: 12.5 }}
              onClick={() => setShopFilter('limited')}
            >
              {tr(lang, { ru: 'Лимитированные', uk: 'Лімітовані', en: 'Limited' })}
            </button>
            <button
              type="button"
              className={`btn ${shopFilter === 'seals' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ height: 32, fontSize: 12.5 }}
              onClick={() => setShopFilter('seals')}
            >
              {tr(lang, { ru: `Тилкайо (${tilkaioCount})`, uk: `Тілкайо (${tilkaioCount})`, en: `Tilkaio (${tilkaioCount})` })}
            </button>
            <button
              type="button"
              className={`btn ${shopFilter === 'classics' ? 'btn-primary' : 'btn-secondary'}`}
              style={{ height: 32, fontSize: 12.5 }}
              onClick={() => setShopFilter('classics')}
            >
              {tr(lang, { ru: 'Классика (цветы, кольца)', uk: 'Класика (квіти, каблучки)', en: 'Classics' })}
            </button>
          </div>

          <div className="ree-gift-grid">
            {filteredGifts.map((gift) => {
              const claimedCount = (limitedClaims[gift.id] || []).length;
              const remaining = gift.limitedSupply ? Math.max(0, gift.limitedSupply - claimedCount) : null;
              const soldOut = remaining !== null && remaining <= 0;
              const canAfford = coins.balance >= gift.price && !soldOut;
              const giftEffectCss = getGiftEffectFilter(gift.effectStyle, gift.accentColor);
              return (
                <article key={gift.id} className={`panel ree-gift-card rarity-${gift.rarity}`}>
                  <div className="ree-gift-card-top">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <span className={`spec-chip rarity-chip-${gift.rarity}`} style={{ fontSize: 10.5 }}>
                        {rarityLabel(gift.rarity)}
                      </span>
                      {gift.limitedSupply && (
                        <span className={`spec-chip tabular ${soldOut ? 'warning' : 'lime'}`} style={{ fontSize: 10 }}>
                          {soldOut
                            ? tr(lang, { ru: `0/${gift.limitedSupply}`, uk: `0/${gift.limitedSupply}`, en: 'SOLD' })
                            : `${remaining}/${gift.limitedSupply}`}
                        </span>
                      )}
                    </div>
                    <span className="ree-gift-price tabular">
                      <img src="./coins/ree-coin-front.png" alt="" style={{ width: 15, height: 15 }} />
                      {formatReeCoins(gift.price)}
                    </span>
                  </div>

                  <div
                    className="ree-gift-art-stage"
                    style={{
                      position: 'relative',
                      overflow: 'hidden',
                      ['--gift-accent' as string]: gift.accentColor,
                      ...(gift.cardBg ? { background: gift.cardBg } : {})
                    }}
                  >
                    {gift.patternGlyph && gift.patternGlyph !== 'none' && (
                      <CollectiblePatternBg glyph={gift.patternGlyph} compact />
                    )}
                    {gift.imageUrl ? (
                      <img
                        src={gift.imageUrl}
                        alt={getGiftTitle(gift, lang)}
                        className="ree-gift-img"
                        loading="lazy"
                        decoding="async"
                        style={{
                          position: 'relative',
                          zIndex: 1,
                          ...(giftEffectCss ? { filter: giftEffectCss } : {})
                        }}
                      />
                    ) : (
                      <span className="ree-gift-emoji" style={{ position: 'relative', zIndex: 1 }}>{gift.emoji}</span>
                    )}
                  </div>

                  <div className="ree-gift-info">
                    <div className="ree-gift-name" style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                      <span>{getGiftTitle(gift, lang)}</span>
                      {isGiftItemUpgradableEffective(gift) && (
                        <span
                          className="spec-chip accent"
                          style={{ fontSize: 9.5, padding: '0 5px' }}
                          title={tr(lang, { ru: 'Этот подарок можно улучшить в коллекционный в профиле Ree ID', uk: 'Можна покращити у профілі', en: 'Upgradable in Ree ID' })}
                        >
                          ✦ {tr(lang, { ru: 'Апгрейд', uk: 'Апгрейд', en: 'Upgradable' })}
                        </span>
                      )}
                    </div>
                    <div className="panel-meta" style={{ fontSize: 12 }}>{getGiftDesc(gift, lang)}</div>
                  </div>

                  <div className="ree-gift-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1, height: 32, fontSize: 12 }}
                      disabled={!canAfford}
                      onClick={() => handleOpenGiftModal(gift, 'friend')}
                    >
                      <Send size={12} />
                      <span>
                        {soldOut
                          ? tr(lang, { ru: 'Распродано', uk: 'Розпродано', en: 'Sold out' })
                          : tr(lang, { ru: 'Подарить', uk: 'Подарувати', en: 'Gift friend' })}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, fontSize: 12 }}
                      disabled={!canAfford}
                      onClick={() => handleOpenGiftModal(gift, 'self')}
                      title={tr(lang, { ru: 'Купить в свой профиль Ree ID', uk: 'Купити у свій профіль', en: 'Buy for my Ree ID' })}
                    >
                      <Heart size={12} />
                      <span>{tr(lang, { ru: 'Себе', uk: 'Собі', en: 'Self' })}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Gift Composer Modal with Signature Note */}
      {giftTargetModal && liveModalGift && createPortal(
        <div className="modal-backdrop" onClick={() => setGiftTargetModal(null)}>
          <form className="modal-card" style={{ maxWidth: 440 }} onSubmit={handleConfirmGiftModal} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Gift size={18} style={{ color: 'var(--lime)' }} />
                <h2 className="modal-title">
                  {giftTargetModal.mode === 'friend'
                    ? tr(lang, { ru: 'Отправить подарок другу', uk: 'Надіслати подарунок другу', en: 'Send Gift to Friend' })
                    : tr(lang, { ru: 'Добавить подарок в профиль', uk: 'Додати подарунок у профіль', en: 'Collect Gift' })}
                </h2>
              </div>
              <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 8px' }} onClick={() => setGiftTargetModal(null)}>
                <X size={15} />
              </button>
            </div>

            <div className="ree-gift-modal-preview">
              {liveModalGift.imageUrl ? (
                <img src={liveModalGift.imageUrl} alt="" style={{ width: 64, height: 64, objectFit: 'contain' }} />
              ) : (
                <span style={{ fontSize: 44 }}>{liveModalGift.emoji}</span>
              )}
              <div>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{getGiftTitle(liveModalGift, lang)}</div>
                <div className="panel-meta tabular" style={{ fontSize: 12.5 }}>
                  {formatReeCoins(liveModalGift.price)} {tr(lang, { ru: 'Ree Коинов', uk: 'Ree Коїнів', en: 'Ree Coins' })}
                </div>
              </div>
            </div>

            {giftTargetModal.mode === 'friend' && (
              <div className="field" style={{ marginTop: 12 }}>
                <label className="field-label">
                  {tr(lang, { ru: 'Получатель (в чате друзей)', uk: 'Отримувач', en: 'Recipient' })}
                </label>
                {!reeIdConnected ? (
                  <div className="panel-meta" style={{ color: 'var(--warning)' }}>
                    <Lock size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                    {tr(lang, { ru: 'Войдите в Ree ID для отправки подарков в чат', uk: 'Увійдіть у Ree ID', en: 'Sign into Ree ID first' })}
                  </div>
                ) : (
                  <select className="select" value={selectedFriend} onChange={(e) => setSelectedFriend(e.target.value)}>
                    {friends.map((f) => (
                      <option key={f.username} value={f.username}>
                        @{f.username} ({f.displayName})
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            <div className="field" style={{ marginTop: 12 }}>
              <label className="field-label">
                {tr(lang, { ru: 'Подпись к подарку (необязательно)', uk: 'Підпис до подарунка', en: 'Gift signature (optional)' })}
              </label>
              <textarea
                className="input"
                rows={2}
                maxLength={140}
                value={giftNote}
                onChange={(e) => setGiftNote(e.target.value)}
                placeholder={tr(lang, { ru: 'Например: Лучшему тиммейту за клатч!', uk: 'Наприклад: Найкращому тіммейту!', en: 'e.g. For an awesome teammate!' })}
                style={{ height: 'auto', padding: '8px 10px', resize: 'none' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setGiftTargetModal(null)}>
                {tr(lang, { ru: 'Отмена', uk: 'Скасувати', en: 'Cancel' })}
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={sendingGift || (giftTargetModal.mode === 'friend' && (!reeIdConnected || !selectedFriend))}
              >
                <Gift size={13} />
                <span>
                  {sendingGift
                    ? '...'
                    : tr(lang, {
                        ru: `Подтвердить (${formatReeCoins(liveModalGift.price)})`,
                        uk: `Підтвердити (${formatReeCoins(liveModalGift.price)})`,
                        en: `Confirm (${formatReeCoins(liveModalGift.price)})`
                      })}
                </span>
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}
    </div>
  );
};
