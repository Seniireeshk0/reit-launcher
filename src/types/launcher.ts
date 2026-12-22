export type LoaderType = 'vanilla' | 'fabric' | 'quilt' | 'forge' | 'neoforge' | 'horizon' | 'bedrock';

export type NavTab =
  | 'home'
  | 'instances'
  | 'mods'
  | 'skins'
  | 'servers'
  | 'friends'
  | 'achievements'
  | 'coins'
  | 'promos'
  | 'reeid'
  | 'accounts'
  | 'reeid_account'
  | 'admin'
  | 'console'
  | 'settings';

export type LanguageCode = 'ru' | 'uk' | 'en' | 'de' | 'pl' | 'es' | 'fr' | 'tr' | 'pt' | 'zh';

export interface LoaderVersionOption {
  version: string;
  stable: boolean;
}

export interface LoaderCompat {
  fabric: string[];
  quilt: string[];
  forge: string[];
  neoforge: string[];
}

export interface MinecraftInstance {
  id: string;
  name: string;
  version: string;
  versionType?: 'release' | 'snapshot' | 'old_beta' | 'old_alpha' | string;
  loader: LoaderType;
  loaderVersion?: string;
  ramMb: number;
  width: number;
  height: number;
  jvmArgs: string;
  notes?: string;
  bedrockMode?: 'official' | 'custom';
  customExePath?: string;
  modsCount: number;
  lastPlayed: string | null;
  playTimeMinutes: number;
}

export interface LauncherAccount {
  id: string;
  username: string;
  type: 'offline' | 'elyby' | 'microsoft';
  uuid?: string;
  accessToken?: string;
  clientToken?: string;
  refreshToken?: string;
  mclcAuth?: Record<string, unknown>;
  skinDataUrl?: string | null;
  skinModel?: 'classic' | 'slim';
  skinName?: string;
  capeId?: string;
  capeDataUrl?: string | null;
  msCapeId?: string;
  addedAt: string;
}

export interface SavedSkin {
  id: string;
  name: string;
  dataUrl: string;
  model: 'classic' | 'slim';
  source?: 'editor' | 'microsoft' | 'upload' | 'elyby';
  createdAt: string;
}

export interface SavedCape {
  id: string;
  name: string;
  dataUrl: string;
  msCapeId?: string;
  source?: 'custom' | 'microsoft' | 'preset';
  createdAt: string;
}

export type AvatarDecorationId =
  | 'none'
  | 'neon-ring'
  | 'amethyst-aura'
  | 'cyber-glitch'
  | 'flame'
  | 'galaxy'
  | 'cat-ears'
  | 'crown';

export type ProfileEffectId = 'none' | 'sparkles' | 'rain' | 'sakura' | 'matrix';

export interface LinkedOAuthProviders {
  microsoft?: { username: string; uuid?: string; connectedAt: string };
  google?: { username: string; email?: string; connectedAt: string };
  elyby?: { username: string; uuid?: string; connectedAt: string };
}

export interface ReeCloudSyncMeta {
  provider: 'google';
  accessToken?: string;
  refreshToken?: string;
  remoteId?: string;
  lastSyncedAt?: string;
  driveDenied?: boolean;
}

export interface LauncherStats {
  launches: number;
  modsInstalled: number;
  sandboxesLaunched: number;
  serversHosted: number;
  cleanupsDone: number;
  giftsSent?: number;
  unlockedAchievements: string[];
  achievementDates?: Record<string, string>;
}

export type GiftCategory = 'realseals' | 'limited' | 'seals' | 'classics';
export type GiftRarity = 'common' | 'rare' | 'epic' | 'legendary';

export interface CollectibleGiftTraits {
  collectibleNumber: number;
  modelNameRu: string;
  modelNameUk: string;
  modelNameEn: string;
  modelRarityPct: number;
  modelFilterCss?: string;
  backdropNameRu: string;
  backdropNameUk: string;
  backdropNameEn: string;
  backdropGradient: string;
  backdropRarityPct: number;
  symbolGlyph: string;
  symbolNameRu: string;
  symbolNameUk: string;
  symbolNameEn: string;
  symbolRarityPct: number;
}

