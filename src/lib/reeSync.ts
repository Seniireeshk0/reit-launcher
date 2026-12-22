import {
  CloudAccountSnapshot,
  CloudArchivedInstance,
  CloudSyncBundle,
  CloudWorldRecord,
  FriendMessage,
  FriendRecord,
  HostedServerProfile,
  LauncherAccount,
  LauncherSettings,
  LauncherStats,
  ReeCoinsState,
  ReceivedGift,
  ReeCloudSyncMeta,
  ReeIdProfile,
  SavedCape,
  SavedServer,
  SavedSkin
} from '../types/launcher';
import { findSavedReeIdInVault, isOwnerAdmin, isOwnerBadgeId, OWNER_MS_HANDLE } from './admin';
import { cloudPullReeId, cloudPushReeId, getLastLocalEditIso } from './bridge';

export interface OAuthLoginSeed {
  username: string;
  displayName: string;
  avatarUrl?: string;
  email?: string;
  bio?: string;
  uuid?: string;
  accessToken?: string;
  refreshToken?: string;
  driveGranted?: boolean;
}

export interface LocalSyncSeed {
  settings?: LauncherSettings;
  savedSkins?: SavedSkin[];
  savedCapes?: SavedCape[];
  servers?: SavedServer[];
  hostedServers?: HostedServerProfile[];
  archivedInstances?: CloudArchivedInstance[];
  cloudWorlds?: CloudWorldRecord[];
  friends?: FriendRecord[];
  friendMessages?: Record<string, FriendMessage[]>;
  blockedUsers?: string[];
  removedFriends?: Record<string, string>;
  activeAccountId?: string;
  stats?: LauncherStats;
  reeCoinsState?: ReeCoinsState;
  receivedGifts?: ReceivedGift[];
  limitedSupplyClaims?: Record<string, import('../types/launcher').LimitedSupplyClaim[]>;
  accounts?: LauncherAccount[];
}

export function buildMsAccountMeta(accounts?: LauncherAccount[]): CloudSyncBundle['msAccountMeta'] | undefined {
  const msAcc = (accounts || []).find((a) => a.type === 'microsoft');
  if (!msAcc) return undefined;
  return {
    username: msAcc.username,
    uuid: msAcc.uuid,
    skinDataUrl: msAcc.skinDataUrl,
    skinModel: msAcc.skinModel,
    skinName: msAcc.skinName,
    capeId: msAcc.capeId,
    capeDataUrl: msAcc.capeDataUrl,
    msCapeId: msAcc.msCapeId
  };
}

export function extractSyncableSettings(
  settings?: LauncherSettings
): Partial<Omit<LauncherSettings, 'javaPath' | 'gameDir' | 'googleClientId'>> | undefined {
  if (!settings) return undefined;
  const { javaPath: _j, gameDir: _g, googleClientId: _c, ...rest } = settings;
  return rest;
}

export function buildCloudAccounts(accounts?: LauncherAccount[]): CloudAccountSnapshot[] | undefined {
  if (!Array.isArray(accounts)) return undefined;
  return accounts.map((a) => ({
    id: a.id,
    username: a.username,
    type: a.type,
    ...(a.uuid ? { uuid: a.uuid } : {}),
    ...(a.skinDataUrl !== undefined ? { skinDataUrl: a.skinDataUrl } : {}),
    ...(a.skinModel ? { skinModel: a.skinModel } : {}),
    ...(a.skinName ? { skinName: a.skinName } : {}),
    ...(a.capeId ? { capeId: a.capeId } : {}),
    ...(a.capeDataUrl !== undefined ? { capeDataUrl: a.capeDataUrl } : {}),
    ...(a.msCapeId ? { msCapeId: a.msCapeId } : {}),
    addedAt: a.addedAt
  }));
}

