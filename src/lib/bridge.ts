import {
  BedrockVersionItem,
  CloudArchivedInstance,
  CloudSyncBundle,
  CloudWorldRecord,
  HorizonReleaseInfo,
  InstalledMod,
  InstanceInspection,
  JavaRuntime,
  JunkScanReport,
  LanguageCode,
  LoaderCompat,
  LoaderType,
  LoaderVersionOption,
  MinecraftInstance,
  ModrinthHit,
  MojangVersion,
  PersistedState,
  ReeCloudSyncMeta,
  ReeIdProfile,
  ServerSoftware,
  TrayAction
} from '../types/launcher';
import { DEFAULT_STATE, DEFAULT_STATS, FALLBACK_VERSIONS } from '../data/defaults';

interface ElectronAPI {
  isElectron?: boolean;
  window: {
    minimize: () => Promise<void>;
    maximize: () => Promise<boolean>;
    close: () => Promise<void>;
    hideToTray?: () => Promise<boolean>;
    showFromTray?: () => Promise<boolean>;
    isMaximized: () => Promise<boolean>;
    toggleDevTools?: () => Promise<boolean>;
    onMaximizedChange: (cb: (val: boolean) => void) => () => void;
  };
  tray?: {
    syncState: (snapshot: Record<string, unknown>) => void;
    onAction: (cb: (action: TrayAction) => void) => () => void;
  };
  system: {
    getInfo: (force?: boolean) => Promise<{
      platform: string;
      osRelease?: string;
      totalRamGb: number;
      appVersion?: string;
      defaultGameDir: string;
      javaInstallations: JavaRuntime[];
    }>;
    onJavaUpdated?: (cb: (list: JavaRuntime[]) => void) => () => void;
    pickJava: () => Promise<JavaRuntime | null>;
    pickDir: () => Promise<string | null>;
    pickExecutable?: () => Promise<string | null>;
    pickSkin: () => Promise<{ fileName: string; dataUrl: string } | null>;
    pickImage: () => Promise<{ fileName: string; dataUrl: string } | null>;
    readMediaAsDataUrl?: (url: string) => Promise<string | null>;
    pickMrpack: () => Promise<string | null>;
    pickAnyArchive: () => Promise<string | null>;
    saveExportFile: (defaultName: string) => Promise<string | null>;
    pickWorldArchive?: () => Promise<string | null>;
    pickWorldDir?: () => Promise<string | null>;
    pickServerJars?: () => Promise<string[]>;
    saveWorldBackup?: (defaultName: string) => Promise<string | null>;
    openPath: (targetPath: string) => Promise<boolean>;
    openExternal: (url: string) => Promise<boolean>;
  };
  store: {
    load: () => Promise<PersistedState | null>;
    save: (data: PersistedState) => Promise<boolean>;
  };
  auth: {
    elyby: (payload: { username: string; password: string; totp?: string }) => Promise<{
      ok: boolean;
      needs2fa?: boolean;
      error?: string;
      accessToken?: string;
      clientToken?: string;
      uuid?: string;
      username?: string;
    }>;
    microsoft: () => Promise<{
      ok: boolean;
      cancelled?: boolean;
      error?: string;
      username?: string;
      uuid?: string;
      mclcAuth?: Record<string, unknown>;
      refreshToken?: string;
    }>;
    microsoftRefresh: (payload: { refreshToken: string }) => Promise<{
      ok: boolean;
      error?: string;
      username?: string;
      uuid?: string;
      mclcAuth?: Record<string, unknown>;
      refreshToken?: string;
    }>;
    oauthCapabilities: () => Promise<{ microsoft: boolean; microsoftBrowser?: boolean; google: boolean }>;
    isOwnerSession?: () => Promise<boolean>;
    getOAuthConfig?: () => Promise<{
      googleClientId: string;
      hasGoogleSecret?: boolean;
      microsoftClientId: string;
    }>;
    saveOAuthConfig?: (payload: {
      googleClientId?: string;
      googleClientSecret?: string;
      microsoftClientId?: string;
    }) => Promise<unknown>;
    googleReeId: (payload?: { clientId?: string; clientSecret?: string; lang?: LanguageCode; forceConsent?: boolean }) => Promise<{
      ok: boolean;
      needsConfig?: boolean;
      driveGranted?: boolean;
      error?: string;
      username?: string;
      displayName?: string;
      avatarUrl?: string;
      email?: string;
      bio?: string;
      accessToken?: string;
      refreshToken?: string;
    }>;
    cloudSyncPull?: (payload: {
      provider: 'google';
      accessToken?: string;
      refreshToken?: string;
    }) => Promise<{
      ok: boolean;
      authExpired?: boolean;
      revoked?: boolean;
      missingBackup?: boolean;
      remoteId?: string;
      profile?: CloudSyncBundle | Partial<ReeIdProfile> | null;
      accessToken?: string;
      error?: string;
    }>;
    cloudSyncPush?: (payload: {
      provider: 'google';
      accessToken?: string;
      refreshToken?: string;
      remoteId?: string;
      profile: CloudSyncBundle | ReeIdProfile;
    }) => Promise<{
      ok: boolean;
      authExpired?: boolean;
      revoked?: boolean;
      remoteId?: string;
      accessToken?: string;
      error?: string;
    }>;
    cloudSyncDelete?: (payload: {
      provider: 'google';
      accessToken?: string;
      refreshToken?: string;
      remoteId?: string;
    }) => Promise<{
      ok: boolean;
      deleted?: number;
      error?: string;
    }>;
    createGrantCode?: (payload: {
      targetUsername?: string;
      customTag?: string;
      badges: string[];
    }) => Promise<string>;
    redeemGrantCode?: (payload: {
      code: string;
      currentUsername?: string;
    }) => Promise<{
      ok: boolean;
      payload?: {
        v: number;
        targetUsername?: string;
        customTag?: string;
        badges: string[];
        issuedBy: string;
        issuedAt: string;
      };
      errorRu?: string;
      errorUk?: string;
      errorEn?: string;
    }>;
    hasOwnerSigningKey?: () => Promise<boolean>;
    signAdminPayload?: (canonicalString: string) => Promise<string>;
    exportOwnerSigningKey?: (passphrase: string) => Promise<string>;
    importOwnerSigningKey?: (payload: { bundle: string; passphrase: string }) => Promise<boolean>;
  };
  mc: {
    fetchVersions: () => Promise<{ latest?: { release: string; snapshot: string }; versions: MojangVersion[] }>;
    fetchLoaderVersions: (payload: { loader: LoaderType; mcVersion: string }) => Promise<LoaderVersionOption[]>;
    fetchLoaderCompat: () => Promise<LoaderCompat>;
    installMrpack: (payload: {
      url?: string;
      localPath?: string;
      instanceId: string;
      gameDir: string;
      concurrency?: number;
    }) => Promise<{
      ok: boolean;
      name: string;
      version: string;
      loader: LoaderType;
      loaderVersion: string;
      filesCount: number;
    }>;
    launch: (payload: Record<string, unknown>) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
    kill: () => Promise<boolean>;
    listMods: (instanceDir: string) => Promise<InstalledMod[]>;
    toggleMod: (payload: { instanceDir: string; fileName: string }) => Promise<{ ok: boolean; fileName?: string }>;
    deleteMod: (payload: { instanceDir: string; fileName: string }) => Promise<{ ok: boolean }>;
    installMod: (payload: { instanceDir: string; url: string; fileName: string; source?: string; projectId?: string; title?: string; iconUrl?: string; modVersion?: string; mcVersion?: string; loader?: string; cfRequiredDeps?: string[] }) => Promise<{ ok: boolean; installedDeps?: { projectId?: string; fileName: string; title?: string }[] }>;
    deleteInstance?: (payload: { instanceId: string; gameDir?: string }) => Promise<{ ok: boolean; deleted?: boolean; error?: string }>;
    onProgress: (cb: (e: { task: number; total: number; type: string }) => void) => () => void;
    onLog: (cb: (e: { level: 'INFO' | 'WARN' | 'ERROR'; text: string }) => void) => () => void;
    onClose: (cb: (e: { code: number }) => void) => () => void;
  };
  horizon: {
    fetchReleases: (gameDir?: string) => Promise<HorizonReleaseInfo[]>;
    install: (payload: { tag?: string; downloadUrl?: string; gameDir?: string }) => Promise<{ ok: boolean; tag?: string; exePath?: string; error?: string }>;
    status: (gameDir?: string) => Promise<{ installedTags: string[]; latestTag: string | null }>;
    searchMods?: (payload: { query: string; projectType: 'mod' | 'shader' | 'resourcepack' | 'modpack'; mcVersion?: string }) => Promise<ModrinthHit[]>;
  };
  tools: {
    inspectInstance: (instanceDir: string) => Promise<InstanceInspection>;
    toggleAsset: (payload: { dir: string; fileName: string }) => Promise<{ ok: boolean; fileName?: string }>;
    deleteAsset: (payload: { dir: string; fileName: string }) => Promise<{ ok: boolean }>;
    deleteWorld: (payload: { instanceDir: string; worldName: string }) => Promise<{ ok: boolean }>;
    repairInstance: (payload: { instanceDir: string; version: string; loader?: LoaderType; javaPath?: string; gameDir?: string }) => Promise<{ ok: boolean; issuesFound: string[]; fixesApplied: string[] }>;
    prepareSandbox: (payload: { instanceDir: string; version: string }) => Promise<{ ok: boolean; worldFolder?: string; error?: string }>;
    scanJunk: (gameDir?: string) => Promise<JunkScanReport>;
    cleanJunk: (payload: { gameDir?: string; categories: string[] }) => Promise<{ ok: boolean; freedBytes: number; removedFiles: number }>;
    exportInstance: (payload: { instanceDir: string; instanceMeta: MinecraftInstance; destPath: string }) => Promise<{ ok: boolean; filesCount?: number; error?: string }>;
    importBundle: (payload: { url?: string; archivePath?: string; folderPath?: string; gameDir?: string; instanceId: string; concurrency?: number }) => Promise<{ ok: boolean; name?: string; version?: string; loader?: LoaderType; loaderVersion?: string; detectedSource?: string; filesCount?: number; error?: string }>;
    startLocalServer: (payload: { version: string; ramMb: number; gameDir?: string }) => Promise<{ ok: boolean; lanIp?: string; localAddress?: string; port?: number; error?: string }>;
    stopLocalServer: () => Promise<boolean>;
    fetchMicrosoftProfile: (payload: { accessToken?: string; refreshToken?: string }) => Promise<{
      ok: boolean;
      error?: string;
      id?: string;
      name?: string;
      skin?: { dataUrl: string; model: 'classic' | 'slim'; url: string } | null;
      skins?: { id?: string; name: string; dataUrl: string; model: 'classic' | 'slim'; url?: string; source?: string; active?: boolean }[];
      capes?: { id: string; alias: string; state: string; dataUrl: string; url: string }[];
      refreshedMclcAuth?: Record<string, unknown>;
    }>;
    setMicrosoftCape: (payload: { accessToken?: string; refreshToken?: string; capeId?: string }) => Promise<{ ok: boolean; error?: string }>;
    uploadMicrosoftSkin: (payload: { accessToken?: string; refreshToken?: string; dataUrl: string; variant: 'classic' | 'slim' }) => Promise<{ ok: boolean; error?: string }>;
    installPackFile: (payload: { instanceDir: string; subDir: string; url: string; fileName: string; source?: string; projectId?: string; title?: string; iconUrl?: string; modVersion?: string; mcVersion?: string; loader?: string }) => Promise<{ ok: boolean }>;
    snapshotInstanceForCloud?: (payload: {
      gameDir?: string;
      instanceDir?: string;
      instanceMeta: MinecraftInstance;
    }) => Promise<{ ok: boolean; archive?: CloudArchivedInstance; error?: string }>;
    restoreInstanceFromCloud?: (payload: {
      gameDir?: string;
      instanceId?: string;
      archive: CloudArchivedInstance;
    }) => Promise<{ ok: boolean; instanceId?: string; restoredCount?: number; failedItems?: string[]; error?: string }>;
    uploadWorldToCloud?: (payload: {
      gameDir?: string;
      instanceDir?: string;
      instanceMeta: MinecraftInstance;
      worldName: string;
      mirrors: ReeCloudSyncMeta[];
      existingRecord?: CloudWorldRecord;
    }) => Promise<{
      ok: boolean;
      record?: CloudWorldRecord;
      okProviders?: ('google')[];
      authExpiredProviders?: ('google')[];
      updatedMirrors?: { google?: ReeCloudSyncMeta };
      error?: string;
    }>;
    syncInstanceWorldsToCloud?: (payload: {
      gameDir?: string;
      instanceDir?: string;
      instanceMeta: MinecraftInstance;
      mirrors: ReeCloudSyncMeta[];
      existingWorlds?: CloudWorldRecord[];
    }) => Promise<{
      ok: boolean;
      uploadedRecords: CloudWorldRecord[];
      failedWorlds: { worldName: string; error: string }[];
      okProviders?: ('google')[];
      authExpiredProviders?: ('google')[];
      updatedMirrors?: { google?: ReeCloudSyncMeta };
    }>;
    restoreWorldFromCloud?: (payload: {
      gameDir?: string;
      targetInstanceDir?: string;
      targetInstanceId?: string;
      targetWorldName?: string;
      record: CloudWorldRecord;
      mirrors: ReeCloudSyncMeta[];
    }) => Promise<{ ok: boolean; worldName?: string; error?: string }>;
    deleteWorldFromCloud?: (payload: {
      record: CloudWorldRecord;
      mirrors: ReeCloudSyncMeta[];
    }) => Promise<{ ok: boolean }>;
    searchCurseForge?: (payload: { query: string; projectType: 'mod' | 'shader' | 'resourcepack' | 'modpack'; mcVersion?: string; loader?: string; offset?: number }) => Promise<ModrinthHit[]>;
    resolveCurseForgeFile?: (payload: { modId: string; mcVersion?: string; loader?: string; projectType?: 'mod' | 'shader' | 'resourcepack' | 'modpack' }) => Promise<{ url: string; fileName: string; versionNumber?: string; requiredDeps?: string[] } | null>;
    translateTexts?: (payload: { texts: string[]; targetLang: string }) => Promise<{ ok: boolean; translations: Record<string, string> }>;
    ensureDependencies?: (payload: { instanceDir: string; mcVersion?: string; loader?: string; initialCfDeps?: string[] }) => Promise<{ ok: boolean; installedDeps: { projectId?: string; fileName: string; title?: string }[]; checkedCount?: number }>;
    publishPublicSkin?: (payload: { dataUrl: string; variant: 'classic' | 'slim' }) => Promise<{
      ok: boolean;
      textureUrl?: string;
      skinCommand?: string;
      error?: string;
    }>;
    boostInstanceFps?: (payload: { instanceDir: string; version: string; loader: LoaderType }) => Promise<{
      ok: boolean;
      installed: string[];
      skipped: string[];
      error?: string;
    }>;
    installPvpPack?: (payload: { instanceDir: string; version: string; loader: LoaderType; modules?: string[] }) => Promise<{
      ok: boolean;
      installed: string[];
      skipped: string[];
      error?: string;
    }>;
    diagnoseCrash?: (payload: { instanceDir?: string; rawLogs?: string }) => Promise<{
      ok: boolean;
      issues: { id: string; titleRu: string; titleUk: string; titleEn: string; adviceRu: string; adviceUk: string; adviceEn: string; autoFixable: boolean }[];
    }>;
    syncGameOptions?: (payload: { gameDir?: string; sourceInstanceDir?: string; targetInstanceDir?: string }) => Promise<{
      ok: boolean;
      updatedCount: number;
      keysCount?: number;
    }>;
    upsertInstanceServer?: (payload: { instanceDir: string; name: string; ip: string }) => Promise<{
      ok: boolean;
      count?: number;
      ip?: string;
      error?: string;
    }>;
    reconcileInstanceMods?: (payload: { instanceDir: string; desiredFileNames: string[]; desiredProjectIds?: string[] }) => Promise<{
      ok: boolean;
      removedCount: number;
      removedFiles: string[];
    }>;
    onServerLog: (cb: (e: { level: 'INFO' | 'WARN' | 'ERROR'; text: string }) => void) => () => void;
    onServerStatus: (cb: (e: { running: boolean; ready?: boolean; address?: string; serverId?: string; port?: number }) => void) => () => void;
  };
  bedrock?: {
    fetchVersions?: () => Promise<BedrockVersionItem[]>;
    getStatus: () => Promise<{
      installed: boolean;
      version: string;
      previewInstalled: boolean;
      previewVersion: string;
      xboxExePath?: string;
      comMojangPath: string;
      comMojangExists?: boolean;
      note?: string;
    }>;
    installVersion?: (payload: { versionId: string; uuid?: string; gameDir?: string }) => Promise<{
      ok: boolean;
      version?: string;
      appxPath?: string;
      error?: string;
    }>;
    launch: (payload: { channel?: 'release' | 'preview'; mode?: 'official' | 'custom'; customExePath?: string; serverAddress?: string }) => Promise<{
      ok: boolean;
      error?: string;
    }>;
  };
  server?: {
    inspect: (payload: { serverId: string; software: ServerSoftware; gameDir?: string }) => Promise<{
      serverDir: string;
      addonsSubDir: 'plugins' | 'mods';
      addonsDir: string;
      addons: InstalledMod[];
      properties: Record<string, string>;
      worlds: { name: string; path: string; sizeBytes: number }[];
      soloWorlds: { instanceId: string; name: string; path: string }[];
      ops: { uuid?: string; name: string; level?: number }[];
      whitelist: { uuid?: string; name: string }[];
      installed: boolean;
    }>;
    saveProperties: (payload: { serverId: string; gameDir?: string; properties: Record<string, string> }) => Promise<{ ok: boolean; properties: Record<string, string> }>;
    importWorld: (payload: { serverId: string; gameDir?: string; archivePath?: string; folderPath?: string }) => Promise<{ ok: boolean; worldName?: string }>;
    installWorldUrl?: (payload: { serverId: string; gameDir?: string; url: string; fileName: string; mode?: 'auto' | 'datapack' | 'plugin' }) => Promise<{ ok: boolean; worldName?: string; kind?: string }>;
    backupWorld: (payload: { serverId: string; gameDir?: string; destZipPath: string }) => Promise<{ ok: boolean; destZipPath: string }>;
    resetWorld: (payload: { serverId: string; gameDir?: string }) => Promise<{ ok: boolean }>;
    installLocalAddons: (payload: { serverId: string; software: ServerSoftware; gameDir?: string; filePaths: string[] }) => Promise<{ ok: boolean; count: number }>;
    installAddonUrl: (payload: { serverId: string; software: ServerSoftware; gameDir?: string; url: string; fileName: string; source?: string; projectId?: string; title?: string; iconUrl?: string; modVersion?: string; mcVersion?: string }) => Promise<{ ok: boolean; dest: string }>;
    toggleAddon: (payload: { serverId: string; software: ServerSoftware; gameDir?: string; fileName: string }) => Promise<{ ok: boolean; fileName?: string }>;
    deleteAddon: (payload: { serverId: string; software: ServerSoftware; gameDir?: string; fileName: string }) => Promise<{ ok: boolean }>;
    start: (payload: {
      serverId: string;
      software: ServerSoftware;
      version: string;
      port: number;
      ramMb: number;
      onlineMode: boolean;
      motd?: string;
      gameDir?: string;
    }) => Promise<{ lanIp?: string; localAddress?: string; port?: number; serverId?: string; error?: string }>;
    stop: () => Promise<boolean>;
    command: (cmd: string) => Promise<boolean>;
    status: () => Promise<{ running: boolean; ready?: boolean; serverId?: string; address?: string; port?: number }>;
    waitReady?: (payload?: { timeoutMs?: number; serverId?: string }) => Promise<{ ok: boolean; ready?: boolean; address?: string; port?: number; serverId?: string; error?: string }>;
    deleteDir: (payload: { serverId: string; gameDir?: string }) => Promise<{ ok: boolean }>;
    startTunnel: (payload: { port: number; gameDir?: string; mode?: 'pinggy' | 'playit' }) => Promise<{
      ok: boolean;
      directAddress?: string;
      domainAddress?: string;
      claimUrl?: string;
      mode?: string;
      localPort?: number;
      running?: boolean;
      error?: string;
    }>;
    prepareSkinSupport?: (payload: { serverId: string; software: ServerSoftware; version: string; gameDir?: string }) => Promise<{ ok: boolean }>;
    syncClientModpack?: (payload: { serverId: string; software: ServerSoftware; gameDir?: string; instanceId: string }) => Promise<{ ok: boolean; copiedCount: number; fileNames: string[]; error?: string }>;
    stopTunnel: () => Promise<boolean>;
    tunnelStatus: () => Promise<{ running: boolean; directAddress?: string; domainAddress?: string; localPort?: number }>;
    onTunnelStatus: (cb: (st: { running: boolean; directAddress?: string; domainAddress?: string; localPort?: number }) => void) => () => void;
  };
  updates?: {
    checkGithub: (payload: { repo?: string }) => Promise<{
      ok: boolean;
      error?: string;
      release: {
        version: string;
        title?: string;
        notes?: string;
        downloadUrl?: string;
        releaseUrl?: string;
        publishedAt?: string;
      } | null;
    }>;
    downloadAndInstall: (payload: { url: string; version?: string }) => Promise<{ ok: boolean; error?: string }>;
    onProgress: (cb: (p: { percent: number; receivedMb: number; totalMb: number }) => void) => () => void;
  };
  economy?: {
    workerCall: (payload: {
      endpoint: string;
      method?: 'GET' | 'POST';
      body?: unknown;
      authToken?: string;
    }) => Promise<{ ok: boolean; status: number; data: unknown }>;
    onVersionBlocked?: (cb: (minVersion: string) => void) => () => void;
  };
  overlay?: {
    showDm: (payload: {
      peer: string;
      displayName?: string;
      avatarUrl?: string;
      preview: string;
      badge?: string;
      durationMs?: number;
      lang?: string;
      surfaceTheme?: string;
      accentTheme?: string;
    }) => Promise<{ ok: boolean }>;
    hideDm: () => Promise<{ ok: boolean }>;
    showCall: (payload: {
      from: string;
      displayName?: string;
      avatarUrl?: string;
      video: boolean;
      callId: string;
      lang?: string;
      surfaceTheme?: string;
      accentTheme?: string;
    }) => Promise<{ ok: boolean }>;
    hideCall: () => Promise<{ ok: boolean }>;
    setHotkey: (payload: { hotkey: string }) => Promise<{ ok: boolean; hotkey?: string; error?: string }>;
    onAction: (cb: (ev: { action: string; peer?: string; callId?: string }) => void) => () => void;
  };
}

