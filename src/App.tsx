import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Phone, PhoneOff, Video } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import {
  CloudArchivedInstance,
  CloudSyncBundle,
  CloudWorldRecord,
  FriendMessage,
  FriendRecord,
  GiftCatalogItem,
  HostedServerProfile,
  InstalledMod,
  JavaRuntime,
  LaunchProgress,
  LauncherAccount,
  LauncherSettings,
  LauncherStats,
  LiveStoreConfig,
  LoaderCompat,
  LogEntry,
  MinecraftInstance,
  MojangVersion,
  NavTab,
  PersistedState,
  ReceivedGift,
  ReeIdProfile,
  ReeWorkspaceSnapshot,
  ResolvedAppUpdate,
  SavedCape,
  SavedSkin,
  SavedServer
} from './types/launcher';
import { DEFAULT_REE_COINS, DEFAULT_STATE, DEFAULT_STATS, FALLBACK_VERSIONS } from './data/defaults';
import { t, tr } from './lib/i18n';
import { playCallSound, startIncomingRingtone, stopIncomingRingtone } from './lib/callSounds';
import { evaluateAchievements, getAchievementById, LAUNCHER_ACHIEVEMENTS } from './lib/achievements';
import { getReeIdVaultKeys, isOwnerAdmin, isOwnerBadgeId } from './lib/admin';
import { getActiveCloudMirrors, pullNewestFromAllClouds, syncProfileToAllClouds } from './lib/reeSync';
import {
  CLICKS_PER_COIN,
  COIN_QUESTS,
  computeGiftSellInfo,
  DAILY_CLICKER_COIN_LIMIT,
  fetchLimitedStockClaims,
  formatReeCoins,
  getGiftById,
  getGiftTitle,
  getGiftUpgradeCost,
  mergeLimitedClaims,
  normalizeReeCoinsState,
  resolveGiftsList,
  publishLimitedStockClaim,
  publishLimitedStockSnapshot,
  rollCollectibleTraits,
  subscribeLimitedStock
} from './lib/reeCoins';
import {
  E2eePairContext,
  buildSignedKeyHello,
  computeSafetyNumber,
  decryptAndVerifyDmPacket,
  derivePrivatePairContext,
  encryptSignedDmPacket,
  ensureMyE2eeIdentity,
  fetchPublicReeProfile,
  fetchTopicHistory,
  getInboxTopic,
  publishPublicReeProfile,
  sendEncryptedChatMessage,
  sendRelayPacket,
  setRelayActivityMode,
  subscribeTopicSse,
  verifySignedKeyHello
} from './lib/friendsRelay';
import {
  fetchLiveStoreConfig,
  fetchPromoClaimStats,
  getEffectiveGiftCatalog,
  isGiftItemUpgradableEffective,
  loadCachedLiveStoreConfig,
  pickBestAvailableUpdate,
  publishLiveStoreConfig,
  publishPromoClaim,
  subscribeLiveStoreConfig,
  verifyIncomingAdminGiftDrop
} from './lib/liveAdmin';
import { callReitWorker, clearVersionBlocked, onVersionBlocked } from './lib/workerConfig';
import {
  authenticateGoogleReeId,
  clearAllLocalEditTimestamps,
  cloudDeleteReeId,
  deleteInstanceFromDisk,
  deleteWorldFromCloud,
  fetchLoaderCompat,
  fetchMojangVersions,
  getInstanceDir,
  getLastLocalEditIso,
  getSystemInfo,
  isElectronEnv,
  listInstanceMods,
  loadPersistedState,
  restoreInstanceFromCloud,
  restoreWorldFromCloud,
  savePersistedState,
  setLastLocalEditIso,
  snapshotInstanceForCloud,
  syncInstanceWorldsToCloud,
  uploadWorldToCloud
} from './lib/bridge';
import { TitleBar } from './components/TitleBar';
import { Sidebar } from './components/Sidebar';
import { LaunchSplash } from './components/LaunchSplash';
import { FunOverlay } from './components/FunOverlay';
import { GoogleConsentModal } from './components/GoogleConsentModal';
import { UpdateOverlayModal, UpdateReminderBanner } from './components/UpdateModal';
import type { HelpTopic } from './components/HelpFaqModal';
import type { PrismTab } from './components/InstanceSettingsModal';
import { HomeView } from './views/HomeView';
import type { ElyByAuthSyncPayload, MicrosoftAuthSyncPayload } from './views/ReeIdView';

const InstancesView = React.lazy(() =>
  import('./views/InstancesView').then((m) => ({ default: m.InstancesView }))
);
const SkinEditorView = React.lazy(() =>
  import('./views/SkinEditorView').then((m) => ({ default: m.SkinEditorView }))
);
const ServersView = React.lazy(() =>
  import('./views/ServersView').then((m) => ({ default: m.ServersView }))
);
const AccountsView = React.lazy(() =>
  import('./views/AccountsView').then((m) => ({ default: m.AccountsView }))
);
const ReeIdView = React.lazy(() =>
  import('./views/ReeIdView').then((m) => ({ default: m.ReeIdView }))
);
const AchievementsView = React.lazy(() =>
  import('./views/AchievementsView').then((m) => ({ default: m.AchievementsView }))
);
const ReeCoinsView = React.lazy(() =>
  import('./views/ReeCoinsView').then((m) => ({ default: m.ReeCoinsView }))
);
const AdminView = React.lazy(() =>
  import('./views/AdminView').then((m) => ({ default: m.AdminView }))
);
const ConsoleView = React.lazy(() =>
  import('./views/ConsoleView').then((m) => ({ default: m.ConsoleView }))
);
const SettingsView = React.lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const PromoCodesView = React.lazy(() =>
  import('./views/PromoCodesView').then((m) => ({ default: m.PromoCodesView }))
);
const OnboardingView = React.lazy(() =>
  import('./views/OnboardingView').then((m) => ({ default: m.OnboardingView }))
);
const HelpFaqModal = React.lazy(() =>
  import('./components/HelpFaqModal').then((m) => ({ default: m.HelpFaqModal }))
);
const FriendsView = React.lazy(() =>
  import('./views/FriendsView').then((m) => ({ default: m.FriendsView }))
);
const InstanceSettingsModal = React.lazy(() =>
  import('./components/InstanceSettingsModal').then((m) => ({ default: m.InstanceSettingsModal }))
);

function nowTime(): string {
  const d = new Date();
  return d.toTimeString().slice(0, 8);
}

const EMPTY_REE_ACCOUNTS: NonNullable<PersistedState['reeAccounts']> = [];

const TabLoadingSkeleton: React.FC = () => (
  <div className="tab-loading-skeleton" aria-hidden="true">
    <div className="skel-header">
      <div className="skel-line" style={{ width: 180, height: 16 }} />
      <div className="skel-line" style={{ width: 96, height: 14 }} />
    </div>
    <div className="skel-grid">
      <div className="skel-card">
        <div className="skel-line" style={{ width: '58%' }} />
        <div className="skel-line" style={{ width: '82%' }} />
        <div className="skel-line" style={{ width: '40%' }} />
      </div>
      <div className="skel-card">
        <div className="skel-line" style={{ width: '64%' }} />
        <div className="skel-line" style={{ width: '75%' }} />
        <div className="skel-line" style={{ width: '46%' }} />
      </div>
    </div>
  </div>
);