export function compactFriendMessagesForCloud(
  map?: Record<string, FriendMessage[]>
): Record<string, FriendMessage[]> | undefined {
  if (!map || typeof map !== 'object') return undefined;
  const out: Record<string, FriendMessage[]> = {};
  const MAX_CHAT_IMAGE_BUDGET = 3 * 1024 * 1024;
  const perPeerRecent: Array<[string, FriendMessage[]]> = [];
  const imgCandidates: Array<{ peer: string; idx: number; tsMs: number; size: number }> = [];

  for (const [peer, list] of Object.entries(map)) {
    if (!Array.isArray(list)) continue;
    const sliced = list.slice(-100);
    perPeerRecent.push([peer, sliced]);
    sliced.forEach((m, idx) => {
      if (m.imageDataUrl && m.imageDataUrl.length <= 350000) {
        const tsMs = m.createdAt ? Date.parse(m.createdAt) || 0 : idx;
        imgCandidates.push({ peer, idx, tsMs, size: m.imageDataUrl.length });
      }
    });
  }

  // Keep the newest chat images across all peers within the 3 MB budget
  imgCandidates.sort((a, b) => b.tsMs - a.tsMs);
  const allowedImages = new Set<string>();
  let totalImgBytes = 0;
  for (const cand of imgCandidates) {
    if (totalImgBytes + cand.size <= MAX_CHAT_IMAGE_BUDGET) {
      totalImgBytes += cand.size;
      allowedImages.add(`${cand.peer}::${cand.idx}`);
    }
  }

  for (const [peer, sliced] of perPeerRecent) {
    out[peer] = sliced.map((m, idx) => {
      if (m.imageDataUrl && !allowedImages.has(`${peer}::${idx}`)) {
        const { imageDataUrl: _drop, ...rest } = m;
        return rest;
      }
      return m;
    });
  }
  return out;
}

export function buildCloudBundle(
  profile: ReeIdProfile,
  seed?: LocalSyncSeed
): CloudSyncBundle {
  const {
    cloudSync: _cs,
    cloudMirrors: _cm,
    e2eeKeys: _ek,
    badges: _bg,
    grantedBadges: _gb,
    grantedTag: _gt,
    gifts: _gf,
    ...cleanProfile
  } = profile;
  const msMeta = buildMsAccountMeta(seed?.accounts);
  const cloudAccounts = buildCloudAccounts(seed?.accounts);
  const compactedChats = compactFriendMessagesForCloud(seed?.friendMessages);
  // Economy (Ree Coins, Gifts, Serials, Badges, Tags) is strictly server-authoritative on D1
  // and MUST NOT be stored in or restored from user-editable Google Drive files.
  return {
    schemaVersion: 2,
    updatedAt: new Date().toISOString(),
    profile: { ...cleanProfile, connected: true },
    ...(seed?.settings ? { settings: extractSyncableSettings(seed.settings) } : {}),
    ...(Array.isArray(seed?.savedSkins) ? { savedSkins: seed.savedSkins } : {}),
    ...(Array.isArray(seed?.savedCapes) ? { savedCapes: seed.savedCapes } : {}),
    ...(Array.isArray(seed?.servers) ? { servers: seed.servers } : {}),
    ...(Array.isArray(seed?.hostedServers) ? { hostedServers: seed.hostedServers } : {}),
    ...(Array.isArray(seed?.archivedInstances) ? { archivedInstances: seed.archivedInstances } : {}),
    ...(Array.isArray(seed?.cloudWorlds) ? { cloudWorlds: seed.cloudWorlds } : {}),
    ...(Array.isArray(seed?.friends) ? { friends: seed.friends } : {}),
    ...(compactedChats ? { friendMessages: compactedChats } : {}),
    ...(Array.isArray(seed?.blockedUsers) ? { blockedUsers: seed.blockedUsers } : {}),
    ...(seed?.removedFriends && typeof seed.removedFriends === 'object' ? { removedFriends: seed.removedFriends } : {}),
    ...(cloudAccounts ? { cloudAccounts } : {}),
    ...(seed?.activeAccountId ? { activeAccountId: seed.activeAccountId } : {}),
    ...(seed?.stats
      ? {
          stats: seed.stats,
          unlockedAchievements: seed.stats.unlockedAchievements || [],
          achievementDates: seed.stats.achievementDates || {}
        }
      : {}),
    ...(msMeta ? { msAccountMeta: msMeta } : {})
  };
}