declare global {
  interface Window {
    obsidianAPI?: ElectronAPI;
  }
}

const STORAGE_KEY = 'reit_launcher_state_v2';
const MODS_STORAGE_KEY = 'reit_launcher_mods_v2';

let lastLocalEditIso = '';
const lastLocalEditByAccount = new Map<string, string>();

export function getLastLocalEditIso(accountKey?: string | null): string {
  const cleanKey = String(accountKey || '').trim().toLowerCase();
  if (cleanKey) {
    return lastLocalEditByAccount.get(cleanKey) || '';
  }
  return lastLocalEditIso;
}

export function setLastLocalEditIso(iso: string, accountKey?: string | null): void {
  const cleanIso = iso || '';
  lastLocalEditIso = cleanIso;
  const cleanKey = String(accountKey || '').trim().toLowerCase();
  if (cleanKey) {
    if (cleanIso) lastLocalEditByAccount.set(cleanKey, cleanIso);
    else lastLocalEditByAccount.delete(cleanKey);
  }
}

export function clearAllLocalEditTimestamps(): void {
  lastLocalEditIso = '';
  lastLocalEditByAccount.clear();
}

export function isHiddenSystemMod(name?: string | null): boolean {
  const base = String(name || '')
    .split(/[\\/]/)
    .pop()!
    .replace(/\.disabled$/i, '')
    .trim();
  return /skins?restorer/i.test(base) || /^reit-skin-cape-pack(\.zip)?$/i.test(base);
}

