import { LanguageCode, PersistedState } from '../types/launcher';
import { OWNER_BADGES } from './admin';
import { resolveGiftsList } from './reeCoins';

export type AchievementIconKey =
  | 'play'
  | 'layers'
  | 'package'
  | 'palette'
  | 'shield'
  | 'cloud'
  | 'zap'
  | 'box'
  | 'globe'
  | 'sparkles'
  | 'users'
  | 'gamepad'
  | 'clock'
  | 'award'
  | 'swords';

export interface LauncherAchievement {
  id: string;
  badgeId: string;
  icon: AchievementIconKey;
  tone: 'lime' | 'accent' | 'owner-gold' | 'owner-cyan';
  titleRu: string;
  titleUk: string;
  titleEn: string;
  descRu: string;
  descUk: string;
  descEn: string;
  badgeRu: string;
  badgeUk: string;
  badgeEn: string;
  target: number;
  getCurrent: (state: PersistedState) => number;
}

export const LAUNCHER_ACHIEVEMENTS: LauncherAchievement[] = [
  {
    id: 'first-launch',
    badgeId: 'ach-first-launch',
    icon: 'play',
    tone: 'lime',
    titleRu: 'Первый запуск',
    titleUk: 'Перший запуск',
    titleEn: 'First Launch',
    descRu: 'Запустите любую сборку Minecraft или Horizon из Reit Launcher хотя бы 1 раз.',
    descUk: 'Запустіть будь-яку збірку Minecraft або Horizon з Reit Launcher хоча б 1 раз.',
    descEn: 'Launch any Minecraft or Horizon profile from Reit Launcher at least once.',
    badgeRu: 'Первопроходец',
    badgeUk: 'Першопроходець',
    badgeEn: 'Pathfinder',
    target: 1,
    getCurrent: (s) => {
      const played = s.instances.some((i) => Boolean(i.lastPlayed));
      return Math.max(s.stats?.launches || 0, played ? 1 : 0);
    }
  },
  {
    id: 'build-architect',
    badgeId: 'ach-build-architect',
    icon: 'layers',
    tone: 'accent',
    titleRu: 'Архитектор сборок',
    titleUk: 'Архітектор збірок',
    titleEn: 'Build Architect',
    descRu: 'Соберите коллекцию из 2 или более сборок на разных версиях или загрузчиках.',
    descUk: 'Зберіть колекцію з 2 або більше збірок на різних версіях чи завантажувачах.',
    descEn: 'Create or import at least 2 distinct Minecraft profiles.',
    badgeRu: 'Архитектор',
    badgeUk: 'Архітектор',
    badgeEn: 'Architect',
    target: 2,
    getCurrent: (s) => s.instances.length
  },
  {
    id: 'mod-collector',
    badgeId: 'ach-mod-collector',
    icon: 'package',
    tone: 'lime',
    titleRu: 'Коллекционер модов',
    titleUk: 'Колекціонер модів',
    titleEn: 'Mod Collector',
    descRu: 'Установите не менее 3 модов, шейдеров или ресурс-паков через каталог или .mrpack.',
    descUk: 'Встановіть щонайменше 3 моди, шейдери або ресурс-паки через каталог чи .mrpack.',
    descEn: 'Install at least 3 mods, shaders, or resource packs.',
    badgeRu: 'Моддер',
    badgeUk: 'Моддер',
    badgeEn: 'Modder',
    target: 3,
    getCurrent: (s) => {
      const totalMods = s.instances.reduce((acc, i) => acc + (i.modsCount || 0), 0);
      return Math.max(s.stats?.modsInstalled || 0, totalMods);
    }
  },
  {
    id: 'skin-artist',
    badgeId: 'ach-skin-artist',
    icon: 'palette',
    tone: 'accent',
    titleRu: 'Художник скинов',
    titleUk: 'Художник скінів',
    titleEn: 'Skin Artist',
    descRu: 'Нарисуйте, загрузите и сохраните собственный скин в коллекции редактора скинов.',
    descUk: 'Намалюйте, завантажте та збережіть власний скін у колекції редактора скінів.',
    descEn: 'Draw or upload a custom skin and save it to your collection.',
    badgeRu: 'Художник',
    badgeUk: 'Художник',
    badgeEn: 'Skin Artist',
    target: 1,
    getCurrent: (s) => s.savedSkins?.length || 0
  },
  {
    id: 'licensed-player',
    badgeId: 'ach-licensed-player',
    icon: 'shield',
    tone: 'owner-cyan',
    titleRu: 'Лицензия Xbox Live',
    titleUk: 'Ліцензія Xbox Live',
    titleEn: 'Licensed Player',
    descRu: 'Подключите официальный лицензионный аккаунт Minecraft через Microsoft.',
    descUk: 'Підключіть офіційний ліцензійний акаунт Minecraft через Microsoft.',
    descEn: 'Connect an official licensed Minecraft account via Microsoft.',
    badgeRu: 'Лицензия',
    badgeUk: 'Ліцензія',
    badgeEn: 'Licensed',
    target: 1,
    getCurrent: (s) => (s.accounts.some((a) => a.type === 'microsoft') ? 1 : 0)
  },
  {
    id: 'cloud-keeper',
    badgeId: 'ach-cloud-keeper',
    icon: 'cloud',
    tone: 'lime',
    titleRu: 'Хранитель облака',
    titleUk: 'Хранитель хмари',
    titleEn: 'Cloud Keeper',
    descRu: 'Привяжите Google Диск к Ree ID для синхронизации между ПК.',
    descUk: 'Привʼяжіть Google Диск до Ree ID для синхронізації між ПК.',
    descEn: 'Link Google Drive to sync Ree ID across PCs.',
    badgeRu: 'В облаке',
    badgeUk: 'У хмарі',
    badgeEn: 'Cloud Synced',
    target: 1,
    getCurrent: (s) => {
      const gOk = Boolean(s.reeId?.cloudMirrors?.google && !s.reeId.cloudMirrors.google.driveDenied);
      const pOk = Boolean(s.reeId?.cloudSync?.provider && !s.reeId.cloudSync.driveDenied);
      return gOk || pOk ? 1 : 0;
    }
  },
  {
    id: 'horizon-pioneer',
    badgeId: 'ach-horizon-pioneer',
    icon: 'zap',
    tone: 'owner-gold',
    titleRu: 'Покоритель Rust',
    titleUk: 'Підкорювач Rust',
    titleEn: 'Rust Pioneer',
    descRu: 'Добавьте сборку на движке Horizon (Minecraft на Rust) без Java.',
    descUk: 'Додайте збірку на рушії Horizon (Minecraft на Rust) без Java.',
    descEn: 'Add a native Rust Minecraft profile using Horizon.',
    badgeRu: 'Horizon Rust',
    badgeUk: 'Horizon Rust',
    badgeEn: 'Horizon Rust',
    target: 1,
    getCurrent: (s) => (s.instances.some((i) => i.loader === 'horizon') ? 1 : 0)
  },
  {
    id: 'sandbox-tester',
    badgeId: 'ach-sandbox-tester',
    icon: 'box',
    tone: 'accent',
    titleRu: 'Испытатель миров',
    titleUk: 'Випробувач світів',
    titleEn: 'Sandbox Tester',
    descRu: 'Запустите быструю суперплоскую «Песочницу» для проверки модов за 5 секунд.',
    descUk: 'Запустіть швидку суперплоску «Пісочницю» для перевірки модів за 5 секунд.',
    descEn: 'Launch the 5-second Sandbox world to test a build.',
    badgeRu: 'Испытатель',
    badgeUk: 'Випробувач',
    badgeEn: 'Tester',
    target: 1,
    getCurrent: (s) => s.stats?.sandboxesLaunched || 0
  },
  {
    id: 'server-host',
    badgeId: 'ach-server-host',
    icon: 'globe',
    tone: 'owner-cyan',
    titleRu: 'Хост-мастер',
    titleUk: 'Хост-майстер',
    titleEn: 'Server Host',
    descRu: 'Добавьте любимый сервер или поднимите собственный локальный сервер на ПК.',
    descUk: 'Додайте улюблений сервер або запустіть власний локальний сервер на ПК.',
    descEn: 'Save a multiplayer server or host a local PC server.',
    target: 1,
    badgeRu: 'Хостер',
    badgeUk: 'Хостер',
    badgeEn: 'Host',
    getCurrent: (s) => Math.max(s.servers?.length || 0, s.stats?.serversHosted || 0)
  },
  {
    id: 'clean-freak',
    badgeId: 'ach-clean-freak',
    icon: 'sparkles',
    tone: 'lime',
    titleRu: 'Чистый диск',
    titleUk: 'Чистий диск',
    titleEn: 'Clean Disk',
    descRu: 'Освободите место с помощью умной очистки мусора (логи, кэши, дубликаты модов).',
    descUk: 'Звільніть місце за допомогою розумного очищувача сміття в налаштуваннях.',
    descEn: 'Free disk space using Smart Junk Cleaner in Settings.',
    badgeRu: 'Чистюля',
    badgeUk: 'Чистюля',
    badgeEn: 'Cleaner',
    target: 1,
    getCurrent: (s) => s.stats?.cleanupsDone || 0
  },
  {
    id: 'build-empire',
    badgeId: 'ach-build-empire',
    icon: 'award',
    tone: 'accent',
    titleRu: 'Империя сборок',
    titleUk: 'Імперія збірок',
    titleEn: 'Build Empire',
    descRu: 'Создайте или импортируйте минимум 4 сборки для разных режимов игры.',
    descUk: 'Створіть або імпортуйте щонайменше 4 збірки для різних режимів.',
    descEn: 'Collect at least 4 distinct game profiles.',
    badgeRu: 'Мастер сборок',
    badgeUk: 'Майстер збірок',
    badgeEn: 'Architect IV',
    target: 4,
    getCurrent: (s) => s.instances.length
  },
  {
    id: 'mod-hoarder',
    badgeId: 'ach-mod-hoarder',
    icon: 'swords',
    tone: 'lime',
    titleRu: 'Мастер модов',
    titleUk: 'Майстер модів',
    titleEn: 'Mod Master',
    descRu: 'Соберите в своих профилях не менее 12 модов, FPS-бустов или PvP-утилит.',
    descUk: 'Зберіть у своїх профілях щонайменше 12 модів, FPS-бустів або PvP-утиліт.',
    descEn: 'Equip at least 12 total mods across your instances.',
    badgeRu: 'Инженер',
    badgeUk: 'Інженер',
    badgeEn: 'Engineer',
    target: 12,
    getCurrent: (s) => {
      const totalMods = s.instances.reduce((acc, i) => acc + (i.modsCount || 0), 0);
      return Math.max(s.stats?.modsInstalled || 0, totalMods);
    }
  },
  {
    id: 'cape-stylist',
    badgeId: 'ach-cape-stylist',
    icon: 'palette',
    tone: 'owner-cyan',
    titleRu: 'Стиль плаща',
    titleUk: 'Стиль плаща',
    titleEn: 'Cape Stylist',
    descRu: 'Нарисуйте, загрузите или сохраните собственный плащ в библиотеке.',
    descUk: 'Намалюйте або збережіть власний плащ у бібліотеці.',
    descEn: 'Save or craft a custom cape in Skin Studio.',
    badgeRu: 'Стилист',
    badgeUk: 'Стиліст',
    badgeEn: 'Cape Stylist',
    target: 1,
    getCurrent: (s) => s.savedCapes?.length || 0
  },
  {
    id: 'friends-e2ee',
    badgeId: 'ach-friends-e2ee',
    icon: 'users',
    tone: 'lime',
    titleRu: 'Надёжная связь',
    titleUk: 'Надійний звʼязок',
    titleEn: 'Trusted Circle',
    descRu: 'Добавьте первого друга по @username в зашифрованный мессенджер Друзей.',
    descUk: 'Додайте першого друга за @username у зашифрований чат.',
    descEn: 'Add your first friend to E2EE Friends & Chat.',
    badgeRu: 'Дружелюбный',
    badgeUk: 'Дружній',
    badgeEn: 'Social',
    target: 1,
    getCurrent: (s) => s.friends?.length || 0
  },
  {
    id: 'bedrock-explorer',
    badgeId: 'ach-bedrock-explorer',
    icon: 'gamepad',
    tone: 'accent',
    titleRu: 'Повелитель Bedrock',
    titleUk: 'Володар Bedrock',
    titleEn: 'Bedrock Explorer',
    descRu: 'Создайте профиль Minecraft Bedrock Edition на Windows.',
    descUk: 'Створіть профіль Minecraft Bedrock Edition на Windows.',
    descEn: 'Create a Windows Bedrock Edition profile.',
    badgeRu: 'Bedrock',
    badgeUk: 'Bedrock',
    badgeEn: 'Bedrock',
    target: 1,
    getCurrent: (s) => (s.instances.some((i) => i.loader === 'bedrock') ? 1 : 0)
  },
  {
    id: 'dual-cloud',
    badgeId: 'ach-dual-cloud',
    icon: 'cloud',
    tone: 'owner-gold',
    titleRu: 'Двойная страховка',
    titleUk: 'Подвійний захист',
    titleEn: 'Dual Mirror',
    descRu: 'Подключите Google Диск и привяжите Microsoft или Ely.by к своему профилю Ree ID.',
    descUk: 'Підключіть Google Диск і привʼяжіть Microsoft або Ely.by до Ree ID.',
    descEn: 'Link Google Drive and connect Microsoft or Ely.by to your Ree ID.',
    badgeRu: '2× Связь',
    badgeUk: '2× Звʼязок',
    badgeEn: 'Dual Link',
    target: 2,
    getCurrent: (s) =>
      (s.reeId?.linkedProviders?.google && !s.reeId?.cloudMirrors?.google?.driveDenied ? 1 : 0) +
      (s.reeId?.linkedProviders?.microsoft || s.reeId?.linkedProviders?.elyby ? 1 : 0)
  },
  {
    id: 'account-squad',
    badgeId: 'ach-account-squad',
    icon: 'shield',
    tone: 'accent',
    titleRu: 'Мультиаккаунт',
    titleUk: 'Мультиакаунт',
    titleEn: 'Squad Ready',
    descRu: 'Добавьте 2 или более игровых аккаунтов или профилей Ree ID.',
    descUk: 'Додайте 2 або більше ігрових акаунтів чи профілів Ree ID.',
    descEn: 'Manage 2+ game accounts or Ree IDs side by side.',
    badgeRu: 'Универсал',
    badgeUk: 'Універсал',
    badgeEn: 'Multiverse',
    target: 2,
    getCurrent: (s) => Math.max(s.accounts.length, s.reeAccounts?.length || 0)
  },
  {
    id: 'marathon-player',
    badgeId: 'ach-marathon-player',
    icon: 'clock',
    tone: 'owner-gold',
    titleRu: 'Ветеран Reit',
    titleUk: 'Ветеран Reit',
    titleEn: 'Reit Veteran',
    descRu: 'Запустите игру 5 раз или проведите суммарно не менее 60 минут в мире.',
    descUk: 'Запустіть гру 5 разів або проведіть щонайменше 60 хвилин у грі.',
    descEn: 'Launch 5 times or play 60+ minutes through Reit.',
    badgeRu: 'Ветеран',
    badgeUk: 'Ветеран',
    badgeEn: 'Veteran',
    target: 5,
    getCurrent: (s) => {
      const mins = s.instances.reduce((acc, i) => acc + (i.playTimeMinutes || 0), 0);
      return Math.max(s.stats?.launches || 0, Math.floor(mins / 12));
    }
  },
  {
    id: 'wardrobe-master',
    badgeId: 'ach-wardrobe-master',
    icon: 'palette',
    tone: 'accent',
    titleRu: 'Гардероб стилей',
    titleUk: 'Гардероб стилів',
    titleEn: 'Style Wardrobe',
    descRu: 'Соберите суммарно 5 скинов и плащей в своей библиотеке.',
    descUk: 'Зберіть сумарно 5 скінів і плащів у своїй бібліотеці.',
    descEn: 'Collect a combined 5 skins and capes in your library.',
    badgeRu: 'Модник',
    badgeUk: 'Модник',
    badgeEn: 'Wardrobe',
    target: 5,
    getCurrent: (s) => (s.savedSkins?.length || 0) + (s.savedCapes?.length || 0)
  },
  {
    id: 'coin-starter',
    badgeId: 'ach-coin-starter',
    icon: 'sparkles',
    tone: 'lime',
    titleRu: 'Первые Ree Коины',
    titleUk: 'Перші Ree Коїни',
    titleEn: 'First Ree Coins',
    descRu: 'Заработайте суммарно 100 Ree Коинов в кликере или за задания.',
    descUk: 'Заробіть сумарно 100 Ree Коїнів у клікері або за завдання.',
    descEn: 'Earn 100 cumulative Ree Coins from clicking or quests.',
    badgeRu: 'Коин-старт',
    badgeUk: 'Коїн-старт',
    badgeEn: 'Coin Starter',
    target: 100,
    getCurrent: (s) => Math.max(s.reeCoins?.totalEarned || 0, s.reeCoins?.balance || 0)
  },
  {
    id: 'coin-tycoon',
    badgeId: 'ach-coin-tycoon',
    icon: 'award',
    tone: 'owner-gold',
    titleRu: 'Магнат Ree Коинов',
    titleUk: 'Магнат Ree Коїнів',
    titleEn: 'Coin Tycoon',
    descRu: 'Накопите суммарно 1 000 Ree Коинов за всё время.',
    descUk: 'Заробіть сумарно 1 000 Ree Коїнів за весь час.',
    descEn: 'Earn 1,000 cumulative Ree Coins overall.',
    badgeRu: 'Магнат RC',
    badgeUk: 'Магнат RC',
    badgeEn: 'Coin Tycoon',
    target: 1000,
    getCurrent: (s) => Math.max(s.reeCoins?.totalEarned || 0, s.reeCoins?.balance || 0)
  },
  {
    id: 'clicker-500',
    badgeId: 'ach-clicker-500',
    icon: 'zap',
    tone: 'lime',
    titleRu: 'Ритм монеты',
    titleUk: 'Ритм монети',
    titleEn: 'Coin Tapper',
    descRu: 'Сделайте 500 нажатий по 3D-монете в разделе Ree Коины.',
    descUk: 'Зробіть 500 натискань по 3D-монеті в розділі Ree Коїни.',
    descEn: 'Tap the 3D Ree Coin 500 times.',
    badgeRu: 'Кликер Pro',
    badgeUk: 'Клікер Pro',
    badgeEn: '500 Taps',
    target: 500,
    getCurrent: (s) => s.reeCoins?.totalClicks || 0
  },
  {
    id: 'gift-collector',
    badgeId: 'ach-gift-collector',
    icon: 'award',
    tone: 'accent',
    titleRu: 'Первый подарок',
    titleUk: 'Перший подарунок',
    titleEn: 'First Collectible',
    descRu: 'Приобретите подарок в свой профиль Ree ID или отправьте подарок другу.',
    descUk: 'Придбайте подарунок у свій профіль Ree ID або надішліть другу.',
    descEn: 'Add a collectible gift to your Ree ID or send one to a friend.',
    badgeRu: 'Коллекционер',
    badgeUk: 'Колекціонер',
    badgeEn: 'Gifter',
    target: 1,
    getCurrent: (s) => resolveGiftsList(s.reeId?.gifts, s.receivedGifts).length + (s.stats?.giftsSent || 0)
  },
  {
    id: 'gift-upgrader',
    badgeId: 'ach-gift-upgrader',
    icon: 'sparkles',
    tone: 'owner-gold',
    titleRu: 'Мастер улучшений',
    titleUk: 'Майстер покращень',
    titleEn: 'Collectible Crafter',
    descRu: 'Улучшите любой подходящий подарок в редкий номерной экземпляр #.',
    descUk: 'Покращіть будь-який подарунок у рідкісний номерний екземпляр #.',
    descEn: 'Upgrade any eligible gift into a numbered rare collectible.',
    badgeRu: '#Номерной',
    badgeUk: '#Номерний',
    badgeEn: 'Upgrader',
    target: 1,
    getCurrent: (s) =>
      resolveGiftsList(s.reeId?.gifts, s.receivedGifts).some((g) => Boolean(g.upgraded)) ? 1 : 0
  },
  {
    id: 'friends-circle',
    badgeId: 'ach-friends-circle',
    icon: 'users',
    tone: 'lime',
    titleRu: 'Своя компания',
    titleUk: 'Своя компанія',
    titleEn: 'Squad Circle',
    descRu: 'Добавьте минимум 3 друзей в зашифрованный список друзей.',
    descUk: 'Додайте щонайменше 3 друзів у зашифрований список друзів.',
    descEn: 'Add at least 3 friends to your E2EE Friends list.',
    badgeRu: 'Команда',
    badgeUk: 'Команда',
    badgeEn: 'Squad',
    target: 3,
    getCurrent: (s) => s.friends?.length || 0
  },
  {
    id: 'server-architect',
    badgeId: 'ach-server-architect',
    icon: 'globe',
    tone: 'owner-cyan',
    titleRu: 'Сетевой архитектор',
    titleUk: 'Мережевий архітектор',
    titleEn: 'Network Architect',
    descRu: 'Создайте свой локальный сервер с движком или добавьте 2 сервера в список.',
    descUk: 'Створіть власний сервер з рушієм або додайте 2 сервери до списку.',
    descEn: 'Host a local engine server or save 2 servers in your list.',
    badgeRu: 'Админ сети',
    badgeUk: 'Адмін мережі',
    badgeEn: 'Architect',
    target: 2,
    getCurrent: (s) => (s.servers?.length || 0) + (s.hostedServers?.length || 0) * 2
  }
];