export const App: React.FC = () => {
  const [state, setState] = useState<PersistedState>(DEFAULT_STATE);
  const [liveStoreConfig, setLiveStoreConfig] = useState<LiveStoreConfig>(() => loadCachedLiveStoreConfig());
  const liveStoreConfigRef = useRef<LiveStoreConfig>(liveStoreConfig);
  liveStoreConfigRef.current = liveStoreConfig;
  const [appVersion, setAppVersion] = useState<string>('2.2.0');
  const [appVersionLoaded, setAppVersionLoaded] = useState(false);
  const [blockedMinVersion, setBlockedMinVersion] = useState<string | null>(null);
  const [checkingBlockedRetry, setCheckingBlockedRetry] = useState(false);
  const [driveSyncBrokenReason, setDriveSyncBrokenReason] = useState<'revoked' | 'denied' | null>(null);
  const [driveReconnectBusy, setDriveReconnectBusy] = useState(false);
  const [githubRelease, setGithubRelease] = useState<{
    version: string;
    title?: string;
    notes?: string;
    downloadUrl?: string;
    releaseUrl?: string;
    publishedAt?: string;
  } | null>(null);
  const githubReleaseRef = useRef(githubRelease);
  githubReleaseRef.current = githubRelease;
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const checkingUpdateRef = useRef(false);
  const giftTxInFlightRef = useRef(false);
  const promoRedeemInFlightRef = useRef(false);
  const launchInFlightRef = useRef(false);
  const launchEpochRef = useRef(0);
  const cancelledLaunchRef = useRef(false);
  const latestStateRef = useRef(state);
  latestStateRef.current = state;
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [bannerDismissedSession, setBannerDismissedSession] = useState(false);
  const autoShownUpdateVerRef = useRef<string>('');
  const [hydrated, setHydrated] = useState(false);
  const [splashMode, setSplashMode] = useState<'normal' | 'onboarding' | 'finish' | null>(null);
  const [splashDone, setSplashDone] = useState(false);
  const [ownerVerified, setOwnerVerified] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [_isMaximized, setIsMaximized] = useState(false);

  const [systemRamGb, setSystemRamGb] = useState(16);
  const [supportsBedrock, setSupportsBedrock] = useState(true);
  const [detectedJava, setDetectedJava] = useState<JavaRuntime[]>([]);
  const [versions, setVersions] = useState<MojangVersion[]>(FALLBACK_VERSIONS);
  const [loaderCompat, setLoaderCompat] = useState<LoaderCompat | null>(null);
  const [activeMods, setActiveMods] = useState<InstalledMod[]>([]);
  const [editingInstance, setEditingInstance] = useState<MinecraftInstance | null>(null);
  const [prismInstance, setPrismInstance] = useState<MinecraftInstance | null>(null);
  const [prismInitialTab, setPrismInitialTab] = useState<PrismTab>('log');
  const [helpTopic, setHelpTopic] = useState<HelpTopic | null>(null);
  const [reeCombinedSubTab, setReeCombinedSubTab] = useState<'ree' | 'mc'>('ree');
  const [pendingDeleteReeId, setPendingDeleteReeId] = useState<string | null>(null);
  const [requestedCreateMode, setRequestedCreateMode] = useState<'custom' | 'modpack' | 'import' | null>(null);
  const [pendingGoogleSaveReauth, setPendingGoogleSaveReauth] = useState<{
    instanceId: string;
    archive: CloudArchivedInstance;
  } | null>(null);
  const [googleSaveReauthBusy, setGoogleSaveReauthBusy] = useState(false);
  const [hostedServerStatus, setHostedServerStatus] = useState<{
    running: boolean;
    serverId?: string;
    address?: string;
    port?: number;
  }>({ running: false });
  const [tunnelStatus, setTunnelStatus] = useState<{
    running: boolean;
    directAddress?: string;
    domainAddress?: string;
    localPort?: number;
  }>({ running: false });
  const [selectedFriendPeer, setSelectedFriendPeer] = useState<string>('');
  const [unreadByPeer, setUnreadByPeer] = useState<Record<string, number>>({});
  const [globalIncomingCall, setGlobalIncomingCall] = useState<{
    from: string;
    displayName?: string;
    avatarUrl?: string;
    sdp: RTCSessionDescriptionInit;
    video: boolean;
    callId: string;
    pairCtx: E2eePairContext;
  } | null>(null);
  const [pendingAcceptCall, setPendingAcceptCall] = useState<{
    from: string;
    displayName?: string;
    avatarUrl?: string;
    sdp: RTCSessionDescriptionInit;
    video: boolean;
    callId: string;
    pairCtx: E2eePairContext;
    queuedIce: RTCIceCandidateInit[];
  } | null>(null);
  const [activeCallRunning, setActiveCallRunning] = useState(false);
  const activeCallRunningRef = useRef(false);
  const activeTabRef = useRef<NavTab>('home');
  activeTabRef.current = activeTab;
  const selectedFriendPeerRef = useRef<string>('');
  selectedFriendPeerRef.current = selectedFriendPeer;
  const globalIncomingCallRef = useRef(globalIncomingCall);
  globalIncomingCallRef.current = globalIncomingCall;

  useEffect(() => {
    setRelayActivityMode(
      globalIncomingCall || pendingAcceptCall
        ? 'call_handshake'
        : activeTab === 'friends'
          ? 'chat_active'
          : 'idle'
    );
  }, [activeTab, Boolean(globalIncomingCall), Boolean(pendingAcceptCall)]);

  useEffect(() => {
    if (globalIncomingCall) {
      startIncomingRingtone();
    } else {
      stopIncomingRingtone();
    }
    return () => {
      stopIncomingRingtone();
    };
  }, [Boolean(globalIncomingCall)]);
  const bufferedIncomingIceRef = useRef<Record<string, RTCIceCandidateInit[]>>({});
  const handledGlobalCallIdsRef = useRef<Set<string>>(new Set());
  const seenDmIdsRef = useRef<Set<string>>(new Set());
  const activeCallSignalListenerRef = useRef<
    ((ev: { sender: string; payload: Record<string, unknown> }) => void) | null
  >(null);

  useEffect(() => {
    if (activeTab !== 'friends' || !selectedFriendPeer) return;
    const key = selectedFriendPeer.trim().toLowerCase();
    setUnreadByPeer((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, [activeTab, selectedFriendPeer]);

  const totalUnreadFriendsMessages = useMemo(
    () => Object.values(unreadByPeer).reduce((acc, n) => acc + n, 0),
    [unreadByPeer]
  );

  const [launchProgress, setLaunchProgress] = useState<LaunchProgress>({
    phase: 'idle',
    percent: 0,
    label: ''
  });
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 'init-1',
      time: nowTime(),
      level: 'INFO',
      text: '[Reit] Лаунчер инициализирован'
    }
  ]);

  const simTimerRef = useRef<number | null>(null);
  const latestCloudPushFnRef = useRef<(() => Promise<void>) | null>(null);
  const hiddenForGameRef = useRef(false);
  const restoreOnGameExitRef = useRef(true);
  const trayHandlerRef = useRef<{
    handleLaunch: (targetId?: string, serverAddress?: string, quickPlayWorld?: string) => void;
    handleStopLaunch: () => void;
  }>({
    handleLaunch: () => {},
    handleStopLaunch: () => {}
  });

  const logQueueRef = useRef<LogEntry[]>([]);
  const logFlushTimerRef = useRef<number | null>(null);
  const appendLog = useCallback((level: LogEntry['level'], text: string) => {
    logQueueRef.current.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      time: nowTime(),
      level,
      text
    });
    if (logQueueRef.current.length > 500) {
      logQueueRef.current = logQueueRef.current.slice(-500);
    }
    if (logFlushTimerRef.current !== null) return;
    logFlushTimerRef.current = window.setTimeout(() => {
      logFlushTimerRef.current = null;
      const batch = logQueueRef.current;
      if (batch.length === 0) return;
      logQueueRef.current = [];
      setLogs((prev) => (batch.length >= 500 ? batch.slice(-500) : [...prev.slice(-(500 - batch.length)), ...batch]));
    }, 120);
  }, []);
  useEffect(() => {
    return () => {
      if (logFlushTimerRef.current !== null) window.clearTimeout(logFlushTimerRef.current);
      if (simTimerRef.current !== null) window.clearInterval(simTimerRef.current);
    };
  }, []);

  // Hydrate persisted state instantly, then fetch network/system info in background
  useEffect(() => {
    let alive = true;
    loadPersistedState().then((loaded) => {
      if (!alive) return;
      const tamperFlagged = Boolean((loaded as PersistedState & { _economyTamperBlocked?: boolean })._economyTamperBlocked);
      const cleanLoaded: PersistedState = { ...loaded };
      delete (cleanLoaded as PersistedState & { _economyTamperBlocked?: boolean })._economyTamperBlocked;
      if (tamperFlagged) {
        toast.error(
          tr(cleanLoaded.settings?.language || 'ru', {
            ru: 'Проверка подписи локальной базы не пройдена — подмена монет или подарков отменена',
            uk: 'Перевірку підпису локальної бази не пройдено — підміну монет чи подарунків скасовано',
            en: 'Local database integrity signature failed — tampered coins/gifts reverted'
          })
        );
      }
      const nextSettings = { ...cleanLoaded.settings };
      if (nextSettings.javaPath && nextSettings.javaPath.includes('\\AppData\\Local\\Temp\\')) {
        nextSettings.javaPath = '';
      }
      const stripLegacyGithubFromProfile = (raw?: ReeIdProfile | null): ReeIdProfile | null => {
        if (!raw) return null;
        const p = { ...raw } as ReeIdProfile & {
          provider: string;
          cloudSync?: { provider?: string };
          cloudMirrors?: { google?: ReeIdProfile['cloudSync']; github?: unknown };
          linkedProviders?: ReeIdProfile['linkedProviders'] & { github?: unknown };
        };
        const nextMirrors: ReeIdProfile['cloudMirrors'] = {};
        if (p.cloudMirrors?.google) nextMirrors.google = p.cloudMirrors.google;
        const nextLinks: NonNullable<ReeIdProfile['linkedProviders']> = {};
        if (p.linkedProviders?.microsoft) nextLinks.microsoft = p.linkedProviders.microsoft;
        if (p.linkedProviders?.google) nextLinks.google = p.linkedProviders.google;
        if (p.linkedProviders?.elyby) nextLinks.elyby = p.linkedProviders.elyby;
        const nextCloudSync = p.cloudSync?.provider === 'google' ? (p.cloudSync as ReeIdProfile['cloudSync']) : nextMirrors.google;
        const rawProvider = String(p.provider || '');
        let nextProvider: ReeIdProfile['provider'] = rawProvider === 'github' ? 'local' : (p.provider as ReeIdProfile['provider']);
        let nextConnected = p.connected;
        if (rawProvider === 'github') {
          if (nextLinks.google) {
            nextProvider = 'google';
          } else {
            nextProvider = 'local';
            nextConnected = false;
          }
        }
        const cleanedProfile: ReeIdProfile = {
          ...(p as ReeIdProfile),
          provider: nextProvider,
          connected: nextConnected,
          linkedProviders: nextLinks,
          cloudMirrors: nextMirrors,
          cloudSync: nextCloudSync
        };
        cleanedProfile.accountKey = getReeAccountStableId(cleanedProfile);
        return cleanedProfile;
      };
      const cleanedReeId = stripLegacyGithubFromProfile(cleanLoaded.reeId);
      const cleanedVault: Record<string, ReeIdProfile> = {};
      if (cleanLoaded.reeIdVault && typeof cleanLoaded.reeIdVault === 'object') {
        for (const [vk, vp] of Object.entries(cleanLoaded.reeIdVault)) {
          if (!vp) continue;
          const sanitizedVp = stripLegacyGithubFromProfile(vp);
          if (!sanitizedVp) continue;
          if ((vp as { provider?: string }).provider === 'github' && !sanitizedVp.linkedProviders?.google) continue;
          cleanedVault[vk] = sanitizedVp;
        }
      }
      const cleanedCloudWorlds = Array.isArray(cleanLoaded.cloudWorlds)
        ? cleanLoaded.cloudWorlds.map((w) => {
            const copy = { ...(w as CloudWorldRecord & { gistId?: string }) };
            delete copy.gistId;
            return copy as CloudWorldRecord;
          })
        : cleanLoaded.cloudWorlds;
      const cleanedReeAccounts = deduplicateReeAccounts(
        (cleanLoaded.reeAccounts || []).map((ra) => ({
          ...ra,
          profile: ra.profile ? stripLegacyGithubFromProfile(ra.profile) || ra.profile : ra.profile
        })),
        cleanedReeId
      );

      let nextWorkspaces: Record<string, ReeWorkspaceSnapshot> = cleanLoaded.reeWorkspaces
        ? { ...cleanLoaded.reeWorkspaces }
        : {};
      let hydratedState: PersistedState = {
        ...cleanLoaded,
        reeId: cleanedReeId,
        reeIdVault: cleanedVault,
        cloudWorlds: cleanedCloudWorlds,
        reeAccounts: cleanedReeAccounts,
        reeWorkspaces: nextWorkspaces,
        settings: nextSettings
      };

      if (cleanedReeId?.connected && cleanedReeId.username) {
        hydratedState.friends = stripSelfFriend(hydratedState.friends, cleanedReeId.username);
      }

      // One-time migration from legacy flat global state into per-Ree-ID workspaces
      if (!loaded.reeWorkspaces && cleanedReeId?.connected) {
        const activeId = getReeAccountStableId(cleanedReeId);
        const legacyMs = loaded.accounts.find((a) => a.type === 'microsoft');
        const msOwner = legacyMs
          ? cleanedReeAccounts.find(
              (a) =>
                a.profile?.linkedProviders?.microsoft?.uuid === legacyMs.uuid ||
                a.profile?.linkedProviders?.microsoft?.username?.toLowerCase() === legacyMs.username.toLowerCase()
            )
          : undefined;
        if (msOwner && msOwner.id !== activeId) {
          nextWorkspaces[msOwner.id] = extractReeWorkspace(hydratedState);
          const cleanWs = createEmptyReeWorkspace();
          nextWorkspaces[activeId] = cleanWs;
          hydratedState = {
            ...hydratedState,
            ...cleanWs,
            reeWorkspaces: nextWorkspaces
          };
        } else {
          const syncedActiveWs = extractReeWorkspace(hydratedState);
          syncedActiveWs.friends = stripSelfFriend(syncedActiveWs.friends, cleanedReeId.username);
          nextWorkspaces[activeId] = syncedActiveWs;
          hydratedState = {
            ...hydratedState,
            friends: syncedActiveWs.friends,
            reeWorkspaces: nextWorkspaces
          };
        }
      }

      setState(hydratedState);
      lastDataDigestRef.current = '';
      if (loaded.onboardingCompleted && nextSettings.skipIntroAnimation) {
        setSplashDone(true);
      }
      setSplashMode(loaded.onboardingCompleted ? 'normal' : 'onboarding');
      window.obsidianAPI?.auth?.isOwnerSession?.().then((ok) => {
        if (alive) setOwnerVerified(Boolean(ok));
      });
      setHydrated(true);
    }).catch(() => {
      if (alive) setHydrated(true);
    });

    const unsubBlocked = onVersionBlocked((minVer) => {
      if (alive) setBlockedMinVersion(minVer);
    });
    void callReitWorker({ endpoint: '/health', method: 'GET' });
    const onOnline = () => {
      void callReitWorker({ endpoint: '/health', method: 'GET' });
    };
    window.addEventListener('online', onOnline);

    return () => {
      alive = false;
      unsubBlocked();
      window.removeEventListener('online', onOnline);
    };
  }, []);

  // Re-verify protocol compatibility whenever Ree ID signs in or becomes active
  useEffect(() => {
    if (!hydrated || !state.reeId?.connected) return;
    void callReitWorker({ endpoint: '/health', method: 'GET' });
    let lastCheckAt = Date.now();
    const onFocusCheck = () => {
      if (Date.now() - lastCheckAt < 60000) return;
      lastCheckAt = Date.now();
      void callReitWorker({ endpoint: '/health', method: 'GET' });
    };
    window.addEventListener('focus', onFocusCheck);
    return () => window.removeEventListener('focus', onFocusCheck);
  }, [hydrated, state.reeId?.connected]);

  // Defer background system/network hydration until splash choreography completes so startup stays 60 FPS
  const bgHydratedRef = useRef(false);
  useEffect(() => {
    if (!hydrated || bgHydratedRef.current) return;
    if (!splashDone && splashMode !== 'onboarding') return;
    let alive = true;
    const delayMs = splashDone ? 40 : 1850;
    const timer = window.setTimeout(() => {
      if (!alive || bgHydratedRef.current) return;
      bgHydratedRef.current = true;
      window.obsidianAPI?.auth?.isOwnerSession?.().then((ok) => {
        if (alive) setOwnerVerified(Boolean(ok));
      });
      getSystemInfo().then((sys) => {
        if (!alive) return;
        if (sys.appVersion) setAppVersion(sys.appVersion);
        setAppVersionLoaded(true);
        setSystemRamGb(sys.totalRamGb);
        const winBuild = Number(String(sys.osRelease || '').split('.')[2] || 0);
        const bedrockOk = sys.platform === 'win32' && (!Number.isFinite(winBuild) || winBuild === 0 || winBuild >= 10240);
        setSupportsBedrock(bedrockOk);
        setDetectedJava(sys.javaInstallations);
        setState((prev) => {
          const s = { ...prev.settings };
          let changed = false;
          if (!s.gameDir && sys.defaultGameDir) {
            s.gameDir = sys.defaultGameDir;
            changed = true;
          }
          if ((!s.javaPath || s.javaPath.includes('\\AppData\\Local\\Temp\\')) && sys.javaInstallations.length > 0) {
            s.javaPath = sys.javaInstallations[0].path;
            changed = true;
          }
          return changed ? { ...prev, settings: s } : prev;
        });
      });

      fetchMojangVersions().then((vers) => {
        if (alive && vers?.length) setVersions(vers);
      });

      fetchLoaderCompat().then((compat) => {
        if (alive && compat) setLoaderCompat(compat);
      });

      fetchLimitedStockClaims().then((claims) => {
        if (!alive) return;
        const catalogNow = getEffectiveGiftCatalog(liveStoreConfigRef.current);
        const remoteIds = new Set(claims.map((c) => c.claimId));
        const curLocal = latestStateRef.current.limitedSupplyClaims || {};
        const mergedSnapshot: Record<string, NonNullable<PersistedState['limitedSupplyClaims']>[string]> = {};
        const allGiftIds = new Set<string>([
          ...Object.keys(curLocal),
          ...claims.map((c) => c.giftId)
        ]);
        let hasMissingRemote = false;
        for (const giftId of allGiftIds) {
          const localArr = curLocal[giftId] || [];
          if (localArr.some((cl) => !remoteIds.has(cl.claimId))) {
            hasMissingRemote = true;
          }
          const incomingArr = claims.filter((c) => c.giftId === giftId);
          const meta = catalogNow.find((g) => g.id === giftId) || getGiftById(giftId);
          const mergedArr = mergeLimitedClaims(localArr, incomingArr, meta?.limitedSupply || 100);
          if (mergedArr.length > 0) mergedSnapshot[giftId] = mergedArr;
        }
        if (claims.length > 0) {
          setState((prev) => {
            const curMap = { ...(prev.limitedSupplyClaims || {}) };
            for (const cl of claims) {
              const meta = catalogNow.find((g) => g.id === cl.giftId) || getGiftById(cl.giftId);
              curMap[cl.giftId] = mergeLimitedClaims(curMap[cl.giftId] || [], [cl], meta?.limitedSupply || 100);
            }
            return { ...prev, limitedSupplyClaims: curMap };
          });
        }
        if (hasMissingRemote && Object.keys(mergedSnapshot).length > 0) {
          try {
            const lastSyncRaw = window.localStorage.getItem('reit_limited_snapshot_sync_v1');
            const lastSyncMs = lastSyncRaw ? Number(lastSyncRaw) : 0;
            if (!lastSyncMs || Date.now() - lastSyncMs > 2 * 60 * 60 * 1000) {
              window.localStorage.setItem('reit_limited_snapshot_sync_v1', String(Date.now()));
              void publishLimitedStockSnapshot(mergedSnapshot, latestStateRef.current.reeId?.e2eeKeys);
            }
          } catch {
            void publishLimitedStockSnapshot(mergedSnapshot, latestStateRef.current.reeId?.e2eeKeys);
          }
        }
      });
    }, delayMs);

    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [hydrated, splashDone, splashMode]);
  useEffect(() => {
    if (!hydrated) return;
    let alive = true;
    const unsubStock = subscribeLimitedStock((cl) => {
      if (!alive) return;
      const meta = getEffectiveGiftCatalog(liveStoreConfigRef.current).find((g) => g.id === cl.giftId) || getGiftById(cl.giftId);
      setState((prev) => {
        const curMap = { ...(prev.limitedSupplyClaims || {}) };
        curMap[cl.giftId] = mergeLimitedClaims(curMap[cl.giftId] || [], [cl], meta?.limitedSupply || 100);
        return { ...prev, limitedSupplyClaims: curMap };
      });
    });
    return () => {
      alive = false;
      unsubStock();
    };
  }, [hydrated]);

function getReeAccountStableId(prof: ReeIdProfile): string {
  if (prof.accountKey && !prof.accountKey.startsWith('github:')) return prof.accountKey;
  if (prof.linkedProviders?.google?.email) return `google:${prof.linkedProviders.google.email.toLowerCase()}`;
  if (prof.linkedProviders?.microsoft?.uuid) return `ms:${prof.linkedProviders.microsoft.uuid.toLowerCase()}`;
  if (prof.email) return `mail:${prof.email.toLowerCase()}`;
  return `local:${prof.connectedAt || (prof.username || 'user').toLowerCase()}`;
}

function getReeAccountRichness(item: NonNullable<PersistedState['reeAccounts']>[number]): number {
  const badges = (item.profile?.badges?.length || 0) + (item.profile?.grantedBadges?.length || 0);
  const links = Object.keys(item.profile?.linkedProviders || {}).length;
  return badges * 10 + links * 3 + (item.avatarUrl ? 1 : 0);
}

function deduplicateReeAccounts(
  list: PersistedState['reeAccounts'],
  activeRee?: ReeIdProfile | null
): NonNullable<PersistedState['reeAccounts']> {
  const arr = Array.isArray(list) ? [...list] : [];
  const cleanMap = new Map<string, NonNullable<PersistedState['reeAccounts']>[number]>();
  for (const item of arr) {
    if (!item || !item.username) continue;
    const stableId = item.profile ? getReeAccountStableId(item.profile) : item.id;
    const prev = cleanMap.get(stableId);
    if (!prev || getReeAccountRichness(item) >= getReeAccountRichness(prev)) {
      cleanMap.set(stableId, { ...item, id: stableId });
    }
  }
  const deduped = Array.from(cleanMap.values());
  // Merge only when same accountKey OR same person (same connectedAt / one is local without distinct OAuth email/handle)
  const byHandle = new Map<string, NonNullable<PersistedState['reeAccounts']>[number]>();
  const activeId = activeRee?.connected && activeRee.username ? getReeAccountStableId(activeRee) : '';
  for (const item of deduped) {
    const gEmail = item.profile?.linkedProviders?.google?.email?.toLowerCase() || item.profile?.email?.toLowerCase() || '';
    const identityScope = gEmail ? `g:${gEmail}` : '';
    const handleKey = identityScope ? `${item.username.trim().toLowerCase()}::${identityScope}` : item.username.trim().toLowerCase();
    const prev = byHandle.get(handleKey);
    if (!prev) {
      byHandle.set(handleKey, item);
      continue;
    }
    const itemIsActive = Boolean(activeId && item.id === activeId);
    const prevIsActive = Boolean(activeId && prev.id === activeId);
    if (itemIsActive && !prevIsActive) {
      byHandle.set(handleKey, item);
    } else if (!prevIsActive && getReeAccountRichness(item) > getReeAccountRichness(prev)) {
      byHandle.set(handleKey, item);
    }
  }
  const handleMerged = Array.from(byHandle.values());
  // Collapse empty Google OAuth stubs when a full primary profile already uses that exact Gmail
  const isBareGoogleStub = (it: NonNullable<PersistedState['reeAccounts']>[number]) =>
    Boolean(
      !it.profile?.bannerImage &&
      (!it.profile?.gifts || it.profile.gifts.length === 0) &&
      Object.keys(it.profile?.linkedProviders || {}).length <= 1 &&
      (!it.profile?.bio || it.profile.bio === 'Ree ID · Google Account' || it.profile.bio === 'Ree ID · Google')
    );
  const byGoogleEmail = new Map<string, NonNullable<PersistedState['reeAccounts']>[number]>();
  for (const item of handleMerged) {
    const gEmail = (item.profile?.linkedProviders?.google?.email || item.profile?.email || '').trim().toLowerCase();
    if (!gEmail) continue;
    const prev = byGoogleEmail.get(gEmail);
    if (!prev) {
      byGoogleEmail.set(gEmail, item);
      continue;
    }
    const itemActive = Boolean(activeId && item.id === activeId);
    const prevActive = Boolean(activeId && prev.id === activeId);
    if (itemActive && !prevActive) {
      byGoogleEmail.set(gEmail, item);
    } else if (!prevActive && getReeAccountRichness(item) > getReeAccountRichness(prev)) {
      byGoogleEmail.set(gEmail, item);
    }
  }
  const filtered = handleMerged.filter((item) => {
    const gEmail = (item.profile?.linkedProviders?.google?.email || item.profile?.email || '').trim().toLowerCase();
    if (!gEmail) return true;
    const keeper = byGoogleEmail.get(gEmail);
    if (!keeper || keeper.id === item.id) return true;
    if (activeId && item.id === activeId) return true;
    return !isBareGoogleStub(item);
  });
  if (activeRee?.connected && activeRee.username) {
    const resolvedActiveId = getReeAccountStableId(activeRee);
    const activeRec = {
      id: resolvedActiveId,
      username: activeRee.username,
      displayName: activeRee.displayName || activeRee.username,
      avatarUrl: activeRee.avatarUrl || '',
      profile: { ...activeRee, accountKey: resolvedActiveId }
    };
    const idx = filtered.findIndex((x) => x.id === resolvedActiveId);
    if (idx >= 0) filtered[idx] = activeRec;
    else filtered.unshift(activeRec);
  }
  return filtered;
}

function stripSelfFriend(friends: FriendRecord[] | undefined, username?: string | null): FriendRecord[] {
  const list = Array.isArray(friends) ? friends : [];
  const selfLower = (username || '').trim().toLowerCase();
  return selfLower ? list.filter((f) => f && f.username.trim().toLowerCase() !== selfLower) : list;
}

function createEmptyReeWorkspace(): ReeWorkspaceSnapshot {
  return {
    activeInstanceId: '',
    instances: [],
    archivedInstances: [],
    cloudWorlds: [],
    activeAccountId: '',
    accounts: [],
    servers: [],
    hostedServers: [],
    activeHostedServerId: null,
    savedSkins: [],
    savedCapes: [],
    friends: [],
    friendMessages: {},
    blockedUsers: [],
    removedFriends: {},
    reeCoins: { ...DEFAULT_REE_COINS },
    receivedGifts: [],
    stats: { ...DEFAULT_STATS, unlockedAchievements: [], achievementDates: {} }
  };
}

function extractReeWorkspace(s: PersistedState): ReeWorkspaceSnapshot {
  return {
    activeInstanceId: s.activeInstanceId || '',
    instances: s.instances || [],
    archivedInstances: s.archivedInstances || [],
    cloudWorlds: s.cloudWorlds || [],
    activeAccountId: s.activeAccountId || '',
    accounts: s.accounts || [],
    servers: s.servers || [],
    hostedServers: s.hostedServers || [],
    activeHostedServerId: s.activeHostedServerId || null,
    savedSkins: s.savedSkins || [],
    savedCapes: s.savedCapes || [],
    friends: s.friends || [],
    friendMessages: s.friendMessages || {},
    blockedUsers: s.blockedUsers || [],
    removedFriends: s.removedFriends || {},
    reeCoins: s.reeCoins || { ...DEFAULT_REE_COINS },
    receivedGifts: s.receivedGifts || [],
    stats: s.stats || { ...DEFAULT_STATS, unlockedAchievements: [], achievementDates: {} }
  };
}

function withActiveWorkspaceSynced(s: PersistedState): PersistedState {
  if (!s.reeId?.connected || !s.reeId.username) return s;
  const aid = getReeAccountStableId(s.reeId);
  return {
    ...s,
    reeWorkspaces: {
      ...(s.reeWorkspaces || {}),
      [aid]: extractReeWorkspace(s)
    }
  };
}

function hexToRgbCss(hex: string): string {
  const c = hex.replace('#', '');
  const full = c.length === 3 ? c.split('').map((x) => x + x).join('') : c.padEnd(6, '0');
  const pr = parseInt(full.slice(0, 2), 16);
  const pg = parseInt(full.slice(2, 4), 16);
  const pb = parseInt(full.slice(4, 6), 16);
  const r = Number.isNaN(pr) ? 138 : pr;
  const g = Number.isNaN(pg) ? 206 : pg;
  const b = Number.isNaN(pb) ? 0 : pb;
  return `${r}, ${g}, ${b}`;
}

function syncReeProfileSnapshotIntoStore(
  prev: PersistedState,
  updatedProfile: ReeIdProfile
): Pick<PersistedState, 'reeId' | 'reeAccounts' | 'reeIdVault'> {
  const aid = getReeAccountStableId(updatedProfile);
  const fullProf: ReeIdProfile = { ...updatedProfile, accountKey: aid };
  const nextVault: Record<string, ReeIdProfile> = { ...(prev.reeIdVault || {}) };
  for (const key of getReeIdVaultKeys(fullProf)) {
    nextVault[key] = fullProf;
  }
  const accounts = prev.reeAccounts || [];
  let touched = false;
  const nextAccounts = accounts.map((acc) => {
    const accStable = acc.profile ? getReeAccountStableId(acc.profile) : acc.id;
    if (acc.id === aid || accStable === aid) {
      touched = true;
      return {
        ...acc,
        username: fullProf.username,
        displayName: fullProf.displayName || fullProf.username,
        avatarUrl: fullProf.avatarUrl || acc.avatarUrl || '',
        profile: fullProf
      };
    }
    return acc;
  });
  return {
    reeId: fullProf,
    reeAccounts: touched ? nextAccounts : accounts,
    reeIdVault: nextVault
  };
}

const ACCENT_PRESET_COLORS: Record<string, [string, string]> = {
  reit: ['#8ACE00', '#892CDC'],
  emerald: ['#10B981', '#10B981'],
  cybercyan: ['#06B6D4', '#06B6D4'],
  crimson: ['#EF4444', '#EF4444'],
  ambergold: ['#F59E0B', '#F59E0B'],
  royal: ['#3B82F6', '#3B82F6'],
  rose: ['#F43F5E', '#F43F5E'],
  'mint-indigo': ['#34D399', '#6366F1'],
  'sunset-violet': ['#FB7185', '#8B5CF6'],
  'ice-pink': ['#38BDF8', '#EC4899'],
  'lime-gold': ['#8ACE00', '#FACC15']
};

  // Sync theme, custom accent colors, density & fun modes to root element
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = state.settings.accentTheme || 'brat';
    root.dataset.surface = state.settings.surfaceTheme || 'graphite';
    root.dataset.density = state.settings.compactMode ? 'compact' : 'normal';
    root.dataset.pixelFont = state.settings.fun?.pixelFont ? '1' : '0';
    root.dataset.disco = state.settings.fun?.discoAccent ? '1' : '0';

    const preset = state.settings.accentPreset || 'reit';
    if (preset === 'reit' && !state.settings.accentTheme) {
      root.style.removeProperty('--lime');
    }
    let c1 = '#8ACE00';
    let c2 = '#892CDC';
    if (preset === 'custom-1') {
      c1 = state.settings.customAccent1 || '#8ACE00';
      c2 = c1;
    } else if (preset === 'custom-2') {
      c1 = state.settings.customAccent1 || '#8ACE00';
      c2 = state.settings.customAccent2 || '#892CDC';
    } else if (ACCENT_PRESET_COLORS[preset]) {
      [c1, c2] = ACCENT_PRESET_COLORS[preset];
    } else if (state.settings.accentTheme === 'amethyst') {
      c1 = '#A855F7';
      c2 = '#892CDC';
    } else if (state.settings.accentTheme === 'cyan') {
      c1 = '#22D3EE';
      c2 = '#0284C7';
    }

    if (preset !== 'reit' || (state.settings.accentTheme && state.settings.accentTheme !== 'brat')) {
      const rgb1 = hexToRgbCss(c1);
      const rgb2 = hexToRgbCss(c2);
      const getContrastInk = (hex: string) => {
        const parts = hexToRgbCss(hex).split(',').map((n) => Number(n.trim()) || 0);
        const lum = (0.299 * parts[0] + 0.587 * parts[1] + 0.114 * parts[2]) / 255;
        return lum > 0.62 ? '#0b0b0d' : '#ffffff';
      };
      const shiftHex = (hex: string, delta: number) => {
        const parts = hexToRgbCss(hex).split(',').map((n) => Math.max(0, Math.min(255, Math.round((Number(n.trim()) || 0) + delta))));
        return `#${parts.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
      };
      const ink1 = getContrastInk(c1);
      const hover1 = shiftHex(c1, state.settings.surfaceTheme === 'white' ? -18 : 18);
      root.style.setProperty('--lime', c1);
      root.style.setProperty('--lime-hover', hover1);
      root.style.setProperty('--lime-dim', `rgba(${rgb1}, 0.14)`);
      root.style.setProperty('--lime-muted', `rgba(${rgb1}, 0.14)`);
      root.style.setProperty('--lime-border', `rgba(${rgb1}, 0.4)`);
      root.style.setProperty('--lime-ink', ink1);
      root.style.setProperty('--accent', c1);
      root.style.setProperty('--accent-hover', hover1);
      root.style.setProperty('--accent-dim', `rgba(${rgb1}, 0.15)`);
      root.style.setProperty('--accent-border', `rgba(${rgb1}, 0.42)`);
      root.style.setProperty('--accent-ink', ink1);
      root.style.setProperty('--positive', c1);
      root.style.setProperty('--positive-dim', `rgba(${rgb1}, 0.14)`);
      root.style.setProperty('--violet', c2);
      root.style.setProperty('--violet-soft', c2);
      root.style.setProperty('--amethyst', c2);
      root.style.setProperty('--amethyst-muted', `rgba(${rgb2}, 0.16)`);
    } else {
      for (const prop of [
        '--lime', '--lime-hover', '--lime-dim', '--lime-muted', '--lime-border', '--lime-ink',
        '--accent', '--accent-hover', '--accent-dim', '--accent-border', '--accent-ink',
        '--positive', '--positive-dim',
        '--violet', '--violet-soft', '--amethyst', '--amethyst-muted'
      ]) {
        root.style.removeProperty(prop);
      }
    }
  }, [
    state.settings.accentTheme,
    state.settings.accentPreset,
    state.settings.customAccent1,
    state.settings.customAccent2,
    state.settings.surfaceTheme,
    state.settings.compactMode,
    state.settings.fun?.pixelFont,
    state.settings.fun?.discoAccent
  ]);

  // Track actual local edits timestamp + debounced async persist (avoids continuous JSON disk thrash)
  const lastDataDigestRef = useRef<string>('');
  const lastPublicProfileDigestRef = useRef<string>('');
  const skipNextLocalBumpRef = useRef<boolean>(false);
  const saveTimerRef = useRef<number | null>(null);
  const dirtyStateRef = useRef<PersistedState | null>(null);
  useEffect(() => {
    const flushDirty = () => {
      if (dirtyStateRef.current) {
        const pending = dirtyStateRef.current;
        dirtyStateRef.current = null;
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        savePersistedState(withActiveWorkspaceSynced(pending));
      }
    };
    window.addEventListener('beforeunload', flushDirty);
    return () => {
      window.removeEventListener('beforeunload', flushDirty);
      flushDirty();
    };
  }, []);

  // Subscribe to ECDSA-signed Live Store Config (promo codes, price changes, custom admin gifts)
  useEffect(() => {
    let alive = true;
    void fetchLiveStoreConfig().then((cfg) => {
      if (alive && cfg.v > 0) setLiveStoreConfig(cfg);
    });
    const unsub = subscribeLiveStoreConfig((cfg) => {
      if (alive) setLiveStoreConfig((prev) => (cfg.v >= (prev?.v || 0) ? cfg : prev));
    });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  // Ensure active Ree ID always has an E2EE identity ready (even before opening Friends tab)
  useEffect(() => {
    const active = state.reeId;
    if (!hydrated || !active?.connected || !active.username) return;
    if (
      active.e2eeKeys &&
      active.e2eeKeys.ecdhPrivJwk?.startsWith('{') &&
      active.e2eeKeys.ecdsaPrivJwk?.startsWith('{')
    ) {
      return;
    }
    let alive = true;
    void ensureMyE2eeIdentity(active.e2eeKeys).then((keys) => {
      if (!alive) return;
      setState((prev) => {
        if (!prev.reeId || prev.reeId.username !== active.username) return prev;
        return {
          ...prev,
          ...syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, e2eeKeys: keys })
        };
      });
    });
    return () => {
      alive = false;
    };
  }, [hydrated, state.reeId?.connected, state.reeId?.username, state.reeId?.e2eeKeys]);

  const e2eeKeysRef = useRef(state.reeId?.e2eeKeys);
  e2eeKeysRef.current = state.reeId?.e2eeKeys;
  const langRef = useRef(state.settings.language);
  langRef.current = state.settings.language;

  const appendFriendMessage = useCallback(
    (peerKey: string, msg: FriendMessage, opts?: { suppressGiftToast?: boolean }) => {
      setState((prev) => {
        const map = prev.friendMessages || {};
        const existing = map[peerKey] || [];
        if (existing.some((m) => m.id === msg.id)) return prev;

        let nextReceived = resolveGiftsList(prev.receivedGifts, prev.reeId?.gifts);
        let nextReeId = prev.reeId;
        let syncedReeStore: Pick<PersistedState, 'reeId' | 'reeAccounts' | 'reeIdVault'> | null = null;
        const myUser = (prev.reeId?.username || '').trim().toLowerCase();
        const catalogSnapshot = getEffectiveGiftCatalog(liveStoreConfigRef.current);
        const giftCatalog =
          msg.kind === 'gift' && msg.gift?.giftId
            ? catalogSnapshot.find((x) => x.id === msg.gift?.giftId) || getGiftById(msg.gift.giftId)
            : undefined;
        const isCustomRemoteGift = Boolean(msg.kind === 'gift' && msg.gift?.giftId && msg.gift?.customTitle);
        const isIncomingGift =
          (Boolean(giftCatalog) || isCustomRemoteGift) &&
          Boolean(myUser) &&
          msg.from.trim().toLowerCase() !== myUser &&
          (!msg.to || msg.to.trim().toLowerCase() === myUser);

        if (isIncomingGift && msg.gift) {
          const currentGifts = resolveGiftsList(prev.reeId?.gifts, prev.receivedGifts);
          if (!currentGifts.some((g) => g.id === msg.id)) {
            const fallbackPrice = Math.max(0, Math.floor(Number(msg.gift.price || 0)));
            const delivered: ReceivedGift = {
              id: msg.id,
              giftId: giftCatalog?.id || msg.gift.giftId,
              fromUsername: msg.from,
              toUsername: prev.reeId?.username || msg.to,
              note: msg.gift.note ? String(msg.gift.note).slice(0, 140) : undefined,
              price: giftCatalog ? giftCatalog.price : fallbackPrice,
              serial: msg.gift.serial,
              receivedAt: msg.createdAt || new Date().toISOString(),
              ...(msg.gift.customTitle ? { customTitle: String(msg.gift.customTitle).slice(0, 64) } : {}),
              ...(msg.gift.customImageUrl &&
              (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(msg.gift.customImageUrl) ||
                (msg.gift.customImageUrl.startsWith('./') && !msg.gift.customImageUrl.includes('..') && !/\.svg(\?|$)/i.test(msg.gift.customImageUrl)) ||
                (msg.gift.customImageUrl.startsWith('https://') && !/[;"'\s<>()\\]/.test(msg.gift.customImageUrl) && !/\.svg(\?|$)/i.test(msg.gift.customImageUrl)))
                ? { customImageUrl: msg.gift.customImageUrl }
                : {}),
              ...(giftCatalog?.isCustomAdmin && !msg.gift.customTitle
                ? { customTitle: getGiftTitle(giftCatalog, langRef.current), customImageUrl: giftCatalog.imageUrl }
                : {})
            };
            nextReceived = [delivered, ...currentGifts];
            if (nextReeId) {
              syncedReeStore = syncReeProfileSnapshotIntoStore(prev, { ...nextReeId, gifts: nextReceived });
            }
            if (!opts?.suppressGiftToast) {
              const giftDisplayTitle = giftCatalog ? getGiftTitle(giftCatalog, langRef.current) : msg.gift.customTitle || 'Gift';
              window.setTimeout(() => {
                toast.success(`🎁 @${msg.from} → ${giftDisplayTitle}!`);
              }, 10);
            }
          }
        }

        const c = normalizeReeCoinsState(prev.reeCoins);
        const isOwnSent = Boolean(myUser) && msg.from.trim().toLowerCase() === myUser;
        const nextCoins = isOwnSent
          ? {
              ...c,
              dailyMessagesToday: (c.dailyMessagesToday || 0) + 1,
              weeklyMessagesCount: (c.weeklyMessagesCount || 0) + 1
            }
          : c;

        const isSafeGiftImg = (u?: string) =>
          Boolean(
            u &&
              (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(u) ||
                (u.startsWith('./') && !u.includes('..') && !/\.svg(\?|$)/i.test(u)) ||
                (u.startsWith('https://') && !/[;"'\s<>()\\]/.test(u) && !/\.svg(\?|$)/i.test(u)))
          );
        const safeStoredMsg: FriendMessage =
          msg.kind === 'gift' && msg.gift?.customImageUrl && !isSafeGiftImg(msg.gift.customImageUrl)
            ? { ...msg, gift: { ...msg.gift, customImageUrl: undefined } }
            : msg;

        return {
          ...prev,
          reeCoins: nextCoins,
          receivedGifts: nextReceived,
          ...(syncedReeStore || { reeId: nextReeId }),
          friendMessages: {
            ...map,
            [peerKey]: [...existing.slice(-199), safeStoredMsg]
          }
        };
      });
    },
    []
  );

  // Listen to own inbox for ECDSA-verified direct Admin gift drops AND friend key handshakes on ANY tab
  useEffect(() => {
    const myUsername = state.reeId?.connected ? state.reeId.username : '';
    if (!hydrated || !myUsername) return;
    let alive = true;
    let unsub = () => {};
    const handleInboxAnyTab = async (pkt: Record<string, unknown>) => {
      if (!alive) return;
      if (pkt.type === 'reit_key_hello') {
        const verified = await verifySignedKeyHello(pkt, e2eeKeysRef.current?.ecdhPubJwk);
        if (!alive || !verified || verified.from === myUsername.toLowerCase()) return;
        let shouldReplyHello = false;
        let isNewFriend = false;
        setState((prev) => {
          if (prev.reeId?.username?.toLowerCase() !== myUsername.toLowerCase()) return prev;
          const blocked = new Set((prev.blockedUsers || []).map((u) => u.trim().toLowerCase()));
          if (blocked.has(verified.from)) return prev;
          if (prev.removedFriends && prev.removedFriends[verified.from]) {
            const removedMs = Date.parse(prev.removedFriends[verified.from]) || 0;
            const pktMs = Date.parse(String(pkt.ts || '')) || (typeof pkt._ntfyTimeSec === 'number' ? pkt._ntfyTimeSec * 1000 : 0);
            if (!pktMs || pktMs <= removedMs) return prev;
          }
          const list = prev.friends || [];
          const idx = list.findIndex((x) => x.username.toLowerCase() === verified.from);
          if (idx < 0) {
            isNewFriend = true;
            shouldReplyHello = true;
            return {
              ...prev,
              friends: [
                ...list,
                {
                  username: verified.from,
                  displayName: verified.from,
                  ecdhPubJwk: verified.ecdhPubJwk,
                  ecdsaPubJwk: verified.ecdsaPubJwk,
                  e2eeFingerprint: verified.safetyNumber,
                  addedAt: new Date().toISOString(),
                  lastSeenAt: new Date().toISOString()
                }
              ]
            };
          }
          const cur = list[idx];
          const prevX = (cur.ecdhPubJwk as { x?: string } | undefined)?.x;
          const nextX = (verified.ecdhPubJwk as { x?: string } | undefined)?.x;
          if (cur.ecdhPubJwk && cur.ecdsaPubJwk && prevX === nextX) return prev;
          shouldReplyHello = true;
          const next = [...list];
          next[idx] = {
            ...cur,
            ecdhPubJwk: verified.ecdhPubJwk,
            ecdsaPubJwk: verified.ecdsaPubJwk,
            e2eeFingerprint: verified.safetyNumber || cur.e2eeFingerprint,
            lastSeenAt: new Date().toISOString()
          };
          return { ...prev, friends: next };
        });
        if (shouldReplyHello && e2eeKeysRef.current) {
          void buildSignedKeyHello(myUsername, e2eeKeysRef.current)
            .then(async ({ packet }) => {
              const peerInbox = await getInboxTopic(verified.from);
              await sendRelayPacket(peerInbox, packet).catch(() => false);
            })
            .catch(() => {});
        }
        if (isNewFriend) {
          const originAcc = latestStateRef.current.reeId?.accountKey || myUsername.toLowerCase();
          void fetchPublicReeProfile(verified.from).then((snap) => {
            if (!alive || !snap) return;
            setState((prev) => {
              const curAcc = prev.reeId?.accountKey || prev.reeId?.username?.toLowerCase() || '';
              if (curAcc !== originAcc) return prev;
              const blockedSet = new Set((prev.blockedUsers || []).map((u) => u.trim().toLowerCase()));
              if (blockedSet.has(verified.from)) return prev;
              return {
              ...prev,
              friends: (prev.friends || []).map((f) =>
                f.username.toLowerCase() === verified.from
                  ? {
                      ...f,
                      displayName: snap.displayName || f.displayName,
                      avatarUrl: snap.avatarUrl || f.avatarUrl
                    }
                  : f
              )
              };
            });
          });
        }
        return;
      }

      const drop = await verifyIncomingAdminGiftDrop(pkt, myUsername);
      if (!alive || !drop || !drop.dropId) return;
      const catalog = getEffectiveGiftCatalog(liveStoreConfigRef.current);
      const meta = drop.customGift || catalog.find((g) => g.id === drop.giftId) || getGiftById(drop.giftId);
      const traits = drop.upgraded ? rollCollectibleTraits(drop.serial) : undefined;
      const snapNow = latestStateRef.current;
      const alreadyHas =
        snapNow.reeId?.username?.toLowerCase() === myUsername.toLowerCase() &&
        resolveGiftsList(snapNow.reeId?.gifts, snapNow.receivedGifts).some((g) => g.id === drop.dropId);
      setState((prev) => {
        if (prev.reeId?.username?.toLowerCase() !== myUsername.toLowerCase()) return prev;
        const curGifts = resolveGiftsList(prev.reeId?.gifts, prev.receivedGifts);
        if (curGifts.some((g) => g.id === drop.dropId)) return prev;
        const delivered: ReceivedGift = {
          id: drop.dropId,
          giftId: drop.giftId,
          fromUsername: 'Seniiree',
          toUsername: myUsername,
          note: drop.note,
          price: meta?.price || 0,
          serial: drop.serial,
          receivedAt: drop.ts || new Date().toISOString(),
          upgraded: drop.upgraded,
          upgradeCost: 0,
          collectible: traits,
          customTitle: drop.customGift?.titleRu || (meta?.isCustomAdmin ? meta.titleRu : undefined),
          customImageUrl: drop.customGift?.imageUrl || (meta?.isCustomAdmin ? meta.imageUrl : undefined)
        };
        const nextGifts = [delivered, ...curGifts];
        const nextReeId = prev.reeId ? { ...prev.reeId, gifts: nextGifts } : prev.reeId;
        const synced = nextReeId ? syncReeProfileSnapshotIntoStore(prev, nextReeId) : null;
        return {
          ...prev,
          receivedGifts: nextGifts,
          ...(synced || { reeId: nextReeId })
        };
      });
      if (!alreadyHas) {
        toast.success(`🎁 Подарок от @Seniiree: ${meta ? getGiftTitle(meta, langRef.current) : drop.giftId} #${drop.serial}!`);
      }
    };
    let inboxPollTimer: number | null = null;
    (async () => {
      try {
        const topic = await getInboxTopic(myUsername);
        if (!alive) return;
        const history = await fetchTopicHistory(topic);
        if (!alive) return;
        for (const pkt of history) {
          if (!alive) return;
          await handleInboxAnyTab(pkt);
        }
        if (!alive) return;
        unsub = subscribeTopicSse(topic, (pkt) => void handleInboxAnyTab(pkt));
        inboxPollTimer = window.setInterval(() => {
          if (typeof document !== 'undefined' && document.hidden) return;
          void fetchTopicHistory(topic, '5m').then(async (recent) => {
            if (!alive) return;
            for (const pkt of recent) await handleInboxAnyTab(pkt);
          });
        }, 45000);
      } catch {
        // ignore network issues
      }
    })();
    return () => {
      alive = false;
      if (inboxPollTimer !== null) window.clearInterval(inboxPollTimer);
      unsub();
    };
  }, [hydrated, state.reeId?.connected, state.reeId?.username]);

  const friendsKeySignature = useMemo(
    () =>
      (state.friends || [])
        .map(
          (f) =>
            `${f.username.toLowerCase()}:${(f.ecdhPubJwk as { x?: string } | undefined)?.x || ''}:${(f.ecdsaPubJwk as { x?: string } | undefined)?.x || ''}`
        )
        .sort()
        .join('|'),
    [state.friends]
  );

  // Unified global private-channel listener for ALL friends (real-time messages, corner toasts & centered calls on ANY tab)
  useEffect(() => {
    const myUsername = state.reeId?.connected ? state.reeId.username : '';
    const myKeys = state.reeId?.e2eeKeys;
    if (!hydrated || !myUsername || !myKeys?.ecdhPrivJwk?.startsWith('{') || !myKeys?.ecdsaPrivJwk?.startsWith('{')) {
      return;
    }
    const myLower = myUsername.trim().toLowerCase();
    const peers = (latestStateRef.current.friends || []).filter(
      (f) => f && f.username.trim().toLowerCase() !== myLower
    );
    if (peers.length === 0) return;

    let alive = true;
    const unsubs: (() => void)[] = [];
    const pollTimers: number[] = [];
    const processedSigSet = new Set<string>();

    // Seed known message IDs from state so old saved messages never spam notifications on boot
    const savedMap = latestStateRef.current.friendMessages || {};
    for (const arr of Object.values(savedMap)) {
      if (Array.isArray(arr)) {
        for (const m of arr) {
          if (m?.id) seenDmIdsRef.current.add(m.id);
        }
      }
    }

    // Background-sync missing public keys / avatars for any friend lacking them (single batched state update)
    const missingKeyPeers = peers.filter((p) => !p.ecdhPubJwk || !p.ecdsaPubJwk);
    if (missingKeyPeers.length > 0) {
      void (async () => {
        const patches = new Map<string, { displayName?: string; avatarUrl?: string; ecdhPubJwk: Record<string, unknown>; ecdsaPubJwk: Record<string, unknown>; e2eeFingerprint?: string }>();
        for (const p of missingKeyPeers.slice(0, 8)) {
          if (!alive) return;
          const snap = await fetchPublicReeProfile(p.username).catch(() => null);
          if (!alive) return;
          if (snap?.ecdhPubJwk && snap?.ownerPubJwk) {
            const safety = await computeSafetyNumber(myKeys.ecdhPubJwk, snap.ecdhPubJwk).catch(() => undefined);
            patches.set(p.username.toLowerCase(), {
              displayName: snap.displayName,
              avatarUrl: snap.avatarUrl,
              ecdhPubJwk: snap.ecdhPubJwk,
              ecdsaPubJwk: snap.ownerPubJwk,
              e2eeFingerprint: safety
            });
          }
        }
        if (!alive || patches.size === 0) return;
        setState((prev) => ({
          ...prev,
          friends: (prev.friends || []).map((f) => {
            const patch = patches.get(f.username.toLowerCase());
            if (!patch) return f;
            return {
              ...f,
              displayName: patch.displayName || f.displayName,
              avatarUrl: patch.avatarUrl || f.avatarUrl,
              ecdhPubJwk: f.ecdhPubJwk || patch.ecdhPubJwk,
              ecdsaPubJwk: f.ecdsaPubJwk || patch.ecdsaPubJwk,
              e2eeFingerprint: f.e2eeFingerprint || patch.e2eeFingerprint
            };
          })
        }));
      })();
    }

    const setupPeerChannel = async (peer: FriendRecord) => {
      if (!peer.ecdhPubJwk || !peer.ecdsaPubJwk) return;
      const peerLower = peer.username.trim().toLowerCase();
      let pairCtx: E2eePairContext;
      try {
        pairCtx = await derivePrivatePairContext({
          myKeys,
          peerEcdhPubJwk: peer.ecdhPubJwk,
          myUsername,
          peerUsername: peer.username
        });
      } catch {
        return;
      }
      if (!alive) return;

      const processPacket = async (pkt: Record<string, unknown>, isHistoryBatch: boolean) => {
        if (!alive) return;
        const pktSig = typeof pkt.sig === 'string' ? pkt.sig : '';
        if (pktSig && processedSigSet.has(pktSig)) return;
        if (pktSig) {
          processedSigSet.add(pktSig);
          if (processedSigSet.size > 600) {
            const oldest = processedSigSet.values().next().value;
            if (oldest !== undefined) processedSigSet.delete(oldest);
          }
        }
        const decrypted = await decryptAndVerifyDmPacket({
          pkt,
          pairCtx,
          myUsername,
          peerUsername: peer.username,
          peerEcdsaPubJwk: peer.ecdsaPubJwk!,
          myEcdsaPubJwk: myKeys.ecdsaPubJwk
        });
        if (!alive || !decrypted) return;
        const { sender, payload } = decrypted;

        if (payload.kind === 'reit_chat_msg' && payload.message && typeof payload.message === 'object') {
          const m = payload.message as FriendMessage;
          if (!m.id || typeof m.from !== 'string' || m.from.trim().toLowerCase() !== sender) return;
          const alreadyKnown = seenDmIdsRef.current.has(m.id);
          seenDmIdsRef.current.add(m.id);
          if (seenDmIdsRef.current.size > 1500) {
            const oldest = seenDmIdsRef.current.values().next().value;
            if (oldest !== undefined) seenDmIdsRef.current.delete(oldest);
          }
          const blockedSetNow = new Set((latestStateRef.current.blockedUsers || []).map((u) => u.trim().toLowerCase()));
          if (blockedSetNow.has(sender) || blockedSetNow.has(peerLower)) return;
          appendFriendMessage(peerLower, m, { suppressGiftToast: isHistoryBatch || sender === myLower });
          if (alreadyKnown || sender === myLower) return;

          const viewingNow =
            activeTabRef.current === 'friends' &&
            selectedFriendPeerRef.current.trim().toLowerCase() === peerLower &&
            (typeof document === 'undefined' || document.hasFocus());
          const viewingSameTab =
            activeTabRef.current === 'friends' &&
            selectedFriendPeerRef.current.trim().toLowerCase() === peerLower;

          if (!viewingSameTab && !isHistoryBatch) {
            setUnreadByPeer((prev) => ({ ...prev, [peerLower]: (prev[peerLower] || 0) + 1 }));
          }
          if (!viewingNow && !isHistoryBatch) {
            const latestFriend = (latestStateRef.current.friends || []).find((f) => f.username.toLowerCase() === peerLower) || peer;
            const senderLabel =
              latestFriend.displayName && latestFriend.displayName.toLowerCase() !== peerLower
                ? `${latestFriend.displayName} (@${latestFriend.username})`
                : `@${latestFriend.username}`;
            const preview =
              m.kind === 'image'
                ? tr(langRef.current, { ru: '📷 Отправил(а) фото', uk: '📷 Надіслав(ла) фото', en: '📷 Sent a photo' })
                : m.kind === 'gift'
                  ? tr(langRef.current, { ru: '🎁 Отправил(а) подарок!', uk: '🎁 Надіслав(ла) подарунок!', en: '🎁 Sent a gift!' })
                  : m.kind === 'modpack'
                    ? tr(langRef.current, { ru: `📦 Сборка: ${m.modpack?.name || ''}`, uk: `📦 Збірка: ${m.modpack?.name || ''}`, en: `📦 Modpack: ${m.modpack?.name || ''}` })
                    : m.kind === 'invite'
                      ? tr(langRef.current, { ru: `🎮 Приглашение в игру${m.serverAddress ? `: ${m.serverAddress}` : ''}`, uk: `🎮 Запрошення у гру${m.serverAddress ? `: ${m.serverAddress}` : ''}`, en: `🎮 Game invite${m.serverAddress ? `: ${m.serverAddress}` : ''}` })
                      : String(m.text || '').slice(0, 88);
            if (window.obsidianAPI?.overlay?.showDm) {
              void window.obsidianAPI.overlay.showDm({
                peer: latestFriend.username,
                displayName: senderLabel,
                avatarUrl: latestFriend.avatarUrl,
                preview,
                lang: langRef.current,
                surfaceTheme: latestStateRef.current.settings?.surfaceTheme,
                accentTheme: latestStateRef.current.settings?.accentTheme
              });
            } else {
              toast(senderLabel, {
                description: preview,
                duration: 5000,
                action: {
                  label: tr(langRef.current, { ru: 'Открыть', uk: 'Відкрити', en: 'Open' }),
                  onClick: () => {
                    setSelectedFriendPeer(latestFriend.username);
                    setActiveTab('friends');
                  }
                }
              });
            }
          }
          return;
        }

        if (sender === myLower) return;
        if ((latestStateRef.current.blockedUsers || []).some((u) => u.trim().toLowerCase() === sender)) return;

        // Ignore stale WebRTC signaling from relay history (> 45s old)
        const ntfyMs = typeof pkt._ntfyTimeSec === 'number' ? pkt._ntfyTimeSec * 1000 : 0;
        const pktSentAt = typeof payload.sentAt === 'number' ? payload.sentAt : Date.parse(String(pkt.ts || '')) || ntfyMs;
        if (pktSentAt > 0 && Date.now() - pktSentAt > 45_000) return;
        const sigCallId = typeof payload.callId === 'string' && payload.callId ? payload.callId : `call-${sender}-${pktSentAt || Date.now()}`;

        if (payload.kind === 'reit_rtc_offer' && payload.sdp) {
          if (handledGlobalCallIdsRef.current.has(sigCallId)) return;
          if (handledGlobalCallIdsRef.current.size > 120) handledGlobalCallIdsRef.current.clear();
          handledGlobalCallIdsRef.current.add(sigCallId);
          // Do not clobber an already ringing or active call
          if (activeCallRunningRef.current || (globalIncomingCallRef.current && globalIncomingCallRef.current.callId !== sigCallId)) {
            void encryptSignedDmPacket({
              pairCtx,
              myUsername,
              myKeys,
              payload: { kind: 'reit_rtc_bye', callId: sigCallId, sentAt: Date.now() }
            })
              .then((pkt) => sendRelayPacket(pairCtx.privateTopic, pkt))
              .catch(() => false);
            return;
          }
          bufferedIncomingIceRef.current[sigCallId] = [];
          const latestFriend = (latestStateRef.current.friends || []).find((f) => f.username.toLowerCase() === peerLower) || peer;
          setGlobalIncomingCall({
            from: latestFriend.username,
            displayName: latestFriend.displayName,
            avatarUrl: latestFriend.avatarUrl,
            sdp: payload.sdp as RTCSessionDescriptionInit,
            video: Boolean(payload.video),
            callId: sigCallId,
            pairCtx
          });
          void window.obsidianAPI?.overlay?.showCall?.({
            from: latestFriend.username,
            displayName: latestFriend.displayName,
            avatarUrl: latestFriend.avatarUrl,
            video: Boolean(payload.video),
            callId: sigCallId,
            lang: langRef.current,
            surfaceTheme: latestStateRef.current.settings?.surfaceTheme,
            accentTheme: latestStateRef.current.settings?.accentTheme
          });
          return;
        }

        if (payload.kind === 'reit_rtc_ice' && (payload.candidate || Array.isArray(payload.candidates))) {
          const list: RTCIceCandidateInit[] = Array.isArray(payload.candidates)
            ? (payload.candidates as RTCIceCandidateInit[])
            : [payload.candidate as RTCIceCandidateInit];
          if (globalIncomingCallRef.current?.callId === sigCallId) {
            if (!bufferedIncomingIceRef.current[sigCallId]) bufferedIncomingIceRef.current[sigCallId] = [];
            for (const c of list) {
              if (c) bufferedIncomingIceRef.current[sigCallId].push(c);
            }
          }
          activeCallSignalListenerRef.current?.({ sender, payload });
          return;
        }

        if (payload.kind === 'reit_rtc_bye') {
          if (globalIncomingCallRef.current?.callId === sigCallId) {
            setGlobalIncomingCall(null);
            void window.obsidianAPI?.overlay?.hideCall?.();
            delete bufferedIncomingIceRef.current[sigCallId];
          }
          activeCallSignalListenerRef.current?.({ sender, payload });
          return;
        }

        if (
          payload.kind === 'reit_rtc_answer' ||
          payload.kind === 'reit_rtc_reoffer' ||
          payload.kind === 'reit_rtc_reanswer' ||
          payload.kind === 'reit_rtc_media'
        ) {
          activeCallSignalListenerRef.current?.({ sender, payload });
        }
      };

      const history = await fetchTopicHistory(pairCtx.privateTopic);
      if (!alive) return;
      for (const pkt of history) {
        if (!alive) return;
        await processPacket(pkt, true);
      }
      if (!alive) return;
      unsubs.push(subscribeTopicSse(pairCtx.privateTopic, (pkt) => void processPacket(pkt, false)));
      const pTimer = window.setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        void fetchTopicHistory(pairCtx.privateTopic, '2m').then(async (recent) => {
          if (!alive) return;
          for (const pkt of recent) await processPacket(pkt, false);
        });
      }, 30000);
      pollTimers.push(pTimer);
    };

    for (const p of peers) {
      void setupPeerChannel(p);
    }

    return () => {
      alive = false;
      for (const tId of pollTimers) window.clearInterval(tId);
      for (const u of unsubs) u();
    };
  }, [hydrated, state.reeId?.connected, state.reeId?.username, state.reeId?.e2eeKeys, friendsKeySignature, appendFriendMessage]);

  // Publish public Ree ID profile snapshot (non-hidden gifts, bio, badges, avatar, signed public keys)
  useEffect(() => {
    if (!hydrated || !state.reeId?.connected || !state.reeId?.username) return;
    const giftsList = resolveGiftsList(state.reeId.gifts, state.receivedGifts);
    const digest = JSON.stringify({
      u: state.reeId.username,
      d: state.reeId.displayName,
      b: state.reeId.bio,
      s: state.reeId.statusText,
      e: state.reeId.statusEmoji,
      p: state.reeId.pronouns,
      t: state.reeId.grantedTag,
      bd: state.reeId.badges,
      bdo: state.reeId.badgeOrder,
      bdp: state.reeId.pinnedBadges,
      ce: state.reeId.profileEffect,
      bc: state.reeId.bannerColor?.slice(0, 40),
      bi: state.reeId.bannerImage ? `${state.reeId.bannerImage.length}:${state.reeId.bannerImage.slice(-16)}` : '',
      av: state.reeId.avatarUrl ? `${state.reeId.avatarUrl.length}:${state.reeId.avatarUrl.slice(-16)}` : '',
      ek: state.reeId.e2eeKeys?.ecdhPubJwk?.x || '',
      g: giftsList.filter((x) => !x.hidden).map((x) => `${x.id}:${x.upgraded ? 1 : 0}:${x.pinned ? 1 : 0}:${x.sortOrder ?? ''}:${x.serial || 0}`)
    });
    const runPublish = () => {
      if (state.reeId) void publishPublicReeProfile(state.reeId, state.receivedGifts, state.reeId.e2eeKeys);
    };
    const delayMs = digest !== lastPublicProfileDigestRef.current ? 1200 : 0;
    const timer = delayMs
      ? window.setTimeout(() => {
          lastPublicProfileDigestRef.current = digest;
          runPublish();
        }, delayMs)
      : 0;
    const keepalive = window.setInterval(runPublish, 4 * 60 * 60 * 1000);
    return () => {
      if (timer) window.clearTimeout(timer);
      window.clearInterval(keepalive);
    };
  }, [hydrated, state.reeId, state.receivedGifts]);
  const initialPersistBaselineRef = useRef<boolean>(false);

  useEffect(() => {
    if (!hydrated) return;
    const fp = (u?: string | null) => (u ? `${u.length}:${u.slice(-16)}` : '');
    const curDigest = JSON.stringify({
      settings: state.settings,
      instances: state.instances.map((i) => `${i.id}:${i.name}:${i.version}:${i.loader}:${i.loaderVersion || ''}:${i.ramMb}:${i.lastPlayed || ''}:${i.playTimeMinutes || 0}`),
      activeInstanceId: state.activeInstanceId,
      savedSkins: state.savedSkins.map((s) => `${s.id}:${s.name}:${fp(s.dataUrl)}`),
      savedCapes: (state.savedCapes || []).map((c) => `${c.id}:${c.name}:${fp(c.dataUrl)}`),
      servers: state.servers,
      hostedServers: state.hostedServers || [],
      archivedInstances: (state.archivedInstances || []).map((a) => `${a.id}:${a.archivedAt}`),
      cloudWorlds: (state.cloudWorlds || []).map((w) => `${w.worldId}:${w.savedAt}`),
      reeCoins: state.reeCoins,
      receivedGifts: resolveGiftsList(state.receivedGifts, state.reeId?.gifts),
      friends: (state.friends || []).map((f) => f.username),
      blockedUsers: state.blockedUsers || [],
      removedFriends: state.removedFriends || {},
      friendMessages: Object.entries(state.friendMessages || {}).map(([k, list]) => `${k}:${list.length}:${list[list.length - 1]?.id || ''}`),
      accounts: state.accounts.map((a) => `${a.id}:${a.type}:${a.username}:${fp(a.skinDataUrl)}`),
      activeAccountId: state.activeAccountId,
      stats: state.stats,
      unlocked: state.stats?.unlockedAchievements || [],
      reeId: state.reeId
        ? {
            username: state.reeId.username,
            displayName: state.reeId.displayName,
            bio: state.reeId.bio,
            avatarUrl: fp(state.reeId.avatarUrl),
            bannerImage: fp(state.reeId.bannerImage),
            bannerColor: state.reeId.bannerColor,
            statusText: state.reeId.statusText,
            statusEmoji: state.reeId.statusEmoji,
            presence: state.reeId.presence,
            pronouns: state.reeId.pronouns,
            themePrimary: state.reeId.themePrimary,
            themeAccent: state.reeId.themeAccent,
            avatarDecoration: state.reeId.avatarDecoration,
            profileEffect: state.reeId.profileEffect,
            grantedBadges: state.reeId.grantedBadges,
            grantedTag: state.reeId.grantedTag,
            linkedProviders: state.reeId.linkedProviders,
            badges: state.reeId.badges,
            badgeOrder: state.reeId.badgeOrder,
            pinnedBadges: state.reeId.pinnedBadges
          }
        : null
    });
    if (!initialPersistBaselineRef.current) {
      initialPersistBaselineRef.current = true;
      lastDataDigestRef.current = curDigest;
      return;
    }
    if (!lastDataDigestRef.current) {
      // Re-establish baseline after account switch/removal without skipping disk persistence
      lastDataDigestRef.current = curDigest;
    } else if (curDigest !== lastDataDigestRef.current) {
      lastDataDigestRef.current = curDigest;
      if (skipNextLocalBumpRef.current) {
        skipNextLocalBumpRef.current = false;
      } else if (state.reeId?.connected) {
        setLastLocalEditIso(new Date().toISOString(), state.reeId.accountKey || state.reeId.username);
      }
    }
    dirtyStateRef.current = state;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      if (dirtyStateRef.current) {
        const snap = dirtyStateRef.current;
        dirtyStateRef.current = null;
        savePersistedState(withActiveWorkspaceSynced(snap));
      }
    }, 450);
  }, [state, hydrated]);

  // Background Google Drive Cloud Sync for Ree ID & Launcher Data
  const cloudPushTimerRef = useRef<number | null>(null);
  const lastCloudDigestRef = useRef<string>('');
  const flushCloudPushRef = useRef<(() => void) | null>(null);
  const cloudPushInFlightRef = useRef<boolean>(false);
  const cloudPushPendingRef = useRef<boolean>(false);
  const googleWarnedOnceRef = useRef<boolean>(false);
  const startupCloudPulledRef = useRef<boolean>(false);
  const [startupPullSettled, setStartupPullSettled] = useState<boolean>(false);

  // Silent startup pull: when reopening on another PC / after remote update, sync latest coins/gifts/archives
  useEffect(() => {
    if (!hydrated || startupCloudPulledRef.current) return;
    startupCloudPulledRef.current = true;
    const prof = state.reeId;
    if (!prof?.connected) {
      setStartupPullSettled(true);
      return;
    }
    const mirrors = getActiveCloudMirrors(prof);
    if (mirrors.length === 0) {
      if (prof.cloudMirrors?.google?.driveDenied) {
        setDriveSyncBrokenReason('denied');
      }
      setStartupPullSettled(true);
      return;
    }

    let alive = true;
    let pullDone = false;
    pullNewestFromAllClouds(prof)
      .then((pulled) => {
        if (!alive) return;
        const accKey = prof.accountKey || prof.username;
        const curProf = latestStateRef.current.reeId;
        if (!curProf || (curProf.accountKey || curProf.username) !== accKey) return;
        if (pulled.updatedMirrors) {
          setState((prev) => {
            if (!prev.reeId || (prev.reeId.accountKey || prev.reeId.username) !== accKey) return prev;
            const updated: ReeIdProfile = { ...prev.reeId, cloudMirrors: pulled.updatedMirrors };
            return { ...prev, ...syncReeProfileSnapshotIntoStore(prev, updated) };
          });
        }
        if (pulled.authExpiredProviders.includes('google')) {
          setDriveSyncBrokenReason('revoked');
          if (!googleWarnedOnceRef.current) {
            googleWarnedOnceRef.current = true;
            toast.error(
              tr(langRef.current, {
                ru: 'Доступ к Google Диску отозван — профиль и настройки НЕ сохраняются в облако! Войдите в Google снова.',
                uk: 'Доступ до Google Диска відкликано — профіль і налаштування НЕ зберігаються в хмару! Увійдіть у Google знову.',
                en: 'Google Drive access was revoked — your profile is NOT syncing to the cloud! Sign in again.'
              })
            );
          }
          return;
        }
        if (pulled.errors.length === 0) {
          setDriveSyncBrokenReason(null);
        }
        if (pulled.missingBackup) {
          // Remote backup file was manually deleted while Drive permission is still valid — re-upload fresh backup
          lastCloudDigestRef.current = '';
          window.setTimeout(() => {
            void latestCloudPushFnRef.current?.();
          }, 800);
          return;
        }
        if (!pulled.newest) return;
        const nProf = pulled.newest.profile;
        const sameIdentity =
          !nProf ||
          !nProf.username ||
          !prof.username ||
          nProf.username.toLowerCase() === prof.username.toLowerCase() ||
          (nProf.accountKey && nProf.accountKey === accKey);
        if (!sameIdentity) return;
        const localEditMs = Date.parse(getLastLocalEditIso(accKey) || '') || 0;
        if (pulled.newest.updatedAtMs > localEditMs && pulled.newest.bundle) {
          handleApplyCloudBundle(pulled.newest.bundle, accKey);
        }
      })
      .catch(() => {})
      .finally(() => {
        pullDone = true;
        if (alive) setStartupPullSettled(true);
      });
    return () => {
      alive = false;
      if (!pullDone) startupCloudPulledRef.current = false;
    };
  }, [hydrated]);

  const pendingEcoClicksRef = useRef(0);
  const ecoClickTimerRef = useRef<number | null>(null);
  const callServerEcoAction = (action: string, body: Record<string, unknown> = {}) => {
    const prof = latestStateRef.current.reeId;
    const gToken =
      prof?.cloudMirrors?.google?.accessToken ||
      (prof?.cloudSync?.provider === 'google' ? prof.cloudSync.accessToken : '');
    if (!prof?.connected || !gToken) return;
    const originAccountKey = prof.accountKey || prof.username.toLowerCase();
    void callReitWorker<{
      ok?: boolean;
      coins?: PersistedState['reeCoins'];
      gifts?: ReceivedGift[];
      badges?: string[];
      grantedTag?: string;
      statusLimit?: number;
      bioLimit?: number;
    }>({
      endpoint: '/economy/action',
      method: 'POST',
      authToken: gToken,
      body: { action, username: prof.username, ...body }
    }).then((resp) => {
      if (!resp.ok || !resp.data?.ok) return;
      const d = resp.data;
      setState((prev) => {
        if (!prev.reeId?.connected) return prev;
        const curKey = prev.reeId.accountKey || prev.reeId.username.toLowerCase();
        if (curKey !== originAccountKey) return prev;
        if (action === 'click') return prev;
        const nextCoins = d.coins ? normalizeReeCoinsState(d.coins) : prev.reeCoins;
        const nextGifts = Array.isArray(d.gifts) ? d.gifts : prev.receivedGifts;
        const nextGrantedBadges = Array.isArray(d.badges)
          ? d.badges.filter((b) => !isOwnerBadgeId(b))
          : prev.reeId.grantedBadges;
        const nextTag = typeof d.grantedTag === 'string' && d.grantedTag ? d.grantedTag : prev.reeId.grantedTag;
        return {
          ...prev,
          reeCoins: nextCoins,
          receivedGifts: nextGifts,
          ...syncReeProfileSnapshotIntoStore(prev, {
            ...prev.reeId,
            gifts: nextGifts,
            grantedBadges: nextGrantedBadges,
            grantedTag: nextTag,
            ...(d.statusLimit !== undefined ? { statusLimit: d.statusLimit } : {}),
            ...(d.bioLimit !== undefined ? { bioLimit: d.bioLimit } : {})
          })
        };
      });
    }).catch(() => {});
  };

  // Authoritative D1 economy pull (coins, gifts, granted badges & tag bound to verified Google token)
  const serverEcoLoadedKeyRef = useRef<string>('');
  useEffect(() => {
    if (!hydrated || !state.reeId?.connected) return;
    const gToken = state.reeId.cloudMirrors?.google?.accessToken || (state.reeId.cloudSync?.provider === 'google' ? state.reeId.cloudSync.accessToken : '');
    if (!gToken) return;
    const originAccountKey = state.reeId.accountKey || state.reeId.username.toLowerCase();
    const accKey = `${originAccountKey}:${gToken.slice(-8)}`;
    if (serverEcoLoadedKeyRef.current === accKey) return;
    serverEcoLoadedKeyRef.current = accKey;
    let alive = true;
    void callReitWorker<{
      ok?: boolean;
      authExpired?: boolean;
      coins?: PersistedState['reeCoins'];
      gifts?: ReceivedGift[];
      badges?: string[];
      grantedTag?: string;
      statusLimit?: number;
      bioLimit?: number;
      revision?: number;
    }>({
      endpoint: '/economy/me',
      method: 'GET',
      authToken: gToken
    }).then((resp) => {
      if (!alive) return;
      if (resp.status === 401 || resp.data?.authExpired) {
        serverEcoLoadedKeyRef.current = '';
        return;
      }
      if (!resp.ok || !resp.data?.ok) return;
      const d = resp.data;
      const hasServerData =
        Number(d.revision || 1) > 1 ||
        Number(d.coins?.balance || 0) > 0 ||
        (Array.isArray(d.gifts) && d.gifts.length > 0) ||
        (Array.isArray(d.badges) && d.badges.length > 0) ||
        Boolean(d.grantedTag) ||
        d.statusLimit !== undefined ||
        d.bioLimit !== undefined;
      if (!hasServerData) return;
      setState((prev) => {
        if (!prev.reeId?.connected) return prev;
        const curKey = prev.reeId.accountKey || prev.reeId.username.toLowerCase();
        if (curKey !== originAccountKey) return prev;
        const nextCoins = d.coins ? normalizeReeCoinsState(d.coins) : prev.reeCoins;
        const nextGifts = Array.isArray(d.gifts) ? d.gifts : prev.receivedGifts;
        const nextGrantedBadges = Array.isArray(d.badges)
          ? d.badges.filter((b) => !isOwnerBadgeId(b))
          : prev.reeId.grantedBadges;
        const nextTag = typeof d.grantedTag === 'string' && d.grantedTag ? d.grantedTag : prev.reeId.grantedTag;
        const updatedProfile: ReeIdProfile = {
          ...prev.reeId,
          gifts: nextGifts,
          grantedBadges: nextGrantedBadges,
          grantedTag: nextTag,
          ...(d.statusLimit !== undefined ? { statusLimit: d.statusLimit } : {}),
          ...(d.bioLimit !== undefined ? { bioLimit: d.bioLimit } : {})
        };
        return {
          ...prev,
          reeCoins: nextCoins,
          receivedGifts: nextGifts,
          ...syncReeProfileSnapshotIntoStore(prev, updatedProfile)
        };
      });
    }).catch(() => {});
    return () => {
      alive = false;
    };
  }, [hydrated, state.reeId?.connected, state.reeId?.accountKey, state.reeId?.cloudMirrors?.google?.accessToken]);

  // Live background sync: pull newer cloud edits automatically on focus/visibility or every 45s without restarting
  const lastLivePullAtRef = useRef<number>(0);
  const livePullInFlightRef = useRef<boolean>(false);
  useEffect(() => {
    if (!hydrated || !startupPullSettled) return;
    const prof = state.reeId;
    if (!prof?.connected) return;
    const mirrors = getActiveCloudMirrors(prof);
    if (mirrors.length === 0) return;

    const runLivePull = (force = false) => {
      if (livePullInFlightRef.current || cloudPushInFlightRef.current || dirtyStateRef.current) return;
      if (typeof document !== 'undefined' && document.hidden && !force) return;
      const nowMs = Date.now();
      if (!force && nowMs - lastLivePullAtRef.current < 15000) return;
      const curProf = latestStateRef.current.reeId;
      if (!curProf?.connected) return;
      const accKey = curProf.accountKey || curProf.username;
      const localEditMs = Date.parse(getLastLocalEditIso(accKey) || '') || 0;
      if (localEditMs && nowMs - localEditMs < 8000) return;

      lastLivePullAtRef.current = nowMs;
      livePullInFlightRef.current = true;
      pullNewestFromAllClouds(curProf)
        .then((pulled) => {
          const latestProf = latestStateRef.current.reeId;
          if (!latestProf?.connected) return;
          const curAccKey = latestProf.accountKey || latestProf.username;
          if (curAccKey !== accKey) return;
          if (pulled.authExpiredProviders.includes('google')) {
            setDriveSyncBrokenReason('revoked');
            if (!googleWarnedOnceRef.current) {
              googleWarnedOnceRef.current = true;
              toast.error(
                tr(langRef.current, {
                  ru: 'Доступ к Google Диску отозван — данные НЕ сохраняются в облако! Войдите в Google снова.',
                  uk: 'Доступ до Google Диска відкликано — дані НЕ зберігаються в хмару! Увійдіть у Google знову.',
                  en: 'Google Drive access revoked — changes are NOT saving to the cloud!'
                })
              );
            }
            return;
          }
          if (pulled.errors.length === 0) {
            setDriveSyncBrokenReason(null);
          }
          if (pulled.missingBackup) {
            lastCloudDigestRef.current = '';
            void latestCloudPushFnRef.current?.();
            return;
          }
          if (!pulled.newest?.bundle) return;
          const nProf = pulled.newest.profile;
          const sameIdentity =
            !nProf ||
            !nProf.username ||
            !latestProf.username ||
            nProf.username.toLowerCase() === latestProf.username.toLowerCase() ||
            (nProf.accountKey && nProf.accountKey === curAccKey);
          if (!sameIdentity) return;
          const curLocalEditMs = Date.parse(getLastLocalEditIso(curAccKey) || '') || 0;
          if (pulled.newest.updatedAtMs > curLocalEditMs + 500) {
            handleApplyCloudBundle(pulled.newest.bundle, curAccKey);
          }
          if (pulled.updatedMirrors && Object.keys(pulled.updatedMirrors).length > 0) {
            setState((prev) => {
              if (!prev.reeId?.connected) return prev;
              if ((prev.reeId.accountKey || prev.reeId.username) !== curAccKey) return prev;
              const mergedMirrors = { ...(prev.reeId.cloudMirrors || {}), ...pulled.updatedMirrors };
              return { ...prev, reeId: { ...prev.reeId, cloudMirrors: mergedMirrors } };
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          livePullInFlightRef.current = false;
        });
    };

    const timer = window.setInterval(() => runLivePull(false), 45000);
    const onWake = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      runLivePull(false);
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [
    hydrated,
    startupPullSettled,
    state.reeId?.connected,
    state.reeId?.accountKey,
    state.reeId?.username
  ]);
  useEffect(() => {
    if (!hydrated || !startupPullSettled) return;
    const prof = state.reeId;
    if (!prof?.connected) return;
    const activeMirrors = getActiveCloudMirrors(prof);
    if (activeMirrors.length === 0) return;

    const fp = (u?: string | null) => (u ? `${u.length}:${u.slice(-16)}` : '');
    const msAcc = state.accounts.find((a) => a.type === 'microsoft');
    const giftsList = resolveGiftsList(state.receivedGifts, prof.gifts);
    const digest = JSON.stringify({
      username: prof.username,
      displayName: prof.displayName,
      avatarUrl: fp(prof.avatarUrl),
      bannerColor: prof.bannerColor,
      bannerImage: fp(prof.bannerImage),
      statusText: prof.statusText,
      statusEmoji: prof.statusEmoji,
      presence: prof.presence,
      pronouns: prof.pronouns,
      bio: prof.bio,
      themePrimary: prof.themePrimary,
      themeAccent: prof.themeAccent,
      avatarDecoration: prof.avatarDecoration,
      profileEffect: prof.profileEffect,
      badges: prof.badges,
      badgeOrder: prof.badgeOrder,
      pinnedBadges: prof.pinnedBadges,
      grantedBadges: prof.grantedBadges,
      grantedTag: prof.grantedTag,
      gifts: giftsList.map((g) => `${g.id}:${g.upgraded ? 1 : 0}:${g.hidden ? 1 : 0}:${g.pinned ? 1 : 0}:${g.sortOrder ?? ''}:${g.serial || 0}`),
      linkedProviders: prof.linkedProviders,
      mirrors: activeMirrors.map((m) => m.provider).sort(),
      unlockedAchievements: state.stats?.unlockedAchievements || [],
      stats: state.stats,
      reeCoins: {
        ...state.reeCoins,
        totalClicks: 0,
        dailyClicksToday: 0,
        weeklyClicksCount: 0,
        clickRemainder: 0,
        antiBotDateKey: undefined
      },
      friends: state.friends || [],
      blockedUsers: state.blockedUsers || [],
      removedFriends: state.removedFriends || {},
      friendMessages: Object.entries(state.friendMessages || {}).map(([k, list]) => `${k}:${list.length}:${list[list.length - 1]?.id || ''}`),
      accountsSummary: state.accounts.map((a) => `${a.id}:${a.type}:${a.username}:${a.skinName || ''}:${a.capeId || ''}:${fp(a.skinDataUrl)}`),
      activeAccountId: state.activeAccountId,
      settings: state.settings,
      savedSkins: state.savedSkins.map((s) => `${s.id}:${s.name}:${fp(s.dataUrl)}`),
      savedCapes: (state.savedCapes || []).map((c) => `${c.id}:${c.name}:${fp(c.dataUrl)}`),
      servers: state.servers,
      hostedServers: state.hostedServers || [],
      archivedInstances: (state.archivedInstances || []).map((a) => ({
        id: a.id,
        archivedAt: a.archivedAt,
        catalogCount: a.catalogCount,
        customFileCount: a.customFileCount
      })),
      limitedSupplyClaims: Object.entries(state.limitedSupplyClaims || {}).map(([k, v]) => `${k}:${v.length}`),
      cloudWorlds: (state.cloudWorlds || []).map((w) => `${w.worldId}:${w.savedAt}:${w.driveFileId || ''}`),
      msMeta: msAcc
        ? {
            u: msAcc.username,
            uuid: msAcc.uuid,
            sk: msAcc.skinName,
            cp: msAcc.capeId,
            mscp: msAcc.msCapeId,
            sd: fp(msAcc.skinDataUrl),
            cd: fp(msAcc.capeDataUrl)
          }
        : null
    });
    if (!lastCloudDigestRef.current) {
      lastCloudDigestRef.current = digest;
      flushCloudPushRef.current = null;
      return;
    }
    if (digest === lastCloudDigestRef.current) {
      flushCloudPushRef.current = null;
      return;
    }

    const activeAccountKey = prof.accountKey || prof.username;
    const executePush = async () => {
      if (cloudPushInFlightRef.current) {
        cloudPushPendingRef.current = true;
        return;
      }
      cloudPushInFlightRef.current = true;
      flushCloudPushRef.current = null;
      try {
        const res = await syncProfileToAllClouds(prof, {
          settings: state.settings,
          savedSkins: state.savedSkins,
          savedCapes: state.savedCapes || [],
          servers: state.servers,
          hostedServers: state.hostedServers || [],
          archivedInstances: state.archivedInstances || [],
          cloudWorlds: state.cloudWorlds || [],
          friends: state.friends || [],
          friendMessages: state.friendMessages || {},
          blockedUsers: state.blockedUsers || [],
          removedFriends: state.removedFriends || {},
          activeAccountId: state.activeAccountId,
          stats: state.stats,
          reeCoinsState: state.reeCoins,
          receivedGifts: giftsList,
          limitedSupplyClaims: state.limitedSupplyClaims || {},
          accounts: state.accounts
        });
        if (res.okCount > 0) {
          const curProfAfter = latestStateRef.current.reeId;
          if (!curProfAfter || (curProfAfter.accountKey || curProfAfter.username) !== activeAccountKey) return;
          lastCloudDigestRef.current = digest;
          googleWarnedOnceRef.current = false;
          setDriveSyncBrokenReason(null);
          setState((prev) => {
            if (!prev.reeId || (prev.reeId.accountKey || prev.reeId.username) !== activeAccountKey) return prev;
            const updated: ReeIdProfile = {
              ...prev.reeId,
              cloudMirrors: res.updatedMirrors,
              ...(res.primarySync ? { cloudSync: res.primarySync } : {})
            };
            return { ...prev, ...syncReeProfileSnapshotIntoStore(prev, updated) };
          });
        }
        if (res.authExpiredProviders.includes('google')) {
          const curProfErr = latestStateRef.current.reeId;
          if (!curProfErr || (curProfErr.accountKey || curProfErr.username) !== activeAccountKey) return;
          setDriveSyncBrokenReason('revoked');
          if (!googleWarnedOnceRef.current) {
            googleWarnedOnceRef.current = true;
            toast.error(
              tr(langRef.current, {
                ru: 'Доступ к Google Диску отозван или истёк — изменения НЕ сохраняются в облако! Нажмите «Войти снова» вверху.',
                uk: 'Доступ до Google Диска відкликано або минув — зміни НЕ зберігаються в хмару! Натисніть «Увійти знову» вгорі.',
                en: 'Google Drive access revoked or expired — changes are NOT saving to the cloud!'
              })
            );
          }
        }
      } finally {
        cloudPushInFlightRef.current = false;
        if (cloudPushPendingRef.current) {
          cloudPushPendingRef.current = false;
          void latestCloudPushFnRef.current?.();
        }
      }
    };
    latestCloudPushFnRef.current = executePush;

    flushCloudPushRef.current = () => {
      if (cloudPushTimerRef.current !== null) {
        window.clearTimeout(cloudPushTimerRef.current);
        cloudPushTimerRef.current = null;
      }
      void executePush();
    };

    if (cloudPushTimerRef.current !== null) {
      window.clearTimeout(cloudPushTimerRef.current);
    }
    cloudPushTimerRef.current = window.setTimeout(() => {
      cloudPushTimerRef.current = null;
      void executePush();
    }, 4500);

    return () => {
      if (cloudPushTimerRef.current !== null) {
        window.clearTimeout(cloudPushTimerRef.current);
      }
    };
  }, [
    hydrated,
    startupPullSettled,
    state.reeId?.connected,
    state.reeId?.username,
    state.reeId?.displayName,
    state.reeId?.avatarUrl,
    state.reeId?.bannerColor,
    state.reeId?.bannerImage,
    state.reeId?.statusText,
    state.reeId?.statusEmoji,
    state.reeId?.presence,
    state.reeId?.pronouns,
    state.reeId?.bio,
    state.reeId?.themePrimary,
    state.reeId?.themeAccent,
    state.reeId?.avatarDecoration,
    state.reeId?.profileEffect,
    state.reeId?.badges,
    state.reeId?.badgeOrder,
    state.reeId?.pinnedBadges,
    state.reeId?.grantedBadges,
    state.reeId?.grantedTag,
    state.reeId?.gifts,
    state.reeId?.linkedProviders,
    state.reeId?.cloudMirrors?.google?.accessToken,
    state.stats,
    state.stats?.unlockedAchievements,
    state.reeCoins,
    state.receivedGifts,
    state.friends,
    state.friendMessages,
    state.blockedUsers,
    state.removedFriends,
    state.activeAccountId,
    state.settings,
    state.savedSkins,
    state.savedCapes,
    state.servers,
    state.hostedServers,
    state.archivedInstances,
    state.cloudWorlds,
    state.accounts,
    state.limitedSupplyClaims
  ]);
  useEffect(() => {
    const onFlush = () => {
      flushCloudPushRef.current?.();
    };
    window.addEventListener('beforeunload', onFlush);
    return () => window.removeEventListener('beforeunload', onFlush);
  }, []);

  const activeInstance =
    state.instances.find((i) => i.id === state.activeInstanceId) || state.instances[0];
  const activeAccount =
    state.accounts.find((a) => a.id === state.activeAccountId) || state.accounts[0];
  const lang = state.settings.language;
  const ownerAdmin = isOwnerAdmin(state.reeId || null, state.accounts, ownerVerified);
  useEffect(() => {
    if (activeTab === 'admin' && !ownerAdmin) {
      setActiveTab('home');
    }
  }, [activeTab, ownerAdmin]);

  // Automatic Launcher Achievement Evaluator (debounced so rapid coin taps do not stutter)
  const latestStateForAchRef = useRef(state);
  latestStateForAchRef.current = state;
  useEffect(() => {
    if (!hydrated) return;
    const tid = window.setTimeout(() => {
      const snap = latestStateForAchRef.current;
      const { newlyUnlockedIds, allUnlockedIds } = evaluateAchievements(snap);
      if (newlyUnlockedIds.length === 0) return;

      const nowIso = new Date().toISOString();
      setState((prev) => {
        const prevStats = prev.stats || DEFAULT_STATS;
        const nextDates = { ...(prevStats.achievementDates || {}) };
        const newBadgeIds: string[] = [];
        for (const id of newlyUnlockedIds) {
          if (!nextDates[id]) nextDates[id] = nowIso;
          const ach = getAchievementById(id);
          if (ach) newBadgeIds.push(ach.badgeId);
        }

        const updatedProfile = prev.reeId
          ? {
              ...prev.reeId,
              badges: Array.from(new Set([...(prev.reeId.badges || []), ...newBadgeIds]))
            }
          : null;
        const synced = updatedProfile ? syncReeProfileSnapshotIntoStore(prev, updatedProfile) : null;

        return {
          ...prev,
          stats: {
            ...prevStats,
            unlockedAchievements: allUnlockedIds,
            achievementDates: nextDates
          },
          ...(synced || { reeId: prev.reeId, reeIdVault: prev.reeIdVault })
        };
      });

      for (const id of newlyUnlockedIds) {
        const ach = getAchievementById(id);
        if (ach) {
          const achTitle = tr(lang, { ru: ach.titleRu, uk: ach.titleUk, en: ach.titleEn });
          toast.success(
            tr(lang, {
              ru: `Достижение открыто: ${achTitle}!`,
              uk: `Досягнення відкрито: ${achTitle}!`,
              en: `Achievement unlocked: ${achTitle}!`
            })
          );
        }
      }
    }, 300);
    return () => window.clearTimeout(tid);
  }, [
    hydrated,
    lang,
    state.instances,
    state.savedSkins,
    state.savedCapes,
    state.servers,
    state.hostedServers,
    state.friends,
    state.accounts,
    state.reeAccounts,
    state.reeId?.connected,
    state.reeId?.linkedProviders,
    state.reeId?.cloudSync?.provider,
    state.reeId?.cloudMirrors?.google,
    state.reeId?.gifts,
    state.receivedGifts,
    state.reeCoins?.balance,
    state.reeCoins?.totalEarned,
    state.reeCoins?.totalClicks,
    state.stats?.launches,
    state.stats?.modsInstalled,
    state.stats?.sandboxesLaunched,
    state.stats?.cleanupsDone,
    state.stats?.serversHosted,
    state.stats?.giftsSent,
    state.stats?.unlockedAchievements?.length
  ]);

  const bumpStat = useCallback(
    (field: keyof Pick<LauncherStats, 'launches' | 'modsInstalled' | 'sandboxesLaunched' | 'cleanupsDone' | 'serversHosted'>, amount = 1) => {
      setState((prev) => {
        const prevStats = prev.stats || DEFAULT_STATS;
        const c = normalizeReeCoinsState(prev.reeCoins);
        const nextCoins = { ...c };
        if (field === 'launches') {
          nextCoins.dailyLaunchesToday = (nextCoins.dailyLaunchesToday || 0) + amount;
          nextCoins.weeklyLaunchesCount = (nextCoins.weeklyLaunchesCount || 0) + amount;
        } else if (field === 'modsInstalled') {
          nextCoins.dailyModsToday = (nextCoins.dailyModsToday || 0) + amount;
          nextCoins.weeklyModsCount = (nextCoins.weeklyModsCount || 0) + amount;
        }
        return {
          ...prev,
          reeCoins: nextCoins,
          stats: {
            ...prevStats,
            [field]: (prevStats[field] || 0) + amount
          }
        };
      });
    },
    []
  );

  const activeModsSeqRef = useRef(0);
  const autoCheckedDepsRef = useRef<Set<string>>(new Set());
  const progressClearTimerRef = useRef<number | null>(null);
  const refreshActiveMods = useCallback(() => {
    const seq = ++activeModsSeqRef.current;
    if (!activeInstance) {
      setActiveMods([]);
      return;
    }
    listInstanceMods(state.settings.gameDir, activeInstance)
      .then((list) => {
        if (seq === activeModsSeqRef.current) setActiveMods(list);
      })
      .catch(() => {
        if (seq === activeModsSeqRef.current) setActiveMods([]);
      });
  }, [activeInstance?.id, state.settings.gameDir]);
  useEffect(() => {
    refreshActiveMods();
  }, [refreshActiveMods]);

  // Auto-scan & install missing dependencies once per modded profile (covers mods from old launcher versions & manual internet downloads)
  useEffect(() => {
    if (!activeInstance || !window.obsidianAPI?.tools?.ensureDependencies) return;
    if (!['fabric', 'quilt', 'forge', 'neoforge'].includes(activeInstance.loader)) return;
    if (autoCheckedDepsRef.current.has(activeInstance.id)) return;
    const instId = activeInstance.id;
    const instDir = getInstanceDir(state.settings.gameDir, activeInstance);
    const timer = window.setTimeout(() => {
      autoCheckedDepsRef.current.add(instId);
      window.obsidianAPI?.tools
        ?.ensureDependencies?.({
          instanceDir: instDir,
          mcVersion: activeInstance.version,
          loader: activeInstance.loader
        })
        .then((res) => {
          if (res?.installedDeps?.length) {
            refreshActiveMods();
            const names = res.installedDeps.map((d) => d.title || d.fileName).slice(0, 4).join(', ');
            toast.success(
              tr(langRef.current, {
                ru: `Автоматически установлены зависимости (${res.installedDeps.length}): ${names}`,
                uk: `Автоматично встановлено залежності (${res.installedDeps.length}): ${names}`,
                en: `Auto-installed dependencies (${res.installedDeps.length}): ${names}`
              })
            );
          }
        })
        .catch(() => {});
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [activeInstance?.id, activeInstance?.loader, activeInstance?.version, state.settings.gameDir, refreshActiveMods]);

  // Subscribe to Electron IPC events
  useEffect(() => {
    if (!window.obsidianAPI) return;
    const unsubProg = window.obsidianAPI.mc.onProgress((e) => {
      const evType = String(e.type || 'assets');
      // Individual mod / dependency downloads must NEVER hijack the game Launch/Cancel bar
      if (evType.startsWith('mod:') || evType.startsWith('mod-done:') || evType.startsWith('dep:')) {
        return;
      }
      if (progressClearTimerRef.current !== null) {
        window.clearTimeout(progressClearTimerRef.current);
        progressClearTimerRef.current = null;
      }
      if (evType === 'idle') {
        setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
        return;
      }
      if (cancelledLaunchRef.current && !launchInFlightRef.current) return;
      const hasTotal = typeof e.total === 'number' && e.total > 0;
      const pct = hasTotal ? Math.min(100, Math.round((e.task / e.total) * 100)) : 0;
      const isBytes =
        hasTotal &&
        (e.total > 20000 ||
          evType.startsWith('java') ||
          evType === 'horizon-rust' ||
          evType === 'mc-26.3-jar' ||
          evType === 'mc-26.3-server' ||
          evType === 'bedrock-appx' ||
          evType === 'modpack-archive');
      const fmtMb = (b: number) => `${(b / (1024 * 1024)).toFixed(1)}`;
      const prettyType =
        evType === 'assets'
          ? tr(langRef.current, { ru: 'Ресурсы игры', uk: 'Ресурси гри', en: 'Game assets' })
          : evType === 'assets-copy'
            ? tr(langRef.current, { ru: 'Копирование ресурсов', uk: 'Копіювання ресурсів', en: 'Copying assets' })
            : evType === 'classes' || evType === 'classes-custom'
              ? tr(langRef.current, { ru: 'Библиотеки', uk: 'Бібліотеки', en: 'Libraries' })
              : evType === 'natives'
                ? tr(langRef.current, { ru: 'Нативные библиотеки', uk: 'Нативні бібліотеки', en: 'Natives' })
                : evType === 'horizon-rust'
                  ? 'Horizon (Rust)'
                  : evType === 'horizon-prepare'
                    ? tr(langRef.current, { ru: 'Подготовка Horizon', uk: 'Підготовка Horizon', en: 'Preparing Horizon' })
                    : evType === 'mc-26.3-jar'
                      ? 'Minecraft 26.3 client'
                      : evType === 'mc-26.3-server'
                        ? 'Minecraft 26.3 server'
                        : evType === 'mc-26.3-assets'
                          ? tr(langRef.current, { ru: 'Ассеты 26.3', uk: 'Асети 26.3', en: '26.3 assets' })
                          : evType === 'bedrock-appx'
                            ? 'Bedrock (.appx)'
                            : evType === 'modpack'
                              ? tr(langRef.current, { ru: 'Моды сборки', uk: 'Моди збірки', en: 'Modpack mods' })
                              : evType === 'modpack-archive'
                                ? tr(langRef.current, { ru: 'Архив сборки', uk: 'Архів збірки', en: 'Modpack archive' })
                                : /^java(\d+)-jre$/i.test(evType)
                                  ? `Java ${evType.match(/^java(\d+)/i)?.[1]}`
                                  : evType;
      const detail = hasTotal
        ? isBytes
          ? `${prettyType} (${fmtMb(e.task)} / ${fmtMb(e.total)} MB)`
          : evType === 'horizon-prepare'
            ? prettyType
            : `${prettyType} (${e.task}/${e.total})`
        : prettyType;
      setLaunchProgress({
        phase: 'downloading',
        percent: pct,
        label: detail
      });
      if (!launchInFlightRef.current && e.total > 0 && e.task >= e.total) {
        progressClearTimerRef.current = window.setTimeout(() => {
          progressClearTimerRef.current = null;
          if (!launchInFlightRef.current) {
            setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
          }
        }, 700);
      }
    });
    const unsubLog = window.obsidianAPI.mc.onLog((e) => {
      appendLog(e.level, e.text);
    });
    const unsubClose = window.obsidianAPI.mc.onClose(() => {
      setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
      if (hiddenForGameRef.current) {
        hiddenForGameRef.current = false;
        if (restoreOnGameExitRef.current) {
          window.obsidianAPI?.window.showFromTray?.();
        }
      }
    });
    const unsubMax = window.obsidianAPI.window.onMaximizedChange(setIsMaximized);
    window.obsidianAPI.server?.status?.().then((st) => {
      if (st) setHostedServerStatus(st);
    }).catch(() => {});
    window.obsidianAPI.server?.tunnelStatus?.().then((st) => {
      if (st) setTunnelStatus(st);
    }).catch(() => {});
    const unsubSrv = window.obsidianAPI.tools?.onServerStatus?.((st) => {
      setHostedServerStatus((prev) => ({
        ...prev,
        running: st.running,
        serverId: st.serverId,
        address: st.address,
        port: st.running ? (st.port ?? prev.port) : undefined
      }));
    });
    const unsubJava = window.obsidianAPI.system?.onJavaUpdated?.((list) => {
      if (Array.isArray(list)) setDetectedJava(list);
    });
    const unsubTun = window.obsidianAPI.server?.onTunnelStatus?.((st) => {
      setTunnelStatus(st);
    });
    const unsubTray = window.obsidianAPI.tray?.onAction((action) => {
      if (action.type === 'navigate') {
        const connected = Boolean(latestStateRef.current.reeId?.connected);
        let nextTab = action.tab;
        if (nextTab === 'reeid_account' && !connected) nextTab = 'reeid';
        else if (nextTab === 'reeid' && connected) nextTab = 'reeid_account';
        else if (nextTab === 'admin' && !connected) nextTab = 'reeid';
        setActiveTab(nextTab);
      } else if (action.type === 'launch') {
        trayHandlerRef.current.handleLaunch(action.instanceId);
      } else if (action.type === 'killGame') {
        trayHandlerRef.current.handleStopLaunch();
      } else if (action.type === 'toggleSetting') {
        setState((prev) => {
          const cur = prev.settings[action.key];
          const nextVal = action.key === 'restoreOnGameExit' ? cur === false : !cur;
          return {
            ...prev,
            settings: { ...prev.settings, [action.key]: nextVal }
          };
        });
      } else if (action.type === 'setSurfaceTheme') {
        setState((prev) => ({
          ...prev,
          settings: { ...prev.settings, surfaceTheme: action.value }
        }));
      } else if (action.type === 'setAccentTheme') {
        setState((prev) => ({
          ...prev,
          settings: { ...prev.settings, accentTheme: action.value }
        }));
      }
    });

    const unsubOverlay = window.obsidianAPI.overlay?.onAction?.((ev) => {
      if (ev.action === 'open-dm' && ev.peer) {
        setPrismInstance(null);
        setHelpTopic(null);
        setUpdateModalOpen(false);
        setSelectedFriendPeer(ev.peer);
        setActiveTab('friends');
        setUnreadByPeer((prev) => {
          const k = ev.peer!.trim().toLowerCase();
          if (!prev[k]) return prev;
          const next = { ...prev };
          delete next[k];
          return next;
        });
      } else if (ev.action === 'accept-call') {
        const snap = globalIncomingCallRef.current;
        if (!snap || (ev.callId && snap.callId !== ev.callId)) return;
        const queuedIce = bufferedIncomingIceRef.current[snap.callId] || [];
        delete bufferedIncomingIceRef.current[snap.callId];
        setPrismInstance(null);
        setHelpTopic(null);
        setUpdateModalOpen(false);
        setGlobalIncomingCall(null);
        setSelectedFriendPeer(snap.from);
        setPendingAcceptCall({ ...snap, queuedIce });
        setActiveTab('friends');
      } else if (ev.action === 'decline-call') {
        const snap = globalIncomingCallRef.current;
        if (!snap || (ev.callId && snap.callId !== ev.callId)) return;
        delete bufferedIncomingIceRef.current[snap.callId];
        setGlobalIncomingCall(null);
        playCallSound('ended');
        const myUsername = latestStateRef.current.reeId?.username;
        const myKeys = latestStateRef.current.reeId?.e2eeKeys;
        if (myUsername && myKeys) {
          void encryptSignedDmPacket({
            pairCtx: snap.pairCtx,
            myUsername,
            myKeys,
            payload: { kind: 'reit_rtc_bye', callId: snap.callId, sentAt: Date.now() }
          })
            .then((pkt) => sendRelayPacket(snap.pairCtx.privateTopic, pkt))
            .catch(() => false);
        }
      }
    });

    return () => {
      if (progressClearTimerRef.current !== null) {
        window.clearTimeout(progressClearTimerRef.current);
        progressClearTimerRef.current = null;
      }
      unsubProg();
      unsubLog();
      unsubClose();
      unsubMax();
      unsubSrv?.();
      unsubJava?.();
      unsubTun?.();
      unsubTray?.();
      unsubOverlay?.();
    };
  }, [appendLog]);

  useEffect(() => {
    if (!hydrated || !window.obsidianAPI?.overlay?.setHotkey) return;
    const hotkey = state.settings.overlayHotkey !== undefined ? state.settings.overlayHotkey : 'CommandOrControl+Shift+H';
    void window.obsidianAPI.overlay.setHotkey({ hotkey });
  }, [hydrated, state.settings.overlayHotkey]);

  const handleDetectJava = async () => {
    const sys = await getSystemInfo(true);
    setDetectedJava(sys.javaInstallations);
    if (sys.javaInstallations.length > 0) {
      setState((prev) => ({
        ...prev,
        settings: { ...prev.settings, javaPath: sys.javaInstallations[0].path }
      }));
      toast.success(
        tr(lang, {
          ru: `Найдена Java ${sys.javaInstallations[0].version}`,
          uk: `Знайдено Java ${sys.javaInstallations[0].version}`,
          en: `Detected Java ${sys.javaInstallations[0].version}`
        })
      );
    } else {
      toast.warning(
        tr(lang, {
          ru: 'Java не найдена в системе. Укажите путь в Настройках.',
          uk: 'Java не знайдено в системі. Вкажіть шлях у Налаштуваннях.',
          en: 'No Java runtime found. Set path in Settings.'
        })
      );
    }
  };

  const stopSimulation = () => {
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
  };

  const handleLaunchInstance = async (
    targetId?: string,
    serverAddress?: string,
    quickPlayWorld?: string
  ) => {
    const target = targetId
      ? state.instances.find((i) => i.id === targetId) || activeInstance
      : activeInstance;
    if (!target) return;
    if (launchInFlightRef.current || launchProgress.phase !== 'idle') return;
    const myEpoch = ++launchEpochRef.current;
    cancelledLaunchRef.current = false;
    launchInFlightRef.current = true;

    if (targetId && targetId !== state.activeInstanceId) {
      setState((prev) => ({ ...prev, activeInstanceId: targetId }));
    }

    if (isElectronEnv() && window.obsidianAPI) {
      try {
        setLaunchProgress({
          phase: 'preparing',
          percent: 0,
          label: tr(lang, { ru: 'Проверка сборки…', uk: 'Перевірка збірки…', en: 'Checking profile…' })
        });

        let launchAccount = activeAccount;
        if (launchAccount?.type === 'microsoft' && target.loader !== 'bedrock') {
          const expMs = Number((launchAccount.mclcAuth?.meta as { exp?: number } | undefined)?.exp || 0);
          const tokenExpiredOrMissing =
            !launchAccount.mclcAuth?.access_token || !expMs || Date.now() >= expMs - 5 * 60 * 1000;

          if (tokenExpiredOrMissing) {
            let refreshedOk = false;
            if (launchAccount.refreshToken) {
              setLaunchProgress({
                phase: 'preparing',
                percent: 0,
                label: tr(lang, {
                  ru: 'Обновление токена Microsoft…',
                  uk: 'Оновлення токена Microsoft…',
                  en: 'Refreshing Microsoft token…'
                })
              });
              try {
                const ref = await window.obsidianAPI.auth.microsoftRefresh({
                  refreshToken: launchAccount.refreshToken
                });
                if (ref.ok && ref.mclcAuth && ref.username) {
                  handleMicrosoftAuthSuccess({
                    username: ref.username,
                    uuid: ref.uuid || launchAccount.uuid || '',
                    mclcAuth: ref.mclcAuth,
                    refreshToken: ref.refreshToken
                  });
                  launchAccount = {
                    ...launchAccount,
                    username: ref.username,
                    uuid: ref.uuid || launchAccount.uuid,
                    mclcAuth: ref.mclcAuth,
                    refreshToken: ref.refreshToken || launchAccount.refreshToken
                  };
                  refreshedOk = true;
                }
              } catch {
                refreshedOk = false;
              }
            }

            if (!refreshedOk) {
              if (target.loader === 'horizon' || !launchAccount.refreshToken) {
                // Cloud-restored MS account without a local refreshToken (or Horizon Rust) launches offline cleanly without interrupting Play
                appendLog(
                  'INFO',
                  tr(lang, {
                    ru: `[Reit] Локальный запуск под ником ${launchAccount.username} (сессия Microsoft на этом ПК не подтверждена; для лицензионных серверов войдите во вкладке Аккаунты)`,
                    uk: `[Reit] Локальний запуск під ніком ${launchAccount.username} (сесія Microsoft на цьому ПК не підтверджена; для ліцензійних серверів увійдіть у вкладці Акаунти)`,
                    en: `[Reit] Launching locally as ${launchAccount.username} (Microsoft session not signed in on this PC; sign in under Accounts for online-mode servers)`
                  })
                );
                if (target.loader !== 'horizon') {
                  toast.info(
                    tr(lang, {
                      ru: `Запуск под ником ${launchAccount.username} без входа Microsoft (для лицензионных серверов войдите в Аккаунтах)`,
                      uk: `Запуск під ніком ${launchAccount.username} без входу Microsoft (для ліцензійних серверів увійдіть в Акаунтах)`,
                      en: `Launching as ${launchAccount.username} without Microsoft sign-in (sign in under Accounts for online-mode servers)`
                    })
                  );
                }
                launchAccount = {
                  ...launchAccount,
                  type: 'offline',
                  mclcAuth: undefined,
                  refreshToken: undefined
                };
              } else {
                setLaunchProgress({
                  phase: 'preparing',
                  percent: 0,
                  label: tr(lang, {
                    ru: 'Подтверждение входа Microsoft…',
                    uk: 'Підтвердження входу Microsoft…',
                    en: 'Refreshing Microsoft session…'
                  })
                });
                const msRes = await window.obsidianAPI.auth.microsoft();
                if (myEpoch !== launchEpochRef.current || cancelledLaunchRef.current) {
                  setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
                  return;
                }
                if (!msRes.ok || !msRes.username) {
                  setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
                  if (!msRes.cancelled) toast.error(msRes.error || 'Microsoft auth failed');
                  return;
                }
                handleMicrosoftAuthSuccess({
                  username: msRes.username,
                  uuid: msRes.uuid || '',
                  mclcAuth: msRes.mclcAuth,
                  refreshToken: msRes.refreshToken
                });
                launchAccount = {
                  ...launchAccount,
                  username: msRes.username,
                  uuid: msRes.uuid || launchAccount.uuid,
                  mclcAuth: msRes.mclcAuth,
                  refreshToken: msRes.refreshToken
                };
              }
            }
          }
        }

        if (myEpoch !== launchEpochRef.current || cancelledLaunchRef.current) {
          setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
          return;
        }
        if (state.settings.showConsoleOnLaunch) {
          setActiveTab('console');
        }

        const res = await window.obsidianAPI.mc.launch({
          instanceId: target.id,
          version: target.version,
          versionType: target.versionType,
          loader: target.loader,
          loaderVersion: target.loaderVersion,
          account: launchAccount,
          username: launchAccount?.username || 'Player',
          ramMb: target.ramMb,
          javaPath: state.settings.javaPath,
          gameDir: state.settings.gameDir,
          width: target.width,
          height: target.height,
          fullscreen: state.settings.fullscreen,
          maxConcurrentDownloads: state.settings.maxConcurrentDownloads,
          jvmArgs: target.jvmArgs || state.settings.defaultJvmArgs,
          serverAddress,
          quickPlayWorld,
          syncGameOptions: state.settings.syncGameOptions !== false,
          bedrockMode: target.bedrockMode,
          customExePath: target.customExePath
        });

        if (!res.ok) {
          if (myEpoch !== launchEpochRef.current || cancelledLaunchRef.current) return;
          setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
          if (!res.cancelled) {
            toast.error(res.error || 'Launch failed');
            window.obsidianAPI.window.showFromTray?.();
          }
          return;
        }

        if (myEpoch !== launchEpochRef.current || cancelledLaunchRef.current) {
          setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
          return;
        }
        const detachedHandoff = Boolean((res as { detachedHandoff?: boolean }).detachedHandoff);
        if (state.settings.closeOnLaunch && !detachedHandoff) {
          hiddenForGameRef.current = true;
          window.obsidianAPI.window.hideToTray?.();
        }

        setLaunchProgress(
          detachedHandoff
            ? { phase: 'idle', percent: 0, label: '' }
            : {
                phase: 'running',
                percent: 100,
                label: tr(lang, { ru: 'Запущено', uk: 'Запущено', en: 'Running' })
              }
        );
        setState((prev) => {
          const prevStats = prev.stats || DEFAULT_STATS;
          const c = normalizeReeCoinsState(prev.reeCoins);
          return {
            ...prev,
            instances: prev.instances.map((i) =>
              i.id === target.id ? { ...i, lastPlayed: new Date().toISOString() } : i
            ),
            reeCoins: {
              ...c,
              dailyLaunchesToday: (c.dailyLaunchesToday || 0) + 1,
              weeklyLaunchesCount: (c.weeklyLaunchesCount || 0) + 1
            },
            stats: {
              ...prevStats,
              launches: (prevStats.launches || 0) + 1
            }
          };
        });
      } catch (err) {
        if (myEpoch !== launchEpochRef.current || cancelledLaunchRef.current) return;
        setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
        toast.error(err instanceof Error ? err.message : 'Launch failed');
        window.obsidianAPI.window.showFromTray?.();
      } finally {
        if (myEpoch === launchEpochRef.current) launchInFlightRef.current = false;
      }
      return;
    }

    // Browser preview pipeline
    stopSimulation();
    launchInFlightRef.current = false;
    let pct = 10;
    setLaunchProgress({
      phase: 'downloading',
      percent: pct,
      label: tr(lang, { ru: 'Проверка манифеста', uk: 'Перевірка маніфесту', en: 'Checking manifest' })
    });
    appendLog('INFO', `[Reit] Подготовка сборки ${target.name} (${target.version} · ${target.loader})`);
    appendLog(
      'INFO',
      `[Reit] Игрок: ${activeAccount?.username || 'Player'} [${activeAccount?.type || 'offline'}] | RAM: ${target.ramMb} MB`
    );
    if (serverAddress) {
      appendLog('INFO', `[Reit] Подключение к серверу ${serverAddress}`);
    }

    simTimerRef.current = window.setInterval(() => {
      pct += 22;
      if (pct < 100) {
        setLaunchProgress({
          phase: 'downloading',
          percent: pct,
          label: pct < 60 ? 'libraries' : 'assets'
        });
      } else {
        stopSimulation();
        setLaunchProgress({
          phase: 'running',
          percent: 100,
          label: tr(lang, { ru: 'Запущено', uk: 'Запущено', en: 'Running' })
        });
        appendLog('INFO', `[Client] Minecraft ${target.version} успешно запущен (preview mode)`);
        toast.success(
          tr(lang, {
            ru: `${target.name} запущен`,
            uk: `${target.name} запущено`,
            en: `${target.name} launched`
          })
        );
        setState((prev) => {
          const prevStats = prev.stats || DEFAULT_STATS;
          const c = normalizeReeCoinsState(prev.reeCoins);
          return {
            ...prev,
            instances: prev.instances.map((i) =>
              i.id === target.id ? { ...i, lastPlayed: new Date().toISOString() } : i
            ),
            reeCoins: {
              ...c,
              dailyLaunchesToday: (c.dailyLaunchesToday || 0) + 1,
              weeklyLaunchesCount: (c.weeklyLaunchesCount || 0) + 1
            },
            stats: {
              ...prevStats,
              launches: (prevStats.launches || 0) + 1
            }
          };
        });
      }
    }, 320);
  };

  const handleStopLaunch = async () => {
    launchEpochRef.current += 1;
    cancelledLaunchRef.current = true;
    launchInFlightRef.current = false;
    hiddenForGameRef.current = false;
    if (progressClearTimerRef.current !== null) {
      window.clearTimeout(progressClearTimerRef.current);
      progressClearTimerRef.current = null;
    }
    stopSimulation();
    setLaunchProgress({ phase: 'idle', percent: 0, label: '' });
    if (window.obsidianAPI) {
      await window.obsidianAPI.mc.kill();
    } else {
      appendLog('WARN', '[Reit] Запуск остановлен пользователем');
    }
  };

  restoreOnGameExitRef.current = state.settings.restoreOnGameExit !== false;
  trayHandlerRef.current = { handleLaunch: handleLaunchInstance, handleStopLaunch };
  useEffect(() => {
    if (!hydrated || !window.obsidianAPI?.tray) return;
    const isRunning = launchProgress.phase !== 'idle';
    window.obsidianAPI.tray.syncState({
      lang,
      accountName: activeAccount?.username || state.reeId?.displayName || 'Player',
      activeInstanceId: state.activeInstanceId,
      instances: state.instances.map((i) => ({
        id: i.id,
        name: i.name,
        version: i.version,
        loader: i.loader
      })),
      running: isRunning,
      runningInstanceName: activeInstance?.name || 'Minecraft',
      settings: {
        closeOnLaunch: Boolean(state.settings.closeOnLaunch),
        restoreOnGameExit: state.settings.restoreOnGameExit !== false,
        minimizeToTrayOnClose: state.settings.minimizeToTrayOnClose !== false,
        fullscreen: Boolean(state.settings.fullscreen),
        showConsoleOnLaunch: Boolean(state.settings.showConsoleOnLaunch),
        skipIntroAnimation: Boolean(state.settings.skipIntroAnimation),
        surfaceTheme: state.settings.surfaceTheme || 'graphite',
        accentTheme: state.settings.accentTheme || 'brat'
      }
    });
  }, [
    hydrated,
    lang,
    activeAccount?.username,
    state.reeId?.displayName,
    state.activeInstanceId,
    state.instances,
    activeInstance?.name,
    launchProgress.phase,
    state.settings.closeOnLaunch,
    state.settings.restoreOnGameExit,
    state.settings.minimizeToTrayOnClose,
    state.settings.fullscreen,
    state.settings.showConsoleOnLaunch,
    state.settings.skipIntroAnimation,
    state.settings.surfaceTheme,
    state.settings.accentTheme
  ]);

  const matchedJava = detectedJava.find((j) => j.path === state.settings.javaPath);
  const activeIsMc26 = Boolean(activeInstance?.version?.startsWith('26.'));
  const java25 = activeIsMc26 ? detectedJava.find((j) => j.version.startsWith('25')) : undefined;
  const effectiveJavaVersion =
    java25?.version || matchedJava?.version || (state.settings.javaPath ? 'Custom' : null);

  const handleCreateInstance = (
    draft: Omit<MinecraftInstance, 'id' | 'modsCount' | 'lastPlayed' | 'playTimeMinutes'>,
    explicitId?: string
  ) => {
    const id =
      explicitId ||
      `${draft.loader}-${draft.version.replace(/\./g, '-')}-${Date.now().toString(36)}`;
    const next: MinecraftInstance = {
      ...draft,
      id,
      modsCount: 0,
      lastPlayed: null,
      playTimeMinutes: 0
    };
    setState((prev) => ({
      ...prev,
      activeInstanceId: id,
      instances: [next, ...prev.instances]
    }));
    toast.success(
      tr(lang, {
        ru: `Профиль «${next.name}» создан`,
        uk: `Профіль «${next.name}» створено`,
        en: `Profile "${next.name}" created`
      })
    );
  };

  const handleUpdateInstance = (updated: MinecraftInstance) => {
    setState((prev) => ({
      ...prev,
      instances: prev.instances.map((i) => (i.id === updated.id ? updated : i))
    }));
    toast.success(
      tr(lang, {
        ru: 'Настройки профиля сохранены',
        uk: 'Налаштування профілю збережено',
        en: 'Profile settings saved'
      })
    );
  };

  const finalizeCloudArchiveSuccess = async (
    instId: string,
    instName: string,
    archive: CloudArchivedInstance,
    pushRes: Awaited<ReturnType<typeof syncProfileToAllClouds>>,
    extraCloudWorlds: CloudWorldRecord[] = []
  ): Promise<boolean> => {
    const gameDir = latestStateRef.current.settings.gameDir;
    const diskRes = await deleteInstanceFromDisk(gameDir, instId);
    if (!diskRes.ok) {
      toast.error(diskRes.error || 'Не удалось удалить папку сборки');
      return false;
    }

    setState((prev) => {
      const remaining = prev.instances.filter((i) => i.id !== instId);
      const nextActive =
        prev.activeInstanceId === instId ? remaining[0]?.id ?? '' : prev.activeInstanceId;
      const nextArchived = [
        archive,
        ...(prev.archivedInstances || []).filter((a) => a.id !== archive.id)
      ];
      const worldMap = new Map<string, CloudWorldRecord>();
      for (const w of prev.cloudWorlds || []) worldMap.set(w.worldId, w);
      for (const w of extraCloudWorlds) worldMap.set(w.worldId, w);
      const nextCloudWorlds = Array.from(worldMap.values());
      const updatedProfile = prev.reeId
        ? {
            ...prev.reeId,
            cloudMirrors: pushRes.updatedMirrors,
            ...(pushRes.primarySync ? { cloudSync: pushRes.primarySync } : {})
          }
        : prev.reeId;
      const nextVault = { ...(prev.reeIdVault || {}) };
      if (updatedProfile && updatedProfile.username) {
        for (const key of getReeIdVaultKeys(updatedProfile)) {
          nextVault[key] = updatedProfile;
        }
      }
      return {
        ...prev,
        instances: remaining,
        activeInstanceId: nextActive,
        archivedInstances: nextArchived,
        cloudWorlds: nextCloudWorlds,
        reeId: updatedProfile,
        reeIdVault: nextVault
      };
    });

    const savedDest = tr(lang, { ru: 'Google Диск', uk: 'Google Диск', en: 'Google Drive' });
    const worldsNote =
      extraCloudWorlds.length > 0
        ? tr(lang, {
            ru: `, миры: ${extraCloudWorlds.length}`,
            uk: `, світи: ${extraCloudWorlds.length}`,
            en: `, worlds: ${extraCloudWorlds.length}`
          })
        : '';
    toast.success(
      tr(lang, {
        ru: `Сборка «${instName}» сохранена в ${savedDest} (${archive.catalogCount} из каталога, ${archive.customFileCount} файлами${worldsNote}) и удалена с ПК`,
        uk: `Збірку «${instName}» збережено у ${savedDest} (${archive.catalogCount} з каталогу, ${archive.customFileCount} файлами${worldsNote}) і видалено з ПК`,
        en: `"${instName}" saved to ${savedDest} (${archive.catalogCount} catalog, ${archive.customFileCount} files${worldsNote}) and removed from disk`
      })
    );
    return true;
  };

  const handleConfirmGoogleSaveReauth = async () => {
    const pending = pendingGoogleSaveReauth;
    if (!pending || !state.reeId) return;
    setGoogleSaveReauthBusy(true);
    try {
      const reauth = await authenticateGoogleReeId(state.settings.googleClientId, lang, true);
      if (!reauth.ok || !reauth.accessToken || reauth.driveGranted === false) {
        toast.error(
          reauth.error ||
            tr(lang, {
              ru: 'Вход Google не завершён — файлы на ПК сохранены',
              uk: 'Вхід Google не завершено — файли на ПК збережено',
              en: 'Google sign-in incomplete — local files were kept safe'
            })
        );
        setPendingGoogleSaveReauth(null);
        return;
      }

      const snapBeforeReauth = latestStateRef.current;
      const curReeId = snapBeforeReauth.reeId;
      if (!curReeId) {
        setPendingGoogleSaveReauth(null);
        return;
      }
      const refreshedGoogleMeta = {
        ...(curReeId.cloudMirrors?.google || { provider: 'google' as const }),
        provider: 'google' as const,
        accessToken: reauth.accessToken,
        ...(reauth.refreshToken ? { refreshToken: reauth.refreshToken } : {}),
        driveDenied: false
      };
      const refreshedProf: ReeIdProfile = {
        ...curReeId,
        cloudMirrors: {
          ...(curReeId.cloudMirrors || {}),
          google: refreshedGoogleMeta
        },
        ...(curReeId.cloudSync?.provider === 'google' || !curReeId.cloudSync
          ? { cloudSync: refreshedGoogleMeta }
          : {})
      };
      const targetInst = snapBeforeReauth.instances.find((i) => i.id === pending.instanceId);
      const mirrorsAfterReauth = getActiveCloudMirrors(refreshedProf);
      let syncedWorlds: CloudWorldRecord[] = [];
      if (targetInst) {
        const wRes = await syncInstanceWorldsToCloud({
          gameDir: snapBeforeReauth.settings.gameDir,
          instance: targetInst,
          mirrors: mirrorsAfterReauth,
          existingWorlds: snapBeforeReauth.cloudWorlds || []
        });
        syncedWorlds = wRes.uploadedRecords || [];
      }
      const snapAfterWorlds = latestStateRef.current;
      const nextCloudWorlds = Array.from(
        new Map(
          [...(snapAfterWorlds.cloudWorlds || []), ...syncedWorlds].map((w) => [w.worldId, w])
        ).values()
      );
      const nextArchived = [
        pending.archive,
        ...(snapAfterWorlds.archivedInstances || []).filter((a) => a.id !== pending.archive.id)
      ];
      const pushRes = await syncProfileToAllClouds(refreshedProf, {
        settings: snapAfterWorlds.settings,
        savedSkins: snapAfterWorlds.savedSkins,
        savedCapes: snapAfterWorlds.savedCapes || [],
        servers: snapAfterWorlds.servers,
        hostedServers: snapAfterWorlds.hostedServers || [],
        archivedInstances: nextArchived,
        cloudWorlds: nextCloudWorlds,
        friends: snapAfterWorlds.friends || [],
        friendMessages: snapAfterWorlds.friendMessages || {},
        activeAccountId: snapAfterWorlds.activeAccountId,
        stats: snapAfterWorlds.stats,
        reeCoinsState: snapAfterWorlds.reeCoins,
        receivedGifts: resolveGiftsList(snapAfterWorlds.receivedGifts, refreshedProf.gifts),
        accounts: snapAfterWorlds.accounts
      });
      if (pushRes.okCount === 0) {
        toast.error(pushRes.errors[0] || 'Google Drive upload failed');
        setPendingGoogleSaveReauth(null);
        return;
      }

      await finalizeCloudArchiveSuccess(
        pending.instanceId,
        pending.archive.name,
        pending.archive,
        pushRes,
        syncedWorlds
      );
      setPendingGoogleSaveReauth(null);
    } finally {
      setGoogleSaveReauthBusy(false);
    }
  };

  const handleDeleteInstance = async (
    id: string,
    mode: 'purge' | 'cloud' = 'purge',
    saveWorldsToo = true
  ): Promise<boolean | 'needs-google-reauth'> => {
    const inst = state.instances.find((i) => i.id === id);
    if (!inst) return false;
    const gameDir = state.settings.gameDir;

    if (mode === 'cloud') {
      const prof = state.reeId;
      const mirrors = getActiveCloudMirrors(prof);
      if (!prof?.connected || mirrors.length === 0) {
        toast.error(
          tr(lang, {
            ru: 'Подключите Google Drive в Ree ID для сохранения сборки в облако',
            uk: 'Підключіть Google Drive у Ree ID для збереження збірки в хмару',
            en: 'Connect Google Drive in Ree ID to save instances to the cloud'
          })
        );
        return false;
      }
      const snap = await snapshotInstanceForCloud(gameDir, inst);
      if (!snap.ok || !snap.archive) {
        toast.error(
          snap.error ||
            tr(lang, {
              ru: 'Не удалось подготовить снимок сборки',
              uk: 'Не вдалося підготувати знімок збірки',
              en: 'Failed to snapshot instance'
            })
        );
        return false;
      }

      let uploadedWorlds: CloudWorldRecord[] = [];
      if (saveWorldsToo) {
        const wSync = await syncInstanceWorldsToCloud({
          gameDir,
          instance: inst,
          mirrors,
          existingWorlds: state.cloudWorlds || []
        });
        if (wSync.failedWorlds.length > 0 && wSync.uploadedRecords.length === 0 && (wSync.authExpiredProviders || []).includes('google')) {
          setPendingGoogleSaveReauth({ instanceId: inst.id, archive: snap.archive });
          return 'needs-google-reauth';
        }
        uploadedWorlds = wSync.uploadedRecords || [];
      }

      const nextCloudWorlds = Array.from(
        new Map(
          [...(state.cloudWorlds || []), ...uploadedWorlds].map((w) => [w.worldId, w])
        ).values()
      );
      const nextArchived = [
        snap.archive,
        ...(state.archivedInstances || []).filter((a) => a.id !== snap.archive!.id)
      ];
      const pushSeed = {
        settings: state.settings,
        savedSkins: state.savedSkins,
        savedCapes: state.savedCapes || [],
        servers: state.servers,
        hostedServers: state.hostedServers || [],
        archivedInstances: nextArchived,
        cloudWorlds: nextCloudWorlds,
        friends: state.friends || [],
        friendMessages: state.friendMessages || {},
        activeAccountId: state.activeAccountId,
        stats: state.stats,
        reeCoinsState: state.reeCoins,
        receivedGifts: resolveGiftsList(state.receivedGifts, prof.gifts),
        accounts: state.accounts
      };
      const pushRes = await syncProfileToAllClouds(prof, pushSeed);

      // If Google expired, show warning modal BEFORE opening Google sign-in
      if (pushRes.okCount === 0 && pushRes.authExpiredProviders.includes('google')) {
        setPendingGoogleSaveReauth({ instanceId: inst.id, archive: snap.archive });
        return 'needs-google-reauth';
      }

      if (pushRes.okCount === 0) {
        toast.error(
          pushRes.errors[0] ||
            tr(lang, {
              ru: 'Не удалось загрузить сборку в облако — файлы на ПК не удалены',
              uk: 'Не вдалося завантажити збірку в хмару — файли на ПК збережено',
              en: 'Cloud upload failed — local files were kept safe'
            })
        );
        return false;
      }

      return finalizeCloudArchiveSuccess(inst.id, inst.name, snap.archive, pushRes, uploadedWorlds);
    }

    const diskRes = await deleteInstanceFromDisk(gameDir, inst.id);
    if (!diskRes.ok) {
      toast.error(
        diskRes.error ||
          tr(lang, {
            ru: 'Не удалось удалить папку сборки с диска',
            uk: 'Не вдалося видалити теку збірки з диска',
            en: 'Failed to delete instance folder from disk'
          })
      );
      return false;
    }

    setState((prev) => {
      const remaining = prev.instances.filter((i) => i.id !== id);
      const nextActive =
        prev.activeInstanceId === id ? remaining[0]?.id ?? '' : prev.activeInstanceId;
      return {
        ...prev,
        instances: remaining,
        activeInstanceId: nextActive
      };
    });
    toast.success(
      tr(lang, {
        ru: 'Сборка и её папка на диске удалены',
        uk: 'Збірку та її теку на диску видалено',
        en: 'Instance and its folder removed from disk'
      })
    );
    return true;
  };

  const handleRestoreCloudInstance = async (archive: CloudArchivedInstance): Promise<boolean> => {
    const res = await restoreInstanceFromCloud(state.settings.gameDir, archive);
    if (!res.ok) {
      toast.error(
        res.error ||
          tr(lang, {
            ru: 'Не удалось восстановить сборку из облака',
            uk: 'Не вдалося відновити збірку з хмари',
            en: 'Failed to restore instance from cloud'
          })
      );
      return false;
    }
    const targetId = res.instanceId || archive.id;
    const restoredInst: MinecraftInstance = {
      id: targetId,
      name: archive.name,
      version: archive.version,
      ...(archive.versionType ? { versionType: archive.versionType } : {}),
      loader: archive.loader,
      ...(archive.loaderVersion ? { loaderVersion: archive.loaderVersion } : {}),
      ramMb: archive.ramMb || 4096,
      width: archive.width || 1280,
      height: archive.height || 720,
      jvmArgs: archive.jvmArgs || '',
      ...(archive.notes ? { notes: archive.notes } : {}),
      ...(archive.bedrockMode ? { bedrockMode: archive.bedrockMode } : {}),
      modsCount: res.restoredCount || archive.items.length || 0,
      lastPlayed: null,
      playTimeMinutes: 0
    };
    setState((prev) => ({
      ...prev,
      activeInstanceId: restoredInst.id,
      instances: [restoredInst, ...prev.instances.filter((i) => i.id !== restoredInst.id)]
    }));
    const failedCount = res.failedItems?.length || 0;
    if (failedCount > 0) {
      toast.warning(
        tr(lang, {
          ru: `Сборка «${archive.name}» восстановлена, но не удалось скачать ${failedCount} мод(ов)`,
          uk: `Збірку «${archive.name}» відновлено, але не вдалося завантажити ${failedCount} файл(ів)`,
          en: `"${archive.name}" restored, but ${failedCount} item(s) failed to download`
        })
      );
    } else {
      toast.success(
        tr(lang, {
          ru: `Сборка «${archive.name}» восстановлена на ПК (${res.restoredCount || 0} файлов)`,
          uk: `Збірку «${archive.name}» відновлено на ПК (${res.restoredCount || 0} файлів)`,
          en: `"${archive.name}" restored to PC (${res.restoredCount || 0} files)`
        })
      );
    }
    return true;
  };

  const handleDeleteCloudArchive = (archiveId: string) => {
    setState((prev) => ({
      ...prev,
      archivedInstances: (prev.archivedInstances || []).filter((a) => a.id !== archiveId)
    }));
    toast.success(
      tr(lang, {
        ru: 'Сборка удалена из облака',
        uk: 'Збірку видалено з хмари',
        en: 'Cloud instance removed'
      })
    );
  };

  const handleUploadWorldToCloud = async (
    instance: MinecraftInstance,
    worldName: string
  ): Promise<boolean> => {
    const mirrors = getActiveCloudMirrors(state.reeId);
    if (!state.reeId?.connected || mirrors.length === 0) {
      toast.error(
        tr(lang, {
          ru: 'Подключите Google Drive в Ree ID для сохранения миров в облако',
          uk: 'Підключіть Google Drive у Ree ID для збереження світів у хмару',
          en: 'Connect Google Drive in Ree ID to back up worlds to the cloud'
        })
      );
      return false;
    }
    const existing = (state.cloudWorlds || []).find(
      (w) => w.sourceInstanceId === instance.id && w.worldName === worldName
    );
    const res = await uploadWorldToCloud({
      gameDir: state.settings.gameDir,
      instance,
      worldName,
      mirrors,
      existingRecord: existing
    });
    if (!res.ok || !res.record) {
      toast.error(res.error || 'Не удалось загрузить мир в облако');
      return false;
    }
    const rec = res.record;
    setState((prev) => ({
      ...prev,
      cloudWorlds: [rec, ...(prev.cloudWorlds || []).filter((w) => w.worldId !== rec.worldId)]
    }));
    toast.success(
      tr(lang, {
        ru: `Мир «${worldName}» сохранён в облако (${(rec.compressedBytes / (1024 * 1024)).toFixed(1)} МБ)`,
        uk: `Світ «${worldName}» збережено у хмару (${(rec.compressedBytes / (1024 * 1024)).toFixed(1)} МБ)`,
        en: `World "${worldName}" saved to cloud (${(rec.compressedBytes / (1024 * 1024)).toFixed(1)} MB)`
      })
    );
    return true;
  };

  const handleRestoreWorldFromCloud = async (
    record: CloudWorldRecord,
    targetInstanceId: string
  ): Promise<boolean> => {
    const targetInst =
      state.instances.find((i) => i.id === targetInstanceId) || state.instances[0];
    if (!targetInst) {
      toast.error(
        tr(lang, {
          ru: 'Нет ни одной локальной сборки для установки мира',
          uk: 'Немає жодної локальної збірки для встановлення світу',
          en: 'No local instance available to restore the world into'
        })
      );
      return false;
    }
    const mirrors = getActiveCloudMirrors(state.reeId);
    const res = await restoreWorldFromCloud({
      gameDir: state.settings.gameDir,
      targetInstance: targetInst,
      record,
      mirrors
    });
    if (!res.ok) {
      toast.error(res.error || 'Не удалось скачать мир из облака');
      return false;
    }
    toast.success(
      tr(lang, {
        ru: `Мир «${res.worldName || record.worldName}» загружен в сборку «${targetInst.name}»`,
        uk: `Світ «${res.worldName || record.worldName}» завантажено у збірку «${targetInst.name}»`,
        en: `World "${res.worldName || record.worldName}" downloaded to "${targetInst.name}"`
      })
    );
    return true;
  };

  const handleDeleteCloudWorld = async (record: CloudWorldRecord) => {
    const mirrors = getActiveCloudMirrors(state.reeId);
    if (mirrors.length > 0) {
      void deleteWorldFromCloud({ record, mirrors }).catch(() => {});
    }
    setState((prev) => ({
      ...prev,
      cloudWorlds: (prev.cloudWorlds || []).filter((w) => w.worldId !== record.worldId)
    }));
    toast.success(
      tr(lang, {
        ru: `Мир «${record.worldName}» удалён из облака`,
        uk: `Світ «${record.worldName}» видалено з хмари`,
        en: `Cloud world "${record.worldName}" deleted`
      })
    );
  };

  const handleAddAccount = (draft: Omit<LauncherAccount, 'id' | 'addedAt'>) => {
    const id = `acc-${Date.now().toString(36)}`;
    setState((prev) => ({
      ...prev,
      activeAccountId: id,
      accounts: [
        ...prev.accounts,
        {
          ...draft,
          id,
          addedAt: new Date().toISOString()
        }
      ]
    }));
  };

  const handleUpdateSkin = (id: string, skinDataUrl: string) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) => (a.id === id ? { ...a, skinDataUrl } : a))
    }));
  };

  const handleSaveSkin = (draft: Omit<SavedSkin, 'id' | 'createdAt'>) => {
    setState((prev) => {
      const list = prev.savedSkins || [];
      if (list.some((s) => s.dataUrl === draft.dataUrl && s.model === draft.model)) {
        return prev;
      }
      const entry: SavedSkin = {
        ...draft,
        id: `skin-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: new Date().toISOString()
      };
      return {
        ...prev,
        savedSkins: [entry, ...list]
      };
    });
  };

  const handleDeleteSavedSkin = (id: string) => {
    setState((prev) => ({
      ...prev,
      savedSkins: (prev.savedSkins || []).filter((s) => s.id !== id)
    }));
  };

  const handleSaveCape = (draft: Omit<SavedCape, 'id' | 'createdAt'>) => {
    setState((prev) => {
      const list = prev.savedCapes || [];
      if (list.some((c) => c.dataUrl === draft.dataUrl || (draft.msCapeId && c.msCapeId === draft.msCapeId))) {
        return prev;
      }
      const entry: SavedCape = {
        ...draft,
        id: `cape-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: new Date().toISOString()
      };
      return {
        ...prev,
        savedCapes: [entry, ...list]
      };
    });
  };

  const handleDeleteSavedCape = (id: string) => {
    setState((prev) => ({
      ...prev,
      savedCapes: (prev.savedCapes || []).filter((c) => c.id !== id)
    }));
  };

  const handleApplySkinToAccount = (
    accountId: string,
    dataUrl: string,
    skinName?: string,
    capeId?: string,
    skinModel?: 'classic' | 'slim',
    capeDataUrl?: string | null,
    msCapeId?: string
  ) => {
    setState((prev) => ({
      ...prev,
      accounts: prev.accounts.map((a) =>
        a.id === accountId
          ? {
              ...a,
              ...(dataUrl ? { skinDataUrl: dataUrl } : {}),
              skinName: skinName || a.skinName,
              capeId: capeId || a.capeId,
              skinModel: skinModel || a.skinModel,
              ...(capeDataUrl !== undefined ? { capeDataUrl, msCapeId } : {})
            }
          : a
      )
    }));
  };

  const handleApplyCloudBundle = (bundle: CloudSyncBundle, accountKey?: string) => {
    skipNextLocalBumpRef.current = true;
    lastCloudDigestRef.current = '';
    const resolvedKey =
      accountKey ||
      latestStateRef.current.reeId?.accountKey ||
      latestStateRef.current.reeId?.username;
    setLastLocalEditIso(bundle.updatedAt || new Date().toISOString(), resolvedKey);
    setState((prev) => {
      const nextSettings: LauncherSettings = bundle.settings
        ? {
            ...prev.settings,
            ...bundle.settings,
            javaPath: prev.settings.javaPath,
            gameDir: prev.settings.gameDir,
            googleClientId: prev.settings.googleClientId,
            fun: {
              ...prev.settings.fun,
              ...(bundle.settings.fun || {})
            }
          }
        : prev.settings;

      const prevStats = prev.stats || DEFAULT_STATS;
      const mergedUnlocked = Array.isArray(bundle.unlockedAchievements)
        ? Array.from(new Set([...(prevStats.unlockedAchievements || []), ...bundle.unlockedAchievements]))
        : prevStats.unlockedAchievements;
      const mergedDates =
        bundle.achievementDates && typeof bundle.achievementDates === 'object'
          ? { ...bundle.achievementDates, ...(prevStats.achievementDates || {}) }
          : prevStats.achievementDates;

      const msMeta = bundle.msAccountMeta;
      const linkedMs = bundle.profile?.linkedProviders?.microsoft;
      const targetMsUser = msMeta?.username || linkedMs?.username;
      const targetMsUuid = msMeta?.uuid || linkedMs?.uuid;
      let nextAccounts = prev.accounts;
      let nextActiveAccountId = prev.activeAccountId;

      if (targetMsUser) {
        const hasMs = prev.accounts.some(
          (a) =>
            a.type === 'microsoft' &&
            (a.username.toLowerCase() === targetMsUser.toLowerCase() || (targetMsUuid && a.uuid === targetMsUuid))
        );
        if (!hasMs) {
          const restoredAcc = {
            id: `acc-ms-${targetMsUser.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now().toString(36)}`,
            username: targetMsUser,
            type: 'microsoft' as const,
            uuid: targetMsUuid || '',
            skinDataUrl: msMeta?.skinDataUrl ?? null,
            skinModel: msMeta?.skinModel,
            skinName: msMeta?.skinName,
            capeId: msMeta?.capeId,
            capeDataUrl: msMeta?.capeDataUrl ?? null,
            msCapeId: msMeta?.msCapeId,
            addedAt: linkedMs?.connectedAt || new Date().toISOString()
          };
          nextAccounts = [restoredAcc, ...prev.accounts];
          if (!prev.activeAccountId || !prev.accounts.some((a) => a.type === 'microsoft')) {
            nextActiveAccountId = restoredAcc.id;
          }
        } else if (msMeta) {
          nextAccounts = prev.accounts.map((a) =>
            a.type === 'microsoft' && a.username.toLowerCase() === targetMsUser.toLowerCase()
              ? {
                  ...a,
                  skinDataUrl: a.skinDataUrl ?? msMeta.skinDataUrl ?? null,
                  skinModel: a.skinModel || msMeta.skinModel,
                  skinName: a.skinName || msMeta.skinName,
                  capeId: a.capeId || msMeta.capeId,
                  capeDataUrl: a.capeDataUrl ?? msMeta.capeDataUrl ?? null,
                  msCapeId: a.msCapeId || msMeta.msCapeId
                }
              : a
          );
        }
      }

      // Merge non-secret Minecraft login accounts from cloud without clobbering local tokens
      if (Array.isArray(bundle.cloudAccounts)) {
        for (const ca of bundle.cloudAccounts) {
          if (!ca?.username) continue;
          const already = nextAccounts.some(
            (a) =>
              a.id === ca.id ||
              (a.type === ca.type && a.username.toLowerCase() === ca.username.toLowerCase())
          );
          if (!already) {
            nextAccounts = [
              ...nextAccounts,
              {
                id: ca.id,
                username: ca.username,
                type: ca.type,
                uuid: ca.uuid,
                skinDataUrl: ca.skinDataUrl ?? null,
                skinModel: ca.skinModel,
                skinName: ca.skinName,
                capeId: ca.capeId,
                capeDataUrl: ca.capeDataUrl ?? null,
                msCapeId: ca.msCapeId,
                addedAt: ca.addedAt || new Date().toISOString()
              }
            ];
          }
        }
      }
      if (bundle.activeAccountId && nextAccounts.some((a) => a.id === bundle.activeAccountId)) {
        nextActiveAccountId = bundle.activeAccountId;
      }

      // Merge blockedUsers & removedFriends tombstones
      const nextBlockedSet = new Set<string>([
        ...(prev.blockedUsers || []).map((u) => u.trim().toLowerCase()),
        ...(Array.isArray(bundle.blockedUsers) ? bundle.blockedUsers.map((u) => String(u || '').trim().toLowerCase()) : []),
        ...(Array.isArray(bundle.profile?.blockedUsers) ? bundle.profile!.blockedUsers!.map((u) => String(u || '').trim().toLowerCase()) : [])
      ].filter(Boolean));
      const nextRemovedFriends: Record<string, string> = { ...(prev.removedFriends || {}) };
      for (const srcMap of [bundle.removedFriends, bundle.profile?.removedFriends]) {
        if (!srcMap || typeof srcMap !== 'object') continue;
        for (const [k, ts] of Object.entries(srcMap)) {
          const lk = String(k || '').trim().toLowerCase();
          if (!lk || typeof ts !== 'string') continue;
          if (!nextRemovedFriends[lk] || ts.localeCompare(nextRemovedFriends[lk]) > 0) {
            nextRemovedFriends[lk] = ts;
          }
        }
      }

      // Merge friends by username (preserving local + cloud peers, never adding self or blocked/removed)
      const selfLower = (prev.reeId?.username || '').trim().toLowerCase();
      const mergedFriendsMap = new Map(
        stripSelfFriend(prev.friends, selfLower)
          .filter((f) => !nextBlockedSet.has(f.username.trim().toLowerCase()))
          .map((f) => [f.username.toLowerCase(), f])
      );
      if (Array.isArray(bundle.friends)) {
        for (const cf of bundle.friends) {
          if (!cf?.username) continue;
          const key = cf.username.trim().toLowerCase();
          if (selfLower && key === selfLower) continue;
          if (nextBlockedSet.has(key)) continue;
          const removedAt = nextRemovedFriends[key];
          if (removedAt) {
            const addedMs = Date.parse(cf.addedAt || '') || 0;
            const remMs = Date.parse(removedAt) || 0;
            if (!addedMs || addedMs <= remMs) continue;
          }
          const curF = mergedFriendsMap.get(key);
          mergedFriendsMap.set(key, curF ? { ...cf, ...curF } : cf);
        }
      }

      // Merge chat histories without keys (normalize lowercase peer keys, deduplicate by message id)
      const nextFriendMessages: Record<string, FriendMessage[]> = {};
      for (const [k, list] of Object.entries(prev.friendMessages || {})) {
        const lk = k.trim().toLowerCase();
        if (!lk || !Array.isArray(list)) continue;
        nextFriendMessages[lk] = list;
      }
      if (bundle.friendMessages && typeof bundle.friendMessages === 'object') {
        for (const [peer, remoteMsgs] of Object.entries(bundle.friendMessages)) {
          if (!Array.isArray(remoteMsgs)) continue;
          const lk = peer.trim().toLowerCase();
          if (!lk || nextBlockedSet.has(lk)) continue;
          const localMsgs = nextFriendMessages[lk] || [];
          const msgMap = new Map<string, FriendMessage>();
          for (const m of remoteMsgs) {
            if (m?.id) msgMap.set(m.id, m);
          }
          for (const m of localMsgs) {
            if (m?.id) msgMap.set(m.id, m);
          }
          nextFriendMessages[lk] = Array.from(msgMap.values())
            .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
            .slice(-200);
        }
      }

      const mergedCloudWorldsMap = new Map<string, CloudWorldRecord>();
      for (const w of prev.cloudWorlds || []) mergedCloudWorldsMap.set(w.worldId, w);
      if (Array.isArray(bundle.cloudWorlds)) {
        for (const w of bundle.cloudWorlds) {
          if (w?.worldId) mergedCloudWorldsMap.set(w.worldId, w);
        }
      }

      const bStats = bundle.stats;
      const nextStats: LauncherStats = {
        ...prevStats,
        launches: Math.max(prevStats.launches || 0, bStats?.launches || 0),
        modsInstalled: Math.max(prevStats.modsInstalled || 0, bStats?.modsInstalled || 0),
        sandboxesLaunched: Math.max(prevStats.sandboxesLaunched || 0, bStats?.sandboxesLaunched || 0),
        serversHosted: Math.max(prevStats.serversHosted || 0, bStats?.serversHosted || 0),
        cleanupsDone: Math.max(prevStats.cleanupsDone || 0, bStats?.cleanupsDone || 0),
        giftsSent: Math.max(prevStats.giftsSent || 0, bStats?.giftsSent || 0),
        unlockedAchievements: Array.from(
          new Set([...mergedUnlocked, ...(bStats?.unlockedAchievements || [])])
        ),
        achievementDates: {
          ...(bStats?.achievementDates || {}),
          ...mergedDates
        }
      };

      // Economy (Ree Coins, Gifts, Serials, Badges, Tags) is strictly server-authoritative on D1.
      // Never accept or overwrite these fields from user-editable Google Drive backup files.
      const localGifts = resolveGiftsList(prev.receivedGifts, prev.reeId?.gifts);
      let synced: ReturnType<typeof syncReeProfileSnapshotIntoStore> | null = null;
      if (prev.reeId) {
        const bp = bundle.profile;
        const matchesActiveProfile =
          bp &&
          (!bp.username ||
            !prev.reeId.username ||
            bp.username.toLowerCase() === prev.reeId.username.toLowerCase() ||
            (bp.accountKey && prev.reeId.accountKey && bp.accountKey === prev.reeId.accountKey));
        const nextLinked = matchesActiveProfile && bp?.linkedProviders
          ? { ...(prev.reeId.linkedProviders || {}), ...bp.linkedProviders }
          : prev.reeId.linkedProviders;
        const nextProfile: ReeIdProfile = {
          ...prev.reeId,
          ...(matchesActiveProfile && bp
            ? {
                ...(bp.displayName ? { displayName: bp.displayName } : {}),
                ...(bp.avatarUrl !== undefined ? { avatarUrl: bp.avatarUrl } : {}),
                ...(bp.bannerColor ? { bannerColor: bp.bannerColor } : {}),
                ...(bp.bannerImage !== undefined ? { bannerImage: bp.bannerImage } : {}),
                ...(bp.statusText !== undefined
                  ? {
                      statusText:
                        prev.reeId.statusLimit === 0
                          ? String(bp.statusText)
                          : String(bp.statusText).slice(0, Math.max(1, prev.reeId.statusLimit || 30))
                    }
                  : {}),
                ...(bp.statusEmoji !== undefined ? { statusEmoji: bp.statusEmoji } : {}),
                ...(bp.presence ? { presence: bp.presence } : {}),
                ...(bp.pronouns !== undefined ? { pronouns: bp.pronouns } : {}),
                ...(bp.bio !== undefined
                  ? {
                      bio:
                        prev.reeId.bioLimit === 0
                          ? String(bp.bio)
                          : String(bp.bio).slice(0, Math.max(1, prev.reeId.bioLimit || 300))
                    }
                  : {}),
                ...(bp.themePrimary ? { themePrimary: bp.themePrimary } : {}),
                ...(bp.themeAccent ? { themeAccent: bp.themeAccent } : {}),
                ...(bp.avatarDecoration ? { avatarDecoration: bp.avatarDecoration } : {}),
                ...(bp.profileEffect ? { profileEffect: bp.profileEffect } : {}),
                ...(nextLinked ? { linkedProviders: nextLinked } : {})
              }
            : {}),
          gifts: localGifts
        };
        synced = syncReeProfileSnapshotIntoStore(prev, nextProfile);
      }
      return {
        ...prev,
        accounts: nextAccounts,
        activeAccountId: nextActiveAccountId,
        settings: nextSettings,
        savedSkins: Array.isArray(bundle.savedSkins) ? bundle.savedSkins : prev.savedSkins,
        savedCapes: Array.isArray(bundle.savedCapes) ? bundle.savedCapes : prev.savedCapes,
        servers: Array.isArray(bundle.servers) ? bundle.servers : prev.servers,
        hostedServers: Array.isArray(bundle.hostedServers) ? bundle.hostedServers : prev.hostedServers,
        archivedInstances: Array.isArray(bundle.archivedInstances) ? bundle.archivedInstances : prev.archivedInstances,
        cloudWorlds: Array.from(mergedCloudWorldsMap.values()),
        friends: Array.from(mergedFriendsMap.values()),
        friendMessages: nextFriendMessages,
        blockedUsers: Array.from(nextBlockedSet),
        removedFriends: nextRemovedFriends,
        ...(synced || {}),
        stats: nextStats
      };
    });
  };

  const handleAdminGrantProfile = (params: {
    targetUsername: string;
    customTag?: string;
    badges: string[];
  }) => {
    const cleanTarget = params.targetUsername.trim().replace(/^@/, '').toLowerCase();
    if (!cleanTarget) return;

    setState((prev) => {
      const nextVault: Record<string, ReeIdProfile> = { ...(prev.reeIdVault || {}) };
      for (const [k, prof] of Object.entries(nextVault)) {
        if (prof.username.toLowerCase() === cleanTarget) {
          nextVault[k] = {
            ...prof,
            grantedBadges: Array.from(new Set([...(prof.grantedBadges || []), ...params.badges])),
            badges: Array.from(new Set([...(prof.badges || []), ...params.badges])),
            ...(params.customTag ? { grantedTag: params.customTag } : {})
          };
        }
      }

      const nextReeId =
        prev.reeId && prev.reeId.username.toLowerCase() === cleanTarget
          ? {
              ...prev.reeId,
              grantedBadges: Array.from(
                new Set([...(prev.reeId.grantedBadges || []), ...params.badges])
              ),
              badges: Array.from(new Set([...(prev.reeId.badges || []), ...params.badges])),
              ...(params.customTag ? { grantedTag: params.customTag } : {})
            }
          : prev.reeId;

      if (nextReeId && nextReeId.username.toLowerCase() === cleanTarget) {
        for (const k of getReeIdVaultKeys(nextReeId)) {
          nextVault[k] = nextReeId;
        }
      }

      return {
        ...prev,
        reeId: nextReeId,
        reeIdVault: nextVault
      };
    });
  };

  const handleEquipAchievementBadge = (badgeId: string) => {
    if (!state.reeId) {
      toast.warning(
        tr(lang, {
          ru: 'Сначала войдите в Ree ID, чтобы надевать значки на карточку профиля',
          uk: 'Спочатку увійдіть у Ree ID, щоб надягати значки на картку профілю',
          en: 'Sign in to Ree ID first to equip badges on your profile card'
        })
      );
      return;
    }
    const curr = state.reeId.badges || [];
    const next = curr.includes(badgeId) ? curr.filter((x) => x !== badgeId) : [...curr, badgeId];
    handleUpdateReeId({ ...state.reeId, badges: next });
  };

  const resetAccountSessionRefs = () => {
    if (cloudPushTimerRef.current !== null) {
      window.clearTimeout(cloudPushTimerRef.current);
      cloudPushTimerRef.current = null;
    }
    if (ecoClickTimerRef.current !== null) {
      window.clearTimeout(ecoClickTimerRef.current);
      ecoClickTimerRef.current = null;
    }
    pendingEcoClicksRef.current = 0;
    setDriveSyncBrokenReason(null);
    flushCloudPushRef.current = null;
    latestCloudPushFnRef.current = null;
    cloudPushPendingRef.current = false;
    lastDataDigestRef.current = '';
    lastCloudDigestRef.current = '';
    lastPublicProfileDigestRef.current = '';
    googleWarnedOnceRef.current = false;
    bufferedIncomingIceRef.current = {};
    seenDmIdsRef.current.clear();
    handledGlobalCallIdsRef.current.clear();
    window.obsidianAPI?.overlay?.hideDm?.();
    window.obsidianAPI?.overlay?.hideCall?.();
    setSelectedFriendPeer('');
    setUnreadByPeer({});
    setGlobalIncomingCall(null);
    setPendingAcceptCall(null);
    setPrismInstance(null);
    setEditingInstance(null);
    setHelpTopic(null);
    setUpdateModalOpen(false);
    setRequestedCreateMode(null);
    logQueueRef.current = [];
  };

  const handleUpdateReeId = (next: ReeIdProfile | null) => {
    setState((prev) => {
      let resolvedNext = next;
      // Only auto-attach an unowned MS/Ely.by account when no other Ree ID profile already claims it
      if (resolvedNext && resolvedNext.connected && !prev.reeId?.connected) {
        const mergedLinks = { ...(resolvedNext.linkedProviders || {}) };
        const msAcc = prev.accounts.find((a) => a.type === 'microsoft');
        const elyAcc = prev.accounts.find((a) => a.type === 'elyby');
        const aidNext = getReeAccountStableId(resolvedNext);
        const msOwnedByOther = msAcc && (prev.reeAccounts || []).some(
          (r) => r.id !== aidNext && r.profile?.linkedProviders?.microsoft?.uuid === msAcc.uuid
        );
        const elyOwnedByOther = elyAcc && (prev.reeAccounts || []).some(
          (r) => r.id !== aidNext && r.profile?.linkedProviders?.elyby?.username?.toLowerCase() === elyAcc.username.toLowerCase()
        );
        if (msAcc && !mergedLinks.microsoft && !msOwnedByOther) {
          mergedLinks.microsoft = { username: msAcc.username, uuid: msAcc.uuid, connectedAt: msAcc.addedAt };
        }
        if (elyAcc && !mergedLinks.elyby && !elyOwnedByOther) {
          mergedLinks.elyby = { username: elyAcc.username, uuid: elyAcc.uuid, connectedAt: elyAcc.addedAt };
        }
        resolvedNext = { ...resolvedNext, linkedProviders: mergedLinks };
      }

      const nextVault: Record<string, ReeIdProfile> = { ...(prev.reeIdVault || {}) };
      let nextReeAccounts = prev.reeAccounts || [];
      if (resolvedNext && resolvedNext.username) {
        const aid = getReeAccountStableId(resolvedNext);
        const existingWithKeys =
          (prev.reeId && getReeAccountStableId(prev.reeId) === aid ? prev.reeId : undefined) ||
          prev.reeIdVault?.[aid] ||
          prev.reeIdVault?.[`user:${resolvedNext.username.toLowerCase()}`] ||
          prev.reeAccounts?.find((r) => r.id === aid)?.profile;
        const preservedKeys = resolvedNext.e2eeKeys || existingWithKeys?.e2eeKeys;
        const snapshot: ReeIdProfile = {
          ...resolvedNext,
          ...(preservedKeys ? { e2eeKeys: preservedKeys } : {}),
          accountKey: aid
        };
        resolvedNext = snapshot;
        // Remove previous vault entries belonging strictly to this same accountKey
        for (const [k, existingVal] of Object.entries(nextVault)) {
          if (!existingVal) {
            delete nextVault[k];
            continue;
          }
          if (existingVal.accountKey === aid) {
            delete nextVault[k];
          }
        }
        for (const key of getReeIdVaultKeys(snapshot)) {
          nextVault[key] = snapshot;
        }
        if (snapshot.connected) {
          const rec = {
            id: aid,
            username: snapshot.username,
            displayName: snapshot.displayName || snapshot.username,
            avatarUrl: snapshot.avatarUrl || '',
            profile: snapshot
          };
          const idx = nextReeAccounts.findIndex((x) => x.id === aid);
          const updatedList = idx >= 0
            ? nextReeAccounts.map((x, i) => (i === idx ? rec : x))
            : [...nextReeAccounts, rec];
          nextReeAccounts = deduplicateReeAccounts(updatedList, snapshot);
        }
      }
      const prevConnected = Boolean(prev.reeId?.connected && prev.reeId.username);
      const prevId = prevConnected && prev.reeId ? getReeAccountStableId(prev.reeId) : '';
      const nextConnected = Boolean(resolvedNext?.connected && resolvedNext.username);
      const nextId = nextConnected && resolvedNext ? getReeAccountStableId(resolvedNext) : '';

      const nextWorkspaces: Record<string, ReeWorkspaceSnapshot> = { ...(prev.reeWorkspaces || {}) };
      if (prevId) {
        nextWorkspaces[prevId] = extractReeWorkspace(prev);
      }

      let workspacePatch: Partial<PersistedState> = {};
      if (prevId && !resolvedNext?.connected) {
        // Signed out from current Ree ID: keep data stored under prevId, clear active workspace
        workspacePatch = createEmptyReeWorkspace();
      } else if (nextConnected && nextId && nextId !== prevId) {
        const existingWs = nextWorkspaces[nextId];
        if (existingWs) {
          workspacePatch = { ...existingWs };
        } else {
          const isVeryFirstProfileSetup =
            !prevId &&
            Object.keys(nextWorkspaces).length === 0 &&
            nextReeAccounts.length <= 1;
          const freshWs = isVeryFirstProfileSetup
            ? extractReeWorkspace(prev)
            : createEmptyReeWorkspace();
          if (resolvedNext?.gifts?.length && freshWs.receivedGifts.length === 0) {
            freshWs.receivedGifts = resolvedNext.gifts;
          }
          nextWorkspaces[nextId] = freshWs;
          workspacePatch = freshWs;
        }
      }

      const finalStateFriends =
        resolvedNext?.connected && resolvedNext.username
          ? stripSelfFriend(workspacePatch.friends ?? prev.friends, resolvedNext.username)
          : workspacePatch.friends ?? prev.friends;

      return {
        ...prev,
        ...workspacePatch,
        friends: finalStateFriends,
        reeId: resolvedNext,
        reeAccounts: nextReeAccounts,
        reeIdVault: nextVault,
        reeWorkspaces: nextWorkspaces
      };
    });
    const prevReeId = latestStateRef.current.reeId;
    const prevKey = prevReeId?.connected && prevReeId.username ? getReeAccountStableId(prevReeId) : '';
    const nextKey = next?.connected && next.username ? getReeAccountStableId(next) : '';
    if (!next?.connected || (prevKey && nextKey && prevKey !== nextKey)) {
      resetAccountSessionRefs();
    }
    if (next?.connected && (activeTab === 'reeid' || activeTab === 'accounts')) {
      setActiveTab('reeid_account');
    } else if (!next?.connected && (activeTab === 'reeid_account' || activeTab === 'admin')) {
      setActiveTab('reeid');
    }
  };

  const handleSwitchReeAccount = (id: string) => {
    const found = (state.reeAccounts || []).find((a) => a.id === id);
    if (!found) return;
    setPrismInstance(null);
    resetAccountSessionRefs();
    setState((prev) => {
      const target = (prev.reeAccounts || []).find((a) => a.id === id) || found;
      const nextId = getReeAccountStableId(target.profile);
      const currId = prev.reeId?.connected && prev.reeId.username ? getReeAccountStableId(prev.reeId) : '';
      if (currId === nextId) return prev;

      const nextWorkspaces: Record<string, ReeWorkspaceSnapshot> = { ...(prev.reeWorkspaces || {}) };
      let nextAccounts = prev.reeAccounts || [];
      let nextVault: Record<string, ReeIdProfile> = { ...(prev.reeIdVault || {}) };
      if (currId && prev.reeId) {
        nextWorkspaces[currId] = extractReeWorkspace(prev);
        const savedCurr = syncReeProfileSnapshotIntoStore(prev, prev.reeId);
        nextAccounts = savedCurr.reeAccounts || nextAccounts;
        nextVault = savedCurr.reeIdVault || nextVault;
      }
      const loadedWs = nextWorkspaces[nextId]
        ? { ...nextWorkspaces[nextId] }
        : createEmptyReeWorkspace();
      if (loadedWs.receivedGifts.length === 0 && target.profile.gifts?.length) {
        loadedWs.receivedGifts = target.profile.gifts;
      }
      const cleanWsFriends = stripSelfFriend(loadedWs.friends, target.profile.username);
      loadedWs.friends = cleanWsFriends;
      nextWorkspaces[nextId] = loadedWs;

      const vaultFallback = nextVault[nextId] || nextVault[`user:${target.profile.username.toLowerCase()}`];
      const restoredKeys = target.profile.e2eeKeys || vaultFallback?.e2eeKeys;
      const nextActiveProfile: ReeIdProfile = {
        ...target.profile,
        ...(restoredKeys ? { e2eeKeys: restoredKeys } : {}),
        accountKey: nextId,
        connected: true
      };
      nextAccounts = nextAccounts.map((acc) =>
        acc.id === target.id || (acc.profile && getReeAccountStableId(acc.profile) === nextId)
          ? { ...acc, profile: nextActiveProfile }
          : acc
      );
      for (const k of getReeIdVaultKeys(nextActiveProfile)) {
        nextVault[k] = nextActiveProfile;
      }

      return {
        ...prev,
        ...loadedWs,
        reeId: nextActiveProfile,
        reeAccounts: nextAccounts,
        reeIdVault: nextVault,
        reeWorkspaces: nextWorkspaces
      };
    });
    toast.success(`Ree ID → @${found.username}`);
  };

  const wipeUnusedCloudMirrors = (
    profilesToWipe: ReeIdProfile[],
    preservedProfiles: ReeIdProfile[]
  ) => {
    const preservedRemoteIds = new Set<string>();
    const preservedGoogleEmails = new Set<string>();
    for (const kp of preservedProfiles) {
      if (!kp) continue;
      const gEmail = (kp.linkedProviders?.google?.email || kp.email || '').trim().toLowerCase();
      if (gEmail) preservedGoogleEmails.add(gEmail);
      for (const m of getActiveCloudMirrors(kp)) {
        if (m.remoteId) preservedRemoteIds.add(`${m.provider}:${m.remoteId}`);
      }
    }
    const seenTargets = new Set<string>();
    for (const prof of profilesToWipe) {
      if (!prof) continue;
      const mirrors = getActiveCloudMirrors(prof);
      for (const m of mirrors) {
        if (m.provider === 'google') {
          const emailLow = (prof.linkedProviders?.google?.email || prof.email || '').trim().toLowerCase();
          if (emailLow && preservedGoogleEmails.has(emailLow)) continue;
        }
        if (m.remoteId && preservedRemoteIds.has(`${m.provider}:${m.remoteId}`)) continue;
        const dedupKey = `${m.provider}:${m.remoteId || ''}:${(m.refreshToken || m.accessToken || '').slice(0, 16)}`;
        if (seenTargets.has(dedupKey)) continue;
        seenTargets.add(dedupKey);
        void cloudDeleteReeId({
          provider: m.provider,
          accessToken: m.accessToken,
          refreshToken: m.refreshToken,
          remoteId: m.remoteId
        }).catch(() => {});
      }
    }
  };

  const handleRemoveReeAccount = (id: string) => {
    resetAccountSessionRefs();
    setLastLocalEditIso('', id);
    try {
      window.localStorage.removeItem(`reit_last_local_edit_v1:${id}`);
    } catch {
      // ignore storage cleanup errors
    }
    const snap = latestStateRef.current;
    const snapRemoved = (snap.reeAccounts || []).find((a) => a.id === id);
    const snapRemaining = (snap.reeAccounts || []).filter((a) => a.id !== id);
    const snapRemovedUser = (
      snapRemoved?.username ||
      (snap.reeId && getReeAccountStableId(snap.reeId) === id ? snap.reeId.username : '')
    )
      .trim()
      .toLowerCase();
    const removedProfilesForCloud: ReeIdProfile[] = [];
    if (snapRemoved?.profile) removedProfilesForCloud.push(snapRemoved.profile);
    if (
      snap.reeId &&
      (getReeAccountStableId(snap.reeId) === id || snap.reeId.username.toLowerCase() === id)
    ) {
      removedProfilesForCloud.push(snap.reeId);
    }
    const snapRemovedGoogleEmail = (
      snapRemoved?.profile?.linkedProviders?.google?.email ||
      (snap.reeId && getReeAccountStableId(snap.reeId) === id ? snap.reeId.linkedProviders?.google?.email : '') ||
      (id.startsWith('google:') ? id.slice('google:'.length) : '')
    )
      .trim()
      .toLowerCase();
    const snapRemainingEmails = new Set(
      snapRemaining
        .map((r) => (r.profile?.linkedProviders?.google?.email || r.profile?.email || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const preservedForCloud: ReeIdProfile[] = snapRemaining
      .map((a) => a.profile)
      .filter((p): p is ReeIdProfile => Boolean(p));
    for (const [vKey, vProf] of Object.entries(snap.reeIdVault || {})) {
      if (!vProf) continue;
      const vStable = getReeAccountStableId(vProf);
      const vEmail = (vProf.linkedProviders?.google?.email || vProf.email || '').trim().toLowerCase();
      const sameId = vKey === id || vProf.accountKey === id || vStable === id;
      const sameRemovedEmail =
        Boolean(snapRemovedGoogleEmail) &&
        vEmail === snapRemovedGoogleEmail &&
        !snapRemainingEmails.has(snapRemovedGoogleEmail);
      const sameRemovedUserOnly =
        Boolean(snapRemovedUser) &&
        vKey === `user:${snapRemovedUser}` &&
        !snapRemaining.some((r) => r.username.trim().toLowerCase() === snapRemovedUser);
      if (sameId || sameRemovedEmail || sameRemovedUserOnly) {
        removedProfilesForCloud.push(vProf);
      } else {
        preservedForCloud.push(vProf);
      }
    }

    setState((prev) => {
      const removedItem = (prev.reeAccounts || []).find((a) => a.id === id);
      const removedUser = (removedItem?.username || (prev.reeId && getReeAccountStableId(prev.reeId) === id ? prev.reeId.username : '')).trim().toLowerCase();
      const remaining = (prev.reeAccounts || []).filter((a) => a.id !== id);
      const currId = prev.reeId?.connected && prev.reeId.username ? getReeAccountStableId(prev.reeId) : '';
      const nextWorkspaces: Record<string, ReeWorkspaceSnapshot> = { ...(prev.reeWorkspaces || {}) };
      if (currId && currId !== id) {
        nextWorkspaces[currId] = extractReeWorkspace(prev);
      }
      delete nextWorkspaces[id];

      const removedGoogleEmail = (
        removedItem?.profile?.linkedProviders?.google?.email ||
        (prev.reeId && getReeAccountStableId(prev.reeId) === id ? prev.reeId.linkedProviders?.google?.email : '') ||
        (id.startsWith('google:') ? id.slice('google:'.length) : '')
      )
        .trim()
        .toLowerCase();
      const remainingEmails = new Set(
        remaining
          .map((r) => (r.profile?.linkedProviders?.google?.email || r.profile?.email || '').trim().toLowerCase())
          .filter(Boolean)
      );

      const nextVault: Record<string, ReeIdProfile> = { ...(prev.reeIdVault || {}) };
      for (const [vKey, vProf] of Object.entries(nextVault)) {
        if (!vProf) {
          delete nextVault[vKey];
          continue;
        }
        const vStable = getReeAccountStableId(vProf);
        const vEmail = (vProf.linkedProviders?.google?.email || vProf.email || '').trim().toLowerCase();
        const sameId = vKey === id || vProf.accountKey === id || vStable === id;
        const sameRemovedEmail =
          Boolean(removedGoogleEmail) &&
          vEmail === removedGoogleEmail &&
          !remainingEmails.has(removedGoogleEmail);
        const sameRemovedUserOnly =
          Boolean(removedUser) &&
          vKey === `user:${removedUser}` &&
          !remaining.some((r) => r.username.trim().toLowerCase() === removedUser);
        if (sameId || sameRemovedEmail || sameRemovedUserOnly) {
          delete nextVault[vKey];
        }
      }

      const isRemovingActive =
        Boolean(prev.reeId && (getReeAccountStableId(prev.reeId) === id || prev.reeId.username.toLowerCase() === id));
      if (!isRemovingActive) {
        return { ...prev, reeAccounts: remaining, reeIdVault: nextVault, reeWorkspaces: nextWorkspaces };
      }

      if (remaining[0]) {
        const nextId = getReeAccountStableId(remaining[0].profile);
        const targetWs = nextWorkspaces[nextId]
          ? { ...nextWorkspaces[nextId] }
          : createEmptyReeWorkspace();
        if (targetWs.receivedGifts.length === 0 && remaining[0].profile.gifts?.length) {
          targetWs.receivedGifts = remaining[0].profile.gifts;
        }
        nextWorkspaces[nextId] = targetWs;
        const vaultFallback =
          nextVault[nextId] || nextVault[`user:${remaining[0].profile.username.toLowerCase()}`];
        const restoredKeys = remaining[0].profile.e2eeKeys || vaultFallback?.e2eeKeys;
        const nextProfile: ReeIdProfile = {
          ...remaining[0].profile,
          ...(restoredKeys ? { e2eeKeys: restoredKeys } : {}),
          accountKey: nextId,
          connected: true
        };
        return {
          ...prev,
          ...targetWs,
          reeAccounts: remaining,
          reeId: nextProfile,
          reeIdVault: nextVault,
          reeWorkspaces: nextWorkspaces
        };
      }

      return {
        ...prev,
        ...createEmptyReeWorkspace(),
        reeAccounts: remaining,
        reeId: null,
        reeIdVault: nextVault,
        reeWorkspaces: nextWorkspaces
      };
    });

    if (snapRemovedUser) {
      setLastLocalEditIso('', snapRemovedUser);
      try {
        window.localStorage.removeItem(`reit_last_local_edit_v1:${snapRemovedUser}`);
      } catch {}
    }
    if (snapRemaining.length === 0 && (activeTabRef.current === 'reeid_account' || activeTabRef.current === 'admin')) {
      setActiveTab('reeid');
    }
    wipeUnusedCloudMirrors(removedProfilesForCloud, preservedForCloud);
  };

  const handleRemoveVaultProfile = (vaultKey: string) => {
    const snap = latestStateRef.current;
    const target = snap.reeIdVault?.[vaultKey];
    const targetAccountKey = target ? getReeAccountStableId(target) : '';
    const keysToDelete = new Set<string>([vaultKey]);
    if (targetAccountKey) {
      for (const [k, v] of Object.entries(snap.reeIdVault || {})) {
        if (!v) continue;
        if (k === vaultKey || v.accountKey === targetAccountKey || getReeAccountStableId(v) === targetAccountKey) {
          keysToDelete.add(k);
        }
      }
    }
    const preserved: ReeIdProfile[] = (snap.reeAccounts || [])
      .map((a) => a.profile)
      .filter((p): p is ReeIdProfile => Boolean(p));
    if (snap.reeId) preserved.push(snap.reeId);
    for (const [k, v] of Object.entries(snap.reeIdVault || {})) {
      if (!keysToDelete.has(k) && v) preserved.push(v);
    }
    if (target) {
      wipeUnusedCloudMirrors([target], preserved);
    }
    setState((prev) => {
      const nextVault = { ...(prev.reeIdVault || {}) };
      for (const k of keysToDelete) delete nextVault[k];
      return { ...prev, reeIdVault: nextVault };
    });
    toast.success(
      tr(lang, {
        ru: `Запись ${target?.username ? `@${target.username}` : vaultKey} удалена из Vault и облака`,
        uk: `Запис ${target?.username ? `@${target.username}` : vaultKey} видалено з Vault та хмари`,
        en: `Removed ${target?.username ? `@${target.username}` : vaultKey} from Vault and cloud`
      })
    );
  };

  const handleAddReeAccount = () => {
    setPrismInstance(null);
    resetAccountSessionRefs();
    setState((prev) => {
      const currId = prev.reeId?.connected && prev.reeId.username ? getReeAccountStableId(prev.reeId) : '';
      const nextWorkspaces: Record<string, ReeWorkspaceSnapshot> = { ...(prev.reeWorkspaces || {}) };
      if (currId) {
        nextWorkspaces[currId] = extractReeWorkspace(prev);
      }
      return {
        ...prev,
        ...createEmptyReeWorkspace(),
        reeId: null,
        reeWorkspaces: nextWorkspaces
      };
    });
    setActiveTab('reeid');
  };

  const handleOpenMinecraftAccounts = () => {
    setReeCombinedSubTab('mc');
    setActiveTab(state.reeId?.connected ? 'reeid_account' : 'accounts');
  };

  const handleMicrosoftAuthSuccess = (ms: MicrosoftAuthSyncPayload) => {
    window.obsidianAPI?.auth?.isOwnerSession?.().then((ok) => setOwnerVerified(Boolean(ok)));
    setState((prev) => {
      const now = new Date().toISOString();
      const existing = prev.accounts.find(
        (a) => a.type === 'microsoft' && (a.uuid === ms.uuid || a.username === ms.username)
      );
      const nextAccounts = existing
        ? prev.accounts.map((a) =>
            a.id === existing.id
              ? {
                  ...a,
                  username: ms.username,
                  uuid: ms.uuid,
                  mclcAuth: ms.mclcAuth,
                  refreshToken: ms.refreshToken
                }
              : a
          )
        : [
            ...prev.accounts,
            {
              id: `acc-${Date.now().toString(36)}`,
              username: ms.username,
              type: 'microsoft' as const,
              uuid: ms.uuid,
              mclcAuth: ms.mclcAuth,
              refreshToken: ms.refreshToken,
              skinDataUrl: null,
              addedAt: now
            }
          ];
      const activeAccountId = existing ? existing.id : nextAccounts[nextAccounts.length - 1].id;

      if (prev.reeId && prev.reeId.connected) {
        const updatedProfile: ReeIdProfile = {
          ...prev.reeId,
          linkedProviders: {
            ...(prev.reeId.linkedProviders || {}),
            microsoft: { username: ms.username, uuid: ms.uuid, connectedAt: now }
          }
        };
        return {
          ...prev,
          activeAccountId,
          accounts: nextAccounts,
          ...syncReeProfileSnapshotIntoStore(prev, updatedProfile)
        };
      }
      return { ...prev, activeAccountId, accounts: nextAccounts };
    });
  };

  const handleElyByAuthSuccess = (ely: ElyByAuthSyncPayload) => {
    const existingSnap = state.accounts.find(
      (a) => a.type === 'elyby' && (a.uuid === ely.uuid || a.username === ely.username)
    );
    const targetAccountId =
      existingSnap?.id ||
      `acc-ely-${ely.username.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now().toString(36)}`;

    setState((prev) => {
      const now = new Date().toISOString();
      const existing = prev.accounts.find(
        (a) => a.id === targetAccountId || (a.type === 'elyby' && (a.uuid === ely.uuid || a.username === ely.username))
      );

      const nextAccounts = existing
        ? prev.accounts.map((a) =>
            a.id === existing.id
              ? {
                  ...a,
                  username: ely.username,
                  uuid: ely.uuid,
                  accessToken: ely.accessToken,
                  clientToken: ely.clientToken
                }
              : a
          )
        : [
            ...prev.accounts,
            {
              id: targetAccountId,
              username: ely.username,
              type: 'elyby' as const,
              uuid: ely.uuid,
              accessToken: ely.accessToken,
              clientToken: ely.clientToken,
              skinDataUrl: null,
              addedAt: now
            }
          ];
      const activeId = existing ? existing.id : targetAccountId;

      if (prev.reeId && prev.reeId.connected) {
        const updatedProfile: ReeIdProfile = {
          ...prev.reeId,
          linkedProviders: {
            ...(prev.reeId.linkedProviders || {}),
            elyby: { username: ely.username, uuid: ely.uuid, connectedAt: now }
          }
        };
        return {
          ...prev,
          activeAccountId: activeId,
          accounts: nextAccounts,
          ...syncReeProfileSnapshotIntoStore(prev, updatedProfile)
        };
      }

      return { ...prev, activeAccountId: activeId, accounts: nextAccounts };
    });

    // Background-sync Ely.by skin into Minecraft account & skin library
    const originAccountKey = state.reeId?.accountKey || state.reeId?.username || '';
    fetch(`https://skinsystem.ely.by/skins/${encodeURIComponent(ely.username)}.png`)
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (!blob || blob.size < 100) return;
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = typeof reader.result === 'string' ? reader.result : '';
          if (!dataUrl.startsWith('data:image/png')) return;
          setState((prev) => {
            const curKey = prev.reeId?.accountKey || prev.reeId?.username || '';
            if (originAccountKey && curKey !== originAccountKey) return prev;
            return {
              ...prev,
              accounts: prev.accounts.map((a) =>
                a.id === targetAccountId || (a.type === 'elyby' && a.uuid === ely.uuid)
                  ? { ...a, skinDataUrl: dataUrl, skinName: `${ely.username} (Ely.by)` }
                  : a
              ),
              savedSkins: prev.savedSkins.some((s) => s.dataUrl === dataUrl)
                ? prev.savedSkins
                : [
                    {
                      id: `skin-ely-${Date.now().toString(36)}`,
                      name: `${ely.username} (Ely.by)`,
                      model: 'classic',
                      dataUrl,
                      source: 'elyby',
                      createdAt: new Date().toISOString()
                    },
                    ...prev.savedSkins
                  ]
            };
          });
        };
        reader.readAsDataURL(blob);
      })
      .catch(() => {});
  };

  const handleRepairInstance = async (inst: MinecraftInstance) => {
    if (!window.obsidianAPI?.tools) {
      setPrismInstance(inst);
      return;
    }
    const instanceDir = getInstanceDir(state.settings.gameDir, inst);
    const res = await window.obsidianAPI.tools.repairInstance({
      instanceDir,
      version: inst.version,
      loader: inst.loader,
      gameDir: state.settings.gameDir
    });
    res.issuesFound.forEach((msg) => appendLog('WARN', `[Repair] ${msg}`));
    res.fixesApplied.forEach((msg) => appendLog('INFO', `[Repair] ${msg}`));
    toast.success(`${t(lang, 'repairDoneToast')} (${res.fixesApplied.length})`);
  };

  const handleLaunchSandbox = async (inst: MinecraftInstance) => {
    if (!window.obsidianAPI?.tools) {
      handleLaunchInstance(inst.id);
      return;
    }
    const instanceDir = getInstanceDir(state.settings.gameDir, inst);
    const res = await window.obsidianAPI.tools.prepareSandbox({
      instanceDir,
      version: inst.version
    });
    if (res.ok && res.worldFolder) {
      bumpStat('sandboxesLaunched');
      toast.success(t(lang, 'sandboxLaunching'));
      handleLaunchInstance(inst.id, undefined, res.worldFolder);
    } else {
      toast.error(res.error || 'Sandbox failed');
    }
  };

  const handleQuickHorizon = () => {
    const existing = state.instances.find((i) => i.loader === 'horizon');
    if (existing) {
      setState((prev) => ({ ...prev, activeInstanceId: existing.id }));
      handleLaunchInstance(existing.id);
      return;
    }
    const id = `horizon-26-3-${Date.now().toString(36)}`;
    handleCreateInstance(
      {
        name: 'Horizon Rust 26.3',
        version: '26.3',
        versionType: 'release',
        loader: 'horizon',
        loaderVersion: activeAccount?.type === 'microsoft' ? 'official-nightly' : 'nightly',
        ramMb: state.settings.defaultRamMb,
        width: state.settings.resolutionWidth,
        height: state.settings.resolutionHeight,
        jvmArgs: ''
      },
      id
    );
    toast.success(
      tr(lang, {
        ru: 'Horizon (Rust MC) добавлен! Нажмите «Играть» для автозагрузки и запуска.',
        uk: 'Horizon (Rust MC) додано! Натисніть «Грати» для автозавантаження й запуску.',
        en: 'Horizon (Rust MC) added! Press Play to download and launch.'
      })
    );
  };

  const handleCoinClick = () => {
    if (!state.reeId?.connected) {
      return { awarded: 0, capped: false };
    }
    const cur = normalizeReeCoinsState(state.reeCoins);
    const capped = cur.dailyClickerEarned >= DAILY_CLICKER_COIN_LIMIT;
    let nextRem = capped ? cur.clickRemainder : cur.clickRemainder + 1;
    let awarded = 0;
    if (!capped && nextRem >= CLICKS_PER_COIN) {
      nextRem = 0;
      awarded = 1;
    }
    setState((prev) => {
      const c = normalizeReeCoinsState(prev.reeCoins);
      const isCap = c.dailyClickerEarned >= DAILY_CLICKER_COIN_LIMIT;
      let rem = isCap ? c.clickRemainder : c.clickRemainder + 1;
      let add = 0;
      if (!isCap && rem >= CLICKS_PER_COIN) {
        rem = 0;
        add = 1;
      }
      return {
        ...prev,
        reeCoins: {
          ...c,
          balance: c.balance + add,
          totalEarned: c.totalEarned + add,
          totalClicks: c.totalClicks + 1,
          clickRemainder: rem,
          dailyClickerEarned: Math.min(DAILY_CLICKER_COIN_LIMIT, c.dailyClickerEarned + add),
          dailyClicksToday: (c.dailyClicksToday || 0) + 1,
          weeklyClicksCount: (c.weeklyClicksCount || 0) + 1
        }
      };
    });
    pendingEcoClicksRef.current += 1;
    const scheduleEcoClickFlush = () => {
      if (ecoClickTimerRef.current !== null) return;
      ecoClickTimerRef.current = window.setTimeout(() => {
        ecoClickTimerRef.current = null;
        const count = Math.min(25, pendingEcoClicksRef.current);
        pendingEcoClicksRef.current = Math.max(0, pendingEcoClicksRef.current - count);
        if (count > 0) callServerEcoAction('click', { count });
        if (pendingEcoClicksRef.current > 0) scheduleEcoClickFlush();
      }, 1500);
    };
    scheduleEcoClickFlush();
    return { awarded, capped };
  };

  const handleAntiBotCooldown = () => {
    const cur = normalizeReeCoinsState(state.reeCoins);
    const nextStrikes = (cur.antiBotStrikesToday || 0) + 1;
    const cooldownSec = nextStrikes * 60;
    const cooldownUntil = Date.now() + cooldownSec * 1000;
    setState((prev) => {
      const c = normalizeReeCoinsState(prev.reeCoins);
      const strikes = (c.antiBotStrikesToday || 0) + 1;
      const until = Date.now() + strikes * 60 * 1000;
      return {
        ...prev,
        reeCoins: {
          ...c,
          antiBotDateKey: c.dailyClickerDate,
          antiBotStrikesToday: strikes,
          antiBotCooldownUntil: until
        }
      };
    });
    return { strikes: nextStrikes, cooldownSec, cooldownUntil };
  };

  const handleClaimQuest = (questId: string, _reward: number, _cadence?: 'daily' | 'weekly' | 'milestone') => {
    if (!state.reeId?.connected) return;
    const quest = COIN_QUESTS.find((q) => q.id === questId);
    if (!quest) return;
    setState((prev) => {
      if (quest.getCurrent(prev) < quest.target) return prev;
      const c = normalizeReeCoinsState(prev.reeCoins);
      const list =
        quest.cadence === 'daily'
          ? c.claimedDailyQuests
          : quest.cadence === 'weekly'
            ? c.claimedWeeklyQuests || []
            : c.claimedQuests;
      if (list.includes(questId)) return prev;
      return {
        ...prev,
        reeCoins: {
          ...c,
          balance: c.balance + quest.reward,
          totalEarned: c.totalEarned + quest.reward,
          ...(quest.cadence === 'daily'
            ? { claimedDailyQuests: [...c.claimedDailyQuests, questId] }
            : quest.cadence === 'weekly'
              ? { claimedWeeklyQuests: [...(c.claimedWeeklyQuests || []), questId] }
              : { claimedQuests: [...c.claimedQuests, questId] })
        }
      };
    });
    callServerEcoAction('claim-quest', { questId: quest.id });
  };

  const handleUpdateGifts = (nextGifts: ReceivedGift[]) => {
    setState((prev) => {
      const synced = prev.reeId
        ? syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, gifts: nextGifts })
        : null;
      return {
        ...prev,
        receivedGifts: nextGifts,
        ...(synced || {})
      };
    });
  };

  const handleUpgradeGift = (giftInstanceId: string): boolean => {
    const allGifts = resolveGiftsList(state.reeId?.gifts, state.receivedGifts);
    const target = allGifts.find((g) => g.id === giftInstanceId);
    if (!target || target.upgraded) return false;
    const meta = getEffectiveGiftCatalog(liveStoreConfig).find((g) => g.id === target.giftId) || getGiftById(target.giftId);
    if (!isGiftItemUpgradableEffective(meta)) {
      toast.warning(
        tr(lang, {
          ru: 'Улучшать можно любых тюленчиков, а также Тилкайо и лимитные подарки от 500 Ree Коинов',
          uk: 'Покращувати можна будь-яких тюленчиків, а також Тілкайо й лімітні подарунки від 500 Ree Коїнів',
          en: 'All Seals, plus Tilkaio & limited gifts ≥ 500 Ree Coins can be upgraded'
        })
      );
      return false;
    }
    const cost = getGiftUpgradeCost(meta);
    const coinsCur = normalizeReeCoinsState(state.reeCoins);
    if (coinsCur.balance < cost) {
      toast.error(
        tr(lang, {
          ru: `Нужно ${cost} Ree Коинов для улучшения`,
          uk: `Потрібно ${cost} Ree Коїнів для покращення`,
          en: `Need ${cost} Ree Coins to upgrade`
        })
      );
      return false;
    }
    const traits = rollCollectibleTraits(meta?.limitedSupply ? target.serial : undefined);
    setState((prev) => {
      const c = normalizeReeCoinsState(prev.reeCoins);
      if (c.balance < cost) return prev;
      const prevGifts = resolveGiftsList(prev.reeId?.gifts, prev.receivedGifts);
      const prevTarget = prevGifts.find((g) => g.id === giftInstanceId);
      if (!prevTarget || prevTarget.upgraded) return prev;
      const updatedGifts = prevGifts.map((g) =>
        g.id === giftInstanceId ? { ...g, upgraded: true, upgradeCost: cost, collectible: traits } : g
      );
      const synced = prev.reeId ? syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, gifts: updatedGifts }) : null;
      return {
        ...prev,
        reeCoins: { ...c, balance: c.balance - cost },
        receivedGifts: updatedGifts,
        ...(synced || {})
      };
    });
    callServerEcoAction('upgrade-gift', { giftInstanceId });
    toast.success(
      meta?.limitedSupply
        ? tr(lang, {
            ru: `Подарок улучшен в коллекционный #${traits.collectibleNumber}!`,
            uk: `Подарунок покращено до колекційного #${traits.collectibleNumber}!`,
            en: `Upgraded to Collectible #${traits.collectibleNumber}!`
          })
        : tr(lang, {
            ru: 'Подарок улучшен в коллекционный!',
            uk: 'Подарунок покращено до колекційного!',
            en: 'Upgraded to Collectible!'
          })
    );
    return true;
  };

  const handleSellGift = (giftInstanceId: string): boolean => {
    const allGifts = resolveGiftsList(state.reeId?.gifts, state.receivedGifts);
    const target = allGifts.find((g) => g.id === giftInstanceId);
    if (!target) return false;
    const catalog = getEffectiveGiftCatalog(liveStoreConfig);
    const meta = catalog.find((g) => g.id === target.giftId) || getGiftById(target.giftId);
    const sellInfo = computeGiftSellInfo(target, meta);
    if (!sellInfo.canSell) {
      toast.warning(
        tr(lang, {
          ru: 'Этот подарок нельзя продать за Ree Коины',
          uk: 'Цей подарунок не можна продати за Ree Коїни',
          en: 'This gift cannot be sold for Ree Coins'
        })
      );
      return false;
    }

    setState((prev) => {
      const prevGifts = resolveGiftsList(prev.reeId?.gifts, prev.receivedGifts);
      const liveTarget = prevGifts.find((g) => g.id === giftInstanceId);
      if (!liveTarget) return prev;
      const liveMeta = catalog.find((g) => g.id === liveTarget.giftId) || getGiftById(liveTarget.giftId);
      const liveInfo = computeGiftSellInfo(liveTarget, liveMeta);
      if (!liveInfo.canSell) return prev;

      const remaining = prevGifts.filter((g) => g.id !== giftInstanceId);
      const synced = prev.reeId ? syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, gifts: remaining }) : null;
      const c = normalizeReeCoinsState(prev.reeCoins);
      return {
        ...prev,
        reeCoins: {
          ...c,
          balance: c.balance + liveInfo.refund
        },
        receivedGifts: remaining,
        ...(synced || {})
      };
    });
    callServerEcoAction('sell-gift', { giftInstanceId });

    const giftTitle = meta ? getGiftTitle(meta, lang) : target.customTitle || target.giftId;
    toast.success(
      tr(lang, {
        ru: `«${giftTitle}» продан за +${formatReeCoins(sellInfo.refund)} Ree Коинов (комиссия 5%: -${formatReeCoins(sellInfo.fee)})`,
        uk: `«${giftTitle}» продано за +${formatReeCoins(sellInfo.refund)} Ree Коїнів (комісія 5%: -${formatReeCoins(sellInfo.fee)})`,
        en: `Sold "${giftTitle}" for +${formatReeCoins(sellInfo.refund)} Ree Coins (5% fee: -${formatReeCoins(sellInfo.fee)})`
      })
    );
    return true;
  };

  const handleAdminGrantCoins = (amount: number) => {
    if (!ownerAdmin) return;
    const clean = Math.max(1, Math.floor(Number(amount) || 0));
    setState((prev) => {
      const c = normalizeReeCoinsState(prev.reeCoins);
      return {
        ...prev,
        reeCoins: {
          ...c,
          balance: c.balance + clean,
          totalEarned: c.totalEarned + clean
        }
      };
    });
    toast.success(`+${formatReeCoins(clean)} Ree Коинов выдано`);
  };

  const handleAdminGrantGift = (params: {
    giftId: string;
    serial: number;
    upgraded: boolean;
    note?: string;
  }) => {
    if (!ownerAdmin) return;
    const meta = getEffectiveGiftCatalog(liveStoreConfig).find((g) => g.id === params.giftId) || getGiftById(params.giftId);
    if (!meta) return;
    const serial = Math.max(1, Math.floor(Number(params.serial) || 1));
    const upgraded = Boolean(params.upgraded && isGiftItemUpgradableEffective(meta));
    const traits = upgraded ? rollCollectibleTraits(serial) : undefined;
    const ownerName = state.reeId?.username || activeAccount?.username || 'Seniiree';
    const item: ReceivedGift = {
      id: `adm-gift-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      giftId: meta.id,
      fromUsername: ownerName,
      toUsername: ownerName,
      note: params.note,
      price: meta.price,
      serial,
      receivedAt: new Date().toISOString(),
      upgraded,
      upgradeCost: 0,
      collectible: traits,
      ...(meta.isCustomAdmin ? { customTitle: getGiftTitle(meta, lang), customImageUrl: meta.imageUrl } : {})
    };
    setState((prev) => {
      const existingGifts = resolveGiftsList(prev.reeId?.gifts, prev.receivedGifts);
      const nextGifts = [item, ...existingGifts];
      const synced = prev.reeId ? syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, gifts: nextGifts }) : null;
      return {
        ...prev,
        receivedGifts: nextGifts,
        ...(synced || {})
      };
    });
    toast.success(`Подарок «${getGiftTitle(meta, lang)}» #${serial} выдан!`);
  };

  const handleSpendCoinsForGift = (gift: GiftCatalogItem): { ok: boolean; serial?: number } => {
    const cur = normalizeReeCoinsState(state.reeCoins);
    if (cur.balance < gift.price) return { ok: false };
    const buyerName = state.reeId?.username || activeAccount?.username || 'Player';
    let assignedSerial: number | undefined;
    if (gift.limitedSupply) {
      const existingClaims = state.limitedSupplyClaims?.[gift.id] || [];
      if (existingClaims.length >= gift.limitedSupply) {
        toast.error(
          tr(lang, {
            ru: `Тираж «${getGiftTitle(gift, lang)}» (${gift.limitedSupply}/${gift.limitedSupply}) полностью раскуплен!`,
            uk: `Тираж «${getGiftTitle(gift, lang)}» розпродано!`,
            en: `"${getGiftTitle(gift, lang)}" (${gift.limitedSupply}/${gift.limitedSupply}) is sold out!`
          })
        );
        return { ok: false };
      }
      assignedSerial = existingClaims.length + 1;
      const claim = {
        claimId: `claim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        giftId: gift.id,
        serial: assignedSerial,
        buyer: buyerName,
        ts: new Date().toISOString()
      };
      void publishLimitedStockClaim(claim, state.reeId?.e2eeKeys);
      setState((prev) => {
        const c = normalizeReeCoinsState(prev.reeCoins);
        if (c.balance < gift.price) return prev;
        const prevClaims = prev.limitedSupplyClaims?.[gift.id] || [];
        if (prevClaims.length >= (gift.limitedSupply || 100)) return prev;
        const prevStats = prev.stats || DEFAULT_STATS;
        const updatedLimitedMap = {
          ...(prev.limitedSupplyClaims || {}),
          [gift.id]: mergeLimitedClaims(prevClaims, [claim], gift.limitedSupply || 100)
        };
        queueMicrotask(() => {
          void publishLimitedStockSnapshot(updatedLimitedMap, latestStateRef.current.reeId?.e2eeKeys);
        });
        return {
          ...prev,
          limitedSupplyClaims: updatedLimitedMap,
          reeCoins: {
            ...c,
            balance: c.balance - gift.price,
            dailyGiftsToday: (c.dailyGiftsToday || 0) + 1,
            weeklyGiftsCount: (c.weeklyGiftsCount || 0) + 1
          },
          stats: { ...prevStats, giftsSent: (prevStats.giftsSent || 0) + 1 }
        };
      });
      return { ok: true, serial: assignedSerial };
    }

    setState((prev) => {
      const c = normalizeReeCoinsState(prev.reeCoins);
      if (c.balance < gift.price) return prev;
      const prevStats = prev.stats || DEFAULT_STATS;
      return {
        ...prev,
        reeCoins: {
          ...c,
          balance: c.balance - gift.price,
          dailyGiftsToday: (c.dailyGiftsToday || 0) + 1,
          weeklyGiftsCount: (c.weeklyGiftsCount || 0) + 1
        },
        stats: { ...prevStats, giftsSent: (prevStats.giftsSent || 0) + 1 }
      };
    });
    return { ok: true };
  };

  const handleBuySelfGift = (gift: GiftCatalogItem, note: string): boolean => {
    const snap = latestStateRef.current;
    const cur = normalizeReeCoinsState(snap.reeCoins);
    if (cur.balance < gift.price) return false;
    const ownerUser = snap.reeId?.username || activeAccount?.username || 'Player';
    let serial: number | undefined;
    let claimObj: { claimId: string; giftId: string; serial: number; buyer: string; ts: string } | null = null;
    if (gift.limitedSupply) {
      const existingClaims = snap.limitedSupplyClaims?.[gift.id] || [];
      if (existingClaims.length >= gift.limitedSupply) {
        toast.error(
          tr(lang, {
            ru: `Лимит ${gift.limitedSupply} шт. полностью раскуплен!`,
            uk: `Ліміт ${gift.limitedSupply} шт. розпродано!`,
            en: `Sold out (${gift.limitedSupply}/${gift.limitedSupply})!`
          })
        );
        return false;
      }
      serial = existingClaims.length + 1;
      claimObj = {
        claimId: `claim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        giftId: gift.id,
        serial,
        buyer: ownerUser,
        ts: new Date().toISOString()
      };
    }

    const item: ReceivedGift = {
      id: `gift-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      giftId: gift.id,
      fromUsername: ownerUser,
      toUsername: ownerUser,
      note: note.trim().slice(0, 140) || undefined,
      price: gift.price,
      serial,
      receivedAt: new Date().toISOString(),
      ...(gift.isCustomAdmin ? { customTitle: getGiftTitle(gift, lang), customImageUrl: gift.imageUrl } : {})
    };
    if (claimObj) {
      const nextClaimsSnapshot = {
        ...(snap.limitedSupplyClaims || {}),
        [gift.id]: mergeLimitedClaims(snap.limitedSupplyClaims?.[gift.id] || [], [claimObj], gift.limitedSupply || 100)
      };
      void publishLimitedStockClaim(claimObj, snap.reeId?.e2eeKeys);
      void publishLimitedStockSnapshot(nextClaimsSnapshot, snap.reeId?.e2eeKeys);
    }
    setState((prev) => {
      const c = normalizeReeCoinsState(prev.reeCoins);
      if (c.balance < gift.price) return prev;
      if (gift.limitedSupply) {
        const prevClaims = prev.limitedSupplyClaims?.[gift.id] || [];
        if (prevClaims.length >= gift.limitedSupply) return prev;
      }
      const merged = [item, ...resolveGiftsList(prev.reeId?.gifts, prev.receivedGifts)];
      const synced = prev.reeId ? syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, gifts: merged }) : null;
      const nextClaims = claimObj
        ? {
            ...(prev.limitedSupplyClaims || {}),
            [gift.id]: mergeLimitedClaims(prev.limitedSupplyClaims?.[gift.id] || [], [claimObj], gift.limitedSupply || 100)
          }
        : prev.limitedSupplyClaims;
      return {
        ...prev,
        limitedSupplyClaims: nextClaims,
        reeCoins: { ...c, balance: c.balance - gift.price },
        receivedGifts: merged,
        ...(synced || {})
      };
    });
    callServerEcoAction('buy-gift', { giftId: gift.id, toUsername: ownerUser, note, selfGift: true });
    return true;
  };

  const handleSendGiftToFriend = async (peerUsername: string, gift: GiftCatalogItem, note: string): Promise<boolean> => {
    if (giftTxInFlightRef.current) return false;
    const snap = latestStateRef.current;
    const cur = normalizeReeCoinsState(snap.reeCoins);
    if (cur.balance < gift.price) return false;
    const myUsername = snap.reeId?.connected ? snap.reeId.username : '';
    const peer = (snap.friends || []).find((f) => f.username.toLowerCase() === peerUsername.toLowerCase());
    if (!myUsername || !peer?.ecdhPubJwk) {
      toast.warning(
        tr(lang, {
          ru: 'Дождитесь обмена E2EE-ключами в чате с другом, чтобы подарок гарантированно дошёл!',
          uk: 'Зачекайте обміну E2EE-ключами в чаті з другом!',
          en: 'Wait for E2EE key exchange in Friends chat before gifting!'
        })
      );
      return false;
    }
    giftTxInFlightRef.current = true;
    try {
      let serial: number | undefined;
      let claimObj: { claimId: string; giftId: string; serial: number; buyer: string; ts: string } | null = null;
      if (gift.limitedSupply) {
        const existingClaims = snap.limitedSupplyClaims?.[gift.id] || [];
        if (existingClaims.length >= gift.limitedSupply) {
          toast.error(
            tr(lang, {
              ru: `Лимит ${gift.limitedSupply} шт. полностью раскуплен!`,
              uk: `Ліміт ${gift.limitedSupply} шт. розпродано!`,
              en: `Sold out (${gift.limitedSupply}/${gift.limitedSupply})!`
            })
          );
          return false;
        }
        serial = existingClaims.length + 1;
        claimObj = {
          claimId: `claim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          giftId: gift.id,
          serial,
          buyer: myUsername,
          ts: new Date().toISOString()
        };
      }

      const identity = await ensureMyE2eeIdentity(snap.reeId?.e2eeKeys);
      const pairCtx = await derivePrivatePairContext({
        myKeys: identity,
        peerEcdhPubJwk: peer.ecdhPubJwk,
        myUsername,
        peerUsername: peer.username
      });
      const msg: FriendMessage = {
        id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        from: myUsername,
        to: peer.username,
        kind: 'gift',
        gift: {
          giftId: gift.id,
          note: note.trim().slice(0, 140),
          price: gift.price,
          serial,
          ...(gift.isCustomAdmin ? { customTitle: getGiftTitle(gift, lang), customImageUrl: gift.imageUrl } : {})
        },
        createdAt: new Date().toISOString()
      };

      // Re-verify balance right before network send to prevent concurrent double-spend
      if (normalizeReeCoinsState(latestStateRef.current.reeCoins).balance < gift.price) {
        return false;
      }

      const ok = await sendEncryptedChatMessage({ msg, pairCtx, myKeys: identity });
      if (!ok) {
        toast.error(tr(lang, { ru: 'Не удалось отправить подарок по сети', uk: 'Не вдалося надіслати подарунок', en: 'Gift send failed' }));
        return false;
      }

      if (claimObj) {
        const latestClaims = latestStateRef.current.limitedSupplyClaims || {};
        const nextClaimsSnapshot = {
          ...latestClaims,
          [gift.id]: mergeLimitedClaims(latestClaims[gift.id] || [], [claimObj], gift.limitedSupply || 100)
        };
        void publishLimitedStockClaim(claimObj, identity);
        void publishLimitedStockSnapshot(nextClaimsSnapshot, identity);
      }

      setState((prev) => {
        const c = normalizeReeCoinsState(prev.reeCoins);
        if (c.balance < gift.price) return prev;
        const map = prev.friendMessages || {};
        const key = peer.username.toLowerCase();
        const existing = map[key] || [];
        const prevStats = prev.stats || DEFAULT_STATS;
        const nextClaims = claimObj
          ? {
              ...(prev.limitedSupplyClaims || {}),
              [gift.id]: mergeLimitedClaims(prev.limitedSupplyClaims?.[gift.id] || [], [claimObj], gift.limitedSupply || 100)
            }
          : prev.limitedSupplyClaims;
        return {
          ...prev,
          limitedSupplyClaims: nextClaims,
          reeCoins: {
            ...c,
            balance: Math.max(0, c.balance - gift.price),
            dailyGiftsToday: (c.dailyGiftsToday || 0) + 1,
            weeklyGiftsCount: (c.weeklyGiftsCount || 0) + 1
          },
          stats: { ...prevStats, giftsSent: (prevStats.giftsSent || 0) + 1 },
          friendMessages: {
            ...map,
            [key]: [...existing.slice(-199), msg]
          }
        };
      });
      callServerEcoAction('buy-gift', { giftId: gift.id, toUsername: peer.username, note: note.trim().slice(0, 140), selfGift: false });
      return true;
    } finally {
      giftTxInFlightRef.current = false;
    }
  };

  const handleRedeemPromoCode = async (rawCode: string): Promise<{ ok: boolean; message: string }> => {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!code) {
      return { ok: false, message: tr(lang, { ru: 'Введите промокод', uk: 'Введіть промокод', en: 'Enter a promo code' }) };
    }
    if (promoRedeemInFlightRef.current) {
      return { ok: false, message: tr(lang, { ru: 'Проверка промокода уже выполняется…', uk: 'Перевірка промокоду вже триває…', en: 'Redemption already in progress…' }) };
    }
    promoRedeemInFlightRef.current = true;
    try {
      const freshCfg = await fetchLiveStoreConfig();
      const curCfgV = liveStoreConfigRef.current.v;
      if (freshCfg.v > 0 && freshCfg.v >= curCfgV) {
        setLiveStoreConfig(freshCfg);
      }
      const activeCfg = freshCfg.v >= curCfgV ? freshCfg : liveStoreConfigRef.current;
      const promo = activeCfg.promoCodes.find((p) => p.code === code);
      if (!promo || !promo.active) {
        return { ok: false, message: tr(lang, { ru: 'Промокод не найден или отключён', uk: 'Промокод не знайдено або вимкнено', en: 'Promo code not found or inactive' }) };
      }
      const curLatest = latestStateRef.current;
      const curCoins = normalizeReeCoinsState(curLatest.reeCoins);
      if ((curCoins.redeemedPromos || []).includes(code)) {
        return { ok: false, message: tr(lang, { ru: 'Вы уже активировали этот промокод', uk: 'Ви вже активували цей промокод', en: 'Already redeemed' }) };
      }
      const claimerKey = (curLatest.reeId?.username || activeAccount?.username || `local-${curLatest.activeAccountId || 'user'}`).toLowerCase();
      const stats = await fetchPromoClaimStats();
      const codeStat = stats[code];
      if (codeStat?.claimers.includes(claimerKey)) {
        return { ok: false, message: tr(lang, { ru: 'Этот промокод уже активирован на вашем аккаунте', uk: 'Промокод вже активовано', en: 'Already claimed on your account' }) };
      }
      if (promo.maxUses !== null && (codeStat?.count || 0) >= promo.maxUses) {
        return { ok: false, message: tr(lang, { ru: 'Лимит активаций этого промокода исчерпан!', uk: 'Ліміт активацій вичерпано!', en: 'Promo code usage limit reached!' }) };
      }

      // Check limited gift supply BEFORE consuming the promo claim!
      const catalog = getEffectiveGiftCatalog(activeCfg);
      const giftMeta = promo.giftId ? catalog.find((g) => g.id === promo.giftId) || getGiftById(promo.giftId) : undefined;
      let nextSerial = promo.giftSerial;
      if (giftMeta && !nextSerial && giftMeta.limitedSupply) {
        const existingGlobalClaims = curLatest.limitedSupplyClaims?.[giftMeta.id] || [];
        if (existingGlobalClaims.length >= giftMeta.limitedSupply) {
          return {
            ok: false,
            message: tr(lang, {
              ru: `Тираж подарка «${getGiftTitle(giftMeta, lang)}» (${giftMeta.limitedSupply}/${giftMeta.limitedSupply}) полностью выдан!`,
              uk: `Тираж подарунка «${getGiftTitle(giftMeta, lang)}» повністю видано!`,
              en: `Supply for "${getGiftTitle(giftMeta, lang)}" is exhausted!`
            })
          };
        }
        nextSerial = existingGlobalClaims.length + 1;
      }

      const gTokenForPromo =
        curLatest.reeId?.cloudMirrors?.google?.accessToken ||
        (curLatest.reeId?.cloudSync?.provider === 'google' ? curLatest.reeId.cloudSync.accessToken : '');
      if (gTokenForPromo) {
        const originAccountKey = curLatest.reeId?.accountKey || curLatest.reeId?.username?.toLowerCase() || '';
        const wRes = await callReitWorker<{
          ok?: boolean;
          error?: string;
          coins?: PersistedState['reeCoins'];
          gifts?: ReceivedGift[];
          badges?: string[];
          grantedTag?: string;
          statusLimit?: number;
          bioLimit?: number;
        }>({
          endpoint: '/economy/action',
          method: 'POST',
          authToken: gTokenForPromo,
          body: { action: 'redeem-promo', username: curLatest.reeId?.username || '', code }
        });
        if (!wRes.ok || !wRes.data?.ok) {
          const msg =
            wRes.status === 409
              ? tr(lang, {
                  ru: 'Промокод уже активирован или лимит исчерпан',
                  uk: 'Промокод вже активовано або ліміт вичерпано',
                  en: 'Promo code already claimed or limit reached'
                })
              : wRes.status === 410
                ? tr(lang, { ru: 'Срок действия промокода истёк', uk: 'Термін дії промокоду минув', en: 'Promo code expired' })
                : wRes.status === 404
                  ? tr(lang, { ru: 'Промокод не найден или отключён', uk: 'Промокод не знайдено або вимкнено', en: 'Promo code not found or inactive' })
                  : wRes.data?.error ||
                    tr(lang, {
                      ru: 'Не удалось подтвердить активацию промокода по сети. Попробуйте снова.',
                      uk: 'Не вдалося підтвердити активацію промокоду в мережі. Спробуйте ще раз.',
                      en: 'Could not verify promo claim over network. Please try again.'
                    });
          return { ok: false, message: msg };
        }
        const d = wRes.data;
        setState((prev) => {
          if (!prev.reeId?.connected) return prev;
          const curKey = prev.reeId.accountKey || prev.reeId.username.toLowerCase();
          if (originAccountKey && curKey !== originAccountKey) return prev;
          const nextCoins = d.coins ? normalizeReeCoinsState(d.coins) : prev.reeCoins;
          const nextGifts = Array.isArray(d.gifts) ? d.gifts : prev.receivedGifts;
          const nextGrantedBadges = Array.isArray(d.badges)
            ? d.badges.filter((b) => !isOwnerBadgeId(b))
            : prev.reeId.grantedBadges;
          const nextTag = typeof d.grantedTag === 'string' && d.grantedTag ? d.grantedTag : prev.reeId.grantedTag;
          return {
            ...prev,
            reeCoins: nextCoins,
            receivedGifts: nextGifts,
            ...syncReeProfileSnapshotIntoStore(prev, {
              ...prev.reeId,
              gifts: nextGifts,
              grantedBadges: nextGrantedBadges,
              grantedTag: nextTag,
              ...(d.statusLimit !== undefined ? { statusLimit: d.statusLimit } : {}),
              ...(d.bioLimit !== undefined ? { bioLimit: d.bioLimit } : {})
            })
          };
        });
        const partsOk: string[] = [];
        if (promo.coinsReward > 0) partsOk.push(`+${formatReeCoins(promo.coinsReward)} Ree Коинов`);
        if (giftMeta) partsOk.push(`🎁 ${getGiftTitle(giftMeta, lang)}`);
        return {
          ok: true,
          message: `${tr(lang, { ru: 'Промокод активирован:', uk: 'Промокод активовано:', en: 'Redeemed:' })} ${partsOk.join(' + ')}`
        };
      }

      const claimedOk = await publishPromoClaim(code, claimerKey);
      if (!claimedOk) {
        return {
          ok: false,
          message: tr(lang, {
            ru: 'Не удалось подтвердить активацию промокода по сети. Попробуйте снова.',
            uk: 'Не вдалося підтвердити активацію промокоду в мережі. Спробуйте ще раз.',
            en: 'Could not verify promo claim over network. Please try again.'
          })
        };
      }
      const latestForPromo = latestStateRef.current;
      const ownerName = latestForPromo.reeId?.username || activeAccount?.username || 'Player';
      let promoClaimObj: { claimId: string; giftId: string; serial: number; buyer: string; ts: string } | null = null;
      if (giftMeta && !promo.giftSerial && giftMeta.limitedSupply && nextSerial) {
        promoClaimObj = {
          claimId: `promo-${code}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          giftId: giftMeta.id,
          serial: nextSerial,
          buyer: ownerName,
          ts: new Date().toISOString()
        };
        void publishLimitedStockClaim(promoClaimObj, latestForPromo.reeId?.e2eeKeys);
      } else if (giftMeta && !nextSerial) {
        nextSerial = (codeStat?.count || 0) + 1;
      }
      const canUpg = Boolean(promo.giftUpgraded && giftMeta && isGiftItemUpgradableEffective(giftMeta));
      const traits = canUpg ? rollCollectibleTraits(nextSerial || 1) : undefined;
      const newGift: ReceivedGift | null = giftMeta
        ? {
            id: `promo-${code}-${Date.now().toString(36)}`,
            giftId: giftMeta.id,
            fromUsername: 'Seniiree',
            toUsername: ownerName,
            note: promo.giftNote || `Промокод ${code}`,
            price: giftMeta.price,
            ...(nextSerial ? { serial: nextSerial } : {}),
            receivedAt: new Date().toISOString(),
            upgraded: canUpg,
            upgradeCost: 0,
            collectible: traits,
            ...(giftMeta.isCustomAdmin ? { customTitle: getGiftTitle(giftMeta, lang), customImageUrl: giftMeta.imageUrl } : {})
          }
        : null;

      setState((prev) => {
        const c = normalizeReeCoinsState(prev.reeCoins);
        if ((c.redeemedPromos || []).includes(code)) return prev;
        const curGifts = resolveGiftsList(prev.reeId?.gifts, prev.receivedGifts);
        const nextGifts = newGift ? [newGift, ...curGifts] : curGifts;
        const synced = prev.reeId && newGift ? syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, gifts: nextGifts }) : null;
        let nextLimitedMap = prev.limitedSupplyClaims || {};
        if (promoClaimObj && giftMeta) {
          nextLimitedMap = {
            ...nextLimitedMap,
            [giftMeta.id]: mergeLimitedClaims(nextLimitedMap[giftMeta.id] || [], [promoClaimObj], giftMeta.limitedSupply || 100)
          };
          const snap = nextLimitedMap;
          queueMicrotask(() => {
            void publishLimitedStockSnapshot(snap, latestStateRef.current.reeId?.e2eeKeys);
          });
        }
        return {
          ...prev,
          ...(promoClaimObj ? { limitedSupplyClaims: nextLimitedMap } : {}),
          reeCoins: {
            ...c,
            balance: c.balance + (promo.coinsReward || 0),
            totalEarned: c.totalEarned + (promo.coinsReward || 0),
            redeemedPromos: [...(c.redeemedPromos || []), code]
          },
          receivedGifts: nextGifts,
          ...(synced || {})
        };
      });

      const parts: string[] = [];
      if (promo.coinsReward > 0) parts.push(`+${formatReeCoins(promo.coinsReward)} Ree Коинов`);
      if (giftMeta) parts.push(`🎁 ${getGiftTitle(giftMeta, lang)}`);
      return {
        ok: true,
        message: `${tr(lang, { ru: 'Промокод активирован:', uk: 'Промокод активовано:', en: 'Redeemed:' })} ${parts.join(' + ')}`
      };
    } finally {
      promoRedeemInFlightRef.current = false;
    }
  };

  const handlePublishLiveConfig = async (nextCfg: LiveStoreConfig): Promise<boolean> => {
    if (!ownerAdmin) return false;
    const res = await publishLiveStoreConfig(nextCfg);
    if (res.ok && res.config) {
      const fresh = await fetchLiveStoreConfig();
      setLiveStoreConfig(fresh.v >= res.config.v ? fresh : res.config);
    }
    return res.ok;
  };

  const handleCleanVaultDrafts = () => {
    setState((prev) => {
      const cleaned: Record<string, ReeIdProfile> = {};
      const entries = Object.entries(prev.reeIdVault || {});
      for (const [k, v] of entries) {
        if (!v?.username || !v.username.trim()) continue;
        cleaned[k] = v;
      }
      return { ...prev, reeIdVault: cleaned };
    });
    toast.success('Черновики профилей очищены!');
  };

  const effectiveCatalog = useMemo(() => getEffectiveGiftCatalog(liveStoreConfig), [liveStoreConfig]);
  const normalizedCoins = useMemo(() => normalizeReeCoinsState(state.reeCoins), [state.reeCoins]);
  const availableUpdate: ResolvedAppUpdate | null = useMemo(
    () =>
      pickBestAvailableUpdate({
        currentVersion: appVersionLoaded ? appVersion : '',
        liveConfig: liveStoreConfig,
        githubRelease
      }),
    [appVersionLoaded, appVersion, liveStoreConfig, githubRelease]
  );

  const checkAllUpdates = useCallback(
    async (manual = false) => {
      if (checkingUpdateRef.current) return;
      checkingUpdateRef.current = true;
      setCheckingUpdate(true);
      try {
        const freshCfg = await fetchLiveStoreConfig();
        const cfgToUse = freshCfg.v >= (liveStoreConfigRef.current?.v || 0) ? freshCfg : liveStoreConfigRef.current;
        if (freshCfg.v > 0 && freshCfg.v >= (liveStoreConfigRef.current?.v || 0)) {
          setLiveStoreConfig(freshCfg);
        }
        const repoSlug = cfgToUse.appUpdate?.githubRepo;
        let ghRel = githubReleaseRef.current;
        if (repoSlug && window.obsidianAPI?.updates?.checkGithub) {
          const ghRes = await window.obsidianAPI.updates.checkGithub({ repo: repoSlug });
          if (ghRes?.release) {
            ghRel = ghRes.release;
            setGithubRelease(ghRes.release);
          }
        }
        const best = pickBestAvailableUpdate({
          currentVersion: appVersionLoaded ? appVersion : '',
          liveConfig: cfgToUse,
          githubRelease: ghRel
        });
        if (manual) {
          if (best) {
            setUpdateModalOpen(true);
          } else {
            toast.success(
              tr(lang, {
                ru: 'У вас установлена актуальная версия Reit Launcher Beta',
                uk: 'У вас встановлена актуальна версія Reit Launcher Beta',
                en: 'You are running the latest Reit Launcher Beta'
              })
            );
          }
        }
      } finally {
        checkingUpdateRef.current = false;
        setCheckingUpdate(false);
      }
    },
    [appVersion, appVersionLoaded, lang]
  );

  const initialUpdateCheckedRef = useRef(false);
  useEffect(() => {
    if (!hydrated || !splashDone || !appVersionLoaded || initialUpdateCheckedRef.current) return;
    const tid = window.setTimeout(() => {
      if (initialUpdateCheckedRef.current) return;
      initialUpdateCheckedRef.current = true;
      void checkAllUpdates(false);
    }, 2200);
    return () => window.clearTimeout(tid);
  }, [hydrated, splashDone, appVersionLoaded, checkAllUpdates]);
  useEffect(() => {
    if (!hydrated || !splashDone || !availableUpdate) return;
    if (state.dismissedUpdateVersion !== availableUpdate.version) {
      if (autoShownUpdateVerRef.current !== availableUpdate.version) {
        autoShownUpdateVerRef.current = availableUpdate.version;
        setUpdateModalOpen(true);
      }
    }
  }, [hydrated, splashDone, availableUpdate, state.dismissedUpdateVersion]);

  const handleDeleteAccount = (id: string) => {
    setState((prev) => {
      const remaining = prev.accounts.filter((a) => a.id !== id);
      return {
        ...prev,
        accounts: remaining,
        activeAccountId:
          prev.activeAccountId === id ? remaining[0]?.id ?? '' : prev.activeAccountId
      };
    });
  };

  const handleAddServer = (draft: Omit<SavedServer, 'id'>) => {
    const cleanAddr = draft.address.trim().toLowerCase();
    setState((prev) => {
      if (prev.servers.some((s) => s.address.trim().toLowerCase() === cleanAddr)) {
        return prev;
      }
      const id = `srv-${Date.now().toString(36)}`;
      return {
        ...prev,
        servers: [...prev.servers, { ...draft, address: draft.address.trim(), id }]
      };
    });
  };

  const handleDeleteServer = (id: string) => {
    setState((prev) => ({
      ...prev,
      servers: prev.servers.filter((s) => s.id !== id)
    }));
  };

  const handleCreateHostedServer = (draft: Omit<HostedServerProfile, 'id' | 'createdAt'>): string => {
    const id = `srv-host-${Date.now().toString(36)}`;
    const entry: HostedServerProfile = {
      ...draft,
      id,
      createdAt: new Date().toISOString()
    };
    setState((prev) => ({
      ...prev,
      hostedServers: [...(prev.hostedServers || []), entry],
      activeHostedServerId: id
    }));
    return id;
  };

  const handleUpdateHostedServer = (id: string, patch: Partial<HostedServerProfile>) => {
    setState((prev) => ({
      ...prev,
      hostedServers: (prev.hostedServers || []).map((s) => (s.id === id ? { ...s, ...patch } : s))
    }));
  };

  const handleDeleteHostedServer = (id: string) => {
    setState((prev) => {
      const next = (prev.hostedServers || []).filter((s) => s.id !== id);
      return {
        ...prev,
        hostedServers: next,
        activeHostedServerId: prev.activeHostedServerId === id ? next[0]?.id || null : prev.activeHostedServerId
      };
    });
  };

  const handleUpdateSettings = (next: LauncherSettings) => {
    setState((prev) => ({ ...prev, settings: next }));
  };

  const handleResetSettings = () => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...DEFAULT_STATE.settings,
        javaPath: prev.settings.javaPath,
        gameDir: prev.settings.gameDir
      }
    }));
    toast.success(t(lang, 'resetSettingsDone'));
  };

  const handleFactoryReset = () => {
    const resetJava = detectedJava[0]?.path || '';
    resetAccountSessionRefs();
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    dirtyStateRef.current = null;
    autoCheckedDepsRef.current.clear();
    clearAllLocalEditTimestamps();
    setActiveMods([]);
    setLogs([]);
    const nextState: PersistedState = {
      ...DEFAULT_STATE,
      settings: {
        ...DEFAULT_STATE.settings,
        javaPath: resetJava,
        gameDir: state.settings.gameDir
      }
    };
    setState(nextState);
    setActiveTab('home');
    setSplashMode('onboarding');
    setSplashDone(false);
    toast.success(t(lang, 'factoryResetDone'));
  };

  const handleToggleSidebar = useCallback(() => setSidebarOpen((v) => !v), []);
  const handleCloseMobileSidebar = useCallback(() => setSidebarOpen(false), []);
  const handleOpenCoinsTab = useCallback(() => {
    setActiveTab('coins');
  }, []);

  return (
    <div className="app-shell">
      <TitleBar
        reeCoinsBalance={normalizedCoins.balance}
        reeIdConnected={Boolean(state.reeId?.connected)}
        lang={lang}
        onToggleSidebar={handleToggleSidebar}
        onOpenCoins={handleOpenCoinsTab}
      />

      {hydrated && splashDone && state.reeId?.connected && (driveSyncBrokenReason || state.reeId?.cloudMirrors?.google?.driveDenied) && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '8px 16px',
            background: 'rgba(239, 68, 68, 0.14)',
            borderBottom: '1px solid rgba(239, 68, 68, 0.45)',
            color: 'var(--ink-primary)',
            fontSize: 12.5,
            flexWrap: 'wrap'
          }}
        >
          <span style={{ fontWeight: 600 }}>
            {driveSyncBrokenReason === 'denied' || state.reeId?.cloudMirrors?.google?.driveDenied
              ? tr(lang, {
                  ru: '⚠ Доступ к Google Диску не выдан — настройки и профиль НЕ сохраняются в облако.',
                  uk: '⚠ Доступ до Google Диска не надано — налаштування і профіль НЕ зберігаються в хмару.',
                  en: '⚠ Google Drive permission missing — your profile is NOT saving to the cloud.'
                })
              : tr(lang, {
                  ru: '⚠ Доступ к Google Диску отозван или сессия истекла — изменения НЕ сохраняются в облако!',
                  uk: '⚠ Доступ до Google Диска відкликано або сесія минула — зміни НЕ зберігаються в хмару!',
                  en: '⚠ Google Drive access was revoked or expired — changes are NOT saving to the cloud!'
                })}
          </span>
          <button
            type="button"
            className="btn btn-primary"
            disabled={driveReconnectBusy}
            style={{ height: 28, padding: '0 12px', fontSize: 12, background: '#ef4444', borderColor: '#ef4444', color: '#fff' }}
            onClick={async () => {
              setDriveReconnectBusy(true);
              try {
                const reauth = await authenticateGoogleReeId(state.settings.googleClientId, lang, true);
                if (reauth.ok && reauth.accessToken && reauth.driveGranted !== false) {
                  setDriveSyncBrokenReason(null);
                  googleWarnedOnceRef.current = false;
                  setState((prev) => {
                    if (!prev.reeId) return prev;
                    const nextGoogle = {
                      ...(prev.reeId.cloudMirrors?.google || { provider: 'google' as const }),
                      provider: 'google' as const,
                      accessToken: reauth.accessToken,
                      ...(reauth.refreshToken ? { refreshToken: reauth.refreshToken } : {}),
                      driveDenied: false
                    };
                    const updated: ReeIdProfile = {
                      ...prev.reeId,
                      cloudSync: nextGoogle,
                      cloudMirrors: { google: nextGoogle }
                    };
                    return { ...prev, ...syncReeProfileSnapshotIntoStore(prev, updated) };
                  });
                  lastCloudDigestRef.current = '';
                  window.setTimeout(() => void latestCloudPushFnRef.current?.(), 400);
                  toast.success(
                    tr(lang, {
                      ru: 'Google Диск снова подключён — резервное копирование восстановлено!',
                      uk: 'Google Диск знову підключено — резервне копіювання відновлено!',
                      en: 'Google Drive reconnected — cloud backup restored!'
                    })
                  );
                } else if (reauth.ok && reauth.driveGranted === false) {
                  setDriveSyncBrokenReason('denied');
                }
              } finally {
                setDriveReconnectBusy(false);
              }
            }}
          >
            {driveReconnectBusy
              ? '…'
              : tr(lang, { ru: 'Войти снова в Google', uk: 'Увійти знову в Google', en: 'Reconnect Google' })}
          </button>
        </div>
      )}

      {hydrated && splashDone && availableUpdate && !updateModalOpen && !bannerDismissedSession && (
        <UpdateReminderBanner
          update={availableUpdate}
          lang={lang}
          onOpenModal={() => setUpdateModalOpen(true)}
          onDismissSession={() => setBannerDismissedSession(true)}
        />
      )}

      {hydrated && splashMode && !splashDone && (
        <LaunchSplash
          mode={splashMode}
          preferredLang={lang}
          summaryText={
            splashMode === 'finish'
              ? [
                  activeAccount?.username || 'Player',
                  `${state.instances.length} ${lang === 'uk' ? 'зб.' : lang === 'en' ? 'builds' : 'сборок'}`,
                  state.reeId?.connected ? `Ree ID: ${state.reeId.username}` : ''
                ]
                  .filter(Boolean)
                  .join(' · ')
              : undefined
          }
          onBack={
            splashMode === 'finish'
              ? () => {
                  setSplashDone(true);
                  setState((prev) => ({ ...prev, onboardingCompleted: false }));
                }
              : undefined
          }
          onDone={(pickedLang) => {
            if (pickedLang && splashMode === 'onboarding') {
              setState((prev) => ({
                ...prev,
                settings: { ...prev.settings, language: pickedLang }
              }));
            }
            setSplashDone(true);
          }}
        />
      )}

      {!hydrated ? (
        <main className="onboarding-canvas" />
      ) : !state.onboardingCompleted ? (
        <div style={{ minHeight: 0, display: 'grid' }}>
          <Suspense fallback={<TabLoadingSkeleton />}>
            <OnboardingView
            lang={lang}
            accounts={state.accounts}
            activeAccount={activeAccount}
            instances={state.instances}
            activeInstance={activeInstance}
            savedSkins={state.savedSkins || []}
            savedCapes={state.savedCapes || []}
            servers={state.servers || []}
            hostedServers={state.hostedServers || []}
            archivedInstances={state.archivedInstances || []}
            cloudWorlds={state.cloudWorlds || []}
            friends={state.friends || []}
            friendMessages={state.friendMessages || {}}
            activeAccountId={state.activeAccountId}
            reeCoinsState={state.reeCoins}
            receivedGifts={state.receivedGifts || []}
            stats={state.stats}
            reeId={state.reeId || null}
            reeIdVault={state.reeIdVault || {}}
            versions={versions}
            loaderCompat={loaderCompat}
            settings={state.settings}
            systemRamGb={systemRamGb}
            supportsBedrock={supportsBedrock}
            detectedJava={detectedJava}
            onSetLanguage={(code) =>
              setState((prev) => ({ ...prev, settings: { ...prev.settings, language: code } }))
            }
            onAddAccount={handleAddAccount}
            onCreateInstance={handleCreateInstance}
            onUpdateSettings={handleUpdateSettings}
            onUpdateReeId={handleUpdateReeId}
            onApplyCloudBundle={handleApplyCloudBundle}
            onMicrosoftAuthSuccess={handleMicrosoftAuthSuccess}
            onElyByAuthSuccess={handleElyByAuthSuccess}
            onSaveSkin={handleSaveSkin}
            onDeleteSavedSkin={handleDeleteSavedSkin}
            onApplySkinToAccount={handleApplySkinToAccount}
            onDetectJava={handleDetectJava}
            onOpenHelpFaq={(topic) => setHelpTopic(topic)}
            onComplete={() => {
              setState((prev) => ({ ...prev, onboardingCompleted: true }));
              setSplashMode('finish');
              setSplashDone(false);
            }}
          />
          </Suspense>
        </div>
      ) : (
      <div className="workspace-body">
        <Sidebar
          activeTab={activeTab}
          isOpen={sidebarOpen}
          lang={lang}
          instancesCount={state.instances.length}
          serversCount={state.servers.length}
          friendsCount={(state.friends || []).length}
          friendsUnreadCount={totalUnreadFriendsMessages}
          logsCount={logs.length}
          achievementsUnlocked={state.stats?.unlockedAchievements?.length || 0}
          achievementsTotal={LAUNCHER_ACHIEVEMENTS.length}
          reeCoinsBalance={normalizedCoins.balance}
          reeIdConnected={Boolean(state.reeId?.connected)}
          reeId={state.reeId || null}
          reeAccounts={state.reeAccounts?.length ? state.reeAccounts : EMPTY_REE_ACCOUNTS}
          isOwnerAdmin={ownerAdmin}
          activeAccount={activeAccount}
          onSwitchReeAccount={handleSwitchReeAccount}
          onRemoveReeAccount={(id) => {
            setPendingDeleteReeId(id);
            setReeCombinedSubTab('ree');
            setActiveTab(latestStateRef.current.reeId?.connected ? 'reeid_account' : 'reeid');
          }}
          onAddReeAccount={handleAddReeAccount}
          onOpenMinecraftAccounts={handleOpenMinecraftAccounts}
          onSelectTab={setActiveTab}
          onCloseMobile={handleCloseMobileSidebar}
        />

        <main className={`main-canvas ${activeTab === 'friends' ? 'is-friends-canvas' : ''}`}>
          <div key={activeTab} className="tab-transition-wrap">
          <Suspense fallback={<TabLoadingSkeleton />}>
          {activeTab === 'home' && (
            <HomeView
              instances={state.instances}
              activeInstance={activeInstance}
              activeMods={activeMods}
              accounts={state.accounts}
              activeAccount={activeAccount}
              servers={state.servers}
              activeHostedServer={
                (state.hostedServers || []).find((s) => s.id === state.activeHostedServerId) ||
                (state.hostedServers || [])[0] ||
                null
              }
              hostedServerStatus={hostedServerStatus}
              tunnelStatus={tunnelStatus}
              stats={state.stats}
              achievementsUnlocked={state.stats?.unlockedAchievements?.length || 0}
              achievementsTotal={LAUNCHER_ACHIEVEMENTS.length}
              savedSkinsCount={state.savedSkins?.length || 0}
              savedCapesCount={state.savedCapes?.length || 0}
              reeId={state.reeId || null}
              settings={state.settings}
              systemRamGb={systemRamGb}
              javaVersion={effectiveJavaVersion}
              launchProgress={launchProgress}
              recentLogs={logs}
              lang={lang}
              onSelectInstance={(id) =>
                setState((prev) => ({ ...prev, activeInstanceId: id }))
              }
              onSelectAccount={(id) =>
                setState((prev) => ({ ...prev, activeAccountId: id }))
              }
              onLaunch={(targetId) => handleLaunchInstance(targetId)}
              onJoinServer={(address) => {
                if (!activeInstance) return;
                handleLaunchInstance(activeInstance.id, address);
              }}
              onStop={handleStopLaunch}
              onNavigate={setActiveTab}
              onOpenCreateMode={(mode) => {
                setRequestedCreateMode(mode);
                setActiveTab('instances');
              }}
              onOpenEditInstance={(inst, tab) => {
                setPrismInitialTab(tab || 'log');
                setPrismInstance(inst);
              }}
              onLaunchSandbox={handleLaunchSandbox}
              onRepairActive={handleRepairInstance}
              onQuickHorizon={handleQuickHorizon}
              onDetectJava={handleDetectJava}
            />
          )}

          {activeTab === 'instances' && (
            <InstancesView
              instances={state.instances}
              archivedInstances={state.archivedInstances || []}
              cloudWorlds={state.cloudWorlds || []}
              hasCloudSync={getActiveCloudMirrors(state.reeId).length > 0}
              activeInstanceId={state.activeInstanceId}
              versions={versions}
              loaderCompat={loaderCompat}
              systemRamGb={systemRamGb}
              supportsBedrock={supportsBedrock}
              gameDir={state.settings.gameDir}
              lang={lang}
              editingInstance={editingInstance}
              requestedCreateMode={requestedCreateMode}
              onClearRequestedCreateMode={() => setRequestedCreateMode(null)}
              onSetEditingInstance={setEditingInstance}
              onSelectInstance={(id) =>
                setState((prev) => ({ ...prev, activeInstanceId: id }))
              }
              onCreateInstance={handleCreateInstance}
              onUpdateInstance={handleUpdateInstance}
              onDeleteInstance={handleDeleteInstance}
              onRestoreCloudInstance={handleRestoreCloudInstance}
              onDeleteCloudArchive={handleDeleteCloudArchive}
              onRestoreCloudWorld={handleRestoreWorldFromCloud}
              onDeleteCloudWorld={handleDeleteCloudWorld}
              onPlayInstance={(id) => {
                setActiveTab('home');
                handleLaunchInstance(id);
              }}
              onOpenPrismSettings={(inst) => {
                setPrismInitialTab('log');
                setPrismInstance(inst);
              }}
              onLaunchSandbox={handleLaunchSandbox}
              onRepairInstance={handleRepairInstance}
            />
          )}

          {activeTab === 'skins' && (
            <SkinEditorView
              accounts={state.accounts}
              activeAccount={activeAccount}
              savedSkins={state.savedSkins || []}
              savedCapes={state.savedCapes || []}
              lang={lang}
              onSaveSkin={handleSaveSkin}
              onDeleteSavedSkin={handleDeleteSavedSkin}
              onSaveCape={handleSaveCape}
              onDeleteSavedCape={handleDeleteSavedCape}
              onApplySkinToAccount={handleApplySkinToAccount}
            />
          )}

          {activeTab === 'servers' && (
            <ServersView
              servers={state.servers}
              hostedServers={state.hostedServers || []}
              activeHostedServerId={state.activeHostedServerId || null}
              versions={versions}
              systemRamGb={systemRamGb}
              activeInstance={activeInstance}
              instances={state.instances}
              activeAccount={activeAccount}
              gameDir={state.settings.gameDir}
              lang={lang}
              onAddServer={handleAddServer}
              onDeleteServer={handleDeleteServer}
              onSelectHostedServer={(id) => setState((prev) => ({ ...prev, activeHostedServerId: id }))}
              onCreateHostedServer={handleCreateHostedServer}
              onUpdateHostedServer={handleUpdateHostedServer}
              onDeleteHostedServer={handleDeleteHostedServer}
              onCreateInstance={handleCreateInstance}
              onUpdateInstance={handleUpdateInstance}
              onSelectInstance={(id) => setState((prev) => ({ ...prev, activeInstanceId: id }))}
              onJoinServer={(address, instId) => {
                const targetId = instId || activeInstance?.id;
                if (!targetId) return;
                setActiveTab('home');
                handleLaunchInstance(targetId, address);
              }}
              onModsInstalled={() => {
                refreshActiveMods();
                bumpStat('modsInstalled');
              }}
              onServerHosted={() => bumpStat('serversHosted')}
            />
          )}

          {(activeTab === 'friends' || activeCallRunning || Boolean(pendingAcceptCall)) && (
            <div style={activeTab === 'friends' ? { display: 'contents' } : { display: 'none' }}>
            <FriendsView
              isViewVisible={activeTab === 'friends'}
              onCallActiveChange={(active) => {
                activeCallRunningRef.current = active;
                setActiveCallRunning(active);
              }}
              onReturnToFriendsTab={() => setActiveTab('friends')}
              reeId={state.reeId || null}
              friends={state.friends || []}
              friendMessages={state.friendMessages || {}}
              selectedPeer={selectedFriendPeer}
              onSelectPeer={setSelectedFriendPeer}
              unreadByPeer={unreadByPeer}
              onRegisterRtcSignalHandler={(fn) => {
                activeCallSignalListenerRef.current = fn;
              }}
              pendingAcceptCall={pendingAcceptCall}
              onConsumePendingAcceptCall={() => setPendingAcceptCall(null)}
              instances={state.instances}
              activeInstance={activeInstance}
              servers={state.servers}
              hostedServers={state.hostedServers || []}
              tunnelDirectAddress={tunnelStatus.running ? tunnelStatus.directAddress : undefined}
              gameDir={state.settings.gameDir}
              reeCoinsBalance={normalizedCoins.balance}
              receivedGifts={state.receivedGifts || []}
              limitedClaims={state.limitedSupplyClaims || {}}
              effectiveCatalog={effectiveCatalog}
              lang={lang}
              onUpdateReeIdKeys={(e2eeKeys) =>
                setState((prev) =>
                  prev.reeId
                    ? {
                        ...prev,
                        ...syncReeProfileSnapshotIntoStore(prev, { ...prev.reeId, e2eeKeys })
                      }
                    : prev
                )
              }
              onSpendCoinsForGift={handleSpendCoinsForGift}
              onSendGiftToFriend={handleSendGiftToFriend}
              onOpenCoins={() => setActiveTab('coins')}
              onAddFriend={(fr, opts) =>
                setState((prev) => {
                  const selfLower = prev.reeId?.connected ? prev.reeId.username.trim().toLowerCase() : '';
                  const frLower = fr.username.trim().toLowerCase();
                  if (!frLower || (selfLower && frLower === selfLower)) return prev;
                  if ((prev.blockedUsers || []).some((u) => u.trim().toLowerCase() === frLower)) return prev;
                  const nextRemoved = prev.removedFriends && frLower in prev.removedFriends
                    ? Object.fromEntries(Object.entries(prev.removedFriends).filter(([k]) => k !== frLower))
                    : prev.removedFriends;
                  const list = stripSelfFriend(prev.friends, selfLower);
                  const idx = list.findIndex((x) => x.username.toLowerCase() === frLower);
                  if (idx >= 0) {
                    const prevItem = list[idx];
                    const prevKeyX = (prevItem.ecdsaPubJwk as { x?: string } | undefined)?.x;
                    const newKeyX = (fr.ecdsaPubJwk as { x?: string } | undefined)?.x;
                    const keyChanged = Boolean(prevKeyX && newKeyX && prevKeyX !== newKeyX);
                    const force = Boolean(opts?.forceKeyUpdate);
                    const nextDisplay =
                      fr.displayName && fr.displayName.toLowerCase() !== frLower
                        ? fr.displayName
                        : prevItem.displayName || fr.displayName;
                    const next = [...list];
                    next[idx] = {
                      ...prevItem,
                      ...fr,
                      displayName: nextDisplay,
                      avatarUrl: fr.avatarUrl || prevItem.avatarUrl,
                      ecdhPubJwk: force ? fr.ecdhPubJwk || prevItem.ecdhPubJwk : prevItem.ecdhPubJwk || fr.ecdhPubJwk,
                      ecdsaPubJwk: force ? fr.ecdsaPubJwk || prevItem.ecdsaPubJwk : prevItem.ecdsaPubJwk || fr.ecdsaPubJwk,
                      e2eeFingerprint:
                        force || !keyChanged
                          ? fr.e2eeFingerprint || prevItem.e2eeFingerprint
                          : prevItem.e2eeFingerprint
                    };
                    return { ...prev, friends: next, removedFriends: nextRemoved };
                  }
                  return { ...prev, friends: [...list, fr], removedFriends: nextRemoved };
                })
              }
              blockedUsers={state.blockedUsers || []}
              onBlockUser={(uname) => {
                const lower = uname.trim().toLowerCase();
                if (!lower) return;
                if (globalIncomingCallRef.current?.from.toLowerCase() === lower) {
                  setGlobalIncomingCall(null);
                  void window.obsidianAPI?.overlay?.hideCall?.();
                }
                setUnreadByPeer((prev) => {
                  if (!prev[lower]) return prev;
                  const next = { ...prev };
                  delete next[lower];
                  return next;
                });
                setState((prev) => ({
                  ...prev,
                  blockedUsers: Array.from(new Set([...(prev.blockedUsers || []).map((x) => x.toLowerCase()), lower])),
                  friends: (prev.friends || []).filter((x) => x.username.toLowerCase() !== lower),
                  removedFriends: { ...(prev.removedFriends || {}), [lower]: new Date().toISOString() }
                }));
              }}
              onUnblockUser={(uname) => {
                const lower = uname.trim().toLowerCase();
                if (!lower) return;
                setState((prev) => ({
                  ...prev,
                  blockedUsers: (prev.blockedUsers || []).filter((x) => x.toLowerCase() !== lower)
                }));
              }}
              onRemoveFriend={(uname) => {
                const lower = uname.trim().toLowerCase();
                if (!lower) return;
                if (globalIncomingCallRef.current?.from.toLowerCase() === lower) {
                  setGlobalIncomingCall(null);
                  void window.obsidianAPI?.overlay?.hideCall?.();
                }
                setUnreadByPeer((prev) => {
                  if (!prev[lower]) return prev;
                  const next = { ...prev };
                  delete next[lower];
                  return next;
                });
                setState((prev) => ({
                  ...prev,
                  friends: (prev.friends || []).filter((x) => x.username.toLowerCase() !== lower),
                  removedFriends: { ...(prev.removedFriends || {}), [lower]: new Date().toISOString() }
                }));
              }}
              onAppendMessage={(peerKey, msg) => appendFriendMessage(peerKey, msg)}
              onCreateInstance={handleCreateInstance}
              onPlayInstance={(id, srvAddr) => {
                setActiveTab('home');
                handleLaunchInstance(id, srvAddr);
              }}
              onAddServer={(srv) => handleAddServer({ name: srv.name, address: srv.address, note: srv.note || '' })}
              onModsChanged={(instId, count) => {
                if (instId === activeInstance?.id) refreshActiveMods();
                setState((prev) => ({
                  ...prev,
                  instances: prev.instances.map((i) => (i.id === instId ? { ...i, modsCount: count } : i))
                }));
              }}
              onOpenReeId={() => setActiveTab(state.reeId?.connected ? 'reeid_account' : 'reeid')}
            />
            </div>
          )}

          {activeTab === 'achievements' && (
            <AchievementsView
              state={state}
              lang={lang}
              onEquipAchievementBadge={handleEquipAchievementBadge}
              onNavigateReeId={() =>
                setActiveTab(state.reeId?.connected ? 'reeid_account' : 'reeid')
              }
            />
          )}

          {activeTab === 'coins' && (
            <ReeCoinsView
              state={state}
              lang={lang}
              friends={state.friends || []}
              limitedClaims={state.limitedSupplyClaims || {}}
              effectiveCatalog={effectiveCatalog}
              reeIdConnected={Boolean(state.reeId?.connected)}
              onCoinClick={handleCoinClick}
              onAntiBotCooldown={handleAntiBotCooldown}
              onClaimQuest={handleClaimQuest}
              onRedeemPromo={handleRedeemPromoCode}
              onBuySelfGift={handleBuySelfGift}
              onSendGiftToFriend={handleSendGiftToFriend}
              onOpenFriends={() => setActiveTab('friends')}
              onOpenReeId={() => setActiveTab(state.reeId?.connected ? 'reeid_account' : 'reeid')}
            />
          )}

          {activeTab === 'promos' && (
            <PromoCodesView
              reeId={state.reeId || null}
              redeemedPromos={normalizedCoins.redeemedPromos || []}
              lang={lang}
              onRedeemPromo={handleRedeemPromoCode}
              onUpdateReeId={handleUpdateReeId}
              onOpenReeId={() => setActiveTab(state.reeId?.connected ? 'reeid_account' : 'reeid')}
            />
          )}

          {activeTab === 'reeid' && (
            <ReeIdView
              reeId={state.reeId || null}
              reeAccounts={state.reeAccounts || []}
              reeIdVault={state.reeIdVault || {}}
              isOwnerAdmin={ownerAdmin}
              stats={state.stats}
              unlockedAchievements={state.stats?.unlockedAchievements || []}
              achievementDates={state.stats?.achievementDates}
              receivedGifts={state.receivedGifts || []}
              effectiveCatalog={effectiveCatalog}
              reeCoinsBalance={normalizedCoins.balance}
              reeCoinsState={state.reeCoins}
              archivedInstances={state.archivedInstances || []}
              cloudWorlds={state.cloudWorlds || []}
              friends={state.friends || []}
              friendMessages={state.friendMessages || {}}
              activeAccountId={state.activeAccountId}
              settings={state.settings}
              savedSkins={state.savedSkins}
              savedCapes={state.savedCapes || []}
              servers={state.servers}
              hostedServers={state.hostedServers || []}
              accounts={state.accounts}
              lang={lang}
              onUpdateReeId={handleUpdateReeId}
              onUpdateGifts={handleUpdateGifts}
              onUpgradeGift={handleUpgradeGift}
              onSellGift={handleSellGift}
              onOpenCoins={() => setActiveTab('coins')}
              onSwitchReeAccount={handleSwitchReeAccount}
              onRemoveReeAccount={handleRemoveReeAccount}
              pendingDeleteReeId={pendingDeleteReeId}
              onClearPendingDeleteReeId={() => setPendingDeleteReeId(null)}
              onApplyCloudBundle={handleApplyCloudBundle}
              onUpdateSettings={handleUpdateSettings}
              onMicrosoftAuthSuccess={handleMicrosoftAuthSuccess}
              onElyByAuthSuccess={handleElyByAuthSuccess}
            />
          )}

          {activeTab === 'accounts' && (
            <AccountsView
              accounts={state.accounts}
              activeAccountId={state.activeAccountId}
              lang={lang}
              reeIdConnected={Boolean(state.reeId?.connected)}
              onOpenReeId={() => setActiveTab('reeid')}
              onSelectAccount={(id) =>
                setState((prev) => ({ ...prev, activeAccountId: id }))
              }
              onAddAccount={handleAddAccount}
              onMicrosoftAuthSuccess={handleMicrosoftAuthSuccess}
              onElyByAuthSuccess={handleElyByAuthSuccess}
              onUpdateSkin={handleUpdateSkin}
              onDeleteAccount={handleDeleteAccount}
            />
          )}

          {activeTab === 'reeid_account' && (
            <div className="view-container">
              <header className="page-header">
                <div className="page-title-group">
                  <h1 className="page-title">{t(lang, 'navReeIdAccount')}</h1>
                  <p className="page-subtitle">
                    {lang === 'uk'
                      ? 'Єдиний центр: ваш профіль Ree ID та ігрові акаунти Minecraft'
                      : lang === 'ru'
                        ? 'Единый центр: твой профиль Ree ID и игровые аккаунты Minecraft'
                        : 'Unified hub: your Ree ID profile and Minecraft game accounts'}
                  </p>
                </div>

                <div className="segmented">
                  <button
                    type="button"
                    className={`seg-btn ${reeCombinedSubTab === 'ree' ? 'active' : ''}`}
                    onClick={() => setReeCombinedSubTab('ree')}
                  >
                    {lang === 'uk' ? 'Акаунт Ree' : lang === 'ru' ? 'Аккаунт Ree' : 'Ree Account'}
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${reeCombinedSubTab === 'mc' ? 'active' : ''}`}
                    onClick={() => setReeCombinedSubTab('mc')}
                  >
                    {lang === 'uk' ? 'Акаунт Minecraft' : lang === 'ru' ? 'Аккаунт Minecraft' : 'Minecraft Account'}
                  </button>
                </div>
              </header>

              {reeCombinedSubTab === 'ree' ? (
                <ReeIdView
                  embedded
                  reeId={state.reeId || null}
                  reeAccounts={state.reeAccounts || []}
                  reeIdVault={state.reeIdVault || {}}
                  isOwnerAdmin={ownerAdmin}
                  stats={state.stats}
                  unlockedAchievements={state.stats?.unlockedAchievements || []}
                  achievementDates={state.stats?.achievementDates}
                  receivedGifts={state.receivedGifts || []}
                  effectiveCatalog={effectiveCatalog}
                  reeCoinsBalance={normalizedCoins.balance}
                  reeCoinsState={state.reeCoins}
                  archivedInstances={state.archivedInstances || []}
                  cloudWorlds={state.cloudWorlds || []}
                  friends={state.friends || []}
                  friendMessages={state.friendMessages || {}}
                  activeAccountId={state.activeAccountId}
                  settings={state.settings}
                  savedSkins={state.savedSkins}
                  savedCapes={state.savedCapes || []}
                  servers={state.servers}
                  hostedServers={state.hostedServers || []}
                  accounts={state.accounts}
                  lang={lang}
                  onUpdateReeId={handleUpdateReeId}
                  onUpdateGifts={handleUpdateGifts}
                  onUpgradeGift={handleUpgradeGift}
                  onSellGift={handleSellGift}
                  onOpenCoins={() => setActiveTab('coins')}
                  onSwitchReeAccount={handleSwitchReeAccount}
                  onRemoveReeAccount={handleRemoveReeAccount}
                  pendingDeleteReeId={pendingDeleteReeId}
                  onClearPendingDeleteReeId={() => setPendingDeleteReeId(null)}
                  onApplyCloudBundle={handleApplyCloudBundle}
                  onUpdateSettings={handleUpdateSettings}
                  onMicrosoftAuthSuccess={handleMicrosoftAuthSuccess}
                  onElyByAuthSuccess={handleElyByAuthSuccess}
                />
              ) : (
                <AccountsView
                  embedded
                  accounts={state.accounts}
                  activeAccountId={state.activeAccountId}
                  lang={lang}
                  reeIdConnected={Boolean(state.reeId?.connected)}
                  onSelectAccount={(id) =>
                    setState((prev) => ({ ...prev, activeAccountId: id }))
                  }
                  onAddAccount={handleAddAccount}
                  onMicrosoftAuthSuccess={handleMicrosoftAuthSuccess}
                  onElyByAuthSuccess={handleElyByAuthSuccess}
                  onUpdateSkin={handleUpdateSkin}
                  onDeleteAccount={handleDeleteAccount}
                />
              )}
            </div>
          )}

          {activeTab === 'admin' && ownerAdmin && (
            <AdminView
              state={state}
              systemRamGb={systemRamGb}
              logsCount={logs.length}
              lang={lang}
              reeId={state.reeId || null}
              liveStoreConfig={liveStoreConfig}
              onUpdateReeId={handleUpdateReeId}
              onCleanVaultDrafts={handleCleanVaultDrafts}
              onRemoveVaultProfile={handleRemoveVaultProfile}
              onGrantProfile={handleAdminGrantProfile}
              onAdminGrantCoins={handleAdminGrantCoins}
              onAdminGrantGift={handleAdminGrantGift}
              onPublishLiveConfig={handlePublishLiveConfig}
              onToggleSkipIntro={() =>
                handleUpdateSettings({
                  ...state.settings,
                  skipIntroAnimation: !state.settings.skipIntroAnimation
                })
              }
              onClearLogs={() => setLogs([])}
              onKillMinecraft={handleStopLaunch}
              onRerunWizard={() => {
                setSplashMode('onboarding');
                setSplashDone(false);
                setState((prev) => ({ ...prev, onboardingCompleted: false }));
              }}
            />
          )}

          {activeTab === 'console' && (
            <ConsoleView
              logs={logs}
              lang={lang}
              activeInstanceDir={activeInstance ? getInstanceDir(state.settings.gameDir, activeInstance) : undefined}
              onClearLogs={() => setLogs([])}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={state.settings}
              systemRamGb={systemRamGb}
              detectedJava={detectedJava}
              reeId={state.reeId || null}
              reeIdVault={state.reeIdVault || {}}
              savedSkins={state.savedSkins}
              savedCapes={state.savedCapes || []}
              servers={state.servers}
              hostedServers={state.hostedServers || []}
              archivedInstances={state.archivedInstances || []}
              cloudWorlds={state.cloudWorlds || []}
              friends={state.friends || []}
              friendMessages={state.friendMessages || {}}
              activeAccountId={state.activeAccountId}
              reeCoinsState={state.reeCoins}
              receivedGifts={state.receivedGifts || []}
              stats={state.stats}
              accounts={state.accounts}
              lang={lang}
              appVersion={appVersion}
              availableUpdate={availableUpdate}
              checkingUpdate={checkingUpdate}
              onCheckUpdate={() => void checkAllUpdates(true)}
              onUpdateSettings={handleUpdateSettings}
              onUpdateReeId={handleUpdateReeId}
              onApplyCloudBundle={handleApplyCloudBundle}
              onMicrosoftAuthSuccess={handleMicrosoftAuthSuccess}
              onOpenReeIdTab={() => {
                setReeCombinedSubTab('ree');
                setActiveTab(state.reeId?.connected ? 'reeid_account' : 'reeid');
              }}
              onCleanJunkDone={() => bumpStat('cleanupsDone')}
              onDetectJava={handleDetectJava}
              onRerunWizard={() => {
                setSplashMode('onboarding');
                setSplashDone(false);
                setState((prev) => ({ ...prev, onboardingCompleted: false }));
              }}
              onOpenHelpFaq={() => setHelpTopic('general')}
              onResetSettings={handleResetSettings}
              onFactoryReset={handleFactoryReset}
            />
          )}
          </Suspense>
          </div>
        </main>
      </div>
      )}

      {prismInstance && (
        <Suspense fallback={null}>
          <InstanceSettingsModal
            instance={state.instances.find((i) => i.id === prismInstance.id) || prismInstance}
            gameDir={state.settings.gameDir}
            versions={versions}
            loaderCompat={loaderCompat}
            servers={state.servers}
            cloudWorlds={state.cloudWorlds || []}
            hasCloudSync={getActiveCloudMirrors(state.reeId).length > 0}
            systemRamGb={systemRamGb}
            liveLogs={logs}
            lang={lang}
            initialTab={prismInitialTab}
            onUploadWorldToCloud={handleUploadWorldToCloud}
            onRestoreCloudWorld={(record) => handleRestoreWorldFromCloud(record, (state.instances.find((i) => i.id === prismInstance.id) || prismInstance).id)}
            onClose={() => setPrismInstance(null)}
            onUpdateInstance={handleUpdateInstance}
            onModInstalled={() => bumpStat('modsInstalled')}
            onModsChanged={(instId, modList) => {
              if (instId === activeInstance?.id) setActiveMods(modList);
              setState((prev) => ({
                ...prev,
                instances: prev.instances.map((i) =>
                  i.id === instId && i.modsCount !== modList.length ? { ...i, modsCount: modList.length } : i
                )
              }));
            }}
            onLaunch={(id, quickPlayWorld, serverAddress) => {
              setActiveTab('home');
              handleLaunchInstance(id, serverAddress, quickPlayWorld);
            }}
          />
        </Suspense>
      )}

      {helpTopic !== null && (
        <Suspense fallback={null}>
          <HelpFaqModal lang={lang} topic={helpTopic} onClose={() => setHelpTopic(null)} />
        </Suspense>
      )}

      <FunOverlay fun={state.settings.fun} />

      <GoogleConsentModal
        open={Boolean(pendingGoogleSaveReauth)}
        lang={lang}
        reason="save-reauth"
        busy={googleSaveReauthBusy}
        onConfirm={handleConfirmGoogleSaveReauth}
        onClose={() => {
          if (!googleSaveReauthBusy) setPendingGoogleSaveReauth(null);
        }}
      />

      <UpdateOverlayModal
        open={updateModalOpen}
        update={availableUpdate}
        lang={lang}
        onLater={() => {
          setUpdateModalOpen(false);
          if (availableUpdate) {
            setState((prev) =>
              prev.dismissedUpdateVersion === availableUpdate.version
                ? prev
                : { ...prev, dismissedUpdateVersion: availableUpdate.version }
            );
          }
        }}
      />

      {globalIncomingCall && (
        <div className="reit-incoming-call-backdrop" role="dialog" aria-modal="true">
          <div className="reit-incoming-call-card">
            <div className="reit-call-avatar-ring">
              {globalIncomingCall.avatarUrl &&
              (/^(https:\/\/|reit-media:\/\/|\.\/)/i.test(globalIncomingCall.avatarUrl) ||
                /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(globalIncomingCall.avatarUrl)) &&
              !/\.svg(\?|$)/i.test(globalIncomingCall.avatarUrl) ? (
                <img
                  src={globalIncomingCall.avatarUrl}
                  alt={globalIncomingCall.displayName || globalIncomingCall.from}
                  style={{ width: 72, height: 72, borderRadius: '50%', objectFit: 'cover' }}
                />
              ) : (
                <span
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: '50%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    background: 'var(--bg-elevated)',
                    color: 'var(--lime)',
                    fontSize: 26,
                    fontWeight: 800
                  }}
                >
                  {(globalIncomingCall.displayName || globalIncomingCall.from || '?').slice(0, 2).toUpperCase()}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="spec-chip lime" style={{ alignSelf: 'center', fontSize: 11.5 }}>
                {globalIncomingCall.video ? <Video size={12} style={{ marginRight: 4 }} /> : <Phone size={12} style={{ marginRight: 4 }} />}
                {globalIncomingCall.video
                  ? tr(lang, { ru: 'Входящий видеозвонок', uk: 'Вхідний відеодзвінок', en: 'Incoming video call' })
                  : tr(lang, { ru: 'Входящий звонок', uk: 'Вхідний дзвінок', en: 'Incoming call' })}
              </span>
              <h3 style={{ margin: '6px 0 0', fontSize: 20, fontWeight: 700, color: 'var(--ink-primary)' }}>
                {globalIncomingCall.displayName || globalIncomingCall.from}
              </h3>
              <span className="mono" style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                @{globalIncomingCall.from}
              </span>
            </div>
            <div style={{ display: 'flex', gap: 12, width: '100%', justifyContent: 'center', marginTop: 6 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1, height: 42, fontWeight: 700, justifyContent: 'center' }}
                onClick={() => {
                  const snap = globalIncomingCall;
                  const queuedIce = bufferedIncomingIceRef.current[snap.callId] || [];
                  delete bufferedIncomingIceRef.current[snap.callId];
                  setGlobalIncomingCall(null);
                  void window.obsidianAPI?.overlay?.hideCall?.();
                  setSelectedFriendPeer(snap.from);
                  setPendingAcceptCall({ ...snap, queuedIce });
                  setActiveTab('friends');
                }}
              >
                <Phone size={16} />
                <span>{tr(lang, { ru: 'Ответить', uk: 'Відповісти', en: 'Accept' })}</span>
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                style={{ flex: 1, height: 42, fontWeight: 700, justifyContent: 'center' }}
                onClick={() => {
                  const snap = globalIncomingCall;
                  delete bufferedIncomingIceRef.current[snap.callId];
                  setGlobalIncomingCall(null);
                  void window.obsidianAPI?.overlay?.hideCall?.();
                  playCallSound('ended');
                  const myUsername = state.reeId?.username;
                  const myKeys = state.reeId?.e2eeKeys;
                  if (myUsername && myKeys) {
                    void encryptSignedDmPacket({
                      pairCtx: snap.pairCtx,
                      myUsername,
                      myKeys,
                      payload: { kind: 'reit_rtc_bye', callId: snap.callId, sentAt: Date.now() }
                    })
                      .then((pkt) => sendRelayPacket(snap.pairCtx.privateTopic, pkt))
                      .catch(() => false);
                  }
                }}
              >
                <PhoneOff size={16} />
                <span>{tr(lang, { ru: 'Отклонить', uk: 'Відхилити', en: 'Decline' })}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {blockedMinVersion && (
        <div
          role="alertdialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            background: 'rgba(6, 5, 10, 0.96)',
            backdropFilter: 'blur(14px)'
          }}
        >
          <div
            style={{
              maxWidth: 460,
              width: '100%',
              borderRadius: 18,
              border: '1px solid rgba(244, 63, 94, 0.45)',
              background: 'var(--bg-elevated, #15121e)',
              padding: 28,
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.6)'
            }}
          >
            <div style={{ fontSize: 18, fontWeight: 800, color: '#fb7185' }}>
              {tr(lang, {
                ru: 'Обновите лаунчер',
                uk: 'Оновіть лаунчер',
                en: 'Update Reit Launcher'
              })}
            </div>
            <div style={{ fontSize: 13.5, lineHeight: 1.55, color: 'var(--ink-secondary, #c7c3d6)' }}>
              {tr(lang, {
                ru: 'Эта устаревшая сборка отключена для защиты аккаунтов и профилей. Пожалуйста, скачайте актуальную версию Reit Launcher Beta.',
                uk: 'Цю застарілу збірку вимкнено для захисту акаунтів і профілів. Будь ласка, завантажте актуальну версію Reit Launcher Beta.',
                en: 'This outdated build has been disabled to protect accounts and profiles. Please download the latest Reit Launcher Beta.'
              })}
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-muted, #8e88a3)' }}>
              {'Reit Launcher Beta'}
            </div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  if (window.obsidianAPI?.window?.close) {
                    try { window.obsidianAPI.window.close(); } catch {}
                  } else {
                    setBlockedMinVersion(null);
                  }
                }}
              >
                {tr(lang, { ru: 'Закрыть', uk: 'Закрити', en: 'Close' })}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={checkingBlockedRetry}
                onClick={() => {
                  setCheckingBlockedRetry(true);
                  void callReitWorker({ endpoint: '/health', method: 'GET' })
                    .then((r) => {
                      if (r.ok && r.status !== 426) {
                        clearVersionBlocked();
                        setBlockedMinVersion(null);
                      } else if (r.status === 426) {
                        toast.error(
                          tr(lang, {
                            ru: 'Эта сборка по-прежнему отключена. Установите актуальную версию Beta.',
                            uk: 'Ця збірка досі вимкнена. Встановіть актуальну версію Beta.',
                            en: 'This build is still disabled. Please install the latest Beta.'
                          })
                        );
                      } else {
                        toast.error(
                          tr(lang, {
                            ru: 'Нет связи с сервером. Проверьте интернет и попробуйте снова.',
                            uk: 'Немає зв’язку з сервером. Перевірте інтернет і спробуйте знову.',
                            en: 'Unable to reach server. Check your internet and try again.'
                          })
                        );
                      }
                    })
                    .finally(() => setCheckingBlockedRetry(false));
                }}
              >
                {checkingBlockedRetry
                  ? tr(lang, { ru: 'Проверка…', uk: 'Перевірка…', en: 'Checking…' })
                  : tr(lang, { ru: 'Проверить снова', uk: 'Перевірити знову', en: 'Check again' })}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toaster
        theme={state.settings.surfaceTheme === 'white' ? 'light' : 'dark'}
        position="bottom-right"
        toastOptions={{
          style: {
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            color: 'var(--ink-primary)'
          }
        }}
      />
    </div>
  );
};

export default App;