function getBrowserModsMap(): Record<string, InstalledMod[]> {
  try {
    const raw = localStorage.getItem(MODS_STORAGE_KEY);
    if (raw) return JSON.parse(raw) as Record<string, InstalledMod[]>;
  } catch {
    // ignore
  }
  return {};
}

function saveBrowserModsMap(map: Record<string, InstalledMod[]>) {
  try {
    localStorage.setItem(MODS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export const isElectronEnv = () => Boolean(window.obsidianAPI?.isElectron);

function hydrateLoadedState(raw: Partial<PersistedState>): PersistedState {
  lastLocalEditIso = typeof raw.updatedAt === 'string' ? raw.updatedAt : '';
  const activeKey = (raw.reeId?.accountKey || raw.reeId?.username || '').trim().toLowerCase();
  if (lastLocalEditIso && activeKey) {
    lastLocalEditByAccount.set(activeKey, lastLocalEditIso);
  }
  const mergedSettings = {
    ...DEFAULT_STATE.settings,
    ...(raw.settings || {}),
    fun: { ...DEFAULT_STATE.settings.fun, ...(raw.settings?.fun || {}) }
  };
  if (mergedSettings.trayLaunchMigrated !== true) {
    mergedSettings.closeOnLaunch = true;
    mergedSettings.restoreOnGameExit = true;
    mergedSettings.trayLaunchMigrated = true;
  }
  return {
    ...DEFAULT_STATE,
    ...raw,
    settings: mergedSettings,
    onboardingCompleted: Boolean(raw.onboardingCompleted),
    accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
    friends: Array.isArray(raw.friends) ? raw.friends : [],
    blockedUsers: Array.isArray(raw.blockedUsers) ? raw.blockedUsers : [],
    removedFriends: raw.removedFriends && typeof raw.removedFriends === 'object' ? raw.removedFriends : {},
    hostedServers: Array.isArray(raw.hostedServers) ? raw.hostedServers : [],
    archivedInstances: Array.isArray(raw.archivedInstances) ? raw.archivedInstances : [],
    cloudWorlds: Array.isArray(raw.cloudWorlds) ? raw.cloudWorlds : [],
    servers: Array.isArray(raw.servers) ? raw.servers : [],
    savedSkins: Array.isArray(raw.savedSkins) ? raw.savedSkins : [],
    savedCapes: Array.isArray(raw.savedCapes) ? raw.savedCapes : [],
    reeId: raw.reeId || null,
    reeIdVault: raw.reeIdVault && typeof raw.reeIdVault === 'object' ? raw.reeIdVault : {},
    stats: { ...DEFAULT_STATS, ...(raw.stats || {}) }
  };
}

export async function loadPersistedState(): Promise<PersistedState> {
  if (window.obsidianAPI) {
    const saved = await window.obsidianAPI.store.load();
    if (saved && typeof saved === 'object' && Array.isArray(saved.instances)) {
      return hydrateLoadedState(saved);
    }
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedState;
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.instances)) {
        return hydrateLoadedState(parsed);
      }
    }
  } catch {
    // ignore
  }
  return DEFAULT_STATE;
}