export const GRANTABLE_EXTRA_BADGES: {
  id: string;
  labelRu: string;
  labelUk: string;
  labelEn: string;
  tone: string;
}[] = [
  { id: 'grant-verified', labelRu: 'Проверено @Seniiree', labelUk: 'Перевірено @Seniiree', labelEn: 'Verified by @Seniiree', tone: 'owner-lime' },
  { id: 'grant-vip', labelRu: 'VIP Reit', labelUk: 'VIP Reit', labelEn: 'VIP Reit', tone: 'owner-gold' },
  { id: 'grant-friend', labelRu: 'Друг создателя', labelUk: 'Друг творця', labelEn: 'Creator Friend', tone: 'owner-amethyst' },
  { id: 'grant-legend', labelRu: 'Легенда Reit', labelUk: 'Легенда Reit', labelEn: 'Reit Legend', tone: 'owner-cyan' }
];

export function evaluateAchievements(state: PersistedState): {
  newlyUnlockedIds: string[];
  allUnlockedIds: string[];
} {
  const existing = new Set(state.stats?.unlockedAchievements || []);
  const newlyUnlockedIds: string[] = [];

  for (const ach of LAUNCHER_ACHIEVEMENTS) {
    const earned = ach.getCurrent(state) >= ach.target;
    if (earned || existing.has(ach.id)) {
      if (!existing.has(ach.id)) {
        newlyUnlockedIds.push(ach.id);
      }
      existing.add(ach.id);
    }
  }

  return {
    newlyUnlockedIds,
    allUnlockedIds: Array.from(existing)
  };
}