export interface LimitedSupplyClaim {
  claimId: string;
  giftId: string;
  serial: number;
  buyer: string;
  ts: string;
}

export interface GiftCatalogItem {
  id: string;
  category: GiftCategory;
  rarity: GiftRarity;
  price: number;
  limitedSupply?: number;
  titleRu: string;
  titleUk: string;
  titleEn: string;
  descRu: string;
  descUk: string;
  descEn: string;
  imageUrl?: string;
  emoji?: string;
  accentColor: string;
  cardBg?: string;
  effectStyle?: 'none' | 'glow' | 'neon' | 'gold' | 'holo';
  patternGlyph?: string;
  upgradable?: boolean;
  isCustomAdmin?: boolean;
}

export interface ReceivedGift {
  id: string;
  giftId: string;
  fromUsername: string;
  toUsername: string;
  note?: string;
  price: number;
  serial?: number;
  receivedAt: string;
  pinned?: boolean;
  hidden?: boolean;
  sortOrder?: number;
  upgraded?: boolean;
  upgradeCost?: number;
  collectible?: CollectibleGiftTraits;
  customTitle?: string;
  customImageUrl?: string;
}

export interface LivePromoCode {
  code: string;
  coinsReward: number;
  giftId?: string;
  giftSerial?: number;
  giftUpgraded?: boolean;
  giftNote?: string;
  maxUses: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LiveAppUpdateConfig {
  active: boolean;
  version: string;
  title?: string;
  notes?: string;
  downloadUrl?: string;
  releaseUrl?: string;
  githubRepo?: string;
  publishedAt?: string;
}

export interface ResolvedAppUpdate {
  version: string;
  currentVersion: string;
  title?: string;
  notes: string;
  downloadUrl?: string;
  releaseUrl?: string;
  source: 'github' | 'admin';
  publishedAt?: string;
}

export interface LiveStoreConfig {
  v: number;
  priceOverrides: Record<string, number>;
  hiddenGiftIds?: string[];
  customGifts: GiftCatalogItem[];
  promoCodes: LivePromoCode[];
  appUpdate?: LiveAppUpdateConfig;
  updatedAt: string;
}

export interface ReeCoinsState {
  balance: number;
  totalEarned: number;
  totalClicks: number;
  clickRemainder: number;
  dailyClickerDate: string;
  dailyClickerEarned: number;
  dailyClicksToday?: number;
  dailyLaunchesToday?: number;
  dailyMessagesToday?: number;
  dailyGiftsToday?: number;
  dailyModsToday?: number;
  dailyQuestsDate: string;
  weeklyQuestWeek?: string;
  weeklyClicksCount?: number;
  weeklyLaunchesCount?: number;
  weeklyMessagesCount?: number;
  weeklyGiftsCount?: number;
  weeklyModsCount?: number;
  claimedQuests: string[];
  claimedDailyQuests: string[];
  claimedWeeklyQuests?: string[];
  antiBotDateKey?: string;
  antiBotStrikesToday?: number;
  antiBotCooldownUntil?: number;
  redeemedPromos?: string[];
}

export interface ArchivedInstanceItem {
  subDir: 'mods' | 'resourcepacks' | 'shaderpacks';
  fileName: string;
  enabled: boolean;
  kind: 'catalog' | 'file';
  source?: 'modrinth' | 'curseforge' | 'horizon' | 'custom';
  projectId?: string;
  title?: string;
  url?: string;
  sizeBytes?: number;
  encoding?: 'base64' | 'gzip+base64';
  dataBase64?: string;
}

export interface CloudArchivedInstance {
  id: string;
  name: string;
  version: string;
  versionType?: string;
  loader: LoaderType;
  loaderVersion?: string;
  ramMb: number;
  width: number;
  height: number;
  jvmArgs: string;
  notes?: string;
  bedrockMode?: 'official' | 'custom';
  items: ArchivedInstanceItem[];
  catalogCount: number;
  customFileCount: number;
  archivedAt: string;
}

export interface CloudAccountSnapshot {
  id: string;
  username: string;
  type: 'offline' | 'elyby' | 'microsoft';
  uuid?: string;
  skinDataUrl?: string | null;
  skinModel?: 'classic' | 'slim';
  skinName?: string;
  capeId?: string;
  capeDataUrl?: string | null;
  msCapeId?: string;
  addedAt: string;
}

export interface CloudWorldRecord {
  worldId: string;
  worldName: string;
  sourceInstanceId: string;
  sourceInstanceName: string;
  mcVersion: string;
  loader: LoaderType;
  sizeBytes: number;
  compressedBytes: number;
  iconDataUrl?: string;
  driveFileId?: string;
  savedAt: string;
}

export interface CloudSyncBundle {
  schemaVersion: 2;
  updatedAt: string;
  profile: Partial<ReeIdProfile>;
  settings?: Partial<Omit<LauncherSettings, 'javaPath' | 'gameDir' | 'googleClientId'>>;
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
  cloudAccounts?: CloudAccountSnapshot[];
  activeAccountId?: string;
  stats?: LauncherStats;
  unlockedAchievements?: string[];
  achievementDates?: Record<string, string>;
  reeCoinsState?: ReeCoinsState;
  receivedGifts?: ReceivedGift[];
  limitedSupplyClaims?: Record<string, LimitedSupplyClaim[]>;
  msAccountMeta?: {
    username: string;
    uuid?: string;
    skinDataUrl?: string | null;
    skinModel?: 'classic' | 'slim';
    skinName?: string;
    capeId?: string;
    capeDataUrl?: string | null;
    msCapeId?: string;
  };
}

export interface ReeIdProfile {
  connected: boolean;
  accountKey?: string;
  provider: 'google' | 'microsoft' | 'elyby' | 'local';
  username: string;
  displayName: string;
  avatarUrl: string;
  bio: string;
  email?: string;
  connectedAt: string;
  bannerColor?: string;
  bannerImage?: string;
  statusText?: string;
  statusEmoji?: string;
  presence?: 'online' | 'idle' | 'dnd' | 'invisible';
  pronouns?: string;
  themePrimary?: string;
  themeAccent?: string;
  avatarDecoration?: AvatarDecorationId;
  profileEffect?: ProfileEffectId;
  badges?: string[];
  badgeOrder?: string[];
  pinnedBadges?: string[];
  grantedBadges?: string[];
  grantedTag?: string;
  /** Max statusText length granted by admin (undefined = 30, 0 = unlimited). */
  statusLimit?: number;
  /** Max bio length granted by admin (undefined = 300, 0 = unlimited). */
  bioLimit?: number;
  gifts?: ReceivedGift[];
  blockedUsers?: string[];
  removedFriends?: Record<string, string>;
  linkedProviders?: LinkedOAuthProviders;
  cloudSync?: ReeCloudSyncMeta;
  cloudMirrors?: {
    google?: ReeCloudSyncMeta;
  };
  e2eeKeys?: {
    ecdhPubJwk: Record<string, unknown>;
    ecdhPrivJwk: string;
    ecdsaPubJwk: Record<string, unknown>;
    ecdsaPrivJwk: string;
  };
}

export type TilkaioSkin =
  | 'default'
  | 'alien'
  | 'royal'
  | 'watermelon'
  | 'sausage'
  | 'santa'
  | 'flawless'
  | 'taco'
  | 'rapper'
  | 'snow'
  | 'custom';

export interface FunSettings {
  tilkaioEnabled: boolean;
  tilkaioSkin: TilkaioSkin;
  tilkaioCustomPng: string;
  sealsEnabled?: boolean;
  sealPetSkin?: string;
  sealCustomPng?: string;
  penguinsEnabled?: boolean;
  penguinPetSkin?: string;
  penguinCustomPng?: string;
  snowEnabled: boolean;
  portalParticles: boolean;
  clickConfetti: boolean;
  discoAccent: boolean;
  pixelFont: boolean;
}

export type ServerSoftware = 'vanilla' | 'paper' | 'purpur' | 'fabric' | 'forge' | 'neoforge';

export interface HostedServerProfile {
  id: string;
  name: string;
  software: ServerSoftware;
  version: string;
  port: number;
  ramMb: number;
  onlineMode: boolean;
  motd?: string;
  createdAt: string;
}

export interface SavedServer {
  id: string;
  name: string;
  address: string;
  note: string;
}

export interface JavaRuntime {
  path: string;
  version: string;
}

export type AccentTheme = 'brat' | 'amethyst' | 'cyan';
export type SurfaceTheme = 'graphite' | 'white' | 'amoled' | 'gray';

export interface LauncherSettings {
  javaPath: string;
  defaultRamMb: number;
  defaultJvmArgs: string;
  maxConcurrentDownloads: number;
  gameDir: string;
  resolutionWidth: number;
  resolutionHeight: number;
  fullscreen: boolean;
  closeOnLaunch: boolean;
  restoreOnGameExit?: boolean;
  minimizeToTrayOnClose?: boolean;
  trayLaunchMigrated?: boolean;
  overlayHotkey?: string;
  showConsoleOnLaunch: boolean;
  skipIntroAnimation: boolean;
  accentTheme: AccentTheme;
  accentPreset?: string;
  customAccent1?: string;
  customAccent2?: string;
  syncGameOptions?: boolean;
  surfaceTheme?: SurfaceTheme;
  compactMode: boolean;
  language: LanguageCode;
  googleClientId?: string;
  fun: FunSettings;
}

export type TrayAction =
  | { type: 'navigate'; tab: NavTab }
  | { type: 'launch'; instanceId: string }
  | { type: 'killGame' }
  | {
      type: 'toggleSetting';
      key:
        | 'closeOnLaunch'
        | 'restoreOnGameExit'
        | 'minimizeToTrayOnClose'
        | 'fullscreen'
        | 'showConsoleOnLaunch'
        | 'skipIntroAnimation';
    }
  | { type: 'setSurfaceTheme'; value: SurfaceTheme }
  | { type: 'setAccentTheme'; value: AccentTheme };

export interface LogEntry {
  id: string;
  time: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  text: string;
}

export interface InstalledMod {
  fileName: string;
  displayName: string;
  enabled: boolean;
  sizeBytes: number;
  modifiedAt: string;
  title?: string;
  iconUrl?: string;
  modVersion?: string;
  mcVersion?: string;
  loader?: string;
  projectId?: string;
  source?: string;
}

export interface ModrinthHit {
  project_id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  downloads: number;
  icon_url: string;
  categories: string[];
  project_type: string;
  versions: string[];
  source?: 'modrinth' | 'curseforge' | 'horizon';
  directDownloadUrl?: string;
  directFileName?: string;
}

export interface MojangVersion {
  id: string;
  type: 'release' | 'snapshot' | 'old_beta' | 'old_alpha' | string;
  releaseTime: string;
}

export interface BedrockVersionItem {
  id: string;
  uuid: string;
  type: 'release' | 'beta' | 'preview';
}

export type LaunchPhase = 'idle' | 'preparing' | 'downloading' | 'running';

export interface LaunchProgress {
  phase: LaunchPhase;
  percent: number;
  label: string;
}

export interface HorizonReleaseInfo {
  tag: string;
  name: string;
  publishedAt: string;
  downloadUrl: string;
  installed: boolean;
}

export interface InstanceInspection {
  logs: string[];
  resourcepacks: InstalledMod[];
  shaderpacks: InstalledMod[];
  worlds: { name: string; sizeBytes: number; modifiedAt: string }[];
  screenshots: { fileName: string; dataUrl: string; modifiedAt: string }[];
}

export interface JunkScanReport {
  categories: {
    id: 'duplicateMods' | 'oldLogs' | 'shaderAndTempCache' | 'brokenConfigs';
    bytes: number;
    files: number;
    samples: string[];
  }[];
  totalBytes: number;
  totalFiles: number;
}

export interface SavedReeAccount {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string;
  profile: ReeIdProfile;
}

export interface ModpackShareItem {
  projectId?: string;
  title?: string;
  url?: string;
  fileName?: string;
  subDir?: 'mods' | 'resourcepacks' | 'shaderpacks';
}

export interface ModpackSharePayload {
  name: string;
  mcVersion: string;
  loader: LoaderType;
  loaderVersion?: string;
  ramMb?: number;
  mods: ModpackShareItem[];
}

export interface FriendRecord {
  username: string;
  displayName: string;
  avatarUrl?: string;
  ecdhPubJwk?: Record<string, unknown>;
  ecdsaPubJwk?: Record<string, unknown>;
  e2eeFingerprint?: string;
  addedAt: string;
  lastSeenAt?: string;
}

export interface FriendMessage {
  id: string;
  from: string;
  to: string;
  kind: 'text' | 'image' | 'modpack' | 'invite' | 'call' | 'gift';
  text?: string;
  imageDataUrl?: string;
  modpack?: ModpackSharePayload;
  serverAddress?: string;
  callRoom?: string;
  callVideo?: boolean;
  gift?: {
    giftId: string;
    note?: string;
    price: number;
    serial?: number;
    customTitle?: string;
    customImageUrl?: string;
  };
  createdAt: string;
}

export interface ReeWorkspaceSnapshot {
  activeInstanceId: string;
  instances: MinecraftInstance[];
  archivedInstances?: CloudArchivedInstance[];
  cloudWorlds?: CloudWorldRecord[];
  activeAccountId: string;
  accounts: LauncherAccount[];
  servers: SavedServer[];
  hostedServers: HostedServerProfile[];
  activeHostedServerId: string | null;
  savedSkins: SavedSkin[];
  savedCapes: SavedCape[];
  friends: FriendRecord[];
  friendMessages: Record<string, FriendMessage[]>;
  blockedUsers?: string[];
  removedFriends?: Record<string, string>;
  reeCoins: ReeCoinsState;
  receivedGifts: ReceivedGift[];
  stats: LauncherStats;
}

export interface PersistedState {
  onboardingCompleted: boolean;
  activeInstanceId: string;
  instances: MinecraftInstance[];
  archivedInstances?: CloudArchivedInstance[];
  cloudWorlds?: CloudWorldRecord[];
  activeAccountId: string;
  accounts: LauncherAccount[];
  servers: SavedServer[];
  hostedServers?: HostedServerProfile[];
  activeHostedServerId?: string | null;
  savedSkins: SavedSkin[];
  savedCapes?: SavedCape[];
  reeId: ReeIdProfile | null;
  reeAccounts?: SavedReeAccount[];
  reeIdVault?: Record<string, ReeIdProfile>;
  reeWorkspaces?: Record<string, ReeWorkspaceSnapshot>;
  friends?: FriendRecord[];
  friendMessages?: Record<string, FriendMessage[]>;
  blockedUsers?: string[];
  removedFriends?: Record<string, string>;
  reeCoins?: ReeCoinsState;
  receivedGifts?: ReceivedGift[];
  limitedSupplyClaims?: Record<string, LimitedSupplyClaim[]>;
  stats?: LauncherStats;
  dismissedUpdateVersion?: string;
  settings: LauncherSettings;
  updatedAt?: string;
}