export async function savePersistedState(state: PersistedState): Promise<void> {
  const accEditIso = getLastLocalEditIso(state.reeId?.accountKey || state.reeId?.username || undefined);
  const payload: PersistedState = accEditIso
    ? { ...state, updatedAt: accEditIso }
    : state;
  if (window.obsidianAPI) {
    await window.obsidianAPI.store.save(payload);
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (err) {
    console.warn('[Reit] Failed to persist state to localStorage (quota exceeded?):', err);
  }
}

export async function getSystemInfo(force = false) {
  if (window.obsidianAPI) {
    return window.obsidianAPI.system.getInfo(force);
  }
  return {
    platform: 'win32',
    totalRamGb: 16,
    appVersion: '1.0.0',
    defaultGameDir: DEFAULT_STATE.settings.gameDir,
    javaInstallations: [] as JavaRuntime[]
  };
}

const VERSIONS_CACHE_KEY = 'reit_versions_cache_v1';
const COMPAT_CACHE_KEY = 'reit_compat_cache_v1';
const META_CACHE_TTL_MS = 30 * 60 * 1000;

export async function fetchMojangVersions(): Promise<MojangVersion[]> {
  try {
    const raw = localStorage.getItem(VERSIONS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts: number; versions: MojangVersion[] };
      if (parsed?.versions?.length && Date.now() - (parsed.ts || 0) < META_CACHE_TTL_MS) {
        return parsed.versions;
      }
    }
  } catch {
    // ignore cache error
  }

  let result: MojangVersion[] | null = null;
  if (window.obsidianAPI) {
    try {
      const res = await window.obsidianAPI.mc.fetchVersions();
      if (res?.versions?.length) result = res.versions;
    } catch {
      // fall through
    }
  }
  if (!result) {
    try {
      const resp = await fetch('https://piston-meta.mojang.com/mc/game/version_manifest_v2.json');
      if (resp.ok) {
        const data = await resp.json();
        if (Array.isArray(data.versions) && data.versions.length > 0) {
          result = data.versions as MojangVersion[];
        }
      }
    } catch {
      // offline fallback
    }
  }

  if (result?.length) {
    try {
      localStorage.setItem(VERSIONS_CACHE_KEY, JSON.stringify({ ts: Date.now(), versions: result }));
    } catch {
      // ignore
    }
    return result;
  }

  try {
    const stale = localStorage.getItem(VERSIONS_CACHE_KEY);
    if (stale) {
      const parsed = JSON.parse(stale) as { versions?: MojangVersion[] };
      if (parsed?.versions?.length) return parsed.versions;
    }
  } catch {
    // ignore
  }
  return FALLBACK_VERSIONS;
}