export function getAchievementById(id: string): LauncherAchievement | undefined {
  return LAUNCHER_ACHIEVEMENTS.find((a) => a.id === id);
}

export function getAchievementByBadgeId(badgeId: string): LauncherAchievement | undefined {
  return LAUNCHER_ACHIEVEMENTS.find((a) => a.badgeId === badgeId);
}

const EXTRA_BADGE_DESCRIPTIONS: Record<string, { ru: string; uk: string; en: string }> = {
  'owner-creator': {
    ru: 'Создатель и автор проекта Reit Launcher и экосистемы Ree.',
    uk: 'Творець та автор проєкту Reit Launcher і екосистеми Ree.',
    en: 'Creator of Reit Launcher and the Ree ecosystem.'
  },
  'owner-dev': {
    ru: 'Официальный разработчик ядра и обновлений Reit Launcher.',
    uk: 'Офіційний розробник ядра та оновлень Reit Launcher.',
    en: 'Official Reit Launcher developer.'
  },
  'owner-founder': {
    ru: 'Основатель Reit Launcher — с самого первого релиза.',
    uk: 'Засновник Reit Launcher — з найпершого релізу.',
    en: 'Founder of Reit Launcher.'
  },
  'owner-staff': {
    ru: 'Участник команды поддержки и модерации Reit.',
    uk: 'Учасник команди підтримки та модерації Reit.',
    en: 'Official Reit Staff member.'
  },
  'grant-verified': {
    ru: 'Подтверждённый профиль, лично проверенный @Seniiree.',
    uk: 'Підтверджений профіль, особисто перевірений @Seniiree.',
    en: 'Verified profile endorsed by @Seniiree.'
  },
  'grant-vip': {
    ru: 'Эксклюзивный VIP-статус в экосистеме Reit.',
    uk: 'Ексклюзивний VIP-статус в екосистемі Reit.',
    en: 'Exclusive VIP member of Reit.'
  },
  'grant-friend': {
    ru: 'Близкий друг создателя @Seniiree.',
    uk: 'Близький друг творця @Seniiree.',
    en: 'Close friend of creator @Seniiree.'
  },
  'grant-legend': {
    ru: 'Легендарный значок, выданный вручную разработчиком.',
    uk: 'Легендарний значок, виданий вручну розробником.',
    en: 'Legendary badge granted by the developer.'
  }
};