export function unpackCloudPayload(
  raw: CloudSyncBundle | Partial<ReeIdProfile> | null | undefined
): {
  profile: Partial<ReeIdProfile> | null;
  bundle: CloudSyncBundle | null;
} {
  if (!raw || typeof raw !== 'object') {
    return { profile: null, bundle: null };
  }
  const stripEconProfile = (p: Partial<ReeIdProfile>): Partial<ReeIdProfile> => {
    const { badges: _b, grantedBadges: _gb, grantedTag: _gt, gifts: _g, ...rest } = p;
    return rest;
  };
  if ('schemaVersion' in raw && raw.schemaVersion === 2 && raw.profile) {
    const {
      reeCoinsState: _rc,
      receivedGifts: _rg,
      limitedSupplyClaims: _ls,
      ...safeBundle
    } = raw as CloudSyncBundle & Record<string, unknown>;
    return {
      profile: stripEconProfile(raw.profile),
      bundle: { ...safeBundle, profile: stripEconProfile(raw.profile) } as CloudSyncBundle
    };
  }
  return { profile: stripEconProfile(raw as Partial<ReeIdProfile>), bundle: null };
}

export function getActiveCloudMirrors(profile: ReeIdProfile | null | undefined): ReeCloudSyncMeta[] {
  if (!profile) return [];
  const map = new Map<'google', ReeCloudSyncMeta>();
  if (profile.cloudMirrors?.google && (profile.cloudMirrors.google.accessToken || profile.cloudMirrors.google.refreshToken) && !profile.cloudMirrors.google.driveDenied) {
    map.set('google', { ...profile.cloudMirrors.google, provider: 'google' });
  }
  if (profile.cloudSync?.provider === 'google' && (profile.cloudSync.accessToken || profile.cloudSync.refreshToken) && !profile.cloudSync.driveDenied && !map.has('google')) {
    map.set('google', profile.cloudSync);
  }
  return Array.from(map.values());
}

async function inlineMediaUrlForCloud(raw?: string): Promise<string | undefined> {
  if (!raw || typeof raw !== 'string') return raw;
  if (!raw.startsWith('reit-media://')) return raw;
  try {
    if (typeof window !== 'undefined' && window.obsidianAPI?.system?.readMediaAsDataUrl) {
      const ipcDataUrl = await window.obsidianAPI.system.readMediaAsDataUrl(raw);
      if (ipcDataUrl && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(ipcDataUrl)) {
        return ipcDataUrl;
      }
    }
  } catch {
    // fallback to fetch below
  }
  try {
    const resp = await fetch(raw);
    if (!resp.ok) return raw;
    const blob = await resp.blob();
    if (blob.size > 6 * 1024 * 1024) return raw;
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : raw);
      reader.onerror = () => resolve(raw);
      reader.readAsDataURL(blob);
    });
  } catch {
    return raw;
  }
}