export async function fetchLoaderCompat(): Promise<LoaderCompat> {
  try {
    const raw = localStorage.getItem(COMPAT_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts: number; compat: LoaderCompat };
      if (parsed?.compat && Date.now() - (parsed.ts || 0) < META_CACHE_TTL_MS) {
        return parsed.compat;
      }
    }
  } catch {
    // ignore
  }

  let compat: LoaderCompat | null = null;
  if (window.obsidianAPI) {
    try {
      compat = await window.obsidianAPI.mc.fetchLoaderCompat();
    } catch {
      // fall through
    }
  }
  if (!compat) {
    const safeJson = async (url: string) => {
      try {
        const r = await fetch(url);
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    };
    const [fabricRaw, quiltRaw, forgeRaw] = await Promise.all([
      safeJson('https://meta.fabricmc.net/v2/versions/game'),
      safeJson('https://meta.quiltmc.org/v3/versions/game'),
      safeJson('https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json')
    ]);
    const fabric = Array.isArray(fabricRaw)
      ? fabricRaw.map((x: { version?: string }) => x.version || '').filter(Boolean)
      : [];
    const quilt = Array.isArray(quiltRaw)
      ? quiltRaw.map((x: { version?: string }) => x.version || '').filter(Boolean)
      : [];
    const forgeSet = new Set<string>();
    for (const k of Object.keys(forgeRaw?.promos || {})) {
      const idx = k.lastIndexOf('-');
      if (idx > 0) forgeSet.add(k.slice(0, idx));
    }
    compat = { fabric, quilt, forge: Array.from(forgeSet), neoforge: [] };
  }

  const hasAnyCompat =
    compat.fabric.length > 0 ||
    compat.quilt.length > 0 ||
    compat.forge.length > 0 ||
    compat.neoforge.length > 0;
  if (hasAnyCompat) {
    try {
      localStorage.setItem(COMPAT_CACHE_KEY, JSON.stringify({ ts: Date.now(), compat }));
    } catch {
      // ignore
    }
  }
  return compat;
}

export function getAvailableLoaders(mcVersion: string, compat: LoaderCompat | null): LoaderType[] {
  const out: LoaderType[] = ['vanilla'];
  if (!mcVersion) return out;

  const parts = mcVersion.split('.');
  const isOneDot = parts[0] === '1' && parts.length >= 2 && !Number.isNaN(Number(parts[1]));
  const major = Number(parts[0] || 0);
  const minor = isOneDot ? Number(parts[1]) : 0;
  const patch = isOneDot && parts[2] ? Number(parts[2]) : 0;

  if (mcVersion === '26.3' || major >= 26) {
    out.push('horizon');
  }

  if (compat && compat.fabric.length > 0) {
    if (compat.fabric.includes(mcVersion)) out.push('fabric');
  } else if (isOneDot && minor >= 14) {
    out.push('fabric');
  }

  if (compat && compat.quilt.length > 0) {
    if (compat.quilt.includes(mcVersion)) out.push('quilt');
  } else if (isOneDot && minor >= 14) {
    out.push('quilt');
  }

  if (compat && compat.forge.length > 0) {
    if (compat.forge.includes(mcVersion)) out.push('forge');
  } else if (isOneDot && (minor > 5 || (minor === 5 && patch >= 2))) {
    out.push('forge');
  }

  if (compat && compat.neoforge.length > 0) {
    if (compat.neoforge.includes(mcVersion)) out.push('neoforge');
  } else if (isOneDot && (minor > 20 || (minor === 20 && patch >= 2))) {
    out.push('neoforge');
  }

  return out;
}

export async function fetchLoaderVersions(
  loader: LoaderType,
  mcVersion: string
): Promise<LoaderVersionOption[]> {
  if (loader === 'vanilla' || !mcVersion) return [];
  if (window.obsidianAPI) {
    try {
      return await window.obsidianAPI.mc.fetchLoaderVersions({ loader, mcVersion });
    } catch {
      return [];
    }
  }
  try {
    if (loader === 'fabric') {
      const r = await fetch(`https://meta.fabricmc.net/v2/versions/loader/${encodeURIComponent(mcVersion)}`);
      if (!r.ok) return [];
      const arr = await r.json();
      return (arr || []).map((x: { loader?: { version?: string; stable?: boolean } }) => ({
        version: x.loader?.version || '',
        stable: Boolean(x.loader?.stable)
      })).filter((x: LoaderVersionOption) => Boolean(x.version));
    }
    if (loader === 'quilt') {
      const r = await fetch(`https://meta.quiltmc.org/v3/versions/loader/${encodeURIComponent(mcVersion)}`);
      if (!r.ok) return [];
      const arr = await r.json();
      return (arr || []).map((x: { loader?: { version?: string } }) => ({
        version: x.loader?.version || '',
        stable: !String(x.loader?.version || '').includes('beta')
      })).filter((x: LoaderVersionOption) => Boolean(x.version));
    }
  } catch {
    return [];
  }
  return [];
}

export async function searchHorizonMods(params: {
  query: string;
  projectType: 'mod' | 'shader' | 'resourcepack' | 'modpack';
  mcVersion?: string;
}): Promise<ModrinthHit[]> {
  if (window.obsidianAPI?.horizon?.searchMods) {
    return window.obsidianAPI.horizon.searchMods({
      query: params.query || '',
      projectType: params.projectType,
      mcVersion: params.mcVersion
    });
  }
  return [];
}

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  і: 'i', ї: 'yi', є: 'ye', ґ: 'g'
};

const CYR_MOD_ALIASES: [string, string][] = [
  ['тин', 'tinkers'],
  ['тинк', 'tinkers'],
  ['айрон', 'iron'],
  ['желез', 'iron'],
  ['жеі', 'jei'],
  ['джеи', 'jei'],
  ['опти', 'opti'],
  ['соди', 'sodium'],
  ['литий', 'lithium'],
  ['лити', 'lithium'],
  ['фарм', 'farmers'],
  ['криейт', 'create'],
  ['креат', 'create'],
  ['сумер', 'twilight'],
  ['твайл', 'twilight'],
  ['карт', 'journeymap'],
  ['миник', 'xaero'],
  ['шейд', 'iris'],
  ['голосо', 'voice'],
  ['войс', 'voice'],
  ['мекан', 'mekanism'],
  ['маус', 'mousetweaks'],
  ['мышь', 'mousetweaks'],
  ['сундук', 'chest'],
  ['рюкз', 'backpack'],
  ['бекп', 'backpack'],
  ['веи', 'waystones'],
  ['вей', 'waystones'],
  ['эпл', 'appleskin'],
  ['яблок', 'appleskin']
];

function transliterateRuUk(input: string): string {
  return Array.from(input.toLowerCase())
    .map((ch) => CYR_TO_LAT[ch] ?? ch)
    .join('');
}