export function getBadgeDisplayMeta(
  badgeId: string,
  lang: LanguageCode
): { label: string; tone: string; description?: string } | null {
  const owner = OWNER_BADGES.find((o) => o.id === badgeId);
  if (owner) {
    const d = EXTRA_BADGE_DESCRIPTIONS[badgeId];
    return {
      label: lang === 'uk' ? owner.labelUk : lang === 'ru' ? owner.labelRu : owner.labelEn,
      tone: owner.tone,
      description: d ? (lang === 'uk' ? d.uk : lang === 'ru' ? d.ru : d.en) : undefined
    };
  }

  const grant = GRANTABLE_EXTRA_BADGES.find((g) => g.id === badgeId);
  if (grant) {
    const d = EXTRA_BADGE_DESCRIPTIONS[badgeId];
    return {
      label: lang === 'uk' ? grant.labelUk : lang === 'ru' ? grant.labelRu : grant.labelEn,
      tone: grant.tone,
      description: d ? (lang === 'uk' ? d.uk : lang === 'ru' ? d.ru : d.en) : undefined
    };
  }

  const ach = getAchievementByBadgeId(badgeId);
  if (ach) {
    return {
      label: lang === 'uk' ? ach.badgeUk : lang === 'ru' ? ach.badgeRu : ach.badgeEn,
      tone: ach.tone,
      description: lang === 'uk' ? ach.descUk : lang === 'ru' ? ach.descRu : ach.descEn
    };
  }

  return null;
}

export function canEquipBadge(params: {
  badgeId: string;
  isOwnerAdmin: boolean;
  unlockedAchievements: string[];
  grantedBadges?: string[];
}): boolean {
  const { badgeId, isOwnerAdmin, unlockedAchievements, grantedBadges = [] } = params;
  if (OWNER_BADGES.some((o) => o.id === badgeId)) {
    return isOwnerAdmin || grantedBadges.includes(badgeId);
  }
  if (GRANTABLE_EXTRA_BADGES.some((g) => g.id === badgeId)) {
    return grantedBadges.includes(badgeId) || isOwnerAdmin;
  }
  const ach = getAchievementByBadgeId(badgeId);
  if (ach) {
    return unlockedAchievements.includes(ach.id) || grantedBadges.includes(badgeId);
  }
  return false;
}