export async function syncProfileToAllClouds(
  profile: ReeIdProfile,
  seed?: LocalSyncSeed
): Promise<{
  okCount: number;
  total: number;
  okProviders: ('google')[];
  authExpiredProviders: ('google')[];
  errors: string[];
  updatedMirrors: { google?: ReeCloudSyncMeta };
  primarySync?: ReeCloudSyncMeta;
}> {
  const targets = getActiveCloudMirrors(profile);
  const updatedMirrors: { google?: ReeCloudSyncMeta } = {
    ...(profile.cloudMirrors?.google ? { google: profile.cloudMirrors.google } : {})
  };
  let primarySync = profile.cloudSync?.provider === 'google' ? profile.cloudSync : undefined;
  if (targets.length === 0) {
    return { okCount: 0, total: 0, okProviders: [], authExpiredProviders: [], errors: [], updatedMirrors, primarySync };
  }

  const [inlinedAvatar, inlinedBanner] = await Promise.all([
    inlineMediaUrlForCloud(profile.avatarUrl),
    inlineMediaUrlForCloud(profile.bannerImage)
  ]);
  const cloudReadyProfile: ReeIdProfile = {
    ...profile,
    ...(inlinedAvatar !== undefined ? { avatarUrl: inlinedAvatar } : {}),
    ...(inlinedBanner !== undefined ? { bannerImage: inlinedBanner } : {})
  };

  const bundle = buildCloudBundle(cloudReadyProfile, seed);
  const results = await Promise.all(
    targets.map(async (target) => {
      const res = await cloudPushReeId({
        provider: target.provider,
        accessToken: target.accessToken,
        refreshToken: target.refreshToken,
        remoteId: target.remoteId,
        profile: bundle
      });
      return { target, res };
    })
  );

  const now = new Date().toISOString();
  const errors: string[] = [];
  const okProviders: ('google')[] = [];
  const authExpiredProviders: ('google')[] = [];
  let okCount = 0;

  for (const { target, res } of results) {
    if (res.ok) {
      okCount += 1;
      okProviders.push(target.provider);
      const updatedMeta: ReeCloudSyncMeta = {
        ...target,
        accessToken: res.accessToken || target.accessToken,
        remoteId: res.remoteId || target.remoteId,
        lastSyncedAt: now
      };
      updatedMirrors[target.provider] = updatedMeta;
      if (!primarySync || primarySync.provider === target.provider) {
        primarySync = updatedMeta;
      }
    } else if (res.error || res.authExpired || res.revoked) {
      if (res.error) errors.push(`${target.provider}: ${res.error}`);
      if (res.authExpired || res.revoked || /401|403|invalid_grant|истекла|expired|отозван|revoked/i.test(res.error || '')) {
        authExpiredProviders.push(target.provider);
      }
    }
  }

  return {
    okCount,
    total: targets.length,
    okProviders,
    authExpiredProviders,
    errors,
    updatedMirrors,
    primarySync
  };
}

function parseIsoMs(iso?: string): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export interface PulledCloudCandidate {
  provider: 'google';
  meta: ReeCloudSyncMeta;
  profile: Partial<ReeIdProfile>;
  bundle: CloudSyncBundle | null;
  updatedAtMs: number;
}

export async function pullNewestFromAllClouds(profile: ReeIdProfile | null | undefined): Promise<{
  newest: PulledCloudCandidate | null;
  allPulled: PulledCloudCandidate[];
  updatedMirrors: { google?: ReeCloudSyncMeta };
  authExpiredProviders: ('google')[];
  missingBackup: boolean;
  errors: string[];
}> {
  const targets = getActiveCloudMirrors(profile);
  const updatedMirrors: { google?: ReeCloudSyncMeta } = {
    ...(profile?.cloudMirrors?.google ? { google: profile.cloudMirrors.google } : {})
  };
  if (targets.length === 0) {
    return { newest: null, allPulled: [], updatedMirrors, authExpiredProviders: [], missingBackup: false, errors: [] };
  }

  const now = new Date().toISOString();
  const results = await Promise.all(
    targets.map(async (target) => {
      const res = await cloudPullReeId({
        provider: target.provider,
        accessToken: target.accessToken,
        refreshToken: target.refreshToken
      });
      return { target, res };
    })
  );

  const allPulled: PulledCloudCandidate[] = [];
  const authExpiredProviders: ('google')[] = [];
  const errors: string[] = [];
  let missingBackup = false;

  for (const { target, res } of results) {
    if (res.ok) {
      if (res.missingBackup) missingBackup = true;
      const unpacked = unpackCloudPayload(res.profile);
      const updatedMeta: ReeCloudSyncMeta = {
        ...target,
        accessToken: res.accessToken || target.accessToken,
        remoteId: res.remoteId || target.remoteId || '',
        lastSyncedAt: unpacked.profile ? now : target.lastSyncedAt
      };
      updatedMirrors[target.provider] = updatedMeta;
      if (unpacked.profile) {
        const ts = unpacked.bundle?.updatedAt || (unpacked.profile as { updatedAt?: string }).updatedAt;
        allPulled.push({
          provider: target.provider,
          meta: updatedMeta,
          profile: unpacked.profile,
          bundle: unpacked.bundle,
          updatedAtMs: parseIsoMs(ts)
        });
      }
    } else {
      if (res.error) errors.push(`${target.provider}: ${res.error}`);
      if (res.authExpired || res.revoked || /401|403|invalid_grant|истекла|expired|отозван|revoked/i.test(res.error || '')) {
        authExpiredProviders.push(target.provider);
      }
    }
  }

  allPulled.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return {
    newest: allPulled[0] || null,
    allPulled,
    updatedMirrors,
    authExpiredProviders,
    missingBackup,
    errors
  };
}