export function expandModSearchPrefixes(rawQuery: string): string[] {
  const q = rawQuery.trim();
  if (!q) return [''];
  const lower = q.toLowerCase();
  const list: string[] = [q];
  if (/[а-яёіїєґ]/i.test(lower)) {
    const tr = transliterateRuUk(lower);
    if (tr && !list.includes(tr)) list.push(tr);
    for (const [prefix, eng] of CYR_MOD_ALIASES) {
      if (lower.startsWith(prefix) || prefix.startsWith(lower)) {
        if (!list.includes(eng)) list.push(eng);
      }
    }
    if (tr === 'ti' || tr === 'tin') {
      if (!list.includes('tinkers')) list.push('tinkers');
    } else if (tr.startsWith('k')) {
      const cAlt = `c${tr.slice(1)}`;
      if (!list.includes(cAlt)) list.push(cAlt);
    } else if (tr.startsWith('s')) {
      const cAlt = `c${tr.slice(1)}`;
      if (!list.includes(cAlt)) list.push(cAlt);
    }
  }
  return list.slice(0, 3);
}

export function rankModHitsByPrefix<T extends { title: string; slug?: string; downloads?: number }>(
  hits: T[],
  rawQuery: string
): T[] {
  const prefixes = expandModSearchPrefixes(rawQuery)
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  if (prefixes.length === 0) return hits;

  const scoreHit = (h: T): number => {
    const title = String(h.title || '').toLowerCase();
    const slug = String(h.slug || '').toLowerCase();
    const words = title.split(/[\s\-_:()[\]/]+/).filter(Boolean);
    let best = 0;
    for (const p of prefixes) {
      if (title.startsWith(p) || slug.startsWith(p)) best = Math.max(best, 5);
      else if (words.some((w) => w.startsWith(p))) best = Math.max(best, 4);
      else if (title.includes(p) || slug.includes(p)) best = Math.max(best, 2);
    }
    return best;
  };

  return [...hits].sort((a, b) => {
    const sa = scoreHit(a);
    const sb = scoreHit(b);
    if (sb !== sa) return sb - sa;
    return (b.downloads || 0) - (a.downloads || 0);
  });
}

export async function searchModrinth(params: {
  query: string;
  projectType: 'mod' | 'plugin' | 'shader' | 'resourcepack' | 'modpack' | 'datapack';
  category?: string;
  loader?: string;
  mcVersion?: string;
  offset?: number;
  limit?: number;
}): Promise<ModrinthHit[]> {
  // Vanilla, Horizon (Rust), and Bedrock profiles never run Modrinth Java .jar mods
  if (
    params.projectType === 'mod' &&
    (params.loader === 'vanilla' || params.loader === 'horizon' || params.loader === 'bedrock')
  ) {
    return [];
  }

  const facets: string[][] = [[`project_type:${params.projectType}`]];
  if (params.category && params.category !== 'all') {
    facets.push([`categories:${params.category}`]);
  }
  if ((params.projectType === 'mod' || params.projectType === 'plugin') && params.loader && params.loader !== 'vanilla') {
    if (params.loader === 'quilt') {
      facets.push(['categories:quilt', 'categories:fabric']);
    } else {
      facets.push([`categories:${params.loader}`]);
    }
  }
  if (params.mcVersion) {
    facets.push([`versions:${params.mcVersion}`]);
  }

  const offset = Math.max(0, Math.floor(Number(params.offset) || 0));
  const limit = Math.max(1, Math.min(50, Math.floor(Number(params.limit) || 24)));
  const cleanQuery = params.query.trim();
  const variants = cleanQuery && offset === 0 ? expandModSearchPrefixes(cleanQuery) : [cleanQuery];
  const primaryQuery = variants[1] || variants[0] || '';

  const runFetch = async (qStr: string, idxMode: 'downloads' | 'relevance') => {
    const qs = new URLSearchParams({
      query: qStr,
      limit: String(limit),
      offset: String(offset),
      index: idxMode,
      facets: JSON.stringify(facets)
    });
    const resp = await fetch(`https://api.modrinth.com/v2/search?${qs.toString()}`);
    if (!resp.ok) {
      throw new Error(`Modrinth HTTP ${resp.status}`);
    }
    const data = await resp.json();
    return ((data.hits || []) as ModrinthHit[]).map((h) => ({ ...h, source: 'modrinth' as const }));
  };

  let combined: ModrinthHit[] = [];
  if (cleanQuery && offset === 0) {
    const reqs: Promise<ModrinthHit[]>[] = [runFetch(primaryQuery, 'downloads')];
    if (primaryQuery.length <= 8) reqs.push(runFetch(primaryQuery, 'relevance'));
    for (const extra of variants.slice(0, 3)) {
      if (extra !== primaryQuery) reqs.push(runFetch(extra, 'downloads'));
    }
    const settled = await Promise.allSettled(reqs);
    const byId = new Map<string, ModrinthHit>();
    for (const res of settled) {
      if (res.status !== 'fulfilled') continue;
      for (const h of res.value) {
        if (!byId.has(h.project_id)) byId.set(h.project_id, h);
      }
    }
    if (byId.size === 0) {
      const firstErr = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (firstErr) throw firstErr.reason;
    }
    combined = rankModHitsByPrefix(Array.from(byId.values()), cleanQuery);
  } else {
    combined = await runFetch(primaryQuery, 'downloads');
  }

  return combined;
}

export async function searchCurseForge(params: {
  query: string;
  projectType: 'mod' | 'shader' | 'resourcepack' | 'modpack';
  mcVersion?: string;
  loader?: string;
  offset?: number;
}): Promise<ModrinthHit[]> {
  if (
    params.projectType === 'mod' &&
    (params.loader === 'vanilla' || params.loader === 'horizon' || params.loader === 'bedrock')
  ) {
    return [];
  }
  const cleanQ = (params.query || '').trim();
  const variants = cleanQ ? expandModSearchPrefixes(cleanQ) : [''];
  const cfQuery = variants[1] || variants[0] || '';
  if (window.obsidianAPI?.tools?.searchCurseForge) {
    const raw = await window.obsidianAPI.tools.searchCurseForge({
      query: cfQuery,
      projectType: params.projectType,
      mcVersion: params.mcVersion,
      loader: params.loader,
      offset: params.offset
    });
    return cleanQ ? rankModHitsByPrefix(raw, cleanQ) : raw;
  }
  return [];
}

export async function installAssetToInstance(
  baseGameDir: string,
  instance: MinecraftInstance,
  subDir: 'mods' | 'resourcepacks' | 'shaderpacks',
  file: { url: string; fileName: string; source?: string; projectId?: string; title?: string; iconUrl?: string; modVersion?: string; mcVersion?: string; loader?: string; cfRequiredDeps?: string[] }
): Promise<{ installedDeps: { projectId?: string; fileName: string; title?: string }[] }> {
  if (subDir === 'mods') {
    return installModToInstance(baseGameDir, instance, file);
  }
  if (window.obsidianAPI) {
    const res = await window.obsidianAPI.tools.installPackFile({
      instanceDir: getInstanceDir(baseGameDir, instance),
      subDir,
      url: file.url,
      fileName: file.fileName,
      source: file.source,
      projectId: file.projectId,
      title: file.title,
      iconUrl: file.iconUrl,
      modVersion: file.modVersion,
      mcVersion: file.mcVersion,
      loader: file.loader
    });
    if (res && (res as { ok?: boolean; error?: string }).ok === false) {
      throw new Error((res as { error?: string }).error || `Failed to install ${file.fileName}`);
    }
  }
  return { installedDeps: [] };
}

