import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  Bug,
  Check,
  Coins,
  Copy,
  Crown,
  DollarSign,
  ExternalLink,
  Eye,
  FolderOpen,
  Gift,
  Heart,
  ImagePlus,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  Shield,
  Skull,
  Sparkles,
  Tag,
  Terminal,
  Ticket,
  Trash2
} from 'lucide-react';
import { toast } from 'sonner';
import { tr } from '../lib/i18n';
import {
  GiftCatalogItem,
  LanguageCode,
  LivePromoCode,
  LiveStoreConfig,
  PersistedState,
  ReeIdProfile
} from '../types/launcher';
import { OWNER_BADGES, OWNER_MS_HANDLE } from '../lib/admin';
import { GRANTABLE_EXTRA_BADGES } from '../lib/achievements';
import { createGrantCode } from '../lib/grants';
import { GIFT_CATALOG, formatReeCoins, getGiftDesc, getGiftEffectFilter, getGiftTitle, normalizeReeCoinsState } from '../lib/reeCoins';
import {
  DEFAULT_LIVE_STORE_CONFIG,
  PromoUsageSummary,
  fetchPromoClaimStats,
  getEffectiveGiftCatalog,
  isGiftItemUpgradableEffective,
  sendAdminGiftDrop
} from '../lib/liveAdmin';
import { downscaleImageDataUrl } from '../lib/friendsRelay';
import { callReitWorker } from '../lib/workerConfig';
import { CollectiblePatternBg } from '../components/CollectiblePatternBg';

const ADMIN_BG_PRESETS: { id: string; label: string; gradient: string; accent: string }[] = [
  { id: 'default', label: 'Стандарт (акцент)', gradient: '', accent: '#8ACE00' },
  { id: 'obsidian', label: 'Ночной Обсидиан', gradient: 'radial-gradient(circle at 30% 20%, #3b2667 0%, #171324 72%)', accent: '#892CDC' },
  { id: 'lime', label: 'Кислотный Лайм', gradient: 'radial-gradient(circle at 25% 20%, #5a8c00 0%, #162409 78%)', accent: '#8ACE00' },
  { id: 'aurora', label: 'Северное Сияние', gradient: 'linear-gradient(135deg, #0ea5e9 0%, #4c1d95 55%, #16a34a 100%)', accent: '#38BDF8' },
  { id: 'crimson', label: 'Кровавый Закат', gradient: 'linear-gradient(135deg, #e11d48 0%, #3b0a24 100%)', accent: '#F43F5E' },
  { id: 'gold', label: 'Слиток Золота', gradient: 'linear-gradient(135deg, #ca8a04 0%, #422006 100%)', accent: '#FACC15' }
];

const ADMIN_PATTERN_OPTIONS: { glyph: string; label: string }[] = [
  { glyph: 'none', label: 'Без узора' },
  { glyph: '✦', label: 'Искры' },
  { glyph: '🌙', label: 'Полумесяц' },
  { glyph: '⚡', label: 'Молния' },
  { glyph: '❄', label: 'Снежинки' },
  { glyph: '🔥', label: 'Пламя' },
  { glyph: '🍀', label: 'Клевер' },
  { glyph: '💎', label: 'Кристалл' },
  { glyph: '👑', label: 'Корона' }
];

const ADMIN_EFFECT_OPTIONS: { id: 'none' | 'glow' | 'neon' | 'gold' | 'holo'; label: string }[] = [
  { id: 'none', label: 'Без эффекта' },
  { id: 'glow', label: 'Мягкое свечение' },
  { id: 'neon', label: 'Неон-ореол' },
  { id: 'gold', label: 'Золотой отблеск' },
  { id: 'holo', label: 'Голограмма' }
];

/**
 * Browser-canvas flood-fill background remover (cuts white/solid backdrop + interior holes cleanly into PNG).
 */
function removeBackdropAndCropPng(rawDataUrl: string, tolerance = 32): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxIn = 384;
      const sc = Math.min(1, maxIn / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(8, Math.round(img.width * sc));
      const h = Math.max(8, Math.round(img.height * sc));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;

      // Skip if edges are already transparent PNG
      const cornerOffsets = [0, (w - 1) * 4, (h - 1) * w * 4, (w * h - 1) * 4];
      const alreadyTransparent = cornerOffsets.every((off) => d[off + 3] < 20);
      if (!alreadyTransparent) {
        const cornerSeeds = cornerOffsets
          .filter((off) => d[off + 3] >= 20)
          .map((off) => [d[off], d[off + 1], d[off + 2]] as const);
        const visited = new Uint8Array(w * h);
        const queue: number[] = [];
        const isBg = (off: number) =>
          d[off + 3] < 24 ||
          cornerSeeds.some(
            ([r, g, b]) =>
              Math.max(Math.abs(d[off] - r), Math.abs(d[off + 1] - g), Math.abs(d[off + 2] - b)) <= tolerance
          );

        const tryPush = (x: number, y: number) => {
          if (x < 0 || x >= w || y < 0 || y >= h) return;
          const p = y * w + x;
          if (visited[p]) return;
          const off = p * 4;
          if (isBg(off)) {
            visited[p] = 1;
            queue.push(p);
          }
        };
        for (let x = 0; x < w; x++) {
          tryPush(x, 0);
          tryPush(x, h - 1);
        }
        for (let y = 0; y < h; y++) {
          tryPush(0, y);
          tryPush(w - 1, y);
        }
        let head = 0;
        while (head < queue.length) {
          const p = queue[head++];
          const x = p % w;
          const y = Math.floor(p / w);
          d[p * 4 + 3] = 0;
          tryPush(x + 1, y);
          tryPush(x - 1, y);
          tryPush(x, y + 1);
          tryPush(x, y - 1);
        }
      }

      // Tight crop to opaque bounds into crisp 160x160 transparent PNG
      let minX = w, minY = h, maxX = -1, maxY = -1;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (d[(y * w + x) * 4 + 3] > 20) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x > maxX) maxX = x;
            if (y > maxY) maxY = y;
          }
        }
      }
      ctx.putImageData(imgData, 0, 0);
      if (maxX < minX || maxY < minY) {
        resolve(rawDataUrl);
        return;
      }
      const cw = maxX - minX + 1;
      const ch = maxY - minY + 1;
      const outDim = 192;
      const fitScale = Math.min((outDim * 0.9) / cw, (outDim * 0.9) / ch);
      const dw = Math.max(1, Math.round(cw * fitScale));
      const dh = Math.max(1, Math.round(ch * fitScale));
      const outCv = document.createElement('canvas');
      outCv.width = outDim;
      outCv.height = outDim;
      const octx = outCv.getContext('2d');
      if (!octx) {
        resolve(rawDataUrl);
        return;
      }
      octx.drawImage(cv, minX, minY, cw, ch, (outDim - dw) / 2, (outDim - dh) / 2, dw, dh);
      const webp = outCv.toDataURL('image/webp', 0.72);
      resolve(webp.startsWith('data:image/webp') ? webp : outCv.toDataURL('image/png'));
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });
}

interface AdminViewProps {
  state: PersistedState;
  systemRamGb: number;
  logsCount: number;
  lang: LanguageCode;
  reeId: ReeIdProfile | null;
  liveStoreConfig?: LiveStoreConfig;
  onUpdateReeId: (next: ReeIdProfile | null) => void;
  onCleanVaultDrafts?: () => void;
  onRemoveVaultProfile?: (vaultKey: string) => void;
  onGrantProfile?: (params: {
    targetUsername: string;
    customTag?: string;
    badges: string[];
  }) => void;
  onAdminGrantCoins?: (amount: number) => void;
  onAdminGrantGift?: (params: {
    giftId: string;
    serial: number;
    upgraded: boolean;
    note?: string;
  }) => void;
  onPublishLiveConfig?: (nextCfg: LiveStoreConfig) => Promise<boolean>;
  onToggleSkipIntro: () => void;
  onClearLogs: () => void;
  onKillMinecraft: () => void;
  onRerunWizard: () => void;
}