/**
 * Resolves a Ree ID login across local state, local vault, and Google Drive
 * appDataFolder cloud storage, syncing both the Ree ID profile AND launcher
 * settings / skins / servers.
 */
export async function resolveReeIdOAuthLogin(params: {
  provider: 'google' | 'microsoft' | 'elyby' | 'local';
  payload: OAuthLoginSeed;
  currentReeId: ReeIdProfile | null;
  vault?: Record<string, ReeIdProfile>;
  localSeed?: LocalSyncSeed;
  mainProcessOwnerVerified?: boolean;
}): Promise<{
  profile: ReeIdProfile;
  pulledFromCloud: boolean;
  cloudBundle: CloudSyncBundle | null;
}> {
  const { provider, payload, currentReeId, vault, localSeed, mainProcessOwnerVerified } = params;
  const now = new Date().toISOString();

  // Only inherit currentReeId when actively signed in (linking another provider to the active profile).
  // When signed out / adding a new account (!currentReeId?.connected), NEVER bleed the previous account's
  // username, linkedProviders, badges, or cloudMirrors into the new login!
  const activeLinkTarget = currentReeId && currentReeId.connected && currentReeId.username ? currentReeId : null;
  const localBase =
    activeLinkTarget ||
    findSavedReeIdInVault(vault, provider, payload.username, payload.email);

  let cloudProfile: Partial<ReeIdProfile> | null = null;
  let cloudBundle: CloudSyncBundle | null = null;
  let cloudMeta: ReeCloudSyncMeta | undefined =
    localBase?.cloudSync?.provider === 'google' ? localBase.cloudSync : undefined;
  const nextMirrors: { google?: ReeCloudSyncMeta } = {
    ...(localBase?.cloudMirrors?.google ? { google: localBase.cloudMirrors.google } : {})
  };
  if (localBase?.cloudSync?.provider === 'google' && !nextMirrors.google) {
    nextMirrors.google = localBase.cloudSync;
  }

  if (provider === 'google' && (payload.accessToken || payload.refreshToken)) {
    const newMeta: ReeCloudSyncMeta = {
      provider: 'google',
      accessToken: payload.accessToken || '',
      refreshToken: payload.refreshToken || nextMirrors.google?.refreshToken || '',
      remoteId: nextMirrors.google?.remoteId || '',
      lastSyncedAt: nextMirrors.google?.lastSyncedAt,
      driveDenied: payload.driveGranted === false
    };
    nextMirrors.google = newMeta;
    cloudMeta = newMeta;
  }

  // Pull ONLY from this account's own active synchronizers (never another signed-out account's mirrors)
  const pullAll = await pullNewestFromAllClouds({
    ...(localBase || {
      connected: true,
      provider,
      username: payload.username,
      displayName: payload.displayName,
      avatarUrl: payload.avatarUrl || '',
      bio: '',
      connectedAt: now
    }),
    cloudSync: cloudMeta,
    cloudMirrors: nextMirrors
  });
  Object.assign(nextMirrors, pullAll.updatedMirrors);
  if (cloudMeta?.provider && nextMirrors[cloudMeta.provider]) {
    cloudMeta = nextMirrors[cloudMeta.provider];
  }

  const accountEditKey = activeLinkTarget
    ? activeLinkTarget.accountKey || activeLinkTarget.username
    : localBase?.accountKey || localBase?.username || '';
  const localEditMs =
    localBase && accountEditKey ? parseIsoMs(getLastLocalEditIso(accountEditKey)) : 0;
  const newestCloud = pullAll.newest;
  // When linking an extra provider onto an already-signed-in profile, never stomp its banner/identity
  // with a different account's blank profile stored in that linked provider's cloud file.
  const cloudMatchesActiveTarget =
    !activeLinkTarget ||
    !newestCloud?.profile ||
    (newestCloud.profile.accountKey && activeLinkTarget.accountKey
      ? newestCloud.profile.accountKey === activeLinkTarget.accountKey
      : newestCloud.profile.username?.trim().toLowerCase() === activeLinkTarget.username.trim().toLowerCase());
  const cloudIsNewerThanLocal = Boolean(
    newestCloud &&
      cloudMatchesActiveTarget &&
      (!localEditMs || newestCloud.updatedAtMs > localEditMs)
  );

  if (cloudIsNewerThanLocal && newestCloud) {
    cloudProfile = newestCloud.profile;
    cloudBundle = newestCloud.bundle;
  }

  const source = (cloudIsNewerThanLocal ? cloudProfile : localBase || cloudProfile) as Partial<ReeIdProfile> | null;
  const safeCloudLinks = cloudProfile?.linkedProviders
    ? {
        ...(cloudProfile.linkedProviders.microsoft ? { microsoft: cloudProfile.linkedProviders.microsoft } : {}),
        ...(cloudProfile.linkedProviders.google ? { google: cloudProfile.linkedProviders.google } : {}),
        ...(cloudProfile.linkedProviders.elyby ? { elyby: cloudProfile.linkedProviders.elyby } : {})
      }
    : {};
  const stripLegacyGithubLink = (links?: ReeIdProfile['linkedProviders']) => {
    if (!links) return {};
    return {
      ...(links.microsoft ? { microsoft: links.microsoft } : {}),
      ...(links.google ? { google: links.google } : {}),
      ...(links.elyby ? { elyby: links.elyby } : {})
    };
  };
  const mergedLinks: NonNullable<ReeIdProfile['linkedProviders']> = {
    ...stripLegacyGithubLink(localBase?.linkedProviders),
    ...safeCloudLinks,
    ...stripLegacyGithubLink(activeLinkTarget?.linkedProviders)
  };

  if (provider === 'microsoft') {
    mergedLinks.microsoft = { username: payload.username, uuid: payload.uuid, connectedAt: now };
  } else if (provider === 'google') {
    mergedLinks.google = { username: payload.username, email: payload.email, connectedAt: now };
  } else if (provider === 'elyby') {
    mergedLinks.elyby = { username: payload.username, uuid: payload.uuid, connectedAt: now };
  }

  const verifiedOwner =
    mainProcessOwnerVerified ??
    (typeof window !== 'undefined'
      ? await window.obsidianAPI?.auth?.isOwnerSession?.().catch(() => false)
      : false);
  const hasLiveOwner = Boolean(verifiedOwner) && (
    (provider === 'microsoft' && payload.username?.trim().toLowerCase() === OWNER_MS_HANDLE) ||
    mergedLinks.microsoft?.username?.trim().toLowerCase() === OWNER_MS_HANDLE ||
    (Boolean(activeLinkTarget) && isOwnerAdmin(activeLinkTarget, localSeed?.accounts || [], true))
  );
  const hasSavedIdentity = Boolean(source?.username);
  // Ensure brand-new Google sign-in gets its own accountKey instead of inheriting an old one
  const freshAccountKey =
    provider === 'google' && payload.email
      ? `google:${payload.email.trim().toLowerCase()}`
      : provider === 'microsoft' && payload.uuid
        ? `ms:${payload.uuid.trim().toLowerCase()}`
        : undefined;
  const resolvedProfile: ReeIdProfile = {
    connected: true,
    ...(source?.accountKey ? { accountKey: source.accountKey } : freshAccountKey ? { accountKey: freshAccountKey } : {}),
    provider: hasSavedIdentity && source?.provider ? source.provider : provider,
    username: hasSavedIdentity ? source!.username! : payload.username,
    displayName: (hasSavedIdentity && source?.displayName) || payload.displayName,
    avatarUrl: (hasSavedIdentity && source?.avatarUrl) || payload.avatarUrl || '',
    bio: ((hasSavedIdentity && source?.bio) || payload.bio || `Ree ID · ${provider}`).slice(0, localBase?.bioLimit === 0 ? 10000 : (localBase?.bioLimit || 300)),
    email: (hasSavedIdentity && source?.email) || payload.email || '',
    connectedAt: source?.connectedAt || now,
    bannerColor: source?.bannerColor || '#231B36',
    bannerImage: source?.bannerImage || '',
    statusText: (source?.statusText ?? '').slice(0, localBase?.statusLimit === 0 ? 10000 : (localBase?.statusLimit || 30)),
    statusEmoji: source?.statusEmoji ?? '🎮',
    presence: source?.presence || 'online',
    pronouns: source?.pronouns || '',
    themePrimary: source?.themePrimary || '#12101A',
    themeAccent: source?.themeAccent || '#8ACE00',
    avatarDecoration: source?.avatarDecoration || 'none',
    profileEffect: source?.profileEffect || 'none',
    badges: Array.isArray(localBase?.badges)
      ? localBase!.badges.filter((b) => (hasLiveOwner ? true : !isOwnerBadgeId(b)))
      : [],
    ...(Array.isArray(source?.badgeOrder) ? { badgeOrder: source!.badgeOrder } : {}),
    ...(Array.isArray(source?.pinnedBadges) ? { pinnedBadges: source!.pinnedBadges } : {}),
    ...(Array.isArray(source?.blockedUsers) ? { blockedUsers: source!.blockedUsers } : {}),
    ...(source?.removedFriends && typeof source.removedFriends === 'object' ? { removedFriends: source.removedFriends } : {}),
    ...(activeLinkTarget?.e2eeKeys || localBase?.e2eeKeys
      ? { e2eeKeys: activeLinkTarget?.e2eeKeys || localBase?.e2eeKeys }
      : {}),
    grantedBadges: Array.isArray(localBase?.grantedBadges)
      ? localBase!.grantedBadges.filter((b) => !isOwnerBadgeId(b))
      : [],
    grantedTag: localBase?.grantedTag || '',
    ...(Array.isArray(localBase?.gifts) ? { gifts: localBase!.gifts } : {}),
    linkedProviders: mergedLinks,
    cloudSync: cloudMeta,
    cloudMirrors: nextMirrors
  };

  const needsMirrorSync =
    provider === 'google' &&
    pullAll.authExpiredProviders.length === 0 &&
    Boolean(nextMirrors.google && !nextMirrors.google.driveDenied) &&
    (!cloudProfile || !cloudIsNewerThanLocal);

  if (needsMirrorSync) {
    const syncSeed: LocalSyncSeed = cloudIsNewerThanLocal && newestCloud?.bundle
      ? {
          settings: (newestCloud.bundle.settings as LauncherSettings) || localSeed?.settings,
          savedSkins: newestCloud.bundle.savedSkins || localSeed?.savedSkins,
          savedCapes: newestCloud.bundle.savedCapes || localSeed?.savedCapes,
          servers: newestCloud.bundle.servers || localSeed?.servers,
          hostedServers: newestCloud.bundle.hostedServers || localSeed?.hostedServers,
          archivedInstances: newestCloud.bundle.archivedInstances || localSeed?.archivedInstances,
          cloudWorlds: newestCloud.bundle.cloudWorlds || localSeed?.cloudWorlds,
          friends: newestCloud.bundle.friends || localSeed?.friends,
          friendMessages: newestCloud.bundle.friendMessages || localSeed?.friendMessages,
          blockedUsers: newestCloud.bundle.blockedUsers || localSeed?.blockedUsers,
          removedFriends: newestCloud.bundle.removedFriends || localSeed?.removedFriends,
          activeAccountId: newestCloud.bundle.activeAccountId || localSeed?.activeAccountId,
          reeCoinsState: newestCloud.bundle.reeCoinsState || localSeed?.reeCoinsState,
          receivedGifts: newestCloud.bundle.receivedGifts || localSeed?.receivedGifts,
          limitedSupplyClaims: newestCloud.bundle.limitedSupplyClaims || localSeed?.limitedSupplyClaims,
          stats: newestCloud.bundle.stats || localSeed?.stats,
          accounts: localSeed?.accounts || (newestCloud.bundle.cloudAccounts as LauncherAccount[] | undefined)
        }
      : localSeed || {};
    const synced = await syncProfileToAllClouds(resolvedProfile, syncSeed);
    resolvedProfile.cloudMirrors = synced.updatedMirrors;
    if (synced.primarySync) resolvedProfile.cloudSync = synced.primarySync;
  }

  return { profile: resolvedProfile, pulledFromCloud: cloudIsNewerThanLocal, cloudBundle };
}