export async function resolveModrinthFile(
  projectId: string,
  mcVersion?: string,
  loader?: string
): Promise<{ url: string; fileName: string; versionNumber?: string; gameVersions?: string[]; loaders?: string[] } | null> {
  const qs = new URLSearchParams();
  if (loader && loader !== 'vanilla') {
    qs.set('loaders', JSON.stringify([loader]));
  }
  if (mcVersion) {
    qs.set('game_versions', JSON.stringify([mcVersion]));
  }

  const resp = await fetch(`https://api.modrinth.com/v2/project/${encodeURIComponent(projectId)}/version?${qs.toString()}`);
  const list = resp.ok ? await resp.json() : [];
  if (!Array.isArray(list) || list.length === 0) return null;

  const first = list[0];
  const file = (first.files || []).find((f: { primary?: boolean }) => f.primary) || first.files?.[0];
  if (!file?.url || !file?.filename) return null;
  return {
    url: file.url,
    fileName: file.filename,
    versionNumber: first.version_number,
    gameVersions: first.game_versions,
    loaders: first.loaders
  };
}

export async function installCurseForgePackArchive(params: {
  url: string;
  instanceId: string;
  gameDir: string;
  concurrency?: number;
}) {
  if (window.obsidianAPI?.tools?.importBundle) {
    return window.obsidianAPI.tools.importBundle({
      url: params.url,
      instanceId: params.instanceId,
      gameDir: params.gameDir,
      concurrency: params.concurrency
    });
  }
  return {
    ok: false,
    error: 'Desktop app required'
  };
}

export async function installMrpackArchive(params: {
  url?: string;
  localPath?: string;
  instanceId: string;
  gameDir: string;
  concurrency?: number;
}) {
  if (window.obsidianAPI) {
    return window.obsidianAPI.mc.installMrpack(params);
  }
  return {
    ok: true,
    name: params.instanceId,
    version: '1.21.1',
    loader: 'fabric' as LoaderType,
    loaderVersion: '',
    filesCount: 12
  };
}

export async function authenticateElyBy(params: {
  username: string;
  password: string;
  totp?: string;
}) {
  if (window.obsidianAPI) {
    return window.obsidianAPI.auth.elyby(params);
  }
  return {
    ok: false,
    error: 'Авторизация Ely.by доступна в десктопном приложении ReitLauncher.exe'
  };
}

export async function authenticateMicrosoft() {
  if (window.obsidianAPI) {
    return window.obsidianAPI.auth.microsoft();
  }
  return {
    ok: false,
    error: 'Вход через Microsoft доступен в десктопном приложении ReitLauncher.exe'
  };
}

export async function getOAuthCapabilities(): Promise<{ microsoft: boolean; microsoftBrowser?: boolean; google: boolean }> {
  if (window.obsidianAPI?.auth?.oauthCapabilities) {
    try {
      return await window.obsidianAPI.auth.oauthCapabilities();
    } catch {
      return { microsoft: true, google: false };
    }
  }
  return { microsoft: true, google: false };
}

export async function authenticateGoogleReeId(clientId?: string, lang?: LanguageCode, forceConsent?: boolean) {
  if (window.obsidianAPI) {
    return window.obsidianAPI.auth.googleReeId({
      ...(clientId ? { clientId } : {}),
      ...(lang ? { lang } : {}),
      ...(forceConsent ? { forceConsent: true } : {})
    });
  }
  return {
    ok: false,
    error: 'Google OAuth доступен в десктопном приложении ReitLauncher.exe'
  };
}

export async function fetchMicrosoftSkinAndCapes(payload: { accessToken?: string; refreshToken?: string }) {
  if (window.obsidianAPI?.tools?.fetchMicrosoftProfile) {
    return window.obsidianAPI.tools.fetchMicrosoftProfile(payload);
  }
  return { ok: false, error: 'Desktop app required' };
}

export async function activateMicrosoftCape(payload: { accessToken?: string; refreshToken?: string; capeId?: string }) {
  if (window.obsidianAPI?.tools?.setMicrosoftCape) {
    return window.obsidianAPI.tools.setMicrosoftCape(payload);
  }
  return { ok: false, error: 'Desktop app required' };
}

export async function cloudPullReeId(payload: {
  provider: 'google';
  accessToken?: string;
  refreshToken?: string;
}) {
  if (window.obsidianAPI?.auth?.cloudSyncPull) {
    return window.obsidianAPI.auth.cloudSyncPull(payload);
  }
  return { ok: false, error: 'Cloud sync requires ReitLauncher.exe' };
}

export async function cloudPushReeId(payload: {
  provider: 'google';
  accessToken?: string;
  refreshToken?: string;
  remoteId?: string;
  profile: CloudSyncBundle | ReeIdProfile;
}) {
  if (window.obsidianAPI?.auth?.cloudSyncPush) {
    return window.obsidianAPI.auth.cloudSyncPush(payload);
  }
  return { ok: false, error: 'Cloud sync requires ReitLauncher.exe' };
}

export async function cloudDeleteReeId(payload: {
  provider: 'google';
  accessToken?: string;
  refreshToken?: string;
  remoteId?: string;
}) {
  if (window.obsidianAPI?.auth?.cloudSyncDelete) {
    return window.obsidianAPI.auth.cloudSyncDelete(payload);
  }
  return { ok: false, error: 'Cloud delete requires ReitLauncher.exe' };
}

export function getInstanceDir(baseGameDir: string, instance: MinecraftInstance): string {
  const clean = String(baseGameDir || '').trim().replace(/[\\/]+$/, '');
  const sep = clean.includes('/') && !clean.includes('\\') ? '/' : '\\';
  const safeId = String(instance.id || 'default').replace(/[^a-zA-Z0-9._-]/g, '') || 'default';
  return clean ? `${clean}${sep}instances${sep}${safeId}` : `instances${sep}${safeId}`;
}

export async function listInstanceMods(baseGameDir: string, instance: MinecraftInstance): Promise<InstalledMod[]> {
  if (window.obsidianAPI) {
    const raw = await window.obsidianAPI.mc.listMods(getInstanceDir(baseGameDir, instance));
    return (Array.isArray(raw) ? raw : []).filter((m) => !isHiddenSystemMod(m.fileName || m.displayName));
  }
  const map = getBrowserModsMap();
  return (map[instance.id] || []).filter((m) => !isHiddenSystemMod(m.fileName || m.displayName));
}

export async function toggleInstanceMod(
  baseGameDir: string,
  instance: MinecraftInstance,
  fileName: string
): Promise<void> {
  if (isHiddenSystemMod(fileName)) return;
  if (window.obsidianAPI) {
    const res = await window.obsidianAPI.mc.toggleMod({
      instanceDir: getInstanceDir(baseGameDir, instance),
      fileName
    });
    if (res && res.ok === false) {
      throw new Error((res as { error?: string }).error || 'Failed to toggle mod');
    }
    return;
  }
  const map = getBrowserModsMap();
  const list = map[instance.id] || [];
  map[instance.id] = list.map((m) => {
    if (m.fileName !== fileName) return m;
    const nextEnabled = !m.enabled;
    const nextName = nextEnabled
      ? m.fileName.replace(/\.disabled$/, '')
      : `${m.fileName}.disabled`;
    return { ...m, enabled: nextEnabled, fileName: nextName };
  });
  saveBrowserModsMap(map);
}