export const AdminView: React.FC<AdminViewProps> = ({
  state,
  systemRamGb,
  logsCount,
  lang,
  reeId,
  liveStoreConfig = DEFAULT_LIVE_STORE_CONFIG,
  onUpdateReeId,
  onCleanVaultDrafts,
  onRemoveVaultProfile,
  onGrantProfile,
  onAdminGrantCoins,
  onAdminGrantGift,
  onPublishLiveConfig,
  onToggleSkipIntro,
  onClearLogs,
  onKillMinecraft,
  onRerunWizard
}) => {
  const [showRawState, setShowRawState] = useState(false);
  const [oauthCfg, setOauthCfg] = useState({
    googleClientId: '',
    googleClientSecret: '',
    hasGoogleSecret: false,
    microsoftClientId: ''
  });
  const [savingOAuth, setSavingOAuth] = useState(false);
  const [limitTarget, setLimitTarget] = useState('');
  const [limitStatusVal, setLimitStatusVal] = useState('30');
  const [limitBioVal, setLimitBioVal] = useState('300');
  const [grantingLimits, setGrantingLimits] = useState(false);

  const vaultProfiles = useMemo(() => {
    const entries = Object.entries(state.reeIdVault || {}).filter(([, vp]) => Boolean(vp?.username));
    const unique = new Map<string, { vaultKey: string; profile: ReeIdProfile }>();
    for (const [vaultKey, vp] of entries) {
      const gEmail = (vp.linkedProviders?.google?.email || vp.email || '').trim().toLowerCase();
      const scope = vp.accountKey || (gEmail ? `google:${gEmail}` : `${vp.provider || 'local'}:${vp.username.toLowerCase()}`);
      const existing = unique.get(scope);
      if (
        !existing ||
        (vp.badges?.length || 0) > (existing.profile.badges?.length || 0) ||
        Boolean(vp.grantedTag && !existing.profile.grantedTag)
      ) {
        unique.set(scope, { vaultKey, profile: vp });
      }
    }
    const list = Array.from(unique.values());
    // Hide half-typed truncated username drafts like @S, @Se, @Sen when @Seniiree exists for same provider
    return list.filter(({ profile: item }) => {
      const u = item.username.toLowerCase();
      return !list.some(
        ({ profile: other }) =>
          other !== item &&
          (other.provider || 'local') === (item.provider || 'local') &&
          other.username.toLowerCase().length > u.length &&
          other.username.toLowerCase().startsWith(u) &&
          (!item.linkedProviders || Object.keys(item.linkedProviders).length === 0 || other.accountKey === item.accountKey || other.username.toLowerCase() === 'seniiree')
      );
    });
  }, [state.reeIdVault]);
  const [grantTarget, setGrantTarget] = useState(reeId?.username || OWNER_MS_HANDLE);
  const [grantTag, setGrantTag] = useState('');
  const [grantCustomCode, setGrantCustomCode] = useState('');
  const [grantBadges, setGrantBadges] = useState<string[]>(['grant-friend']);
  const [coinGrantAmount, setCoinGrantAmount] = useState<string>('5000');
  const [giftRecipient, setGiftRecipient] = useState<string>('');
  const [giftGrantId, setGiftGrantId] = useState<string>(GIFT_CATALOG[0]?.id || 'limited-singularity');
  const [giftGrantSerial, setGiftGrantSerial] = useState<string>('1');
  const [giftGrantUpgraded, setGiftGrantUpgraded] = useState<boolean>(false);
  const [giftGrantNote, setGiftGrantNote] = useState<string>('');
  const [sendingDrop, setSendingDrop] = useState(false);

  // Live catalog, prices, promos & ECDSA owner signing key controls
  const effectiveCatalog = useMemo(() => getEffectiveGiftCatalog(liveStoreConfig), [liveStoreConfig]);
  const [priceGiftId, setPriceGiftId] = useState<string>(GIFT_CATALOG[0]?.id || 'real-seal-original');
  useEffect(() => {
    if (effectiveCatalog.length === 0) return;
    if (!effectiveCatalog.some((g) => g.id === giftGrantId)) {
      setGiftGrantId(effectiveCatalog[0].id);
    }
    if (!effectiveCatalog.some((g) => g.id === priceGiftId)) {
      setPriceGiftId(effectiveCatalog[0].id);
    }
  }, [effectiveCatalog, giftGrantId, priceGiftId]);
  const [priceValue, setPriceValue] = useState<string>('5000');
  const [newGiftTitle, setNewGiftTitle] = useState('');
  const [newGiftDesc, setNewGiftDesc] = useState('');
  const [newGiftCat, setNewGiftCat] = useState<GiftCatalogItem['category']>('limited');
  const [newGiftRarity, setNewGiftRarity] = useState<GiftCatalogItem['rarity']>('epic');
  const [newGiftPrice, setNewGiftPrice] = useState('900');
  const [newGiftSupply, setNewGiftSupply] = useState('0');
  const [newGiftEmoji, setNewGiftEmoji] = useState('🎁');
  const [newGiftImageUrl, setNewGiftImageUrl] = useState('');
  const [newGiftRawUrl, setNewGiftRawUrl] = useState('');
  const [newGiftBgPreset, setNewGiftBgPreset] = useState('obsidian');
  const [newGiftAccent, setNewGiftAccent] = useState('#8ACE00');
  const [newGiftPattern, setNewGiftPattern] = useState('✦');
  const [newGiftEffect, setNewGiftEffect] = useState<'none' | 'glow' | 'neon' | 'gold' | 'holo'>('glow');
  const [newGiftUpgradable, setNewGiftUpgradable] = useState(true);
  const [editingGiftId, setEditingGiftId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<'shop' | 'chat'>('shop');
  const [cutoutTolerance, setCutoutTolerance] = useState<number>(32);
  const [publishingConfig, setPublishingConfig] = useState(false);

  const [promoCodeDraft, setPromoCodeDraft] = useState('');
  const [promoCoinsDraft, setPromoCoinsDraft] = useState('500');
  const [promoGiftIdDraft, setPromoGiftIdDraft] = useState('');
  const [promoGiftUpgradedDraft, setPromoGiftUpgradedDraft] = useState(false);
  const [promoUnlimited, setPromoUnlimited] = useState(false);
  const [promoMaxUsesDraft, setPromoMaxUsesDraft] = useState('50');
  const [promoStats, setPromoStats] = useState<Record<string, PromoUsageSummary>>({});
  const [loadingPromoStats, setLoadingPromoStats] = useState(false);

  const [hasSigningKey, setHasSigningKey] = useState(false);
  const [keyPassphrase, setKeyPassphrase] = useState('');
  const [exportedSigningBundle, setExportedSigningBundle] = useState('');
  const [importSigningBundle, setImportSigningBundle] = useState('');
  const [generatedGrantCode, setGeneratedGrantCode] = useState('');

  const [updGithubRepo, setUpdGithubRepo] = useState(liveStoreConfig.appUpdate?.githubRepo || '');
  const [updVersion, setUpdVersion] = useState(liveStoreConfig.appUpdate?.version || '');
  const [updTitle, setUpdTitle] = useState(liveStoreConfig.appUpdate?.title || '');
  const [updNotes, setUpdNotes] = useState(liveStoreConfig.appUpdate?.notes || '');
  const [updDownloadUrl, setUpdDownloadUrl] = useState(liveStoreConfig.appUpdate?.downloadUrl || '');
  const [updReleaseUrl, setUpdReleaseUrl] = useState(liveStoreConfig.appUpdate?.releaseUrl || '');
  const cutoutSeqRef = useRef(0);
  const cutoutDebounceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (cutoutDebounceRef.current !== null) window.clearTimeout(cutoutDebounceRef.current);
    };
  }, []);

  useEffect(() => {
    const au = liveStoreConfig.appUpdate;
    if (!au) return;
    setUpdGithubRepo(au.githubRepo || '');
    setUpdVersion(au.version || '');
    setUpdTitle(au.title || '');
    setUpdNotes(au.notes || '');
    setUpdDownloadUrl(au.downloadUrl || '');
    setUpdReleaseUrl(au.releaseUrl || '');
  }, [liveStoreConfig.appUpdate]);

  useEffect(() => {
    let alive = true;
    window.obsidianAPI?.auth?.hasOwnerSigningKey?.().then((v) => {
      if (alive) setHasSigningKey(Boolean(v));
    }).catch(() => {});
    setLoadingPromoStats(true);
    fetchPromoClaimStats()
      .then((stats) => {
        if (alive) setPromoStats(stats);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingPromoStats(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const picked = effectiveCatalog.find((g) => g.id === priceGiftId);
    if (picked) setPriceValue(String(picked.price));
  }, [priceGiftId, effectiveCatalog]);

  useEffect(() => {
    window.obsidianAPI?.auth?.getOAuthConfig?.().then((cfg) => {
      if (cfg) {
        setOauthCfg((prev) => ({
          ...prev,
          googleClientId: cfg.googleClientId || '',
          hasGoogleSecret: Boolean(cfg.hasGoogleSecret),
          googleClientSecret: '',
          microsoftClientId: cfg.microsoftClientId || ''
        }));
      }
    });
  }, []);

  const handleSaveOAuthConfig = async () => {
    if (!window.obsidianAPI?.auth?.saveOAuthConfig) return;
    setSavingOAuth(true);
    try {
      await window.obsidianAPI.auth.saveOAuthConfig(oauthCfg);
      toast.success(
        tr(lang, {
          ru: 'OAuth настройки сохранены для этого лаунчера',
          uk: 'OAuth налаштування збережено для цього лаунчера',
          en: 'OAuth config saved'
        })
      );
    } finally {
      setSavingOAuth(false);
    }
  };

  const openExternalUrl = (url: string) => {
    if (window.obsidianAPI?.system?.openExternal) {
      window.obsidianAPI.system.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const buildSanitizedSnapshot = () => {
    const safeAccounts = state.accounts.map((a) => ({
      id: a.id,
      username: a.username,
      type: a.type,
      uuid: a.uuid,
      addedAt: a.addedAt,
      hasSkin: Boolean(a.skinDataUrl),
      hasTokens: Boolean(a.accessToken || a.refreshToken || a.mclcAuth)
    }));
    const safeReeId = state.reeId
      ? {
          ...state.reeId,
          avatarUrl: state.reeId.avatarUrl ? `[${state.reeId.avatarUrl.length} chars]` : '',
          bannerImage: state.reeId.bannerImage ? `[${state.reeId.bannerImage.length} chars]` : '',
          e2eeKeys: state.reeId.e2eeKeys ? '[REDACTED]' : undefined,
          cloudMirrors: state.reeId.cloudMirrors
            ? {
                ...(state.reeId.cloudMirrors.google ? { google: { remoteId: state.reeId.cloudMirrors.google.remoteId, lastSyncedAt: state.reeId.cloudMirrors.google.lastSyncedAt } } : {})
              }
            : undefined,
          cloudSync: state.reeId.cloudSync
            ? {
                provider: state.reeId.cloudSync.provider,
                remoteId: state.reeId.cloudSync.remoteId,
                lastSyncedAt: state.reeId.cloudSync.lastSyncedAt,
                hasTokens: Boolean(state.reeId.cloudSync.accessToken || state.reeId.cloudSync.refreshToken)
              }
            : undefined
        }
      : null;
    const vaultKeys = Object.keys(state.reeIdVault || {});
    return {
      version: 'Beta',
      onboardingCompleted: state.onboardingCompleted,
      activeInstanceId: state.activeInstanceId,
      instances: state.instances.map((i) => ({
        id: i.id,
        name: i.name,
        version: i.version,
        loader: i.loader,
        ramMb: i.ramMb,
        modsCount: i.modsCount
      })),
      accounts: safeAccounts,
      savedSkinsCount: state.savedSkins?.length || 0,
      serversCount: state.servers?.length || 0,
      reeId: safeReeId,
      reeIdVaultKeys: vaultKeys,
      settings: state.settings
    };
  };

  const sanitizedSnapshot = useMemo(
    () => (showRawState ? buildSanitizedSnapshot() : null),
    [showRawState, state]
  );

  const activeBadges = reeId?.badges || [];

  const toggleOwnerBadge = (id: string) => {
    if (!reeId) return;
    const next = activeBadges.includes(id)
      ? activeBadges.filter((x) => x !== id)
      : [...activeBadges, id];
    onUpdateReeId({ ...reeId, badges: next });
  };

  const toggleGrantBadgeSelection = (badgeId: string) => {
    setGrantBadges((prev) =>
      prev.includes(badgeId) ? prev.filter((x) => x !== badgeId) : [...prev, badgeId]
    );
  };

  const handleApplyLocalGrant = () => {
    const cleanTarget = grantTarget.trim().replace(/^@/, '');
    if (!cleanTarget) {
      toast.error(
        tr(lang, {
          ru: 'Укажите @username получателя для локальной выдачи',
          uk: 'Вкажіть @username отримувача для локальної видачі',
          en: 'Enter recipient @username for local grant'
        })
      );
      return;
    }
    if (!grantTag.trim() && grantBadges.length === 0) {
      toast.warning(
        tr(lang, {
          ru: 'Выберите хотя бы один значок или введите тег',
          uk: 'Оберіть хоча б один значок або введіть тег',
          en: 'Select at least one badge or enter a tag'
        })
      );
      return;
    }
    onGrantProfile?.({
      targetUsername: cleanTarget,
      customTag: grantTag.trim() || undefined,
      badges: grantBadges
    });
    toast.success(
      tr(lang, {
        ru: `Выдано профилю @${cleanTarget}`,
        uk: `Видано профілю @${cleanTarget}`,
        en: `Granted to @${cleanTarget}`
      })
    );
  };

  const handleGenerateGrantCode = async () => {
    if (!grantTag.trim() && grantBadges.length === 0) {
      toast.warning(
        tr(lang, {
          ru: 'Выберите хотя бы один значок или введите тег',
          uk: 'Оберіть хоча б один значок або введіть тег',
          en: 'Select at least one badge or enter a tag'
        })
      );
      return;
    }
    const created = await createGrantCode({
      code: grantCustomCode.trim() || undefined,
      targetUsername: grantTarget.trim() || undefined,
      customTag: grantTag.trim() || undefined,
      badges: grantBadges
    });
    setGeneratedGrantCode(created.code);
    try {
      await navigator.clipboard.writeText(created.code);
      toast.success(
        tr(lang, {
          ru: created.shortSaved
            ? `Короткий код ${created.code} создан и скопирован!`
            : 'Оффлайн-код создан и скопирован в буфер!',
          uk: created.shortSaved
            ? `Короткий код ${created.code} створено та скопійовано!`
            : 'Офлайн-код створено і скопійовано!',
          en: created.shortSaved
            ? `Short code ${created.code} created & copied!`
            : 'Offline grant code created & copied!'
        })
      );
    } catch {
      toast.success(
        tr(lang, {
          ru: created.shortSaved ? `Короткий код ${created.code} создан!` : 'Код выдачи создан!',
          uk: created.shortSaved ? `Короткий код ${created.code} створено!` : 'Код видачі створено!',
          en: created.shortSaved ? `Short code ${created.code} created!` : 'Grant code created!'
        })
      );
    }
  };

  const handleCopySnapshot = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(sanitizedSnapshot || buildSanitizedSnapshot(), null, 2));
      toast.success(
        tr(lang, {
          ru: 'Снимок состояния скопирован в буфер',
          uk: 'Знімок стану скопійовано в буфер',
          en: 'State snapshot copied'
        })
      );
    } catch {
      toast.error(tr(lang, { ru: 'Буфер обмена недоступен', uk: 'Буфер обміну недоступний', en: 'Clipboard unavailable' }));
    }
  };

  const handleOpenGameDir = () => {
    if (window.obsidianAPI?.system.openPath && state.settings.gameDir) {
      window.obsidianAPI.system.openPath(state.settings.gameDir);
    }
  };

  const handleToggleDevTools = () => {
    window.obsidianAPI?.window?.toggleDevTools?.();
  };

  return (
    <div className="view-container">
      <header className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            {lang === 'uk'
              ? 'Адмін-панель розробника'
              : lang === 'ru'
                ? 'Админ-панель разработчика'
                : 'Developer Admin Console'}
          </h1>
          <p className="page-subtitle">
            {lang === 'uk'
              ? `Ексклюзивний доступ для Microsoft @${OWNER_MS_HANDLE}: керування значками та параметрами лаунчера`
              : lang === 'ru'
                ? `Доступ только для Microsoft @${OWNER_MS_HANDLE}: эксклюзивные значки и управление лаунчером`
                : `Restricted to verified Microsoft @${OWNER_MS_HANDLE}`}
          </p>
        </div>

        <div className="page-actions">
          <span className="ree-badge-tag owner-lime" style={{ padding: '5px 10px', fontSize: 12 }}>
            <Shield size={12} style={{ marginRight: 5, verticalAlign: '-1px' }} />
            Microsoft @{reeId?.linkedProviders?.microsoft?.username || OWNER_MS_HANDLE}
          </span>
        </div>
      </header>

      {/* Compact Telemetry Strip */}
      <section className="panel" style={{ padding: '14px 18px' }}>
        <div className="readiness-grid">
          <div className="readiness-cell">
            <span className="readiness-label">{tr(lang, { ru: 'Сборки', uk: 'Збірки', en: 'Instances' })}</span>
            <span className="readiness-value tabular">{state.instances.length}</span>
            <span className="readiness-hint">{tr(lang, { ru: 'Активная', uk: 'Активна', en: 'Active' })}: {state.activeInstanceId.slice(0, 14)}</span>
          </div>
          <div className="readiness-cell">
            <span className="readiness-label">{tr(lang, { ru: 'Аккаунты MC', uk: 'Акаунти MC', en: 'MC Accounts' })}</span>
            <span className="readiness-value tabular">{state.accounts.length}</span>
            <span className="readiness-hint">{tr(lang, { ru: 'Профилей в Vault', uk: 'Профілів у Vault', en: 'Vault profiles' })}: {vaultProfiles.length}</span>
          </div>
          <div className="readiness-cell">
            <span className="readiness-label">{tr(lang, { ru: 'Скины и серверы', uk: 'Скіни і сервери', en: 'Skins / Servers' })}</span>
            <span className="readiness-value tabular">
              {state.savedSkins.length} / {state.servers.length}
            </span>
            <span className="readiness-hint">{tr(lang, { ru: 'ОЗУ системы', uk: 'ОЗП системи', en: 'System RAM' })}: {systemRamGb} GB</span>
          </div>
          <div className="readiness-cell">
            <span className="readiness-label">{tr(lang, { ru: 'Логи консоли', uk: 'Логи консолі', en: 'Console Logs' })}</span>
            <span className="readiness-value tabular">{logsCount}</span>
            <span className="readiness-hint">Reit Launcher Beta</span>
          </div>
        </div>
      </section>

      <div className="accounts-grid">
        {/* Owner-Exclusive Profile Badges */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Crown size={16} style={{ color: '#FACC15' }} />
              <h2 className="panel-title">
                {lang === 'uk'
                  ? 'Ексклюзивні значки профілю'
                  : lang === 'ru'
                    ? 'Эксклюзивные значки профиля'
                    : 'Owner-Only Profile Badges'}
              </h2>
            </div>
          </div>
          <p className="panel-meta" style={{ margin: 0 }}>
            {tr(lang, {
              ru: 'Эти значки скрыты от обычных пользователей и доступны только при подтверждённом входе через Microsoft @Seniiree.',
              uk: 'Ці значки приховані від звичайних користувачів і доступні лише при підтвердженому вході через Microsoft @Seniiree.',
              en: 'These badges are restricted and can only be equipped when verified via Microsoft @Seniiree.'
            })}
          </p>

          <div className="row-list" style={{ gap: 8 }}>
            {OWNER_BADGES.map((badge) => {
              const equipped = activeBadges.includes(badge.id);
              const label = tr(lang, { ru: badge.labelRu, uk: badge.labelUk, en: badge.labelEn });
              return (
                <div
                  key={badge.id}
                  className="instance-row"
                  style={{
                    padding: '10px 12px',
                    cursor: 'pointer',
                    borderColor: equipped ? 'var(--border-strong)' : 'var(--border-subtle)'
                  }}
                  onClick={() => toggleOwnerBadge(badge.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className={`ree-badge-tag ${badge.tone}`}>{label}</span>
                    <span className="panel-meta mono" style={{ fontSize: 11 }}>{badge.id}</span>
                  </div>
                  <button
                    type="button"
                    className={`btn ${equipped ? 'btn-lime-soft' : 'btn-secondary'}`}
                    style={{ height: 28, fontSize: 12 }}
                  >
                    {equipped && <Check size={12} />}
                    <span>
                      {equipped
                        ? tr(lang, { ru: 'Включён', uk: 'Увімкнено', en: 'Equipped' })
                        : tr(lang, { ru: 'Выдать себе', uk: 'Видати собі', en: 'Equip' })}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Launcher Controls & Dev Utilities */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Bug size={16} style={{ color: 'var(--lime)' }} />
              <h2 className="panel-title">
                {tr(lang, {
                  ru: 'Управление лаунчером',
                  uk: 'Керування лаунчером',
                  en: 'Launcher Controls'
                })}
              </h2>
            </div>
          </div>

          <div className="row-list" style={{ gap: 8 }}>
            <button type="button" className="btn btn-secondary" style={{ justifyContent: 'flex-start' }} onClick={handleToggleDevTools}>
              <Terminal size={14} />
              <span>{tr(lang, { ru: 'Открыть / Закрыть DevTools', uk: 'Відкрити / Закрити DevTools', en: 'Toggle Chromium DevTools' })}</span>
            </button>

            <button type="button" className="btn btn-secondary" style={{ justifyContent: 'flex-start' }} onClick={handleOpenGameDir}>
              <FolderOpen size={14} />
              <span>{tr(lang, { ru: 'Открыть рабочую папку игры', uk: 'Відкрити робочу папку гри', en: 'Open Game Data Directory' })}</span>
            </button>

            <button type="button" className="btn btn-secondary" style={{ justifyContent: 'flex-start' }} onClick={onToggleSkipIntro}>
              <Sparkles size={14} />
              <span>
                {tr(lang, {
                  ru: `Интро-заставка при старте: ${state.settings.skipIntroAnimation ? 'Выкл' : 'Вкл'}`,
                  uk: `Інтро-заставка при старті: ${state.settings.skipIntroAnimation ? 'Вимк' : 'Увімк'}`,
                  en: `Splash Intro: ${state.settings.skipIntroAnimation ? 'Skipped' : 'Enabled'}`
                })}
              </span>
            </button>

            <button type="button" className="btn btn-secondary" style={{ justifyContent: 'flex-start' }} onClick={onRerunWizard}>
              <RotateCcw size={14} />
              <span>{tr(lang, { ru: 'Запустить мастер настройки (1–8)', uk: 'Запустити майстер налаштування (1–8)', en: 'Trigger Onboarding Wizard' })}</span>
            </button>

            <button type="button" className="btn btn-secondary" style={{ justifyContent: 'flex-start' }} onClick={onClearLogs}>
              <Trash2 size={14} />
              <span>{tr(lang, { ru: 'Очистить журнал консоли', uk: 'Очистити журнал консолі', en: 'Clear Console Logs' })}</span>
            </button>

            <button type="button" className="btn btn-danger-outline" style={{ justifyContent: 'flex-start' }} onClick={onKillMinecraft}>
              <Skull size={14} />
              <span>{tr(lang, { ru: 'Аварийно остановить процесс игры', uk: 'Аварійно зупинити процес гри', en: 'Force Kill Active Game Process' })}</span>
            </button>

            <div className="field-row" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, height: 32, fontSize: 12 }}
                onClick={() => toast.success('[Admin] Reit Toast OK')}
              >
                <Bell size={13} />
                <span>{tr(lang, { ru: 'Тест уведомления', uk: 'Тест сповіщення', en: 'Test Toast' })}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, height: 32, fontSize: 12 }}
                onClick={handleCopySnapshot}
              >
                <Copy size={13} />
                <span>{tr(lang, { ru: 'Копировать JSON', uk: 'Копіювати JSON', en: 'Copy State JSON' })}</span>
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Owner Coins & Any Gift with Custom Number */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Coins size={16} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">
              {tr(lang, {
                ru: 'Выдача Ree Коинов и Подарков себе (@Seniiree)',
                uk: 'Видача Ree Коїнів і Подарунків собі (@Seniiree)',
                en: 'Owner Ree Coins & Gift Self-Grant'
              })}
            </h2>
          </div>
          <span className="spec-chip lime tabular" style={{ fontSize: 12 }}>
            {formatReeCoins(normalizeReeCoinsState(state.reeCoins).balance)} Ree Коинов
          </span>
        </div>

        <div className="accounts-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field-label">{tr(lang, { ru: 'Начислить Ree Коины себе', uk: 'Нарахувати Ree Коїни собі', en: 'Grant Ree Coins to Self' })}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[500, 2500, 10000, 50000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className="btn btn-secondary"
                  style={{ height: 30, fontSize: 12 }}
                  onClick={() => onAdminGrantCoins?.(amt)}
                >
                  +{formatReeCoins(amt)}
                </button>
              ))}
            </div>
            <div className="field-row" style={{ alignItems: 'center' }}>
              <input
                type="number"
                min={1}
                max={10000000}
                className="input mono"
                style={{ fontSize: 12, width: 150 }}
                value={coinGrantAmount}
                onChange={(e) => setCoinGrantAmount(e.target.value)}
                placeholder="5000"
              />
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const val = Math.max(1, Math.min(10000000, Math.floor(Number(coinGrantAmount) || 0)));
                  if (val > 0) onAdminGrantCoins?.(val);
                }}
              >
                <Coins size={14} />
                <span>{tr(lang, { ru: 'Выдать коины', uk: 'Видати коїни', en: 'Grant Coins' })}</span>
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="field-label">{tr(lang, { ru: 'Выдать любой подарок (себе или игроку по @username)', uk: 'Видати будь-який подарунок (собі або гравцю)', en: 'Grant Gift (Self or @username)' })}</div>
            <div className="field-row" style={{ gap: 8 }}>
              <select
                className="select"
                style={{ flex: 1, fontSize: 12 }}
                value={giftGrantId}
                onChange={(e) => setGiftGrantId(e.target.value)}
              >
                {effectiveCatalog.map((g) => {
                  const prefix = g.isCustomAdmin
                    ? '✦ Свой'
                    : g.limitedSupply
                      ? '★ Лимит'
                      : g.category === 'realseals'
                        ? 'Тюлень'
                        : g.category === 'seals'
                          ? 'Тилкайо'
                          : 'Обычный';
                  return (
                    <option key={g.id} value={g.id}>
                      [{prefix}] {getGiftTitle(g, lang)} ({g.price} RC)
                    </option>
                  );
                })}
              </select>
              <input
                type="text"
                className="input mono"
                style={{ width: 150, fontSize: 12 }}
                value={giftRecipient}
                onChange={(e) => setGiftRecipient(e.target.value)}
                placeholder="@username (пусто = себе)"
                title="Кому отправить подарок (пусто = выдать себе)"
              />
              <input
                type="number"
                min={1}
                max={999999}
                className="input mono"
                style={{ width: 82, fontSize: 12 }}
                value={giftGrantSerial}
                onChange={(e) => setGiftGrantSerial(e.target.value)}
                placeholder="#1"
                title={tr(lang, { ru: 'Номер подарка (#)', uk: 'Номер подарунка (#)', en: 'Gift Serial #' })}
              />
            </div>

            <div className="field-row" style={{ alignItems: 'center', gap: 8 }}>
              <input
                type="text"
                className="input"
                style={{ flex: 1, fontSize: 12 }}
                maxLength={120}
                value={giftGrantNote}
                onChange={(e) => setGiftGrantNote(e.target.value)}
                placeholder={tr(lang, { ru: 'Подпись (опционально)', uk: 'Підпис (опціонально)', en: 'Gift note (optional)' })}
              />
              {(() => {
                const picked = effectiveCatalog.find((g) => g.id === giftGrantId);
                const canUpg = isGiftItemUpgradableEffective(picked);
                return (
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, cursor: canUpg ? 'pointer' : 'not-allowed', opacity: canUpg ? 1 : 0.5 }}>
                    <input
                      type="checkbox"
                      checked={canUpg && giftGrantUpgraded}
                      disabled={!canUpg}
                      onChange={(e) => setGiftGrantUpgraded(e.target.checked)}
                    />
                    <span>{tr(lang, { ru: 'Улучш. #', uk: 'Покращ. #', en: 'Upgraded #' })}</span>
                  </label>
                );
              })()}
              <button
                type="button"
                className="btn btn-lime-soft"
                disabled={sendingDrop}
                onClick={async () => {
                  const serialNum = Math.max(1, Math.min(999999, Math.floor(Number(giftGrantSerial) || 1)));
                  const picked = effectiveCatalog.find((g) => g.id === giftGrantId);
                  if (!picked) return;
                  const canUpg = isGiftItemUpgradableEffective(picked);
                  const cleanPeer = giftRecipient.trim().replace(/^@/, '');
                  const mySelfName = (reeId?.username || OWNER_MS_HANDLE).toLowerCase();
                  if (!cleanPeer || cleanPeer.toLowerCase() === mySelfName) {
                    onAdminGrantGift?.({
                      giftId: giftGrantId,
                      serial: serialNum,
                      upgraded: Boolean(canUpg && giftGrantUpgraded),
                      note: giftGrantNote.trim() || undefined
                    });
                    return;
                  }
                  setSendingDrop(true);
                  try {
                    const ok = await sendAdminGiftDrop({
                      targetUsername: cleanPeer,
                      gift: picked,
                      serial: serialNum,
                      upgraded: Boolean(canUpg && giftGrantUpgraded),
                      note: giftGrantNote.trim() || undefined
                    });
                    if (ok) {
                      toast.success(`Подарок «${getGiftTitle(picked, lang)}» #${serialNum} отправлен игроку @${cleanPeer}!`);
                    } else {
                      toast.error('Ошибка отправки подарка через ретранслятор');
                    }
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Ошибка подписи');
                  } finally {
                    setSendingDrop(false);
                  }
                }}
              >
                <Gift size={14} />
                <span>{sendingDrop ? '…' : tr(lang, { ru: 'Выдать подарок', uk: 'Видати подарунок', en: 'Grant Gift' })}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Live Store Pricing & Custom Admin Gifts */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <DollarSign size={16} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">
              {tr(lang, {
                ru: 'Живые цены и свои подарки (видно у всех)',
                uk: 'Живі ціни та власні подарунки (для всіх)',
                en: 'Live Store Pricing & Custom Gifts'
              })}
            </h2>
          </div>
          <span className="spec-chip mono" style={{ fontSize: 11 }}>
            ECDSA v{liveStoreConfig.v || 0}
          </span>
        </div>

        <p className="panel-meta" style={{ margin: 0 }}>
          {tr(lang, {
            ru: 'Меняй цены на любые подарки и добавляй свои уникальные подарки от Админа — обновления подписываются приватным ключом и сразу применяются у всех пользователей без платного сервера.',
            uk: 'Змінюй ціни та додавай власні подарунки — оновлення підписуються ключем та застосовуються в усіх без платного сервера.',
            en: 'Change prices or add custom gifts — signed updates propagate cleanly to every user without paid servers.'
          })}
        </p>

        {/* Change price of any gift */}
        <div className="field-row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <select
            className="select"
            style={{ flex: 1, minWidth: 220, fontSize: 12 }}
            value={priceGiftId}
            onChange={(e) => setPriceGiftId(e.target.value)}
          >
            {effectiveCatalog.map((g) => (
              <option key={g.id} value={g.id}>
                {getGiftTitle(g, lang)} — текущая: {formatReeCoins(g.price)} RC
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            max={10000000}
            className="input mono"
            style={{ width: 120, fontSize: 12 }}
            value={priceValue}
            onChange={(e) => setPriceValue(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={publishingConfig || !onPublishLiveConfig}
            onClick={async () => {
              const pNum = Math.max(1, Math.min(10000000, Math.floor(Number(priceValue) || 100)));
              setPublishingConfig(true);
              try {
                const baseItem = GIFT_CATALOG.find((g) => g.id === priceGiftId) || liveStoreConfig.customGifts.find((g) => g.id === priceGiftId);
                const nextOverrides = { ...liveStoreConfig.priceOverrides };
                if (baseItem && baseItem.price === pNum) {
                  delete nextOverrides[priceGiftId];
                } else {
                  nextOverrides[priceGiftId] = pNum;
                }
                const nextCfg: LiveStoreConfig = {
                  ...liveStoreConfig,
                  priceOverrides: nextOverrides
                };
                const ok = await onPublishLiveConfig?.(nextCfg);
                if (ok) toast.success(`Новая цена (${formatReeCoins(pNum)} RC) опубликована для всех!`);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Ошибка публикации');
              } finally {
                setPublishingConfig(false);
              }
            }}
          >
            <Save size={13} />
            <span>{tr(lang, { ru: 'Изменить цену у всех', uk: 'Змінити ціну', en: 'Publish Price' })}</span>
          </button>
          {liveStoreConfig.priceOverrides[priceGiftId] !== undefined && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={publishingConfig}
              onClick={async () => {
                setPublishingConfig(true);
                try {
                  const nextOverrides = { ...liveStoreConfig.priceOverrides };
                  delete nextOverrides[priceGiftId];
                  const ok = await onPublishLiveConfig?.({ ...liveStoreConfig, priceOverrides: nextOverrides });
                  if (ok) toast.success('Цена сброшена к стандартной!');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Ошибка сброса цены');
                } finally {
                  setPublishingConfig(false);
                }
              }}
            >
              Сбросить
            </button>
          )}
        </div>

        {/* Live Gift Studio Editor + Real-Time Card Preview */}
        {(() => {
          const previewPriceNum = Math.max(1, Math.floor(Number(newGiftPrice) || 500));
          const previewSupNum = Math.max(0, Math.floor(Number(newGiftSupply) || 0));
          const previewBgObj = ADMIN_BG_PRESETS.find((b) => b.id === newGiftBgPreset);
          const previewGiftObj: GiftCatalogItem = {
            id: editingGiftId || 'preview-draft',
            category: newGiftCat,
            rarity: newGiftRarity,
            price: previewPriceNum,
            ...(previewSupNum > 0 ? { limitedSupply: previewSupNum } : {}),
            titleRu: newGiftTitle.trim() || 'Новый подарок',
            titleUk: newGiftTitle.trim() || 'Новий подарунок',
            titleEn: newGiftTitle.trim() || 'New Gift',
            descRu: newGiftDesc.trim() || 'Эксклюзивный подарок от @Seniiree для коллекции Ree ID.',
            descUk: newGiftDesc.trim() || 'Ексклюзивний подарунок від @Seniiree для колекції Ree ID.',
            descEn: newGiftDesc.trim() || 'Exclusive collectible gift by @Seniiree.',
            ...(newGiftImageUrl ? { imageUrl: newGiftImageUrl } : { emoji: newGiftEmoji || '🎁' }),
            accentColor: newGiftAccent || '#8ACE00',
            ...(previewBgObj?.gradient ? { cardBg: previewBgObj.gradient } : {}),
            ...(newGiftEffect !== 'none' ? { effectStyle: newGiftEffect } : {}),
            ...(newGiftPattern !== 'none' ? { patternGlyph: newGiftPattern } : {}),
            upgradable: newGiftUpgradable,
            isCustomAdmin: true
          };
          const previewEffectCss = getGiftEffectFilter(newGiftEffect, newGiftAccent);
          const previewRarityLabel =
            newGiftRarity === 'legendary'
              ? tr(lang, { ru: 'Легендарный', uk: 'Легендарний', en: 'Legendary' })
              : newGiftRarity === 'epic'
                ? tr(lang, { ru: 'Эпический', uk: 'Епічний', en: 'Epic' })
                : newGiftRarity === 'rare'
                  ? tr(lang, { ru: 'Редкий', uk: 'Рідкісний', en: 'Rare' })
                  : tr(lang, { ru: 'Обычный', uk: 'Звичайний', en: 'Common' });

          const resetGiftEditor = () => {
            setEditingGiftId(null);
            setNewGiftTitle('');
            setNewGiftDesc('');
            setNewGiftCat('limited');
            setNewGiftRarity('epic');
            setNewGiftPrice('900');
            setNewGiftSupply('0');
            setNewGiftEmoji('🎁');
            setNewGiftImageUrl('');
            setNewGiftRawUrl('');
            setNewGiftBgPreset('obsidian');
            setNewGiftAccent('#8ACE00');
            setNewGiftPattern('✦');
            setNewGiftEffect('glow');
            setNewGiftUpgradable(true);
            setCutoutTolerance(32);
          };

          const loadGiftIntoEditor = (cg: GiftCatalogItem) => {
            setEditingGiftId(cg.id);
            setNewGiftTitle(cg.titleRu || cg.titleEn || '');
            setNewGiftDesc(cg.descRu || cg.descEn || '');
            setNewGiftCat(cg.category);
            setNewGiftRarity(cg.rarity);
            setNewGiftPrice(String(cg.price || 500));
            setNewGiftSupply(String(cg.limitedSupply || 0));
            setNewGiftEmoji(cg.emoji || '🎁');
            setNewGiftImageUrl(cg.imageUrl || '');
            setNewGiftRawUrl(cg.imageUrl || '');
            const matchedBg = cg.cardBg
              ? ADMIN_BG_PRESETS.find((b) => b.gradient && b.gradient === cg.cardBg)
              : ADMIN_BG_PRESETS[0];
            setNewGiftBgPreset(matchedBg ? matchedBg.id : 'default');
            setNewGiftAccent(cg.accentColor || '#8ACE00');
            setNewGiftPattern(cg.patternGlyph || 'none');
            setNewGiftEffect(cg.effectStyle || 'none');
            setNewGiftUpgradable(Boolean(isGiftItemUpgradableEffective(cg)));
          };

          return (
            <div className="panel" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="field-label" style={{ margin: 0 }}>
                    {editingGiftId
                      ? tr(lang, { ru: 'Редактирование подарка', uk: 'Редагування подарунка', en: 'Edit Custom Gift' })
                      : tr(lang, { ru: 'Редактор подарка с предпросмотром', uk: 'Редактор подарунка з переглядом', en: 'Custom Gift Editor & Live Preview' })}
                  </span>
                  {editingGiftId && (
                    <span className="spec-chip lime mono" style={{ fontSize: 10.5 }}>
                      {editingGiftId}
                    </span>
                  )}
                </div>
                {editingGiftId && (
                  <button type="button" className="btn btn-ghost" style={{ height: 26, fontSize: 11.5 }} onClick={resetGiftEditor}>
                    Отмена редактирования
                  </button>
                )}
              </div>

              <div className="admin-gift-studio">
                {/* Left Controls Column */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
                  <div className="field-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      className="input"
                      style={{ flex: 1, minWidth: 160, fontSize: 12 }}
                      maxLength={40}
                      value={newGiftTitle}
                      onChange={(e) => setNewGiftTitle(e.target.value)}
                      placeholder="Название подарка (напр. Золотой Нерп)"
                    />
                    <input
                      type="text"
                      className="input"
                      style={{ flex: 1.3, minWidth: 190, fontSize: 12 }}
                      maxLength={120}
                      value={newGiftDesc}
                      onChange={(e) => setNewGiftDesc(e.target.value)}
                      placeholder="Описание для магазина…"
                    />
                  </div>

                  <div className="field-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <select className="select" style={{ width: 135, fontSize: 12 }} value={newGiftCat} onChange={(e) => setNewGiftCat(e.target.value as GiftCatalogItem['category'])}>
                      <option value="limited">Лимитный / Особый</option>
                      <option value="realseals">Тюленчик</option>
                      <option value="seals">Тилкайо</option>
                      <option value="classics">Классика</option>
                    </select>
                    <select className="select" style={{ width: 125, fontSize: 12 }} value={newGiftRarity} onChange={(e) => setNewGiftRarity(e.target.value as GiftCatalogItem['rarity'])}>
                      <option value="common">Обычный</option>
                      <option value="rare">Редкий</option>
                      <option value="epic">Эпический</option>
                      <option value="legendary">Легендарный</option>
                    </select>
                    <input type="number" min={1} className="input mono" style={{ width: 92, fontSize: 12 }} value={newGiftPrice} onChange={(e) => setNewGiftPrice(e.target.value)} placeholder="Цена RC" title="Цена в Ree Коинах" />
                    <input type="number" min={0} className="input mono" style={{ width: 92, fontSize: 12 }} value={newGiftSupply} onChange={(e) => setNewGiftSupply(e.target.value)} placeholder="Тираж (0=∞)" title="Тираж (0 = безлимит)" />
                    <input type="text" className="input" style={{ width: 52, fontSize: 14, textAlign: 'center' }} value={newGiftEmoji} onChange={(e) => setNewGiftEmoji(e.target.value)} title="Эмодзи если без PNG" />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, fontSize: 12 }}
                      onClick={async () => {
                        const pickedImg = await window.obsidianAPI?.system?.pickImage?.();
                        if (pickedImg?.dataUrl) {
                          if (cutoutDebounceRef.current !== null) {
                            window.clearTimeout(cutoutDebounceRef.current);
                            cutoutDebounceRef.current = null;
                          }
                          const seq = ++cutoutSeqRef.current;
                          setNewGiftRawUrl(pickedImg.dataUrl);
                          const cut = await removeBackdropAndCropPng(pickedImg.dataUrl, cutoutTolerance);
                          if (seq === cutoutSeqRef.current) {
                            setNewGiftImageUrl(cut);
                            toast.success('Картинка загружена и фон вырезан!');
                          }
                        }
                      }}
                    >
                      <ImagePlus size={13} />
                      <span>{newGiftImageUrl ? 'PNG ✓ (сменить)' : 'Выбрать PNG / картинку'}</span>
                    </button>
                    {newGiftImageUrl && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 32, fontSize: 12 }}
                        onClick={() => {
                          setNewGiftImageUrl('');
                          setNewGiftRawUrl('');
                        }}
                      >
                        Убрать PNG
                      </button>
                    )}
                  </div>

                  {newGiftRawUrl && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        flexWrap: 'wrap',
                        padding: '6px 10px',
                        borderRadius: 8,
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)'
                      }}
                    >
                      <span style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                        Вырезка фона ({cutoutTolerance}):
                      </span>
                      <input
                        type="range"
                        className="range-input"
                        min={12}
                        max={68}
                        step={2}
                        style={{ width: 140 }}
                        value={cutoutTolerance}
                        onChange={(e) => {
                          const tol = Number(e.target.value);
                          setCutoutTolerance(tol);
                          if (cutoutDebounceRef.current !== null) window.clearTimeout(cutoutDebounceRef.current);
                          const seq = ++cutoutSeqRef.current;
                          const rawSrc = newGiftRawUrl;
                          cutoutDebounceRef.current = window.setTimeout(() => {
                            cutoutDebounceRef.current = null;
                            void removeBackdropAndCropPng(rawSrc, tol).then((cut) => {
                              if (seq === cutoutSeqRef.current) {
                                setNewGiftImageUrl(cut);
                              }
                            });
                          }, 90);
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 26, fontSize: 11.5, padding: '0 8px' }}
                        onClick={async () => {
                          if (cutoutDebounceRef.current !== null) {
                            window.clearTimeout(cutoutDebounceRef.current);
                            cutoutDebounceRef.current = null;
                          }
                          const seq = ++cutoutSeqRef.current;
                          const rawSmall = await downscaleImageDataUrl(newGiftRawUrl, 160, 0, true);
                          if (seq === cutoutSeqRef.current) {
                            setNewGiftImageUrl(rawSmall);
                          }
                        }}
                      >
                        Без вырезки (сохр. прозрачность)
                      </button>
                    </div>
                  )}

                  <div className="field-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <select
                      className="select"
                      style={{ width: 165, fontSize: 12 }}
                      value={newGiftBgPreset}
                      onChange={(e) => {
                        const id = e.target.value;
                        setNewGiftBgPreset(id);
                        const found = ADMIN_BG_PRESETS.find((b) => b.id === id);
                        if (found) setNewGiftAccent(found.accent);
                      }}
                      title="Фон карточки подарка"
                    >
                      {ADMIN_BG_PRESETS.map((b) => (
                        <option key={b.id} value={b.id}>Фон: {b.label}</option>
                      ))}
                    </select>

                    <select
                      className="select"
                      style={{ width: 145, fontSize: 12 }}
                      value={newGiftPattern}
                      onChange={(e) => setNewGiftPattern(e.target.value)}
                      title="Задний белый силуэт-узор"
                    >
                      {ADMIN_PATTERN_OPTIONS.map((p) => (
                        <option key={p.glyph} value={p.glyph}>Узор: {p.label}</option>
                      ))}
                    </select>

                    <select
                      className="select"
                      style={{ width: 155, fontSize: 12 }}
                      value={newGiftEffect}
                      onChange={(e) => setNewGiftEffect(e.target.value as 'none' | 'glow' | 'neon' | 'gold' | 'holo')}
                      title="Задний эффект и свечение"
                    >
                      {ADMIN_EFFECT_OPTIONS.map((ef) => (
                        <option key={ef.id} value={ef.id}>Эффект: {ef.label}</option>
                      ))}
                    </select>

                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }} title="Свой акцентный цвет">
                      <span>Акцент:</span>
                      <input
                        type="color"
                        value={newGiftAccent}
                        onChange={(e) => setNewGiftAccent(e.target.value)}
                        style={{ width: 28, height: 26, border: 'none', background: 'none', cursor: 'pointer', padding: 0 }}
                      />
                    </label>

                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                      <input type="checkbox" checked={newGiftUpgradable} onChange={(e) => setNewGiftUpgradable(e.target.checked)} />
                      <span>Улучш.</span>
                    </label>
                  </div>

                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="btn btn-lime-soft"
                      disabled={publishingConfig || !newGiftTitle.trim() || !onPublishLiveConfig}
                      onClick={async () => {
                        const cleanTitle = newGiftTitle.trim();
                        if (!cleanTitle) return;
                        const gift: GiftCatalogItem = {
                          ...previewGiftObj,
                          id: editingGiftId || `custom-${Date.now().toString(36)}`
                        };
                        setPublishingConfig(true);
                        try {
                          const nextList = editingGiftId
                            ? liveStoreConfig.customGifts.map((x) => (x.id === editingGiftId ? gift : x))
                            : [gift, ...liveStoreConfig.customGifts];
                          const nextOverrides = { ...liveStoreConfig.priceOverrides };
                          if (editingGiftId && Object.prototype.hasOwnProperty.call(nextOverrides, editingGiftId)) {
                            delete nextOverrides[editingGiftId];
                          }
                          const ok = await onPublishLiveConfig?.({
                            ...liveStoreConfig,
                            customGifts: nextList,
                            priceOverrides: nextOverrides
                          });
                          if (ok) {
                            resetGiftEditor();
                            toast.success(
                              editingGiftId
                                ? `Подарок «${cleanTitle}» обновлён для всех!`
                                : `Подарок «${cleanTitle}» добавлен и виден всем!`
                            );
                          }
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Ошибка публикации');
                        } finally {
                          setPublishingConfig(false);
                        }
                      }}
                    >
                      {editingGiftId ? <Save size={13} /> : <Plus size={13} />}
                      <span>{editingGiftId ? 'Сохранить изменения для всех' : 'Добавить для всех'}</span>
                    </button>

                    {(newGiftTitle.trim() || newGiftDesc.trim() || newGiftImageUrl) && (
                      <button type="button" className="btn btn-ghost" style={{ height: 32, fontSize: 12 }} onClick={resetGiftEditor}>
                        <RotateCcw size={12} />
                        <span>Очистить форму</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Right Live Card Preview Column */}
                <div className="admin-gift-preview-col">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, width: '100%' }}>
                    <span className="panel-meta" style={{ fontSize: 11, fontWeight: 700 }}>
                      ПРЕДПРОСМОТР
                    </span>
                    <div className="segmented" style={{ padding: 2 }}>
                      <button
                        type="button"
                        className={`seg-btn ${previewMode === 'shop' ? 'active' : ''}`}
                        style={{ height: 24, fontSize: 11, padding: '0 9px' }}
                        onClick={() => setPreviewMode('shop')}
                      >
                        В магазине
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${previewMode === 'chat' ? 'active' : ''}`}
                        style={{ height: 24, fontSize: 11, padding: '0 9px' }}
                        onClick={() => setPreviewMode('chat')}
                      >
                        В чате
                      </button>
                    </div>
                  </div>

                  {previewMode === 'shop' ? (
                    <article className={`panel ree-gift-card rarity-${previewGiftObj.rarity}`} style={{ width: '100%', margin: 0 }}>
                      <div className="ree-gift-card-top">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <span className={`spec-chip rarity-chip-${previewGiftObj.rarity}`} style={{ fontSize: 10.5 }}>
                            {previewRarityLabel}
                          </span>
                          {previewGiftObj.limitedSupply && (
                            <span className="spec-chip tabular lime" style={{ fontSize: 10 }}>
                              {previewGiftObj.limitedSupply}/{previewGiftObj.limitedSupply}
                            </span>
                          )}
                        </div>
                        <span className="ree-gift-price tabular">
                          <img src="./coins/ree-coin-front.png" alt="" style={{ width: 15, height: 15 }} />
                          {formatReeCoins(previewGiftObj.price)}
                        </span>
                      </div>

                      <div
                        className="ree-gift-art-stage"
                        style={{
                          position: 'relative',
                          overflow: 'hidden',
                          ['--gift-accent' as string]: previewGiftObj.accentColor,
                          ...(previewGiftObj.cardBg ? { background: previewGiftObj.cardBg } : {})
                        }}
                      >
                        {previewGiftObj.patternGlyph && previewGiftObj.patternGlyph !== 'none' && (
                          <CollectiblePatternBg glyph={previewGiftObj.patternGlyph} compact />
                        )}
                        {previewGiftObj.imageUrl ? (
                          <img
                            src={previewGiftObj.imageUrl}
                            alt={getGiftTitle(previewGiftObj, lang)}
                            className="ree-gift-img"
                            style={{
                              position: 'relative',
                              zIndex: 1,
                              ...(previewEffectCss ? { filter: previewEffectCss } : {})
                            }}
                          />
                        ) : (
                          <span className="ree-gift-emoji" style={{ position: 'relative', zIndex: 1 }}>{previewGiftObj.emoji}</span>
                        )}
                      </div>

                      <div className="ree-gift-info">
                        <div className="ree-gift-name" style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                          <span>{getGiftTitle(previewGiftObj, lang)}</span>
                          {isGiftItemUpgradableEffective(previewGiftObj) && (
                            <span className="spec-chip accent" style={{ fontSize: 9.5, padding: '0 5px' }}>
                              ✦ Апгрейд
                            </span>
                          )}
                        </div>
                        <div className="panel-meta" style={{ fontSize: 12 }}>{getGiftDesc(previewGiftObj, lang)}</div>
                      </div>

                      <div className="ree-gift-actions" style={{ pointerEvents: 'none', opacity: 0.88 }}>
                        <span className="btn btn-primary" style={{ flex: 1, height: 30, fontSize: 11.5 }}>
                          <Send size={12} />
                          <span>Подарить</span>
                        </span>
                        <span className="btn btn-secondary" style={{ height: 30, fontSize: 11.5 }}>
                          <Heart size={12} />
                          <span>Себе</span>
                        </span>
                      </div>
                    </article>
                  ) : (
                    <article
                      className={`ree-tg-gift-card ${previewGiftObj.cardBg ? 'has-backdrop' : ''}`}
                      style={{
                        width: '100%',
                        maxWidth: '100%',
                        margin: 0,
                        ['--tg-gift-accent' as string]: previewGiftObj.accentColor,
                        ...(previewGiftObj.cardBg ? { background: previewGiftObj.cardBg } : {})
                      }}
                    >
                      {previewGiftObj.patternGlyph && previewGiftObj.patternGlyph !== 'none' && (
                        <CollectiblePatternBg glyph={previewGiftObj.patternGlyph} compact />
                      )}
                      <div className="ree-tg-gift-glow" aria-hidden="true" />
                      <div className="ree-tg-gift-badges">
                        <span className="ree-tg-gift-pill">{previewRarityLabel}</span>
                        {previewGiftObj.limitedSupply && (
                          <span className="ree-tg-gift-pill tabular">#1/{previewGiftObj.limitedSupply}</span>
                        )}
                      </div>
                      <div className="ree-tg-gift-art-wrap" style={{ width: 88, height: 88 }}>
                        <div className="ree-tg-gift-orb" aria-hidden="true" />
                        {previewGiftObj.imageUrl ? (
                          <img
                            src={previewGiftObj.imageUrl}
                            alt={getGiftTitle(previewGiftObj, lang)}
                            className="ree-tg-gift-art-img"
                            style={{ width: 76, height: 76, ...(previewEffectCss ? { filter: previewEffectCss } : {}) }}
                          />
                        ) : (
                          <span style={{ fontSize: 48, position: 'relative', zIndex: 1 }}>{previewGiftObj.emoji}</span>
                        )}
                      </div>
                      <div className="ree-tg-gift-headline">
                        <span className="ree-tg-gift-direction">Подарок от</span>
                        <span className="ree-tg-gift-peer-chip">@Seniiree</span>
                      </div>
                      <div className="ree-tg-gift-meta-row">
                        <span className="ree-tg-gift-title">{getGiftTitle(previewGiftObj, lang)}</span>
                        <span className="ree-tg-gift-price tabular">
                          <img src="./coins/ree-coin-front.png" alt="" />
                          {formatReeCoins(previewGiftObj.price)}
                        </span>
                      </div>
                      <span className="ree-tg-gift-view-btn" style={{ pointerEvents: 'none' }}>
                        <Eye size={13} />
                        <span>Посмотреть</span>
                      </span>
                    </article>
                  )}
                </div>
              </div>

              {liveStoreConfig.customGifts.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                  {liveStoreConfig.customGifts.map((cg) => (
                    <span
                      key={cg.id}
                      className={`spec-chip ${editingGiftId === cg.id ? 'lime' : ''}`}
                      style={{ gap: 6, fontSize: 11.5, cursor: 'pointer' }}
                      onClick={() => loadGiftIntoEditor(cg)}
                      title="Нажмите, чтобы редактировать в редакторе"
                    >
                      <span>{getGiftTitle(cg, lang)} ({formatReeCoins(cg.price)} RC)</span>
                      <button
                        type="button"
                        disabled={publishingConfig}
                        style={{ background: 'none', border: 'none', color: 'var(--negative)', cursor: 'pointer', padding: 0 }}
                        onClick={async (e) => {
                          e.stopPropagation();
                          setPublishingConfig(true);
                          try {
                            const nextOverrides = { ...liveStoreConfig.priceOverrides };
                            delete nextOverrides[cg.id];
                            await onPublishLiveConfig?.({
                              ...liveStoreConfig,
                              priceOverrides: nextOverrides,
                              customGifts: liveStoreConfig.customGifts.filter((x) => x.id !== cg.id)
                            });
                            if (editingGiftId === cg.id) resetGiftEditor();
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : 'Ошибка удаления подарка');
                          } finally {
                            setPublishingConfig(false);
                          }
                        }}
                      >
                        ✕
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* Admin Promo Codes Manager & Usage Monitor */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Ticket size={16} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">
              {tr(lang, {
                ru: 'Промокоды на Ree Коины и Подарки',
                uk: 'Промокоди на Ree Коїни та Подарунки',
                en: 'Promo Codes & Usage Monitor'
              })}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ height: 28, fontSize: 11.5 }}
            disabled={loadingPromoStats}
            onClick={async () => {
              setLoadingPromoStats(true);
              try {
                setPromoStats(await fetchPromoClaimStats());
              } finally {
                setLoadingPromoStats(false);
              }
            }}
          >
            <RefreshCw size={12} />
            <span>{loadingPromoStats ? '…' : 'Обновить счётчики'}</span>
          </button>
        </div>

        <div className="field-row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            type="text"
            className="input mono"
            style={{ width: 155, fontSize: 12 }}
            maxLength={24}
            value={promoCodeDraft}
            onChange={(e) => setPromoCodeDraft(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
            placeholder="КОД (REIT2026)"
          />
          <input
            type="number"
            min={0}
            className="input mono"
            style={{ width: 105, fontSize: 12 }}
            value={promoCoinsDraft}
            onChange={(e) => setPromoCoinsDraft(e.target.value)}
            placeholder="Коины"
            title="Награда Ree Коинами"
          />
          <select
            className="select"
            style={{ flex: 1, minWidth: 185, fontSize: 12 }}
            value={promoGiftIdDraft}
            onChange={(e) => {
              const nextGid = e.target.value;
              setPromoGiftIdDraft(nextGid);
              const metaPicked = effectiveCatalog.find((g) => g.id === nextGid);
              if (!nextGid || !isGiftItemUpgradableEffective(metaPicked)) {
                setPromoGiftUpgradedDraft(false);
              }
            }}
          >
            <option value="">— Без подарка —</option>
            {effectiveCatalog.map((g) => (
              <option key={g.id} value={g.id}>
                Подарок: {getGiftTitle(g, lang)}
              </option>
            ))}
          </select>
          {promoGiftIdDraft && (() => {
            const pickedPromoGift = effectiveCatalog.find((g) => g.id === promoGiftIdDraft);
            if (!isGiftItemUpgradableEffective(pickedPromoGift)) return null;
            return (
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
                <input type="checkbox" checked={promoGiftUpgradedDraft} onChange={(e) => setPromoGiftUpgradedDraft(e.target.checked)} />
                <span>Улучш.</span>
              </label>
            );
          })()}
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12 }}>
            <input type="checkbox" checked={promoUnlimited} onChange={(e) => setPromoUnlimited(e.target.checked)} />
            <span>Безлимит ∞</span>
          </label>
          {!promoUnlimited && (
            <input
              type="number"
              min={1}
              className="input mono"
              style={{ width: 90, fontSize: 12 }}
              value={promoMaxUsesDraft}
              onChange={(e) => setPromoMaxUsesDraft(e.target.value)}
              placeholder="Лимит"
              title="Максимум активаций"
            />
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={publishingConfig || !promoCodeDraft.trim() || !onPublishLiveConfig}
            onClick={async () => {
              const code = promoCodeDraft.trim().toUpperCase();
              if (!code) return;
              const coinsNum = Math.max(0, Math.floor(Number(promoCoinsDraft) || 0));
              if (coinsNum <= 0 && !promoGiftIdDraft) {
                toast.warning('Укажите коины или подарок для промокода');
                return;
              }
              const pickedGiftMeta = promoGiftIdDraft ? effectiveCatalog.find((g) => g.id === promoGiftIdDraft) : undefined;
              const canPromoUp = Boolean(pickedGiftMeta && promoGiftUpgradedDraft && isGiftItemUpgradableEffective(pickedGiftMeta));
              const promo: LivePromoCode = {
                code,
                coinsReward: coinsNum,
                ...(promoGiftIdDraft ? { giftId: promoGiftIdDraft, giftUpgraded: canPromoUp } : {}),
                maxUses: promoUnlimited ? null : Math.max(1, Math.floor(Number(promoMaxUsesDraft) || 10)),
                active: true,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              };
              setPublishingConfig(true);
              try {
                const rest = liveStoreConfig.promoCodes.filter((p) => p.code !== code);
                const ok = await onPublishLiveConfig?.({
                  ...liveStoreConfig,
                  promoCodes: [promo, ...rest]
                });
                if (ok) {
                  setPromoCodeDraft('');
                  toast.success(`Промокод ${code} опубликован!`);
                }
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Ошибка создания промокода');
              } finally {
                setPublishingConfig(false);
              }
            }}
          >
            <Plus size={13} />
            <span>Создать промокод</span>
          </button>
        </div>

        {liveStoreConfig.promoCodes.length > 0 && (
          <div className="row-list" style={{ gap: 6 }}>
            {liveStoreConfig.promoCodes.map((p) => {
              const used = promoStats[p.code]?.count || 0;
              const giftMeta = p.giftId ? effectiveCatalog.find((g) => g.id === p.giftId) : undefined;
              return (
                <div key={p.code} className="instance-row" style={{ padding: '8px 12px', cursor: 'default', opacity: p.active ? 1 : 0.55 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span className="spec-chip lime mono" style={{ fontSize: 12 }}>{p.code}</span>
                    <span style={{ fontSize: 12 }}>
                      {p.coinsReward > 0 ? `+${formatReeCoins(p.coinsReward)} RC` : ''}
                      {p.coinsReward > 0 && giftMeta ? ' + ' : ''}
                      {giftMeta ? `🎁 ${getGiftTitle(giftMeta, lang)}` : ''}
                    </span>
                    <span className="spec-chip tabular" style={{ fontSize: 11.5 }}>
                      Использовано: {used} / {p.maxUses === null ? '∞' : p.maxUses}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                    {p.maxUses !== null && (
                      <>
                        {[10, 50].map((addN) => (
                          <button
                            key={addN}
                            type="button"
                            className="btn btn-secondary"
                            style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                            disabled={publishingConfig}
                            title={`Пополнить на +${addN} использований`}
                            onClick={async () => {
                              setPublishingConfig(true);
                              try {
                                const ok = await onPublishLiveConfig?.({
                                  ...liveStoreConfig,
                                  promoCodes: liveStoreConfig.promoCodes.map((item) =>
                                    item.code === p.code
                                      ? { ...item, maxUses: (item.maxUses || 0) + addN, updatedAt: new Date().toISOString() }
                                      : item
                                  )
                                });
                                if (ok) toast.success(`${p.code}: пополнено на +${addN} использований`);
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : 'Ошибка обновления промокода');
                              } finally {
                                setPublishingConfig(false);
                              }
                            }}
                          >
                            +{addN}
                          </button>
                        ))}
                      </>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 26, padding: '0 8px', fontSize: 11 }}
                      disabled={publishingConfig}
                      onClick={async () => {
                        setPublishingConfig(true);
                        try {
                          await onPublishLiveConfig?.({
                            ...liveStoreConfig,
                            promoCodes: liveStoreConfig.promoCodes.map((item) =>
                              item.code === p.code ? { ...item, active: !item.active } : item
                            )
                          });
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Ошибка обновления промокода');
                        } finally {
                          setPublishingConfig(false);
                        }
                      }}
                    >
                      {p.active ? 'Выкл' : 'Вкл'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline"
                      style={{ height: 26, padding: '0 7px' }}
                      disabled={publishingConfig}
                      onClick={async () => {
                        setPublishingConfig(true);
                        try {
                          await onPublishLiveConfig?.({
                            ...liveStoreConfig,
                            promoCodes: liveStoreConfig.promoCodes.filter((item) => item.code !== p.code)
                          });
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Ошибка удаления промокода');
                        } finally {
                          setPublishingConfig(false);
                        }
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* App Updates Publisher (GitHub Releases + Live Signed Announcement) */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={15} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">Обновления лаунчера (GitHub Releases + Live Анонс)</h2>
          </div>
          <span className={`spec-chip ${liveStoreConfig.appUpdate?.active ? 'lime' : ''}`} style={{ fontSize: 11 }}>
            {liveStoreConfig.appUpdate?.active
              ? 'Активен анонс обновления (Beta)'
              : 'Нет активного анонса'}
          </span>
        </div>
        <p className="panel-meta" style={{ margin: 0, fontSize: 12 }}>
          Укажите GitHub-репозиторий (owner/repo) для автопроверки GitHub Releases и/или опубликуйте версию напрямую с подписью ECDSA. Пользователи увидят полноэкранное окно, а при нажатии «Потом» — компактное уведомление при каждом запуске.
        </p>
        <div className="field-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input mono"
            style={{ flex: 1, minWidth: 200, fontSize: 12 }}
            value={updGithubRepo}
            onChange={(e) => setUpdGithubRepo(e.target.value)}
            placeholder="GitHub Repo (напр. Sen1ireeshk0/reit-launcher)"
          />
          <input
            className="input mono"
            style={{ width: 130, fontSize: 12 }}
            value={updVersion}
            onChange={(e) => setUpdVersion(e.target.value)}
            placeholder="Версия (1.0.1)"
          />
          <input
            className="input"
            style={{ flex: 1, minWidth: 180, fontSize: 12 }}
            value={updTitle}
            onChange={(e) => setUpdTitle(e.target.value)}
            placeholder="Заголовок релиза"
          />
        </div>
        <div className="field-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input mono"
            style={{ flex: 1, minWidth: 220, fontSize: 12 }}
            value={updDownloadUrl}
            onChange={(e) => setUpdDownloadUrl(e.target.value)}
            placeholder="Прямая HTTPS-ссылка на ReitLauncher-Setup.exe (опц.)"
          />
          <input
            className="input mono"
            style={{ flex: 1, minWidth: 220, fontSize: 12 }}
            value={updReleaseUrl}
            onChange={(e) => setUpdReleaseUrl(e.target.value)}
            placeholder="Страница релиза https://... (опц.)"
          />
        </div>
        <textarea
          className="input"
          rows={3}
          style={{ width: '100%', fontSize: 12, paddingTop: 8, paddingBottom: 8, resize: 'vertical' }}
          value={updNotes}
          onChange={(e) => setUpdNotes(e.target.value)}
          placeholder="Список изменений (changelog)…"
        />
        <div className="field-row" style={{ gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {liveStoreConfig.appUpdate?.active && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={publishingConfig || !onPublishLiveConfig}
              onClick={async () => {
                setPublishingConfig(true);
                try {
                  const ok = await onPublishLiveConfig?.({
                    ...liveStoreConfig,
                    appUpdate: {
                      active: false,
                      version: liveStoreConfig.appUpdate?.version || '',
                      ...(updGithubRepo.trim() ? { githubRepo: updGithubRepo.trim() } : {})
                    }
                  });
                  if (ok) toast.info('Анонс обновления отключён');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Ошибка отключения анонса');
                } finally {
                  setPublishingConfig(false);
                }
              }}
            >
              Отключить анонс
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={publishingConfig || !onPublishLiveConfig || (!updVersion.trim() && !updGithubRepo.trim())}
            onClick={async () => {
              const cleanVer = updVersion.trim().replace(/^v/i, '');
              if (cleanVer && !/^\d+\.\d+\.\d+$/.test(cleanVer)) {
                toast.warning('Укажите версию в формате X.Y.Z (например 1.0.1)');
                return;
              }
              setPublishingConfig(true);
              try {
                const ok = await onPublishLiveConfig?.({
                  ...liveStoreConfig,
                  appUpdate: {
                    active: Boolean(cleanVer),
                    version: cleanVer,
                    ...(updTitle.trim() ? { title: updTitle.trim() } : {}),
                    ...(updNotes.trim() ? { notes: updNotes.trim() } : {}),
                    ...(updDownloadUrl.trim() ? { downloadUrl: updDownloadUrl.trim() } : {}),
                    ...(updReleaseUrl.trim() ? { releaseUrl: updReleaseUrl.trim() } : {}),
                    ...(updGithubRepo.trim() ? { githubRepo: updGithubRepo.trim() } : {}),
                    publishedAt: new Date().toISOString()
                  }
                });
                if (ok) toast.success(cleanVer ? 'Обновление Beta опубликовано для всех!' : 'Настройки GitHub Releases сохранены!');
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Ошибка публикации обновления');
              } finally {
                setPublishingConfig(false);
              }
            }}
          >
            <Save size={13} />
            <span>Опубликовать обновление</span>
          </button>
        </div>
      </section>

      {/* Per-account Status / Bio Character Limits Override (signed ECDSA -> Worker D1) */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Tag size={15} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">Лимиты статуса и описания (Ree ID)</h2>
          </div>
          <span className="spec-chip" style={{ fontSize: 11 }}>По умолчанию: 30 / 300</span>
        </div>
        <p className="panel-meta" style={{ margin: 0, fontSize: 12 }}>
          Выдайте конкретному аккаунту повышенный лимит символов или безлимит (<code>0</code> = ∞). Подписывается ключом владельца и проверяется на сервере.
        </p>
        <div className="field-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            className="input mono"
            style={{ flex: 2, minWidth: 200, fontSize: 12 }}
            value={limitTarget}
            onChange={(e) => setLimitTarget(e.target.value)}
            placeholder="email или @username получателя"
          />
          <input
            className="input mono"
            type="number"
            min={0}
            max={10000}
            style={{ width: 120, fontSize: 12 }}
            value={limitStatusVal}
            onChange={(e) => setLimitStatusVal(e.target.value)}
            placeholder="Статус (0=∞)"
            title="Лимит символов статуса (0 = безлимит)"
          />
          <input
            className="input mono"
            type="number"
            min={0}
            max={10000}
            style={{ width: 120, fontSize: 12 }}
            value={limitBioVal}
            onChange={(e) => setLimitBioVal(e.target.value)}
            placeholder="О себе (0=∞)"
            title="Лимит символов описания (0 = безлимит)"
          />
          <button
            type="button"
            className="btn btn-primary"
            disabled={grantingLimits || !limitTarget.trim()}
            onClick={async () => {
              if (!window.obsidianAPI?.auth?.signAdminPayload) {
                toast.error('Недоступна подпись владельца');
                return;
              }
              const rawTarget = limitTarget.trim().toLowerCase();
              const isEmail = rawTarget.includes('@') && rawTarget.includes('.') && !rawTarget.startsWith('@');
              const statusLimit = Math.max(0, Math.min(10000, Math.floor(Number(limitStatusVal) || 0)));
              const bioLimit = Math.max(0, Math.min(10000, Math.floor(Number(limitBioVal) || 0)));
              const grantId = `lim-${crypto.randomUUID()}`;
              const exp = Date.now() + 10 * 60 * 1000;
              const payload: Record<string, unknown> = {
                grantId,
                exp,
                ...(isEmail ? { emailLower: rawTarget } : { usernameLower: rawTarget.replace(/^@/, '') }),
                statusLimit,
                bioLimit
              };
              const canonicalize = (val: unknown): string => {
                if (val === null || typeof val !== 'object') return JSON.stringify(val);
                if (Array.isArray(val)) return '[' + val.map((x) => canonicalize(x)).join(',') + ']';
                const obj = val as Record<string, unknown>;
                const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
                return '{' + keys.map((k) => `${JSON.stringify(k)}:${canonicalize(obj[k])}`).join(',') + '}';
              };
              setGrantingLimits(true);
              try {
                const sig = await window.obsidianAPI.auth.signAdminPayload(canonicalize(payload));
                const resp = await callReitWorker<{ ok?: boolean; error?: string }>({
                  endpoint: '/economy/admin-grant',
                  method: 'POST',
                  body: { payload, sig }
                });
                if (!resp.ok || !resp.data?.ok) {
                  toast.error(resp.data?.error || `Ошибка сервера (HTTP ${resp.status})`);
                } else {
                  toast.success(`Лимиты для ${rawTarget}: статус ${statusLimit === 0 ? '∞' : statusLimit}, описание ${bioLimit === 0 ? '∞' : bioLimit}`);
                }
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Ошибка выдачи лимитов');
              } finally {
                setGrantingLimits(false);
              }
            }}
          >
            <Save size={13} />
            <span>Применить лимиты</span>
          </button>
        </div>
      </section>

      {/* Owner Signing Key Status & Encrypted Cross-PC Backup */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={15} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">Криптографический ключ подписи Админки (ECDSA P-256)</h2>
          </div>
          <span className={`spec-chip ${hasSigningKey ? 'lime' : 'warning'}`} style={{ fontSize: 11 }}>
            {hasSigningKey ? 'Активен (DPAPI)' : 'Не найден'}
          </span>
        </div>
        <p className="panel-meta" style={{ margin: 0, fontSize: 12 }}>
          Приватный ключ хранится только на твоём ПК в Windows DPAPI и не попадает в .exe сборки. Для переноса на второй ПК зашифруй ключ паролем.
        </p>
        <div className="field-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <input
            type="password"
            className="input"
            style={{ width: 200, fontSize: 12 }}
            value={keyPassphrase}
            onChange={(e) => setKeyPassphrase(e.target.value)}
            placeholder="Пароль (мин. 6 символов)"
          />
          <button
            type="button"
            className="btn btn-secondary"
            style={{ height: 32, fontSize: 12 }}
            onClick={async () => {
              try {
                const tok = await window.obsidianAPI?.auth?.exportOwnerSigningKey?.(keyPassphrase);
                if (tok) {
                  setExportedSigningBundle(tok);
                  await navigator.clipboard?.writeText(tok);
                  toast.success('Зашифрованный ключ скопирован в буфер!');
                }
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Ошибка экспорта');
              }
            }}
          >
            Экспортировать на 2-й ПК
          </button>
          <input
            type="text"
            className="input mono"
            style={{ flex: 1, minWidth: 180, fontSize: 11 }}
            value={importSigningBundle || exportedSigningBundle}
            onChange={(e) => setImportSigningBundle(e.target.value)}
            placeholder="REITKEY_ADMIN1..."
          />
          <button
            type="button"
            className="btn btn-lime-soft"
            style={{ height: 32, fontSize: 12 }}
            onClick={async () => {
              try {
                const rawBundle = (importSigningBundle || exportedSigningBundle).trim();
                const ok = await window.obsidianAPI?.auth?.importOwnerSigningKey?.({
                  bundle: rawBundle,
                  passphrase: keyPassphrase
                });
                if (ok) {
                  setHasSigningKey(true);
                  setImportSigningBundle('');
                  toast.success('Ключ подписи импортирован и запечатан DPAPI!');
                }
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Ошибка импорта');
              }
            }}
          >
            Импортировать ключ
          </button>
        </div>
      </section>

      {/* Admin Tag & Badge Distribution */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Gift size={16} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">
              {tr(lang, {
                ru: 'Раздача тегов и значков игрокам',
                uk: 'Роздача тегів та значків гравцям',
                en: 'Tag & Badge Distribution'
              })}
            </h2>
          </div>
          {onCleanVaultDrafts && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ height: 28, fontSize: 11.5 }}
              onClick={onCleanVaultDrafts}
              title="Удалить временные обрезанные черновики профилей"
            >
              Очистить черновики
            </button>
          )}
        </div>

        <p className="panel-meta" style={{ margin: 0 }}>
          {tr(lang, {
            ru: 'Выдайте личный тег или значки профилю на этом ПК напрямую, либо создайте короткий код TAG-XXXX-XXXX (как промокоды) — игрок активирует его у себя в Ree ID → Оформление.',
            uk: 'Видайте особистий тег або значки профілю на цьому ПК напряму або створіть короткий код TAG-XXXX-XXXX (як промокоди)',
            en: 'Grant custom tags and badges locally, or issue a short signed TAG-XXXX-XXXX code for players on any PC.'
          })}
        </p>

        {vaultProfiles.length > 0 && (
          <div className="field">
            <span className="field-label">
              {tr(lang, { ru: 'Профили на этом ПК', uk: 'Профілі на цьому ПК', en: 'Saved profiles on this PC' })}
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {vaultProfiles.map(({ vaultKey, profile: vp }) => {
                const linkedEmail = vp.linkedProviders?.google?.email || vp.email || '';
                const isActive =
                  Boolean(reeId) &&
                  ((reeId?.accountKey && vp.accountKey && reeId.accountKey === vp.accountKey) ||
                    (reeId?.username.toLowerCase() === vp.username.toLowerCase() &&
                      (!linkedEmail ||
                        (reeId?.linkedProviders?.google?.email || '').toLowerCase() === linkedEmail.toLowerCase())));
                return (
                  <div key={vaultKey} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                    <button
                      type="button"
                      className={`seg-btn ${grantTarget.toLowerCase() === vp.username.toLowerCase() ? 'active' : ''}`}
                      style={{ fontSize: 12, border: '1px solid var(--border-subtle)' }}
                      onClick={() => setGrantTarget(vp.username)}
                      title={linkedEmail || vaultKey}
                    >
                      @{vp.username} ({linkedEmail || vp.provider})
                    </button>
                    {onRemoveVaultProfile && !isActive && (
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        style={{ height: 28, padding: '0 7px' }}
                        onClick={() => onRemoveVaultProfile(vaultKey)}
                        title={tr(lang, {
                          ru: `Удалить @${vp.username} (${linkedEmail || vaultKey}) из Vault и облака`,
                          uk: `Видалити @${vp.username} (${linkedEmail || vaultKey}) з Vault та хмари`,
                          en: `Remove @${vp.username} from Vault and cloud`
                        })}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="field-row">
          <div className="field" style={{ flex: 1 }}>
            <label className="field-label">
              {tr(lang, { ru: 'Ник / @username получателя', uk: 'Нік / @username отримувача', en: 'Recipient @username' })}
            </label>
            <input
              type="text"
              className="input mono"
              style={{ fontSize: 12 }}
              value={grantTarget}
              onChange={(e) => setGrantTarget(e.target.value)}
              placeholder={tr(lang, { ru: 'Оставьте пустым для общего кода', uk: 'Залиште порожнім для спільного коду', en: 'Leave empty for any user code' })}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label className="field-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Tag size={12} />
                <span>{tr(lang, { ru: 'Личный тег (опционально)', uk: 'Особистий тег (опціонально)', en: 'Custom Tag (optional)' })}</span>
              </span>
            </label>
            <input
              type="text"
              className="input"
              style={{ fontSize: 12 }}
              value={grantTag}
              onChange={(e) => setGrantTag(e.target.value)}
              placeholder={tr(lang, { ru: 'Напр.: VIP · Друг автора · Модер', uk: 'Напр.: VIP · Друг автора · Модер', en: 'e.g. VIP · Helper · Legend' })}
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label className="field-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <KeyRound size={12} />
                <span>{tr(lang, { ru: 'Свой код (пусто = TAG-XXXX)', uk: 'Свій код (порожньо = TAG-XXXX)', en: 'Custom Code (blank = auto)' })}</span>
              </span>
            </label>
            <input
              type="text"
              className="input mono"
              style={{ fontSize: 12 }}
              value={grantCustomCode}
              onChange={(e) => setGrantCustomCode(e.target.value.toUpperCase())}
              placeholder="TAG-EGOR-VIP"
            />
          </div>
        </div>

        <div className="field">
          <label className="field-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Award size={12} />
              <span>{tr(lang, { ru: 'Значки для выдачи', uk: 'Значки для видачі', en: 'Badges to grant' })}</span>
            </span>
          </label>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {GRANTABLE_EXTRA_BADGES.map((g) => ({
              id: g.id,
              label: tr(lang, { ru: g.labelRu, uk: g.labelUk, en: g.labelEn }),
              tone: g.tone
            })).map((item) => {
              const picked = grantBadges.includes(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`seg-btn ${picked ? 'active' : ''}`}
                  style={{
                    fontSize: 12,
                    border: picked ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5
                  }}
                  onClick={() => toggleGrantBadgeSelection(item.id)}
                >
                  {picked && <Check size={11} style={{ color: 'var(--lime)' }} />}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="field-row" style={{ flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary" onClick={handleApplyLocalGrant}>
            <Send size={14} />
            <span>{tr(lang, { ru: 'Выдать локально', uk: 'Видати локально', en: 'Grant Locally' })}</span>
          </button>
          <button type="button" className="btn btn-lime-soft" onClick={handleGenerateGrantCode}>
            <KeyRound size={14} />
            <span>{tr(lang, { ru: 'Создать код для другого ПК', uk: 'Створити код для іншого ПК', en: 'Create Cross-PC Grant Code' })}</span>
          </button>
        </div>

        {generatedGrantCode && (
          <div className="field-row" style={{ alignItems: 'center' }}>
            <input
              type="text"
              readOnly
              className="input mono"
              style={{ fontSize: 11 }}
              value={generatedGrantCode}
              onClick={(e) => (e.target as HTMLInputElement).select()}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                await navigator.clipboard?.writeText(generatedGrantCode);
                toast.success(tr(lang, { ru: 'Код скопирован', uk: 'Код скопійовано', en: 'Code copied' }));
              }}
            >
              <Copy size={13} />
              <span>{tr(lang, { ru: 'Копировать', uk: 'Копіювати', en: 'Copy' })}</span>
            </button>
          </div>
        )}
      </section>

      {/* OAuth & Browser-Cookie Cloud Sync Config */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <KeyRound size={16} style={{ color: 'var(--lime)' }} />
            <h2 className="panel-title">
              {tr(lang, {
                ru: 'OAuth через браузер и облако (Google / Microsoft)',
                uk: 'OAuth через браузер і хмару (Google / Microsoft)',
                en: 'Browser OAuth & Cloud Sync'
              })}
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 30, fontSize: 12 }}
            disabled={savingOAuth}
            onClick={handleSaveOAuthConfig}
          >
            <Save size={13} />
            <span>{savingOAuth ? '…' : tr(lang, { ru: 'Сохранить ID', uk: 'Зберегти ID', en: 'Save OAuth IDs' })}</span>
          </button>
        </div>

        <p className="panel-meta" style={{ margin: 0 }}>
          {tr(lang, {
            ru: 'Сервисы бесплатны. Укажи один раз свои Client ID (сюда или в electron/oauthConfig.json перед сборкой .exe) — вход откроется в Chrome/браузере с твоими куками, а профиль будет сохраняться в Google Drive между ПК.',
            uk: 'Сервіси безкоштовні. Вкажи один раз свої Client ID (сюди або в electron/oauthConfig.json перед збіркою .exe) — вхід відкриється в браузері, а профіль зберігатиметься в Google Drive між ПК.',
            en: 'Configure free OAuth Client IDs once (saved locally or baked into electron/oauthConfig.json for release builds).'
          })}
        </p>

        <div className="field-row">
          <div className="field" style={{ flex: 1 }}>
            <label className="field-label">
              <span>Google Client ID (Google Drive Cloud)</span>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                onClick={() => openExternalUrl('https://console.cloud.google.com/apis/credentials')}
              >
                <ExternalLink size={11} /> Google Console
              </button>
            </label>
            <input
              className="input mono"
              style={{ fontSize: 12 }}
              value={oauthCfg.googleClientId}
              onChange={(e) => setOauthCfg({ ...oauthCfg, googleClientId: e.target.value })}
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
            />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label className="field-label">
              {tr(lang, {
                ru: 'Google Client Secret (если требует)',
                uk: 'Google Client Secret (якщо потрібно)',
                en: 'Google Client Secret (if required)'
              })}
            </label>
            <input
              className="input mono"
              type="password"
              style={{ fontSize: 12 }}
              value={oauthCfg.googleClientSecret}
              onChange={(e) => setOauthCfg({ ...oauthCfg, googleClientSecret: e.target.value })}
              placeholder={oauthCfg.hasGoogleSecret ? '•••••••• (сохранено в шифре)' : 'GOCSPX-...'}
            />
          </div>
        </div>

        <div className="field-row">
          <div className="field" style={{ flex: 1 }}>
            <label className="field-label">
              <span>
                {tr(lang, {
                  ru: 'Microsoft Azure Client ID (вход в браузере)',
                  uk: 'Microsoft Azure Client ID (вхід у браузері)',
                  en: 'Microsoft Azure Client ID (Browser OAuth)'
                })}
              </span>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                onClick={() => openExternalUrl('https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade')}
              >
                <ExternalLink size={11} /> Azure
              </button>
            </label>
            <input
              className="input mono"
              style={{ fontSize: 12 }}
              value={oauthCfg.microsoftClientId}
              onChange={(e) => setOauthCfg({ ...oauthCfg, microsoftClientId: e.target.value })}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
            />
          </div>
        </div>
      </section>

      {/* Collapsible Sanitized State Inspector */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <h2 className="panel-title">
            {tr(lang, {
              ru: 'Инспектор состояния (без токенов)',
              uk: 'Інспектор стану (без токенів)',
              en: 'State Inspector (Redacted)'
            })}
          </h2>
          <button
            type="button"
            className="btn btn-ghost"
            style={{ height: 28, fontSize: 12 }}
            onClick={() => setShowRawState((v) => !v)}
          >
            {showRawState
              ? tr(lang, { ru: 'Свернуть', uk: 'Згорнути', en: 'Collapse' })
              : tr(lang, { ru: 'Развернуть JSON', uk: 'Розгорнути JSON', en: 'Expand JSON' })}
          </button>
        </div>
        {showRawState && (
          <pre
            className="mono"
            style={{
              margin: 0,
              padding: 12,
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              fontSize: 11,
              lineHeight: 1.5,
              maxHeight: 320,
              overflow: 'auto',
              color: 'var(--ink-secondary)'
            }}
          >
            {JSON.stringify(sanitizedSnapshot, null, 2)}
          </pre>
        )}
      </section>
    </div>
  );
};
