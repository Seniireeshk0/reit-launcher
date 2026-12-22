import { LauncherStats, PersistedState } from '../types/launcher';

export const DEFAULT_STATS: LauncherStats = {
  launches: 0,
  modsInstalled: 0,
  sandboxesLaunched: 0,
  serversHosted: 0,
  cleanupsDone: 0,
  giftsSent: 0,
  unlockedAchievements: [],
  achievementDates: {}
};

export const DEFAULT_REE_COINS = {
  balance: 0,
  totalEarned: 0,
  totalClicks: 0,
  clickRemainder: 0,
  dailyClickerDate: '',
  dailyClickerEarned: 0,
  dailyClicksToday: 0,
  dailyLaunchesToday: 0,
  dailyMessagesToday: 0,
  dailyGiftsToday: 0,
  dailyModsToday: 0,
  dailyQuestsDate: '',
  weeklyQuestWeek: '',
  weeklyClicksCount: 0,
  weeklyLaunchesCount: 0,
  weeklyMessagesCount: 0,
  weeklyGiftsCount: 0,
  weeklyModsCount: 0,
  claimedQuests: [] as string[],
  claimedDailyQuests: [] as string[],
  claimedWeeklyQuests: [] as string[],
  antiBotDateKey: '',
  antiBotStrikesToday: 0,
  antiBotCooldownUntil: 0,
  redeemedPromos: [] as string[]
};

export const DEFAULT_STATE: PersistedState = {
  onboardingCompleted: false,
  activeInstanceId: '',
  instances: [],
  activeAccountId: '',
  accounts: [],
  servers: [],
  savedSkins: [],
  savedCapes: [],
  reeId: null,
  reeAccounts: [],
  friends: [],
  friendMessages: {},
  reeCoins: DEFAULT_REE_COINS,
  receivedGifts: [],
  stats: DEFAULT_STATS,
  settings: {
    javaPath: '',
    defaultRamMb: 4096,
    defaultJvmArgs: '-XX:+UseG1GC',
    maxConcurrentDownloads: 4,
    gameDir: '',
    resolutionWidth: 1920,
    resolutionHeight: 1080,
    fullscreen: false,
    closeOnLaunch: true,
    restoreOnGameExit: true,
    minimizeToTrayOnClose: false,
    trayLaunchMigrated: true,
    showConsoleOnLaunch: false,
    skipIntroAnimation: false,
    accentTheme: 'brat',
    accentPreset: 'reit',
    customAccent1: '#8ACE00',
    customAccent2: '#892CDC',
    syncGameOptions: false,
    surfaceTheme: 'graphite',
    compactMode: false,
    language: 'ru',
    googleClientId: '',
    fun: {
      tilkaioEnabled: false,
      tilkaioSkin: 'default',
      tilkaioCustomPng: '',
      sealsEnabled: false,
      sealPetSkin: 'orig',
      snowEnabled: false,
      portalParticles: false,
      clickConfetti: false,
      discoAccent: false,
      pixelFont: false
    }
  }
};

export const FALLBACK_VERSIONS = [
  { id: '26.3', type: 'release', releaseTime: '2026-04-01T10:00:00Z' },
  { id: '1.21.4', type: 'release', releaseTime: '2024-12-03T10:00:00Z' },
  { id: '1.21.3', type: 'release', releaseTime: '2024-10-23T10:00:00Z' },
  { id: '1.21.1', type: 'release', releaseTime: '2024-08-08T10:00:00Z' },
  { id: '1.20.4', type: 'release', releaseTime: '2023-12-07T10:00:00Z' },
  { id: '1.20.1', type: 'release', releaseTime: '2023-06-12T10:00:00Z' },
  { id: '1.19.4', type: 'release', releaseTime: '2023-03-14T10:00:00Z' },
  { id: '1.18.2', type: 'release', releaseTime: '2022-02-28T10:00:00Z' },
  { id: '1.16.5', type: 'release', releaseTime: '2021-01-15T10:00:00Z' },
  { id: '1.12.2', type: 'release', releaseTime: '2017-09-18T10:00:00Z' }
];