export async function deleteInstanceMod(
  baseGameDir: string,
  instance: MinecraftInstance,
  fileName: string
): Promise<void> {
  if (isHiddenSystemMod(fileName)) return;
  if (window.obsidianAPI) {
    const res = await window.obsidianAPI.mc.deleteMod({
      instanceDir: getInstanceDir(baseGameDir, instance),
      fileName
    });
    if (res && res.ok === false) {
      throw new Error((res as { error?: string }).error || 'Failed to delete mod');
    }
    return;
  }
  const map = getBrowserModsMap();
  map[instance.id] = (map[instance.id] || []).filter((m) => m.fileName !== fileName);
  saveBrowserModsMap(map);
}

export async function resolveCurseForgeFile(
  modId: string,
  mcVersion?: string,
  loader?: string,
  projectType: 'mod' | 'shader' | 'resourcepack' | 'modpack' = 'mod'
): Promise<{ url: string; fileName: string; versionNumber?: string; requiredDeps?: string[] } | null> {
  if (window.obsidianAPI?.tools?.resolveCurseForgeFile) {
    return window.obsidianAPI.tools.resolveCurseForgeFile({ modId, mcVersion, loader, projectType });
  }
  return null;
}

export async function installModToInstance(
  baseGameDir: string,
  instance: MinecraftInstance,
  file: { url: string; fileName: string; source?: string; projectId?: string; title?: string; iconUrl?: string; modVersion?: string; mcVersion?: string; loader?: string; cfRequiredDeps?: string[] }
): Promise<{ installedDeps: { projectId?: string; fileName: string; title?: string }[] }> {
  if (window.obsidianAPI) {
    const res = await window.obsidianAPI.mc.installMod({
      instanceDir: getInstanceDir(baseGameDir, instance),
      url: file.url,
      fileName: file.fileName,
      source: file.source,
      projectId: file.projectId,
      title: file.title,
      iconUrl: file.iconUrl,
      modVersion: file.modVersion,
      mcVersion: file.mcVersion,
      loader: file.loader,
      cfRequiredDeps: file.cfRequiredDeps
    });
    if (res && (res as { ok?: boolean; error?: string }).ok === false) {
      throw new Error((res as { error?: string }).error || `Failed to install ${file.fileName}`);
    }
    return { installedDeps: Array.isArray(res?.installedDeps) ? res.installedDeps : [] };
  }
  const map = getBrowserModsMap();
  const existing = map[instance.id] || [];
  if (!existing.some((m) => m.fileName === file.fileName)) {
    map[instance.id] = [
      {
        fileName: file.fileName,
        displayName: file.fileName.replace(/\.jar$/i, ''),
        enabled: true,
        sizeBytes: 942080,
        modifiedAt: new Date().toISOString()
      },
      ...existing
    ];
    saveBrowserModsMap(map);
  }
  return { installedDeps: [] };
}

export async function deleteInstanceFromDisk(
  baseGameDir: string,
  instanceId: string
): Promise<{ ok: boolean; deleted?: boolean; error?: string }> {
  if (window.obsidianAPI?.mc?.deleteInstance) {
    return window.obsidianAPI.mc.deleteInstance({
      instanceId,
      gameDir: baseGameDir
    });
  }
  return { ok: true, deleted: false };
}

export async function snapshotInstanceForCloud(
  baseGameDir: string,
  instance: MinecraftInstance
): Promise<{ ok: boolean; archive?: CloudArchivedInstance; error?: string }> {
  if (window.obsidianAPI?.tools?.snapshotInstanceForCloud) {
    return window.obsidianAPI.tools.snapshotInstanceForCloud({
      gameDir: baseGameDir,
      instanceDir: getInstanceDir(baseGameDir, instance),
      instanceMeta: instance
    });
  }
  return {
    ok: true,
    archive: {
      id: instance.id,
      name: instance.name,
      version: instance.version,
      versionType: instance.versionType,
      loader: instance.loader,
      loaderVersion: instance.loaderVersion,
      ramMb: instance.ramMb,
      width: instance.width,
      height: instance.height,
      jvmArgs: instance.jvmArgs,
      items: [],
      catalogCount: 0,
      customFileCount: 0,
      archivedAt: new Date().toISOString()
    }
  };
}

export async function restoreInstanceFromCloud(
  baseGameDir: string,
  archive: CloudArchivedInstance
): Promise<{ ok: boolean; instanceId?: string; restoredCount?: number; failedItems?: string[]; error?: string }> {
  if (window.obsidianAPI?.tools?.restoreInstanceFromCloud) {
    return window.obsidianAPI.tools.restoreInstanceFromCloud({
      gameDir: baseGameDir,
      instanceId: archive.id,
      archive
    });
  }
  return { ok: true, instanceId: archive.id, restoredCount: 0, failedItems: [] };
}

export async function uploadWorldToCloud(params: {
  gameDir: string;
  instance: MinecraftInstance;
  worldName: string;
  mirrors: ReeCloudSyncMeta[];
  existingRecord?: CloudWorldRecord;
}) {
  if (window.obsidianAPI?.tools?.uploadWorldToCloud) {
    return window.obsidianAPI.tools.uploadWorldToCloud({
      gameDir: params.gameDir,
      instanceDir: getInstanceDir(params.gameDir, params.instance),
      instanceMeta: params.instance,
      worldName: params.worldName,
      mirrors: params.mirrors,
      existingRecord: params.existingRecord
    });
  }
  return { ok: false, error: 'Desktop app required' };
}

export async function syncInstanceWorldsToCloud(params: {
  gameDir: string;
  instance: MinecraftInstance;
  mirrors: ReeCloudSyncMeta[];
  existingWorlds?: CloudWorldRecord[];
}) {
  if (window.obsidianAPI?.tools?.syncInstanceWorldsToCloud) {
    return window.obsidianAPI.tools.syncInstanceWorldsToCloud({
      gameDir: params.gameDir,
      instanceDir: getInstanceDir(params.gameDir, params.instance),
      instanceMeta: params.instance,
      mirrors: params.mirrors,
      existingWorlds: params.existingWorlds
    });
  }
  return { ok: true, uploadedRecords: [], failedWorlds: [] };
}

export async function restoreWorldFromCloud(params: {
  gameDir: string;
  targetInstance: MinecraftInstance;
  record: CloudWorldRecord;
  mirrors: ReeCloudSyncMeta[];
  targetWorldName?: string;
}) {
  if (window.obsidianAPI?.tools?.restoreWorldFromCloud) {
    return window.obsidianAPI.tools.restoreWorldFromCloud({
      gameDir: params.gameDir,
      targetInstanceDir: getInstanceDir(params.gameDir, params.targetInstance),
      targetInstanceId: params.targetInstance.id,
      targetWorldName: params.targetWorldName,
      record: params.record,
      mirrors: params.mirrors
    });
  }
  return { ok: false, error: 'Desktop app required' };
}

export async function deleteWorldFromCloud(params: {
  record: CloudWorldRecord;
  mirrors: ReeCloudSyncMeta[];
}) {
  if (window.obsidianAPI?.tools?.deleteWorldFromCloud) {
    return window.obsidianAPI.tools.deleteWorldFromCloud(params);
  }
  return { ok: true };
}
