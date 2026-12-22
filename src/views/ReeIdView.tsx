import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  Cloud,
  Coins,
  Eye,
  EyeOff,
  Gift,
  GripVertical,
  ImagePlus,
  KeyRound,
  Link2,
  Lock,
  LogIn,
  LogOut,
  Pin,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  SmilePlus,
  Sparkles,
  Trash2,
  Trophy,
  Unlink,
  Upload,
  UserCheck,
  X
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AvatarDecorationId,
  CloudArchivedInstance,
  CloudSyncBundle,
  CloudWorldRecord,
  FriendMessage,
  FriendRecord,
  GiftCatalogItem,
  HostedServerProfile,
  LanguageCode,
  LauncherAccount,
  LauncherSettings,
  LauncherStats,
  LinkedOAuthProviders,
  ProfileEffectId,
  ReceivedGift,
  ReeCoinsState,
  ReeIdProfile,
  SavedCape,
  SavedReeAccount,
  SavedServer,
  SavedSkin
} from '../types/launcher';
import { t, tr } from '../lib/i18n';
import {
  authenticateElyBy,
  authenticateGoogleReeId,
  authenticateMicrosoft,
  cloudDeleteReeId
} from '../lib/bridge';
import { OWNER_BADGES } from '../lib/admin';
import { computeGiftSellInfo, formatReeCoins, getGiftById, getGiftEffectFilter, getGiftTitle, getGiftUpgradeCost, resolveGiftsList, sortGiftsForDisplay } from '../lib/reeCoins';
import { isGiftItemUpgradableEffective } from '../lib/liveAdmin';
import {
  canEquipBadge,
  getBadgeDisplayMeta,
  GRANTABLE_EXTRA_BADGES,
  LAUNCHER_ACHIEVEMENTS
} from '../lib/achievements';
import { parseGrantCode } from '../lib/grants';
import { BadgeIconBar, renderBadgeGlyph, sortBadgeIds } from '../components/BadgeIconBar';
import {
  getActiveCloudMirrors,
  pullNewestFromAllClouds,
  resolveReeIdOAuthLogin,
  syncProfileToAllClouds
} from '../lib/reeSync';
import { GoogleConsentModal } from '../components/GoogleConsentModal';
import { CollectiblePatternBg, CollectibleSymbolIcon } from '../components/CollectiblePatternBg';

export interface MicrosoftAuthSyncPayload {
  username: string;
  uuid: string;
  mclcAuth?: Record<string, unknown>;
  refreshToken?: string;
}

export interface ElyByAuthSyncPayload {
  username: string;
  uuid: string;
  accessToken: string;
  clientToken: string;
}

interface ReeIdViewProps {
  reeId: ReeIdProfile | null;
  reeAccounts?: SavedReeAccount[];
  reeIdVault?: Record<string, ReeIdProfile>;
  isOwnerAdmin?: boolean;
  stats?: LauncherStats;
  unlockedAchievements?: string[];
  achievementDates?: Record<string, string>;
  receivedGifts?: ReceivedGift[];
  effectiveCatalog?: GiftCatalogItem[];
  reeCoinsBalance?: number;
  reeCoinsState?: ReeCoinsState;
  archivedInstances?: CloudArchivedInstance[];
  cloudWorlds?: CloudWorldRecord[];
  friends?: FriendRecord[];
  friendMessages?: Record<string, FriendMessage[]>;
  activeAccountId?: string;
  settings: LauncherSettings;
  savedSkins?: SavedSkin[];
  savedCapes?: SavedCape[];
  servers?: SavedServer[];
  hostedServers?: HostedServerProfile[];
  accounts?: LauncherAccount[];
  lang: LanguageCode;
  embedded?: boolean;
  onUpdateReeId: (next: ReeIdProfile | null) => void;
  onUpdateGifts?: (next: ReceivedGift[]) => void;
  onUpgradeGift?: (giftInstanceId: string) => boolean;
  onSellGift?: (giftInstanceId: string) => boolean;
  onOpenCoins?: () => void;
  onSwitchReeAccount?: (id: string) => void;
  onRemoveReeAccount?: (id: string) => void;
  pendingDeleteReeId?: string | null;
  onClearPendingDeleteReeId?: () => void;
  onApplyCloudBundle?: (bundle: CloudSyncBundle, accountKey?: string) => void;
  onUpdateSettings: (next: LauncherSettings) => void;
  onMicrosoftAuthSuccess: (ms: MicrosoftAuthSyncPayload) => void;
  onElyByAuthSuccess?: (ely: ElyByAuthSyncPayload) => void;
}

type EditorTab = 'profile' | 'appearance' | 'gifts' | 'oauth';
type EmojiCategoryId = 'smileys' | 'gaming' | 'symbols' | 'nature' | 'hearts' | 'objects' | 'flags';

interface EmojiEntry {
  char: string;
  tags: string;
}

const BANNER_PRESETS = [
  '#231B36',
  '#191624',
  '#892CDC',
  '#143311',
  '#0F2942',
  '#3A1624',
  '#362712',
  '#27272A'
];

const SURFACE_THEMES = [
  { id: 'obsidian', name: 'Obsidian Matte', primary: '#12101A', accent: '#8ACE00' },
  { id: 'graphite', name: 'Graphite', primary: '#16161B', accent: '#A1A1AA' },
  { id: 'amethyst', name: 'Deep Amethyst', primary: '#161024', accent: '#A855F7' },
  { id: 'slate', name: 'Midnight Slate', primary: '#0F1724', accent: '#38BDF8' },
  { id: 'crimson', name: 'Muted Crimson', primary: '#1C1015', accent: '#F43F5E' },
  { id: 'moss', name: 'Dark Forest', primary: '#0F1C16', accent: '#22C55E' }
];

const AVATAR_RINGS: { id: AvatarDecorationId; labelRu: string; labelUk: string; labelEn: string }[] = [
  { id: 'none', labelRu: 'Без рамки', labelUk: 'Без рамки', labelEn: 'None' },
  { id: 'neon-ring', labelRu: 'Лайм', labelUk: 'Лайм', labelEn: 'Lime' },
  { id: 'amethyst-aura', labelRu: 'Аметист', labelUk: 'Аметист', labelEn: 'Amethyst' },
  { id: 'cyber-glitch', labelRu: 'Дуо-контур', labelUk: 'Дуо-контур', labelEn: 'Duo Ring' },
  { id: 'flame', labelRu: 'Янтарь', labelUk: 'Бурштин', labelEn: 'Amber' },
  { id: 'galaxy', labelRu: 'Индиго', labelUk: 'Індиго', labelEn: 'Indigo' },
  { id: 'cat-ears', labelRu: 'Графит', labelUk: 'Графіт', labelEn: 'Graphite' },
  { id: 'crown', labelRu: 'Золото', labelUk: 'Золото', labelEn: 'Gold' }
];

const SURFACE_TEXTURES: { id: ProfileEffectId; labelRu: string; labelUk: string; labelEn: string }[] = [
  { id: 'none', labelRu: 'Чистый фон', labelUk: 'Чистий фон', labelEn: 'Clean' },
  { id: 'sparkles', labelRu: 'Микро-точки', labelUk: 'Мікро-крапки', labelEn: 'Micro Dots' },
  { id: 'rain', labelRu: 'Штриховка', labelUk: 'Штрихування', labelEn: 'Hairlines' },
  { id: 'sakura', labelRu: 'Тёплое свечение', labelUk: 'Теплий відтінок', labelEn: 'Warm Tint' },
  { id: 'matrix', labelRu: 'Сканлайны', labelUk: 'Сканлайни', labelEn: 'Scanlines' }
];

const PRESENCE_OPTIONS: {
  id: NonNullable<ReeIdProfile['presence']>;
  color: string;
  labelRu: string;
  labelUk: string;
  labelEn: string;
}[] = [
  { id: 'online', color: '#23A55A', labelRu: 'В сети', labelUk: 'В мережі', labelEn: 'Online' },
  { id: 'idle', color: '#F0B232', labelRu: 'Не активен', labelUk: 'Відійшов', labelEn: 'Idle' },
  { id: 'dnd', color: '#F23F43', labelRu: 'Не беспокоить', labelUk: 'Не турбувати', labelEn: 'Do Not Disturb' },
  { id: 'invisible', color: '#80848E', labelRu: 'Невидимка', labelUk: 'Невидимий', labelEn: 'Invisible' }
];

const EMOJI_CATEGORIES: {
  id: EmojiCategoryId;
  icon: string;
  labelRu: string;
  labelUk: string;
  labelEn: string;
  items: EmojiEntry[];
}[] = [
  {
    id: 'smileys',
    icon: '😀',
    labelRu: 'Смайлы',
    labelUk: 'Смайли',
    labelEn: 'Smileys',
    items: [
      { char: '😀', tags: 'grin smile веселый улыбка' },
      { char: '😃', tags: 'happy smile радость' },
      { char: '😄', tags: 'laugh smile смех' },
      { char: '😁', tags: 'grin зубы' },
      { char: '😆', tags: 'xd laugh смешно' },
      { char: '😂', tags: 'lol tears смех слезы' },
      { char: '🤣', tags: 'rofl lol ржач' },
      { char: '🥲', tags: 'tear smile' },
      { char: '😊', tags: 'blush cute милый' },
      { char: '😇', tags: 'angel halo ангел' },
      { char: '🙂', tags: 'slight smile' },
      { char: '🙃', tags: 'upside down вверх ногами' },
      { char: '😉', tags: 'wink подмиг' },
      { char: '😌', tags: 'calm relaxed покой' },
      { char: '😍', tags: 'love heart eyes любовь' },
      { char: '🥰', tags: 'love hearts тепло' },
      { char: '😘', tags: 'kiss поцелуй' },
      { char: '😋', tags: 'yum вкус' },
      { char: '😛', tags: 'tongue язык' },
      { char: '😜', tags: 'crazy wink' },
      { char: '🤪', tags: 'zany crazy сумасшедший' },
      { char: '🤨', tags: 'sus eyebrow скептик' },
      { char: '🧐', tags: 'monocle думает' },
      { char: '🤓', tags: 'nerd ботан очки' },
      { char: '😎', tags: 'cool sunglasses крутой очки' },
      { char: '🥸', tags: 'disguise' },
      { char: '🤩', tags: 'star eyes восторг' },
      { char: '🥳', tags: 'party праздник' },
      { char: '😏', tags: 'smirk ухмылка' },
      { char: '😒', tags: 'unamused недоволен' },
      { char: '😔', tags: 'sad грусть' },
      { char: '😕', tags: 'confused' },
      { char: '🥺', tags: 'pleading милый прошу' },
      { char: '😢', tags: 'cry слеза грусть' },
      { char: '😭', tags: 'sob плач' },
      { char: '😤', tags: 'huff пар' },
      { char: '😠', tags: 'angry злой' },
      { char: '😡', tags: 'rage ярость' },
      { char: '🤯', tags: 'mind blown взрыв мозга' },
      { char: '😳', tags: 'flushed шок' },
      { char: '🥵', tags: 'hot жарко' },
      { char: '🥶', tags: 'cold холодно' },
      { char: '😱', tags: 'scream страх' },
      { char: '🤔', tags: 'think думать' },
      { char: '🤭', tags: 'giggle хихи' },
      { char: '🤫', tags: 'shh тихо' },
      { char: '😶', tags: 'silent молчание' },
      { char: '😐', tags: 'neutral покерфейс' },
      { char: '😑', tags: 'expressionless' },
      { char: '🙄', tags: 'eyeroll закатил глаза' },
      { char: '🥱', tags: 'yawn зевок' },
      { char: '😴', tags: 'sleep сплю сон' },
      { char: '🤤', tags: 'drool слюни' },
      { char: '😵', tags: 'dizzy' },
      { char: '🤐', tags: 'zipper молчок' },
      { char: '🥴', tags: 'woozy' },
      { char: '🤒', tags: 'sick болен' },
      { char: '🤑', tags: 'money деньги' },
      { char: '🤠', tags: 'cowboy ковбой' },
      { char: '😈', tags: 'devil демон черт' },
      { char: '👿', tags: 'imp демон' },
      { char: '🤡', tags: 'clown клоун' },
      { char: '👻', tags: 'ghost призрак' },
      { char: '💀', tags: 'skull череп' },
      { char: '☠️', tags: 'skull bones пират череп' },
      { char: '👽', tags: 'alien пришелец нло' },
      { char: '👾', tags: 'space invader игра пиксель' },
      { char: '🤖', tags: 'robot робот бот' },
      { char: '🎃', tags: 'pumpkin тыква хэллоуин' }
    ]
  },
  {
    id: 'gaming',
    icon: '🎮',
    labelRu: 'Игры',
    labelUk: 'Ігри',
    labelEn: 'Gaming',
    items: [
      { char: '🎮', tags: 'game controller геймпад играть' },
      { char: '🕹️', tags: 'joystick аркада джойстик' },
      { char: '⚔️', tags: 'swords pvp пвп мечи битва' },
      { char: '🛡️', tags: 'shield щит защита' },
      { char: '🏹', tags: 'bow arrow лук стрела' },
      { char: '🪓', tags: 'axe топор' },
      { char: '⛏️', tags: 'pickaxe кирка майнкрафт шахта' },
      { char: '💎', tags: 'diamond алмаз гем' },
      { char: '🪙', tags: 'coin монета золото' },
      { char: '🧱', tags: 'brick block блок стройка' },
      { char: '🧪', tags: 'potion зелье алхимия' },
      { char: '🔮', tags: 'crystal magic магия шар' },
      { char: '✨', tags: 'sparkles искры блеск' },
      { char: '⚡', tags: 'bolt lightning молния энергия' },
      { char: '🔥', tags: 'fire огонь стрик' },
      { char: '💣', tags: 'bomb бомба тнт' },
      { char: '💥', tags: 'boom взрыв' },
      { char: '🎯', tags: 'target цель снайпер' },
      { char: '🏆', tags: 'trophy кубок победа' },
      { char: '🥇', tags: 'first gold золото' },
      { char: '🥈', tags: 'second silver серебро' },
      { char: '🥉', tags: 'third bronze бронза' },
      { char: '🎖️', tags: 'medal медаль' },
      { char: '👑', tags: 'crown корона король' },
      { char: '🧩', tags: 'puzzle пазл мод' },
      { char: '🎲', tags: 'dice кубик рандом' },
      { char: '♟️', tags: 'chess шахматы' },
      { char: '🗺️', tags: 'map карта мир' },
      { char: '🧭', tags: 'compass компас' },
      { char: '⛺', tags: 'tent лагерь' },
      { char: '🚀', tags: 'rocket ракета запуск' },
      { char: '🛸', tags: 'ufo нло' },
      { char: '🐉', tags: 'dragon дракон край' },
      { char: '🐲', tags: 'dragon head дракон' },
      { char: '🧟', tags: 'zombie зомби' },
      { char: '🧙', tags: 'wizard маг' },
      { char: '🥷', tags: 'ninja ниндзя' },
      { char: '🏴‍☠️', tags: 'pirate пират флаг' },
      { char: '🟩', tags: 'green cube крипер квадрат' },
      { char: '🟪', tags: 'purple cube аметист обсидиан' }
    ]
  },
  {
    id: 'symbols',
    icon: '✦',
    labelRu: 'Символы',
    labelUk: 'Символи',
    labelEn: 'Symbols',
    items: [
      { char: '★', tags: 'star звезда' },
      { char: '☆', tags: 'star outline звезда' },
      { char: '✦', tags: 'spark star четырёхконечная' },
      { char: '✧', tags: 'spark star outline' },
      { char: '✩', tags: 'star' },
      { char: '✪', tags: 'star circle' },
      { char: '✫', tags: 'star' },
      { char: '✬', tags: 'star' },
      { char: '✭', tags: 'star' },
      { char: '✮', tags: 'star' },
      { char: '✯', tags: 'pinwheel star' },
      { char: '✰', tags: 'shadow star' },
      { char: '❖', tags: 'diamond ornament ромб' },
      { char: '◈', tags: 'diamond ромб' },
      { char: '◇', tags: 'diamond outline ромб' },
      { char: '◆', tags: 'diamond filled ромб' },
      { char: '◉', tags: 'fisheye точка круг' },
      { char: '○', tags: 'circle круг' },
      { char: '●', tags: 'dot точка' },
      { char: '◎', tags: 'bullseye цель' },
      { char: '◐', tags: 'half circle' },
      { char: '◑', tags: 'half circle' },
      { char: '♠', tags: 'spade пики карты' },
      { char: '♣', tags: 'club трефы карты' },
      { char: '♥', tags: 'heart черви сердце' },
      { char: '♦', tags: 'diamond бубны' },
      { char: '♤', tags: 'spade outline' },
      { char: '♧', tags: 'club outline' },
      { char: '♡', tags: 'heart outline сердце' },
      { char: '♢', tags: 'diamond outline' },
      { char: '♪', tags: 'music note нота музыка' },
      { char: '♫', tags: 'music notes ноты музыка' },
      { char: '♬', tags: 'beamed notes музыка' },
      { char: '♭', tags: 'flat бемоль' },
      { char: '♯', tags: 'sharp диез хештег' },
      { char: '∞', tags: 'infinity бесконечность' },
      { char: '☯', tags: 'yin yang инь янь' },
      { char: '☮', tags: 'peace мир' },
      { char: '☸', tags: 'wheel' },
      { char: '⚛', tags: 'atom атом наука' },
      { char: '⚙', tags: 'gear шестерня настройки' },
      { char: '⚒', tags: 'hammers молот стройка' },
      { char: '⚔', tags: 'crossed swords мечи' },
      { char: '⚖', tags: 'scales весы баланс' },
      { char: '⚓', tags: 'anchor якорь' },
      { char: '⚜', tags: 'fleur лилия' },
      { char: '☄', tags: 'comet комета' },
      { char: '☀', tags: 'sun солнце' },
      { char: '☼', tags: 'sun rays солнце' },
      { char: '☾', tags: 'crescent moon луна месяц' },
      { char: '☽', tags: 'moon луна' },
      { char: '❄', tags: 'snowflake снег снежинка' },
      { char: '❅', tags: 'snowflake снежинка' },
      { char: '❆', tags: 'snowflake снежинка' },
      { char: '✿', tags: 'flower цветок' },
      { char: '❀', tags: 'flower цветок' },
      { char: '❁', tags: 'flower цветок' },
      { char: '♛', tags: 'queen crown корона' },
      { char: '♕', tags: 'queen outline корона' },
      { char: '♚', tags: 'king король' },
      { char: '♔', tags: 'king outline' },
      { char: '✓', tags: 'check галочка ок' },
      { char: '✔', tags: 'heavy check галочка' },
      { char: '✕', tags: 'cross крест' },
      { char: '✖', tags: 'heavy cross крест' },
      { char: '✚', tags: 'plus крест' },
      { char: '✞', tags: 'cross крест' },
      { char: '✠', tags: 'maltese cross' },
      { char: '✴', tags: 'eight pointed star' },
      { char: '✵', tags: 'pinwheel star' },
      { char: '✶', tags: 'six pointed star' },
      { char: '✸', tags: 'heavy star' },
      { char: '→', tags: 'arrow right стрелка' },
      { char: '←', tags: 'arrow left стрелка' },
      { char: '↑', tags: 'arrow up стрелка' },
      { char: '↓', tags: 'arrow down стрелка' },
      { char: '↔', tags: 'arrow both' },
      { char: '↗', tags: 'arrow up right' },
      { char: '⇒', tags: 'double arrow' },
      { char: '⇔', tags: 'double arrow' },
      { char: '∆', tags: 'delta треугольник' },
      { char: '∇', tags: 'nabla треугольник' },
      { char: '∑', tags: 'sum сумма' },
      { char: '√', tags: 'root корень' },
      { char: '≈', tags: 'approx примерно' },
      { char: '≠', tags: 'not equal не равно' },
      { char: 'Ω', tags: 'omega омега' },
      { char: 'α', tags: 'alpha альфа' },
      { char: 'β', tags: 'beta бета' },
      { char: 'θ', tags: 'theta тета' },
      { char: 'λ', tags: 'lambda лямбда' },
      { char: 'π', tags: 'pi пи' },
      { char: 'ψ', tags: 'psi пси' },
      { char: 'ω', tags: 'omega омега' },
      { char: '※', tags: 'reference mark' },
      { char: '†', tags: 'dagger кинжал' },
      { char: '‡', tags: 'double dagger' },
      { char: '§', tags: 'section параграф майнкрафт' },
      { char: '™', tags: 'trademark тм' },
      { char: '©', tags: 'copyright' },
      { char: '®', tags: 'registered' }
    ]
  },
  {
    id: 'nature',
    icon: '🐱',
    labelRu: 'Природа',
    labelUk: 'Природа',
    labelEn: 'Nature',
    items: [
      { char: '🐱', tags: 'cat кот кошка тилкайо' },
      { char: '🐈', tags: 'cat кот' },
      { char: '🐈‍⬛', tags: 'black cat черный кот' },
      { char: '🦊', tags: 'fox лиса' },
      { char: '🐺', tags: 'wolf волк' },
      { char: '🐶', tags: 'dog собака пес' },
      { char: '🐻', tags: 'bear медведь' },
      { char: '🐼', tags: 'panda панда' },
      { char: '🐯', tags: 'tiger тигр' },
      { char: '🦁', tags: 'lion лев' },
      { char: '🐸', tags: 'frog лягушка жаба' },
      { char: '🐧', tags: 'penguin пингвин линукс' },
      { char: '🦉', tags: 'owl сова' },
      { char: '🦅', tags: 'eagle орел' },
      { char: '🦇', tags: 'bat летучая мышь' },
      { char: '🐝', tags: 'bee пчела' },
      { char: '🦋', tags: 'butterfly бабочка' },
      { char: '🐢', tags: 'turtle черепаха' },
      { char: '🐍', tags: 'snake змея питон' },
      { char: '🦖', tags: 'dino динозавр' },
      { char: '🐙', tags: 'octopus осьминог' },
      { char: '🦈', tags: 'shark акула' },
      { char: '🌸', tags: 'sakura blossom сакура цветок' },
      { char: '🌹', tags: 'rose роза' },
      { char: '🌻', tags: 'sunflower подсолнух' },
      { char: '🌱', tags: 'sprout росток' },
      { char: '🌲', tags: 'pine tree ель лес' },
      { char: '🌴', tags: 'palm пальма' },
      { char: '🌵', tags: 'cactus кактус' },
      { char: '🍀', tags: 'clover клевер удача' },
      { char: '🍁', tags: 'maple лист осень' },
      { char: '🍄', tags: 'mushroom гриб мухомор' },
      { char: '🌙', tags: 'moon ночь луна' },
      { char: '⭐', tags: 'star звезда' },
      { char: '🌟', tags: 'glowing star звезда' },
      { char: '🌠', tags: 'shooting star падающая звезда' },
      { char: '☁️', tags: 'cloud облако' },
      { char: '⛈️', tags: 'storm гроза' },
      { char: '❄️', tags: 'snow зима снег' },
      { char: '🌊', tags: 'wave волна океан' }
    ]
  },
  {
    id: 'hearts',
    icon: '💜',
    labelRu: 'Сердца и жесты',
    labelUk: 'Серця та жести',
    labelEn: 'Hearts & Gestures',
    items: [
      { char: '❤️', tags: 'red heart красное сердце' },
      { char: '🧡', tags: 'orange heart оранжевое' },
      { char: '💛', tags: 'yellow heart желтое' },
      { char: '💚', tags: 'green heart лайм зеленое' },
      { char: '💙', tags: 'blue heart синее' },
      { char: '💜', tags: 'purple heart фиолетовое аметист' },
      { char: '🖤', tags: 'black heart черное обсидиан' },
      { char: '🤍', tags: 'white heart белое' },
      { char: '🤎', tags: 'brown heart' },
      { char: '💔', tags: 'broken heart разбитое' },
      { char: '❣️', tags: 'heart' },
      { char: '💕', tags: 'two hearts' },
      { char: '💞', tags: 'revolving hearts' },
      { char: '💓', tags: 'beating heart' },
      { char: '💗', tags: 'growing heart' },
      { char: '💖', tags: 'sparkling heart' },
      { char: '💘', tags: 'cupid arrow сердце' },
      { char: '💝', tags: 'ribbon heart' },
      { char: '❤️‍🔥', tags: 'heart on fire огонь сердце' },
      { char: '🫶', tags: 'heart hands руки сердце' },
      { char: '🤝', tags: 'handshake рукопожатие' },
      { char: '🙌', tags: 'hands руки ура' },
      { char: '👏', tags: 'clap аплодисменты' },
      { char: '✌️', tags: 'peace victory мир' },
      { char: '🤞', tags: 'fingers crossed удача' },
      { char: '🤟', tags: 'love you' },
      { char: '🤘', tags: 'rock рок' },
      { char: '👌', tags: 'ok окей' },
      { char: '👍', tags: 'thumbs up лайк' },
      { char: '👎', tags: 'thumbs down дизлайк' },
      { char: '✊', tags: 'fist кулак' },
      { char: '👋', tags: 'wave привет пока' },
      { char: '🤙', tags: 'call me шака' },
      { char: '💪', tags: 'muscle сила качок' },
      { char: '👀', tags: 'eyes глаза смотрю' },
      { char: '🧠', tags: 'brain мозг' }
    ]
  },
  {
    id: 'objects',
    icon: '💻',
    labelRu: 'Техника и вещи',
    labelUk: 'Техніка та речі',
    labelEn: 'Tech & Objects',
    items: [
      { char: '💻', tags: 'laptop pc ноут код' },
      { char: '🖥️', tags: 'desktop монитор пк' },
      { char: '⌨️', tags: 'keyboard клавиатура' },
      { char: '🖱️', tags: 'mouse мышь' },
      { char: '📱', tags: 'phone телефон' },
      { char: '🎧', tags: 'headphones наушники музыка' },
      { char: '🎤', tags: 'mic микрофон голос' },
      { char: '📷', tags: 'camera фото' },
      { char: '🎥', tags: 'movie камера видео' },
      { char: '📺', tags: 'tv стрим тв' },
      { char: '🔋', tags: 'battery батарея заряд' },
      { char: '💾', tags: 'floppy диск сохранение' },
      { char: '💿', tags: 'cd диск' },
      { char: '💡', tags: 'bulb идея лампа' },
      { char: '🕯️', tags: 'candle свеча' },
      { char: '📚', tags: 'books книги учеба' },
      { char: '📝', tags: 'memo заметки' },
      { char: '🎨', tags: 'palette арт рисование скин' },
      { char: '☕', tags: 'coffee кофе' },
      { char: '🍵', tags: 'tea чай' },
      { char: '🧋', tags: 'boba чай' },
      { char: '🍕', tags: 'pizza пицца' },
      { char: '🍔', tags: 'burger бургер' },
      { char: '🌮', tags: 'taco тако' },
      { char: '🍩', tags: 'donut пончик' },
      { char: '🍪', tags: 'cookie печенье' },
      { char: '🎂', tags: 'cake торт др' },
      { char: '🚗', tags: 'car машина' },
      { char: '🏎️', tags: 'race car гонка' },
      { char: '🏍️', tags: 'moto байк' },
      { char: '✈️', tags: 'plane самолет' },
      { char: '🛰️', tags: 'satellite спутник' },
      { char: '🏠', tags: 'house дом' },
      { char: '🏰', tags: 'castle замок' }
    ]
  },
  {
    id: 'flags',
    icon: '🚩',
    labelRu: 'Флаги и знаки',
    labelUk: 'Прапори та знаки',
    labelEn: 'Flags & Signs',
    items: [
      { char: '🇺🇦', tags: 'ua ukraine украина' },
      { char: '🇺🇸', tags: 'us usa сша' },
      { char: '🇬🇧', tags: 'uk gb британия' },
      { char: '🇵🇱', tags: 'pl poland польша' },
      { char: '🇩🇪', tags: 'de germany германия' },
      { char: '🇫🇷', tags: 'fr france франция' },
      { char: '🇪🇸', tags: 'es spain испания' },
      { char: '🇮🇹', tags: 'it italy италия' },
      { char: '🇨🇦', tags: 'ca canada канада' },
      { char: '🇯🇵', tags: 'jp japan япония' },
      { char: '🇰🇷', tags: 'kr korea корея' },
      { char: '🇧🇷', tags: 'br brazil бразилия' },
      { char: '🇸🇪', tags: 'se sweden швеция' },
      { char: '🇫🇮', tags: 'fi finland финляндия' },
      { char: '🇳🇴', tags: 'no norway норвегия' },
      { char: '🇨🇿', tags: 'cz czech чехия' },
      { char: '🏁', tags: 'finish флаг гонка' },
      { char: '🚩', tags: 'red flag флаг' },
      { char: '🏳️', tags: 'white flag' },
      { char: '🏴', tags: 'black flag' },
      { char: '☢️', tags: 'radioactive радиация' },
      { char: '☣️', tags: 'biohazard' },
      { char: '⚠️', tags: 'warning внимание' },
      { char: '⛔', tags: 'no entry стоп' },
      { char: '🚫', tags: 'prohibited бан' },
      { char: '✅', tags: 'check ok готово' },
      { char: '💯', tags: '100 сотка' },
      { char: '🆕', tags: 'new новое' },
      { char: '🆘', tags: 'sos помощь' },
      { char: '💤', tags: 'zzz сон афк afk' },
      { char: '💬', tags: 'speech чат' },
      { char: '💭', tags: 'thought мысль' },
      { char: '🔔', tags: 'bell звонок' },
      { char: '🔕', tags: 'mute тишина' },
      { char: '🎵', tags: 'music note звук' },
      { char: '🎶', tags: 'music notes музыка' }
    ]
  }
];

export const ReeIdView: React.FC<ReeIdViewProps> = ({
  reeId,
  reeIdVault,
  isOwnerAdmin = false,
  stats,
  unlockedAchievements = [],
  achievementDates,
  receivedGifts = [],
  effectiveCatalog,
  reeCoinsBalance = 0,
  reeCoinsState,
  archivedInstances = [],
  cloudWorlds = [],
  friends = [],
  friendMessages = {},
  activeAccountId = '',
  settings,
  savedSkins,
  savedCapes,
  servers,
  hostedServers,
  accounts,
  lang,
  embedded = false,
  reeAccounts = [],
  onUpdateReeId,
  onUpdateGifts,
  onUpgradeGift,
  onSellGift,
  onOpenCoins,
  onSwitchReeAccount,
  onRemoveReeAccount,
  pendingDeleteReeId = null,
  onClearPendingDeleteReeId,
  onApplyCloudBundle,
  onMicrosoftAuthSuccess,
  onElyByAuthSuccess
}) => {
  const [authBusy, setAuthBusy] = useState<'google' | 'microsoft' | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [grantInput, setGrantInput] = useState('');
  const [draggingBadgeId, setDraggingBadgeId] = useState<string | null>(null);
  const [elyOpen, setElyOpen] = useState(false);
  const [elyUser, setElyUser] = useState('');
  const [elyPass, setElyPass] = useState('');
  const [elyTotp, setElyTotp] = useState('');
  const [elyNeeds2fa, setElyNeeds2fa] = useState(false);
  const [elyBusy, setElyBusy] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState<keyof LinkedOAuthProviders | null>(null);
  const [unlinkingBusy, setUnlinkingBusy] = useState(false);
  const [deleteAccountTarget, setDeleteAccountTarget] = useState<{
    id: string;
    username: string;
    displayName: string;
    avatarUrl?: string;
  } | null>(null);
  const [deleteStep, setDeleteStep] = useState<1 | 2 | 3>(1);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [googleConsentOpen, setGoogleConsentOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const startDeleteReeAccount = (acc: { id: string; username: string; displayName?: string; avatarUrl?: string }) => {
    setAccountMenuOpen(false);
    setDeleteAccountTarget({
      id: acc.id,
      username: acc.username,
      displayName: acc.displayName || acc.username,
      avatarUrl: acc.avatarUrl
    });
    setDeleteStep(1);
    setDeleteConfirmText('');
  };

  useEffect(() => {
    if (!pendingDeleteReeId) return;
    const hit =
      (reeAccounts || []).find((a) => a.id === pendingDeleteReeId) ||
      (reeId && (reeId.accountKey === pendingDeleteReeId || reeId.username.toLowerCase() === pendingDeleteReeId.toLowerCase())
        ? {
            id: reeId.accountKey || pendingDeleteReeId,
            username: reeId.username,
            displayName: reeId.displayName,
            avatarUrl: reeId.avatarUrl
          }
        : null);
    if (hit) {
      startDeleteReeAccount(hit);
    }
    onClearPendingDeleteReeId?.();
  }, [pendingDeleteReeId, reeAccounts, reeId, onClearPendingDeleteReeId]);
  const reeIdRef = useRef(reeId);
  reeIdRef.current = reeId;
  const [grantBusy, setGrantBusy] = useState(false);
  const catalogById = useMemo(() => {
    const m = new Map<string, GiftCatalogItem>();
    for (const item of effectiveCatalog || []) {
      if (item?.id) m.set(item.id, item);
    }
    return m;
  }, [effectiveCatalog]);
  const [draftUsername, setDraftUsername] = useState(reeId?.username || '');
  useEffect(() => {
    setDraftUsername(reeId?.username || '');
  }, [reeId?.username]);

  const [editorTab, setEditorTab] = useState<EditorTab>('profile');
  const [selectedGiftModal, setSelectedGiftModal] = useState<ReceivedGift | null>(null);
  const [sellConfirmGift, setSellConfirmGift] = useState<ReceivedGift | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [emojiCategory, setEmojiCategory] = useState<EmojiCategoryId>('smileys');
  const [emojiSearch, setEmojiSearch] = useState('');
  const [customGlyphInput, setCustomGlyphInput] = useState('');

  const emojiPickerRef = useRef<HTMLDivElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const bannerFileInputRef = useRef<HTMLInputElement | null>(null);
  const giftListRef = useRef<HTMLDivElement | null>(null);
  const suppressGiftClickRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const latestGiftsRef = useRef<ReceivedGift[]>([]);
  latestGiftsRef.current = resolveGiftsList(reeId?.gifts, receivedGifts);
  const [giftDragPreview, setGiftDragPreview] = useState<{
    giftId: string;
    startIdx: number;
    targetIdx: number;
    slotStep: number;
  } | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
    };
  }, []);

  useEffect(() => {
    if (!emojiOpen && !accountMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (emojiOpen && emojiPickerRef.current && !emojiPickerRef.current.contains(e.target as Node)) {
        setEmojiOpen(false);
      }
      if (accountMenuOpen && accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEmojiOpen(false);
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [emojiOpen, accountMenuOpen]);

  const filteredEmojis = useMemo(() => {
    const q = emojiSearch.trim().toLowerCase();
    if (!q) {
      return EMOJI_CATEGORIES.find((c) => c.id === emojiCategory)?.items || EMOJI_CATEGORIES[0].items;
    }
    const all: EmojiEntry[] = [];
    const seen = new Set<string>();
    for (const cat of EMOJI_CATEGORIES) {
      for (const item of cat.items) {
        if (seen.has(item.char)) continue;
        if (item.char.includes(q) || item.tags.toLowerCase().includes(q)) {
          seen.add(item.char);
          all.push(item);
        }
      }
    }
    return all;
  }, [emojiCategory, emojiSearch]);

  const handleBrowserFileChange = (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'avatar' | 'banner'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !reeId || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) return;
    const startKey = reeId.accountKey || reeId.username.toLowerCase();
    const reader = new FileReader();
    reader.onload = () => {
      const cur = reeIdRef.current;
      if (!cur || (cur.accountKey || cur.username.toLowerCase()) !== startKey) return;
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl || !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(dataUrl)) return;
      if (target === 'avatar') {
        onUpdateReeId({ ...cur, avatarUrl: dataUrl });
      } else {
        onUpdateReeId({ ...cur, bannerImage: dataUrl });
      }
    };
    reader.readAsDataURL(file);
  };

  const pickPhoto = async (target: 'avatar' | 'banner') => {
    if (!reeId) return;
    const startKey = reeId.accountKey || reeId.username.toLowerCase();
    if (window.obsidianAPI?.system?.pickImage) {
      const img = await window.obsidianAPI.system.pickImage();
      const cur = reeIdRef.current;
      if (!cur || (cur.accountKey || cur.username.toLowerCase()) !== startKey) return;
      if (img?.dataUrl) {
        if (target === 'avatar') {
          onUpdateReeId({ ...cur, avatarUrl: img.dataUrl });
        } else {
          onUpdateReeId({ ...cur, bannerImage: img.dataUrl });
        }
      }
      return;
    }
    if (target === 'avatar') {
      avatarFileInputRef.current?.click();
    } else {
      bannerFileInputRef.current?.click();
    }
  };

  const buildFullSeed = () => ({
    settings,
    savedSkins,
    savedCapes,
    servers,
    hostedServers,
    archivedInstances,
    cloudWorlds,
    friends,
    friendMessages,
    activeAccountId,
    receivedGifts: resolveGiftsList(reeId?.gifts, receivedGifts),
    ...(reeCoinsState ? { reeCoinsState } : {}),
    accounts,
    stats: {
      launches: stats?.launches ?? 0,
      modsInstalled: stats?.modsInstalled ?? 0,
      sandboxesLaunched: stats?.sandboxesLaunched ?? 0,
      serversHosted: stats?.serversHosted ?? 0,
      cleanupsDone: stats?.cleanupsDone ?? 0,
      unlockedAchievements,
      achievementDates
    } as LauncherStats
  });

  const executeGoogleAuth = async (forceConsent = false) => {
    setGoogleConsentOpen(false);
    setAuthBusy('google');
    try {
      const res = await authenticateGoogleReeId(settings.googleClientId || '', lang, forceConsent);
      if (res.ok && res.username) {
        const { profile, pulledFromCloud, cloudBundle } = await resolveReeIdOAuthLogin({
          provider: 'google',
          payload: {
            username: res.username,
            displayName: res.displayName || res.username,
            avatarUrl: res.avatarUrl || '',
            email: res.email || '',
            bio: res.bio || 'Ree ID · Google',
            accessToken: res.accessToken,
            refreshToken: res.refreshToken,
            driveGranted: res.driveGranted
          },
          currentReeId: reeId,
          vault: reeIdVault,
          localSeed: buildFullSeed()
        });
        onUpdateReeId(profile);
        if (cloudBundle && onApplyCloudBundle) onApplyCloudBundle(cloudBundle, profile.accountKey || profile.username);
        if (res.driveGranted === false) {
          toast.warning(
            tr(lang, {
              ru: 'Google вошёл, но разрешение на Google Диск не выдано — облачное сохранение не активно.',
              uk: 'Google увійшов, але дозвіл на Google Диск не надано — хмарне збереження не активне.',
              en: 'Signed in to Google without Drive permission — cloud backup is inactive.'
            })
          );
        } else {
          toast.success(
            pulledFromCloud
              ? tr(lang, {
                  ru: `Google → ${profile.displayName} (профиль и настройки восстановлены из самого нового облака)`,
                  uk: `Google → ${profile.displayName} (профіль і налаштування відновлено з найновішої хмари)`,
                  en: `Google → ${profile.displayName} (synced from newest cloud)`
                })
              : `Google → ${profile.displayName}`
          );
        }
      } else if (res.needsConfig) {
        toast.info(
          tr(lang, {
            ru: 'Google OAuth временно не настроен для этого лаунчера',
            uk: 'Google OAuth тимчасово не налаштований для цього лаунчера',
            en: 'Google OAuth is not configured yet'
          })
        );
      } else {
        toast.error(res.error || 'Google OAuth error');
      }
    } finally {
      setAuthBusy(null);
    }
  };

  const handleAuth = async (provider: 'google' | 'microsoft') => {
    if (provider === 'google') {
      setGoogleConsentOpen(true);
      return;
    }
    setAuthBusy(provider);
    try {
      if (provider === 'microsoft') {
        const res = await authenticateMicrosoft();
        if (res.ok && res.username) {
          onMicrosoftAuthSuccess({
            username: res.username,
            uuid: res.uuid || '',
            mclcAuth: res.mclcAuth,
            refreshToken: res.refreshToken
          });
          const { profile, cloudBundle } = await resolveReeIdOAuthLogin({
            provider: 'microsoft',
            payload: {
              username: res.username,
              displayName: res.username,
              avatarUrl: `https://mc-heads.net/avatar/${encodeURIComponent(res.username)}/96`,
              uuid: res.uuid || '',
              bio: 'Ree ID · Microsoft'
            },
            currentReeId: reeId,
            vault: reeIdVault,
            localSeed: (() => {
              const baseSeed = buildFullSeed();
              const prevAccs = baseSeed.accounts || [];
              const hasMs = prevAccs.some(
                (a) => a.type === 'microsoft' && (a.uuid === (res.uuid || '') || a.username === res.username)
              );
              const nextAccs = hasMs
                ? prevAccs
                : [
                    {
                      id: `acc-ms-${res.username.toLowerCase()}`,
                      username: res.username,
                      type: 'microsoft' as const,
                      uuid: res.uuid || '',
                      addedAt: new Date().toISOString()
                    },
                    ...prevAccs
                  ];
              return { ...baseSeed, accounts: nextAccs };
            })()
          });
          onUpdateReeId(profile);
          if (cloudBundle && onApplyCloudBundle) onApplyCloudBundle(cloudBundle, profile.accountKey || profile.username);
          toast.success(`Microsoft & Ree ID → ${res.username}`);
          if (!profile.cloudSync?.provider) {
            toast.info(
              lang === 'uk'
                ? 'Щоб дані зберігалися в хмарі між ПК, увійди ще в Google.'
                : lang === 'ru'
                  ? 'Чтобы данные и профиль сохранялись в облаке между ПК, привяжи Google.'
                  : 'Link Google to back up your profile and settings in the cloud.'
            );
          }
        } else if (!res.cancelled) {
          toast.error(res.error || 'Microsoft auth failed');
        }
        return;
      }
    } finally {
      setAuthBusy(null);
    }
  };

  const handleManualCloudSync = async (direction: 'push' | 'pull') => {
    if (!reeId) return;
    const mirrors = getActiveCloudMirrors(reeId);
    if (mirrors.length === 0) return;
    setCloudBusy(true);
    try {
      if (direction === 'push') {
        const res = await syncProfileToAllClouds(reeId, buildFullSeed());
        if (res.okCount > 0) {
          onUpdateReeId({
            ...reeId,
            cloudMirrors: res.updatedMirrors,
            ...(res.primarySync ? { cloudSync: res.primarySync } : {})
          });
          toast.success(
            lang === 'uk'
              ? 'Профіль та налаштування збережено на Google Drive'
              : lang === 'ru'
                ? 'Профиль и настройки сохранены в Google Диск'
                : 'Profile & settings saved to Google Drive'
          );
        } else {
          toast.error(res.errors[0] || 'Cloud sync failed');
        }
      } else {
        const startKey = reeId.accountKey || reeId.username;
        const pulled = await pullNewestFromAllClouds(reeId);
        const curProf = reeIdRef.current;
        if (!curProf || (curProf.accountKey || curProf.username) !== startKey) return;
        if (pulled.newest) {
          const best = pulled.newest;
          const mergedLinks: LinkedOAuthProviders = {
            ...(curProf.linkedProviders || {}),
            ...(best.profile.linkedProviders || {})
          };
          onUpdateReeId({
            ...curProf,
            ...best.profile,
            linkedProviders: mergedLinks,
            e2eeKeys: curProf.e2eeKeys || best.profile.e2eeKeys,
            gifts: resolveGiftsList(best.profile.gifts, curProf.gifts || receivedGifts),
            connected: true,
            cloudSync: best.meta,
            cloudMirrors: pulled.updatedMirrors
          });
          if (best.bundle && onApplyCloudBundle) onApplyCloudBundle(best.bundle, startKey);
          const srcLabel = 'Google Drive';
          toast.success(
            lang === 'uk'
              ? `Профіль і налаштування завантажено з найновішої хмари (${srcLabel})`
              : lang === 'ru'
                ? `Профиль и настройки загружены из самого нового облака (${srcLabel})`
                : `Restored from newest cloud (${srcLabel})`
          );
        } else if (pulled.errors.length === 0) {
          toast.info(
            lang === 'uk'
              ? 'У хмарі поки що немає збереженого профілю'
              : lang === 'ru'
                ? 'В облаке пока нет сохранённого профиля'
                : 'No cloud backup found yet'
          );
        } else {
          toast.error(pulled.errors[0] || 'Cloud pull failed');
        }
      }
    } finally {
      setCloudBusy(false);
    }
  };

  const unlinkProvider = async (provider: keyof LinkedOAuthProviders) => {
    if (!reeId) return;
    setUnlinkingBusy(true);
    let wipedCloud = false;
    try {
      if (provider === 'google') {
        const mirror =
          reeId.cloudMirrors?.google ||
          (reeId.cloudSync?.provider === 'google' ? reeId.cloudSync : undefined);
        if (mirror && (mirror.accessToken || mirror.refreshToken)) {
          const delRes = await cloudDeleteReeId({
            provider: 'google',
            accessToken: mirror.accessToken,
            refreshToken: mirror.refreshToken,
            remoteId: mirror.remoteId
          });
          wipedCloud = Boolean(delRes?.ok);
        }
      }
      const nextLinks: LinkedOAuthProviders = { ...(reeId.linkedProviders || {}) };
      delete nextLinks[provider];
      const nextMirrors = { ...(reeId.cloudMirrors || {}) };
      if (provider === 'google') {
        delete nextMirrors.google;
      }
      const nextPrimary =
        reeId.cloudSync?.provider === provider
          ? nextMirrors.google || undefined
          : reeId.cloudSync;
      onUpdateReeId({
        ...reeId,
        linkedProviders: nextLinks,
        cloudMirrors: nextMirrors,
        cloudSync: nextPrimary
      });
      setConfirmUnlink(null);
      toast.success(
        wipedCloud
          ? tr(lang, {
              ru: `Привязка ${provider.toUpperCase()} отключена и облачные данные на сервисе удалены`,
              uk: `Привʼязку ${provider.toUpperCase()} вимкнено, а дані з хмари видалено`,
              en: `${provider.toUpperCase()} unlinked & cloud data erased`
            })
          : tr(lang, {
              ru: `Привязка ${provider.toUpperCase()} отключена`,
              uk: `Привʼязку ${provider.toUpperCase()} вимкнено`,
              en: `${provider.toUpperCase()} unlinked`
            })
      );
    } finally {
      setUnlinkingBusy(false);
    }
  };

  const toggleBadge = (id: string) => {
    if (!reeId) return;
    if (
      !canEquipBadge({
        badgeId: id,
        isOwnerAdmin,
        unlockedAchievements,
        grantedBadges: reeId.grantedBadges
      })
    ) {
      return;
    }
    const current = reeId.badges || [];
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    onUpdateReeId({ ...reeId, badges: next });
  };

  const handleRedeemGrantCode = async () => {
    if (!reeId || !grantInput.trim() || grantBusy) return;
    setGrantBusy(true);
    try {
      const parsed = await parseGrantCode(grantInput, reeId.username);
      if (!parsed.ok || !parsed.payload) {
        toast.error(
          tr(lang, {
            ru: parsed.errorRu || 'Неверный код награды',
            uk: parsed.errorUk || 'Невірний код нагороди',
            en: parsed.errorEn || 'Invalid grant code'
          })
        );
        return;
      }
      const curProf = reeIdRef.current || reeId;
      const mergedGranted = Array.from(
        new Set([...(curProf.grantedBadges || []), ...parsed.payload.badges])
      );
      const mergedEquipped = Array.from(
        new Set([...(curProf.badges || []), ...parsed.payload.badges])
      );
      onUpdateReeId({
        ...curProf,
        grantedBadges: mergedGranted,
        badges: mergedEquipped,
        ...(parsed.payload.customTag ? { grantedTag: parsed.payload.customTag } : {})
      });
      setGrantInput('');
      toast.success(
        tr(lang, {
          ru: 'Награда и тег от @Seniiree активированы!',
          uk: 'Нагороду і тег від @Seniiree активовано!',
          en: 'Admin grant redeemed!'
        })
      );
    } finally {
      setGrantBusy(false);
    }
  };

  const handleElyBySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!elyUser.trim() || !elyPass) return;
    setElyBusy(true);
    try {
      const res = await authenticateElyBy({
        username: elyUser.trim(),
        password: elyPass,
        totp: elyTotp.trim() || undefined
      });
      if (res.needs2fa) {
        setElyNeeds2fa(true);
        toast.info(
          tr(lang, {
            ru: 'Введите код 2FA для аккаунта Ely.by',
            uk: 'Введіть код 2FA для акаунта Ely.by',
            en: 'Enter your Ely.by 2FA code'
          })
        );
        return;
      }
      if (res.ok && res.username) {
        onElyByAuthSuccess?.({
          username: res.username,
          uuid: res.uuid || '',
          accessToken: res.accessToken || '',
          clientToken: res.clientToken || ''
        });
        const { profile, cloudBundle } = await resolveReeIdOAuthLogin({
          provider: 'elyby',
          payload: {
            username: res.username,
            displayName: res.username,
            avatarUrl: `https://skinsystem.ely.by/skins/${encodeURIComponent(res.username)}.png`,
            uuid: res.uuid || '',
            bio: 'Ree ID · Ely.by'
          },
          currentReeId: reeId,
          vault: reeIdVault,
          localSeed: buildFullSeed()
        });
        onUpdateReeId(profile);
        if (cloudBundle && onApplyCloudBundle) onApplyCloudBundle(cloudBundle, profile.accountKey || profile.username);
        setElyPass('');
        setElyTotp('');
        setElyNeeds2fa(false);
        setElyOpen(false);
        toast.success(`Ely.by & Ree ID → ${res.username}`);
      } else {
        toast.error(res.error || 'Ely.by auth error');
      }
    } finally {
      setElyBusy(false);
    }
  };

  const presence = PRESENCE_OPTIONS.find((p) => p.id === (reeId?.presence || 'online')) || PRESENCE_OPTIONS[0];
  const memberSince = reeId?.connectedAt
    ? new Date(reeId.connectedAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'uk' ? 'uk-UA' : 'en-US')
    : '';
  const hasSavedOfflineProfile = Boolean(
    reeId &&
      !reeId.connected &&
      reeId.username &&
      reeId.provider === 'google'
  );
  const linked = reeId?.linkedProviders || {};
  const activeDeco = reeId?.avatarDecoration || 'none';
  const activeEffect = reeId?.profileEffect || 'none';
  const primaryTheme = reeId?.themePrimary || '#12101A';
  const accentTheme = reeId?.themeAccent || '#8ACE00';
  const activeBadges = (reeId?.badges || []).filter((bid) =>
    canEquipBadge({
      badgeId: bid,
      isOwnerAdmin,
      unlockedAchievements,
      grantedBadges: reeId?.grantedBadges
    })
  );

  const fallbackAvatar = reeId
    ? `https://mc-heads.net/avatar/${encodeURIComponent(reeId.username)}/96`
    : '';
  const displayAvatar = reeId?.avatarUrl || fallbackAvatar;
  const hasCustomAvatar = Boolean(reeId?.avatarUrl && reeId.avatarUrl !== fallbackAvatar);
  const showStatusLine = Boolean((reeId?.statusText && reeId.statusText.trim()) || (reeId?.statusEmoji && reeId.statusEmoji.trim()));

  return (
    <div className={embedded ? 'row-list' : 'view-container'}>
      <input
        ref={avatarFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: 'none' }}
        onChange={(e) => handleBrowserFileChange(e, 'avatar')}
      />
      <input
        ref={bannerFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: 'none' }}
        onChange={(e) => handleBrowserFileChange(e, 'banner')}
      />

      {!embedded && (
        <header className="page-header">
          <div className="page-title-group">
            <h1 className="page-title">{t(lang, 'reeIdTitle')}</h1>
            <p className="page-subtitle">{t(lang, 'reeIdDesc')}</p>
          </div>
        </header>
      )}

      {!reeId?.connected ? (
        <div className="row-list" style={{ maxWidth: 760, gap: 14 }}>
          {hasSavedOfflineProfile && reeId && (
            <section
              className="panel"
              style={{
                borderColor: 'var(--border-strong)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 12
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <img
                  src={displayAvatar}
                  alt={reeId.displayName}
                  className="skin-head"
                  style={{ width: 44, height: 44, borderRadius: '50%', objectFit: 'cover' }}
                />
                <div>
                  <div className="instance-title">{reeId.displayName} (@{reeId.username})</div>
                  <div className="instance-sub">
                    {lang === 'uk'
                      ? 'Твій збережений профіль Ree ID (банер, фото та OAuth-звʼязки збережені)'
                      : lang === 'ru'
                        ? 'Твой сохранённый профиль Ree ID (баннер, фото и привязки сохранены)'
                        : 'Saved Ree ID profile (banner, photo & linked accounts preserved)'}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onUpdateReeId({ ...reeId, connected: true })}
                >
                  <LogIn size={14} />
                  <span>{lang === 'uk' ? 'Увійти назад' : lang === 'ru' ? 'Войти обратно' : 'Sign back in'}</span>
                </button>
              </div>
            </section>
          )}

          {reeAccounts.length > 0 && (
            <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <span className="field-label" style={{ margin: 0 }}>
                {tr(lang, { ru: 'Сохранённые аккаунты Ree ID', uk: 'Збережені акаунти Ree ID', en: 'Saved Ree ID Accounts' })}
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {reeAccounts.map((acc) => (
                  <div
                    key={acc.id}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 36, gap: 8, padding: '0 12px' }}
                      onClick={() => onSwitchReeAccount?.(acc.id)}
                    >
                      {acc.avatarUrl ? (
                        <img src={acc.avatarUrl} alt="" style={{ width: 20, height: 20, borderRadius: '50%', objectFit: 'cover' }} />
                      ) : (
                        <UserCheck size={14} />
                      )}
                      <span>{acc.displayName || acc.username}</span>
                      <span className="mono" style={{ fontSize: 11, color: 'var(--ink-muted)' }}>@{acc.username}</span>
                    </button>
                    {onRemoveReeAccount && (
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        style={{ height: 36, width: 34, padding: 0 }}
                        title={tr(lang, { ru: `Удалить аккаунт @${acc.username} (3 подтверждения)`, uk: `Видалити акаунт @${acc.username}`, en: `Delete @${acc.username}` })}
                        onClick={() => startDeleteReeAccount(acc)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <h2 className="panel-title">{t(lang, 'reeIdTitle')}</h2>
              <p className="panel-meta" style={{ marginTop: 4 }}>
                {tr(lang, {
                  ru: 'Вход в Ree ID через Google. После входа можно привязать Microsoft (Xbox / Minecraft) и Ely.by.',
                  uk: 'Вхід у Ree ID через Google. Після входу можна привʼязати Microsoft (Xbox / Minecraft) та Ely.by.',
                  en: 'Sign in to Ree ID via Google. After signing in you can link Microsoft (Xbox / Minecraft) and Ely.by.'
                })}
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={authBusy !== null}
                onClick={() => handleAuth('google')}
              >
                <LogIn size={15} />
                <span>
                  {authBusy === 'google'
                    ? '…'
                    : lang === 'uk'
                      ? 'Увійти через Google'
                      : lang === 'ru'
                        ? 'Войти через Google'
                        : 'Sign in with Google'}
                </span>
              </button>
            </div>
          </section>
        </div>
      ) : (
        <div className="row-list" style={{ gap: 14 }}>
          {reeId.cloudMirrors?.google?.driveDenied && (
            <section
              className="panel"
              style={{
                padding: '12px 16px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                borderColor: 'rgba(245, 158, 11, 0.55)',
                backgroundColor: 'rgba(245, 158, 11, 0.08)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220, flex: 1 }}>
                <Cloud size={17} style={{ color: '#f59e0b', flexShrink: 0 }} />
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--ink-primary)' }}>
                    {tr(lang, {
                      ru: 'Google Диск не разрешён — облачное сохранение отключено',
                      uk: 'Google Диск не дозволено — хмарне збереження вимкнено',
                      en: 'Google Drive permission missing — cloud backup disabled'
                    })}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    {tr(lang, {
                      ru: 'При входе через Google не был предоставлен доступ к облачному сохранению. Скины, плащи, серверы и достижения не синхронизируются.',
                      uk: 'Під час входу через Google не надано доступ до хмарного збереження. Скіни, плащі, сервери та досягнення не синхронізуються.',
                      en: 'Cloud sync permission was not granted during Google sign-in. Skins, capes, servers, and achievements cannot sync.'
                    })}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                style={{ height: 34, fontSize: 12.5, backgroundColor: '#f59e0b', color: '#111', borderColor: '#f59e0b' }}
                disabled={authBusy !== null}
                onClick={() => executeGoogleAuth(true)}
              >
                <LogIn size={14} />
                <span>
                  {authBusy === 'google'
                    ? '…'
                    : tr(lang, {
                        ru: 'Войти снова и разрешить',
                        uk: 'Увійти знову й дозволити',
                        en: 'Sign in again & allow'
                      })}
                </span>
              </button>
            </section>
          )}
          {!reeId.cloudSync?.provider && !reeId.cloudMirrors?.google?.driveDenied && (
            <section
              className="panel"
              style={{
                padding: '12px 16px',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                borderColor: 'var(--border-strong)'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 220, flex: 1 }}>
                <Cloud size={17} style={{ color: 'var(--lime)', flexShrink: 0 }} />
                <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                  {lang === 'uk'
                    ? 'Щоб фото, банер, значки та налаштування зберігалися в хмарі між ПК, увійди в Google:'
                    : lang === 'ru'
                      ? 'Чтобы данные, фото, баннер и настройки сохранялись в облаке между ПК, войди в Google:'
                      : 'Sign in with Google to sync your profile, media, and settings in the cloud:'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  style={{ height: 32, fontSize: 12 }}
                  disabled={authBusy !== null}
                  onClick={() => handleAuth('google')}
                >
                  <LogIn size={13} />
                  <span>{authBusy === 'google' ? '…' : lang === 'ru' ? 'Войти в Google' : lang === 'uk' ? 'Увійти в Google' : 'Google'}</span>
                </button>
              </div>
            </section>
          )}
          <div className="accounts-grid">
          {/* Left Column: Clean 3-tab Profile Editor */}
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="ree-profile-editor-tabs" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div ref={accountMenuRef} style={{ position: 'relative' }}>
                  <button
                    type="button"
                    className="btn btn-secondary ree-account-trigger"
                    style={{ height: 32, gap: 7, padding: '0 10px', fontSize: 12 }}
                    onClick={() => setAccountMenuOpen((v) => !v)}
                  >
                    {displayAvatar ? (
                      <img src={displayAvatar} alt="" style={{ width: 17, height: 17, borderRadius: '50%', objectFit: 'cover' }} />
                    ) : (
                      <UserCheck size={13} />
                    )}
                    <span className="mono">@{reeId.username}</span>
                    {reeAccounts.length > 0 && (
                      <span className="tg-pop-pill" style={{ height: 16, minWidth: 16, fontSize: 10 }}>{reeAccounts.length}</span>
                    )}
                    <ChevronDown size={13} style={{ opacity: 0.7 }} />
                  </button>

                  {accountMenuOpen && (
                    <div className="ree-account-dropdown">
                      <div className="tg-pop-list">
                        {reeAccounts.map((acc) => {
                          const isCurrent = reeId.accountKey
                            ? acc.id === reeId.accountKey
                            : acc.username.toLowerCase() === reeId.username.toLowerCase();
                          const badgeCnt = new Set([...(acc.profile?.badges || []), ...(acc.profile?.grantedBadges || [])]).size;
                          return (
                            <div
                              key={acc.id}
                              className={`tg-pop-row ${isCurrent ? 'current' : ''}`}
                              onClick={() => {
                                if (!isCurrent) onSwitchReeAccount?.(acc.id);
                                setAccountMenuOpen(false);
                              }}
                            >
                              <span className={`tg-pop-ring ${isCurrent ? 'active' : ''}`}>
                                {acc.avatarUrl ? (
                                  <img src={acc.avatarUrl} alt="" className="tg-pop-avatar-sm" />
                                ) : (
                                  <span className="tg-pop-avatar-sm tg-pop-fallback-sm">
                                    {(acc.displayName || acc.username || 'R').slice(0, 1).toUpperCase()}
                                  </span>
                                )}
                              </span>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div className="tg-pop-row-name">{acc.displayName || acc.username}</div>
                                <div className="tg-pop-row-sub mono">@{acc.username}</div>
                              </div>
                              {badgeCnt > 0 && (
                                <span className={`tg-pop-pill ${isCurrent ? 'accent' : ''}`}>{badgeCnt}</span>
                              )}
                              {onRemoveReeAccount && (
                                <button
                                  type="button"
                                  className="tg-pop-del"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    startDeleteReeAccount(acc);
                                  }}
                                  title={tr(lang, { ru: 'Удалить аккаунт Ree ID (3 подтверждения)', uk: 'Видалити акаунт Ree ID (3 підтвердження)', en: 'Delete Ree ID account (3 confirmations)' })}
                                >
                                  <X size={11} />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <div className="tg-pop-divider" />
                      <div className="tg-pop-actions">
                        <button
                          type="button"
                          className="tg-pop-action-btn"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            setEditorTab('oauth');
                          }}
                        >
                          <Link2 size={14} style={{ color: 'var(--lime)' }} />
                          <span>{tr(lang, { ru: 'Входы и привязки OAuth', uk: 'Входи й привʼязки OAuth', en: 'Manage OAuth Links' })}</span>
                        </button>
                        <button
                          type="button"
                          className="tg-pop-action-btn"
                          onClick={() => {
                            setAccountMenuOpen(false);
                            onUpdateReeId({ ...reeId, connected: false });
                          }}
                        >
                          <LogIn size={14} style={{ color: 'var(--lime)' }} />
                          <span>{tr(lang, { ru: '+ Добавить / войти в другой', uk: '+ Додати / увійти в інший', en: '+ Add / Switch account' })}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 32, fontSize: 12, color: 'var(--ink-secondary)' }}
                  onClick={() => {
                    onUpdateReeId({ ...reeId, connected: false });
                    toast.success(
                      lang === 'uk'
                        ? 'Ви вийшли з Ree ID — фото, банер і теги збережені'
                        : lang === 'ru'
                          ? 'Вы вышли из Ree ID — фото, баннер и теги сохранены'
                          : 'Signed out — photo, banner & settings preserved'
                    );
                  }}
                  title={tr(lang, {
                    ru: 'Выйти из сессии (все данные профиля сохранятся)',
                    uk: 'Вийти з сесії (усі дані профілю збережуться)',
                    en: 'Log out (Keep profile data)'
                  })}
                >
                  <LogOut size={13} />
                  <span>{lang === 'ru' ? 'Выйти' : lang === 'uk' ? 'Вийти' : 'Log out'}</span>
                </button>
              </div>

              <div className="seg-group" style={{ width: '100%' }}>
                <button
                  type="button"
                  className={`seg-btn ${editorTab === 'profile' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setEditorTab('profile')}
                >
                  {lang === 'uk' ? 'Профіль' : lang === 'ru' ? 'Профиль' : 'Profile'}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${editorTab === 'appearance' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setEditorTab('appearance')}
                >
                  {lang === 'uk' ? 'Оформлення' : lang === 'ru' ? 'Оформление' : 'Appearance'}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${editorTab === 'gifts' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setEditorTab('gifts')}
                >
                  {tr(lang, {
                    ru: `Подарки (${(reeId.gifts && reeId.gifts.length > 0 ? reeId.gifts : receivedGifts || []).length})`,
                    uk: `Подарунки (${(reeId.gifts && reeId.gifts.length > 0 ? reeId.gifts : receivedGifts || []).length})`,
                    en: `Gifts (${(reeId.gifts && reeId.gifts.length > 0 ? reeId.gifts : receivedGifts || []).length})`
                  })}
                </button>
                <button
                  type="button"
                  className={`seg-btn ${editorTab === 'oauth' ? 'active' : ''}`}
                  style={{ flex: 1 }}
                  onClick={() => setEditorTab('oauth')}
                >
                  {lang === 'uk' ? 'Вхід і OAuth' : lang === 'ru' ? 'Вход и OAuth' : 'Sign-in'}
                </button>
              </div>
            </div>

            {editorTab === 'profile' && (
              <div className="row-list" style={{ gap: 14 }}>
                <div className="field-row">
                  <div className="field" style={{ flex: 1 }}>
                    <label className="field-label">
                      {lang === 'ru' ? 'Отображаемое имя' : lang === 'uk' ? 'Імʼя профілю' : 'Display name'}
                    </label>
                    <input
                      className="input"
                      value={reeId.displayName}
                      onChange={(e) => onUpdateReeId({ ...reeId, displayName: e.target.value })}
                    />
                  </div>
                  <div className="field" style={{ flex: 1 }}>
                    <label className="field-label">
                      {tr(lang, { ru: 'Юз (@username)', uk: 'Юз (@username)', en: 'Handle (@username)' })}
                    </label>
                    <input
                      className="input mono"
                      value={draftUsername}
                      maxLength={32}
                      onChange={(e) => {
                        const clean = e.target.value.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '');
                        setDraftUsername(clean);
                      }}
                      onBlur={() => {
                        const clean = draftUsername.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '').trim();
                        if (clean.length >= 2) {
                          if (clean !== reeId.username) onUpdateReeId({ ...reeId, username: clean });
                        } else {
                          setDraftUsername(reeId.username);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                      }}
                      placeholder="username"
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="field-label">
                    {lang === 'ru' ? 'Тег / Подпись' : lang === 'uk' ? 'Тег / Підпис' : 'Tag / Pronouns'}
                  </label>
                  <input
                    className="input"
                    value={reeId.pronouns || ''}
                    onChange={(e) => onUpdateReeId({ ...reeId, pronouns: e.target.value })}
                    placeholder="Builder · 1.21"
                  />
                </div>

                {/* Custom Status + Full Emoji & Symbols Picker */}
                <div className="field">
                  <label className="field-label">
                    <span>{lang === 'ru' ? 'Статус и эмодзи / символ' : lang === 'uk' ? 'Статус та емодзі / символ' : 'Custom status'}</span>
                    {(reeId.statusEmoji || reeId.statusText) && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 22, padding: '0 6px', fontSize: 11, color: 'var(--ink-muted)' }}
                        onClick={() => onUpdateReeId({ ...reeId, statusEmoji: '', statusText: '' })}
                      >
                        {lang === 'ru' ? 'Очистить' : lang === 'uk' ? 'Очистити' : 'Clear'}
                      </button>
                    )}
                  </label>

                  <div className="field-row" style={{ alignItems: 'center' }}>
                    <div className="ree-emoji-picker-wrap" ref={emojiPickerRef}>
                      <button
                        type="button"
                        className={`ree-emoji-trigger ${emojiOpen ? 'open' : ''}`}
                        onClick={() => setEmojiOpen((v) => !v)}
                        title={tr(lang, { ru: 'Выбрать эмодзи или символ', uk: 'Обрати емодзі або символ', en: 'Choose emoji or symbol' })}
                      >
                        {reeId.statusEmoji ? (
                          <span>{reeId.statusEmoji}</span>
                        ) : (
                          <SmilePlus size={16} style={{ color: 'var(--ink-muted)' }} />
                        )}
                      </button>

                      {emojiOpen && (
                        <div className="ree-emoji-popover" role="dialog" aria-label="Emoji & Symbols">
                          <div className="ree-emoji-popover-top">
                            <div className="ree-emoji-search-wrap">
                              <Search size={13} className="ree-emoji-search-icon" />
                              <input
                                type="text"
                                className="input"
                                style={{ height: 30, paddingLeft: 28, fontSize: 12 }}
                                value={emojiSearch}
                                onChange={(e) => setEmojiSearch(e.target.value)}
                                placeholder={lang === 'ru' ? 'Поиск эмодзи или символа…' : lang === 'uk' ? 'Пошук емодзі…' : 'Search emoji or symbol…'}
                                autoFocus
                              />
                            </div>
                            <form
                              className="ree-custom-glyph-form"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const v = customGlyphInput.trim();
                                if (!v) return;
                                onUpdateReeId({ ...reeId, statusEmoji: v });
                                setCustomGlyphInput('');
                                setEmojiOpen(false);
                              }}
                            >
                              <input
                                type="text"
                                className="input"
                                maxLength={12}
                                style={{ width: 82, height: 30, fontSize: 12, textAlign: 'center' }}
                                value={customGlyphInput}
                                onChange={(e) => setCustomGlyphInput(e.target.value)}
                                placeholder={tr(lang, { ru: 'Свой ★', uk: 'Свій ★', en: 'Custom ★' })}
                              />
                              <button type="submit" className="btn btn-secondary" style={{ height: 30, padding: '0 8px', fontSize: 11 }}>
                                OK
                              </button>
                            </form>
                            {reeId.statusEmoji && (
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ height: 30, width: 30, padding: 0 }}
                                onClick={() => {
                                  onUpdateReeId({ ...reeId, statusEmoji: '' });
                                  setEmojiOpen(false);
                                }}
                                title={tr(lang, { ru: 'Убрать эмодзи', uk: 'Прибрати емодзі', en: 'Remove emoji' })}
                              >
                                <X size={13} />
                              </button>
                            )}
                          </div>

                          {!emojiSearch.trim() && (
                            <div className="ree-emoji-tabs">
                              {EMOJI_CATEGORIES.map((cat) => (
                                <button
                                  key={cat.id}
                                  type="button"
                                  className={`ree-emoji-tab ${emojiCategory === cat.id ? 'active' : ''}`}
                                  onClick={() => setEmojiCategory(cat.id)}
                                  title={lang === 'uk' ? cat.labelUk : lang === 'ru' ? cat.labelRu : cat.labelEn}
                                >
                                  <span>{cat.icon}</span>
                                  <span className="ree-emoji-tab-label">
                                    {lang === 'uk' ? cat.labelUk : lang === 'ru' ? cat.labelRu : cat.labelEn}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          <div className="ree-emoji-grid">
                            {filteredEmojis.length > 0 ? (
                              filteredEmojis.map((entry) => (
                                <button
                                  key={entry.char}
                                  type="button"
                                  className={`ree-emoji-cell ${reeId.statusEmoji === entry.char ? 'selected' : ''}`}
                                  onClick={() => {
                                    onUpdateReeId({ ...reeId, statusEmoji: entry.char });
                                    setEmojiOpen(false);
                                  }}
                                  title={entry.char}
                                >
                                  {entry.char}
                                </button>
                              ))
                            ) : (
                              <div className="panel-meta" style={{ gridColumn: '1 / -1', padding: 14, textAlign: 'center', fontSize: 12 }}>
                                {tr(lang, {
                                  ru: 'Ничего не найдено — введи любой символ в поле «Свой ★» справа сверху',
                                  uk: 'Нічого не знайдено — введи будь-який символ у полі «Свій ★» справа зверху',
                                  en: 'No match — paste any symbol in the custom input above'
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    <input
                      className="input"
                      maxLength={reeId.statusLimit === 0 ? undefined : Math.max(1, reeId.statusLimit || 30)}
                      value={reeId.statusText || ''}
                      onChange={(e) => {
                        const lim = reeId.statusLimit === 0 ? Infinity : Math.max(1, reeId.statusLimit || 30);
                        const val = Number.isFinite(lim) ? e.target.value.slice(0, lim) : e.target.value;
                        onUpdateReeId({ ...reeId, statusText: val });
                      }}
                      placeholder={tr(lang, {
                        ru: 'Напиши статус (например: Строю базу на 1.21)',
                        uk: 'Напиши статус (наприклад: Будую базу на 1.21)',
                        en: 'Set a custom status…'
                      })}
                    />
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', textAlign: 'right', marginTop: 4 }}>
                    {(reeId.statusText || '').length} / {reeId.statusLimit === 0 ? '∞' : reeId.statusLimit || 30}
                  </div>
                </div>

                <div className="field">
                  <label className="field-label">{lang === 'ru' ? 'Сетевой статус' : lang === 'uk' ? 'Мережевий статус' : 'Presence'}</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {PRESENCE_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`seg-btn ${(reeId.presence || 'online') === opt.id ? 'active' : ''}`}
                        style={{
                          border: (reeId.presence || 'online') === opt.id ? '1px solid var(--border-strong)' : '1px solid var(--border-subtle)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6
                        }}
                        onClick={() => onUpdateReeId({ ...reeId, presence: opt.id })}
                      >
                        <span style={{ width: 8, height: 8, borderRadius: '50%', backgroundColor: opt.color }} />
                        <span>{lang === 'uk' ? opt.labelUk : lang === 'ru' ? opt.labelRu : opt.labelEn}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>{lang === 'ru' ? 'О себе' : lang === 'uk' ? 'Про себе' : 'About me'}</span>
                    <span style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 400 }}>
                      {(reeId.bio || '').length} / {reeId.bioLimit === 0 ? '∞' : reeId.bioLimit || 300}
                    </span>
                  </label>
                  <textarea
                    className="textarea"
                    style={{ minHeight: 76 }}
                    maxLength={reeId.bioLimit === 0 ? undefined : Math.max(1, reeId.bioLimit || 300)}
                    value={reeId.bio}
                    onChange={(e) => {
                      const lim = reeId.bioLimit === 0 ? Infinity : Math.max(1, reeId.bioLimit || 300);
                      const val = Number.isFinite(lim) ? e.target.value.slice(0, lim) : e.target.value;
                      onUpdateReeId({ ...reeId, bio: val });
                    }}
                    placeholder={tr(lang, {
                      ru: 'Пара слов о себе, серверах или любимых модах…',
                      uk: 'Кілька слів про себе, сервери чи улюблені моди…',
                      en: 'Tell others about yourself…'
                    })}
                  />
                </div>
              </div>
            )}

            {editorTab === 'appearance' && (
              <div className="row-list" style={{ gap: 16 }}>
                {/* Photo Avatar & Banner Controls */}
                <div className="field">
                  <label className="field-label">
                    {lang === 'ru' ? 'Фотография профиля (PNG / JPG / GIF)' : lang === 'uk' ? 'Фотографія профілю (PNG / JPG / GIF)' : 'Avatar Photo (PNG / JPG / GIF)'}
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <img
                      src={displayAvatar}
                      alt={reeId.displayName}
                      style={{
                        width: 40,
                        height: 40,
                        borderRadius: '50%',
                        objectFit: 'cover',
                        border: '1px solid var(--border-strong)',
                        backgroundColor: 'var(--bg-elevated)'
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, fontSize: 12 }}
                      onClick={() => pickPhoto('avatar')}
                    >
                      <Upload size={13} />
                      <span>{lang === 'ru' ? 'Загрузить фото аватара' : lang === 'uk' ? 'Завантажити фото аватара' : 'Upload Avatar Photo'}</span>
                    </button>
                    {hasCustomAvatar && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 32, fontSize: 12 }}
                        onClick={() => onUpdateReeId({ ...reeId, avatarUrl: '' })}
                      >
                        <RotateCcw size={12} />
                        <span>{lang === 'ru' ? 'Сбросить' : lang === 'uk' ? 'Скинути' : 'Reset'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Banner Photo & Solid Color */}
                <div className="field">
                  <label className="field-label">
                    {lang === 'ru' ? 'Баннер (своё фото или цвет)' : lang === 'uk' ? 'Банер (своє фото або колір)' : 'Banner (photo or color)'}
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                    {BANNER_PRESETS.map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => onUpdateReeId({ ...reeId, bannerColor: col, bannerImage: '' })}
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 6,
                          backgroundColor: col,
                          border: (reeId.bannerColor || '#231B36') === col && !reeId.bannerImage
                            ? '2px solid #fff'
                            : '1px solid var(--border-strong)'
                        }}
                        title={col}
                      />
                    ))}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 30, fontSize: 12 }}
                      onClick={() => pickPhoto('banner')}
                    >
                      <ImagePlus size={13} />
                      <span>{lang === 'ru' ? 'Загрузить фото баннера' : lang === 'uk' ? 'Завантажити фото банера' : 'Upload Banner Photo'}</span>
                    </button>
                    {reeId.bannerImage && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 30, fontSize: 12 }}
                        onClick={() => onUpdateReeId({ ...reeId, bannerImage: '' })}
                      >
                        <RotateCcw size={12} />
                        <span>{lang === 'ru' ? 'Убрать фото' : lang === 'uk' ? 'Прибрати фото' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Surface Theme & Accent */}
                <div className="field">
                  <label className="field-label">
                    {lang === 'ru' ? 'Палитра карточки' : lang === 'uk' ? 'Палітра картки' : 'Card Palette'}
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                    {SURFACE_THEMES.map((thm) => (
                      <button
                        key={thm.id}
                        type="button"
                        className={`seg-btn ${primaryTheme === thm.primary && accentTheme === thm.accent ? 'active' : ''}`}
                        style={{
                          border: primaryTheme === thm.primary && accentTheme === thm.accent
                            ? '1px solid var(--border-strong)'
                            : '1px solid var(--border-subtle)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12
                        }}
                        onClick={() => onUpdateReeId({ ...reeId, themePrimary: thm.primary, themeAccent: thm.accent })}
                      >
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            backgroundColor: thm.primary,
                            border: `2px solid ${thm.accent}`
                          }}
                        />
                        <span>{thm.name}</span>
                      </button>
                    ))}
                    <label
                      className="seg-btn"
                      title={tr(lang, { ru: 'Фон карточки', uk: 'Фон картки', en: 'Card background' })}
                      style={{
                        position: 'relative',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        border: '1px solid var(--border-subtle)',
                        cursor: 'pointer'
                      }}
                    >
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: '50%',
                          backgroundColor: primaryTheme,
                          border: '1px solid var(--border-strong)',
                          flexShrink: 0
                        }}
                      />
                      <span className="mono" style={{ fontSize: 11 }}>{tr(lang, { ru: 'Фон', uk: 'Фон', en: 'Bg' })}</span>
                      <input
                        type="color"
                        value={primaryTheme}
                        onChange={(e) => onUpdateReeId({ ...reeId, themePrimary: e.target.value })}
                        style={{ position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none' }}
                      />
                    </label>
                    <label
                      className="seg-btn"
                      title={tr(lang, { ru: 'Акцент контура', uk: 'Акцент контуру', en: 'Accent color' })}
                      style={{
                        position: 'relative',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 12,
                        border: '1px solid var(--border-subtle)',
                        cursor: 'pointer'
                      }}
                    >
                      <span
                        style={{
                          width: 12,
                          height: 12,
                          borderRadius: '50%',
                          backgroundColor: accentTheme,
                          border: '1px solid var(--border-strong)',
                          flexShrink: 0
                        }}
                      />
                      <span className="mono" style={{ fontSize: 11 }}>{tr(lang, { ru: 'Акцент', uk: 'Акцент', en: 'Accent' })}</span>
                      <input
                        type="color"
                        value={accentTheme}
                        onChange={(e) => onUpdateReeId({ ...reeId, themeAccent: e.target.value })}
                        style={{ position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none' }}
                      />
                    </label>
                  </div>
                </div>

                {/* Clean Avatar Ring */}
                <div className="field">
                  <label className="field-label">{lang === 'ru' ? 'Окантовка аватара' : lang === 'uk' ? 'Окантовка аватара' : 'Avatar Ring'}</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {AVATAR_RINGS.map((dec) => (
                      <button
                        key={dec.id}
                        type="button"
                        className={`seg-btn ${activeDeco === dec.id ? 'active' : ''}`}
                        style={{
                          border: activeDeco === dec.id ? '1px solid var(--border-strong)' : '1px solid var(--border-subtle)',
                          fontSize: 12
                        }}
                        onClick={() => onUpdateReeId({ ...reeId, avatarDecoration: dec.id })}
                      >
                        {lang === 'uk' ? dec.labelUk : lang === 'ru' ? dec.labelRu : dec.labelEn}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Subtle Texture */}
                <div className="field">
                  <label className="field-label">{lang === 'ru' ? 'Фактура фона' : lang === 'uk' ? 'Фактура фону' : 'Surface Texture'}</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {SURFACE_TEXTURES.map((ef) => (
                      <button
                        key={ef.id}
                        type="button"
                        className={`seg-btn ${activeEffect === ef.id ? 'active' : ''}`}
                        style={{
                          border: activeEffect === ef.id ? '1px solid var(--border-strong)' : '1px solid var(--border-subtle)',
                          fontSize: 12
                        }}
                        onClick={() => onUpdateReeId({ ...reeId, profileEffect: ef.id })}
                      >
                        {lang === 'uk' ? ef.labelUk : lang === 'ru' ? ef.labelRu : ef.labelEn}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Achievement-Earned Badges (zero LARP) */}
                <div className="field">
                  <label className="field-label">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Trophy size={13} style={{ color: 'var(--lime)' }} />
                      <span>
                        {tr(lang, {
                          ru: 'Значки за достижения лаунчера',
                          uk: 'Значки за досягнення лаунчера',
                          en: 'Launcher Achievement Badges'
                        })}
                      </span>
                    </span>
                  </label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {LAUNCHER_ACHIEVEMENTS.map((ach) => {
                      const unlocked =
                        unlockedAchievements.includes(ach.id) ||
                        (reeId.grantedBadges || []).includes(ach.badgeId);
                      const equipped = activeBadges.includes(ach.badgeId);
                      const label = tr(lang, { ru: ach.badgeRu, uk: ach.badgeUk, en: ach.badgeEn });
                      const hint = tr(lang, { ru: ach.descRu, uk: ach.descUk, en: ach.descEn });
                      return (
                        <button
                          key={ach.badgeId}
                          type="button"
                          disabled={!unlocked}
                          title={hint}
                          className={`seg-btn ${equipped ? 'active' : ''}`}
                          style={{
                            border: equipped ? '1px solid var(--border-strong)' : '1px solid var(--border-subtle)',
                            fontSize: 12,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            opacity: unlocked ? 1 : 0.45,
                            cursor: unlocked ? 'pointer' : 'not-allowed'
                          }}
                          onClick={() => toggleBadge(ach.badgeId)}
                        >
                          {equipped ? (
                            <Check size={11} style={{ color: 'var(--lime)' }} />
                          ) : !unlocked ? (
                            <Lock size={11} />
                          ) : null}
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Admin-Granted Badges & Custom Tag */}
                {((reeId.grantedBadges && reeId.grantedBadges.length > 0) || reeId.grantedTag) && (
                  <div className="field">
                    <label className="field-label">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <ShieldCheck size={13} style={{ color: 'var(--lime)' }} />
                        <span>
                          {tr(lang, {
                            ru: 'Выданные администратором (@Seniiree)',
                            uk: 'Видані адміністратором (@Seniiree)',
                            en: 'Admin-Granted Badges & Tag'
                          })}
                        </span>
                      </span>
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {reeId.grantedTag && (
                        <span className="ree-badge-tag lime">{reeId.grantedTag}</span>
                      )}
                      {GRANTABLE_EXTRA_BADGES
                        .filter((g) => (reeId.grantedBadges || []).includes(g.id))
                        .map((gb) => {
                        const equipped = activeBadges.includes(gb.id);
                        const label = tr(lang, { ru: gb.labelRu, uk: gb.labelUk, en: gb.labelEn });
                        return (
                          <button
                            key={gb.id}
                            type="button"
                            className={`seg-btn ${equipped ? 'active' : ''}`}
                            style={{
                              border: equipped ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                              fontSize: 12,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5
                            }}
                            onClick={() => toggleBadge(gb.id)}
                          >
                            {equipped && <Check size={11} style={{ color: 'var(--lime)' }} />}
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeBadges.length > 0 && (
                  <div className="field">
                    <label className="field-label">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <GripVertical size={13} style={{ color: 'var(--lime)' }} />
                        <span>
                          {tr(lang, {
                            ru: 'Порядок и закрепление значков (первые 4 видны около ника)',
                            uk: 'Порядок і закріплення значків (перші 4 видно біля ніка)',
                            en: 'Badge order & pins (first 4 shown next to name)'
                          })}
                        </span>
                      </span>
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {sortBadgeIds(activeBadges, reeId.pinnedBadges, reeId.badgeOrder).map((bid) => {
                        const meta = getBadgeDisplayMeta(bid, lang);
                        if (!meta) return null;
                        const isPinned = (reeId.pinnedBadges || []).includes(bid);
                        const ordered = sortBadgeIds(activeBadges, reeId.pinnedBadges, reeId.badgeOrder);
                        return (
                          <div
                            key={bid}
                            draggable
                            className={`ree-badge-order-chip ${isPinned ? 'is-pinned' : ''} ${draggingBadgeId === bid ? 'is-dragging' : ''}`}
                            onDragStart={() => setDraggingBadgeId(bid)}
                            onDragEnd={() => setDraggingBadgeId(null)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (!draggingBadgeId || draggingBadgeId === bid) return;
                              const nextOrder = [...ordered];
                              const fromIdx = nextOrder.indexOf(draggingBadgeId);
                              const toIdx = nextOrder.indexOf(bid);
                              if (fromIdx < 0 || toIdx < 0) return;
                              const [moved] = nextOrder.splice(fromIdx, 1);
                              nextOrder.splice(toIdx, 0, moved);
                              onUpdateReeId({ ...reeId, badgeOrder: nextOrder });
                              setDraggingBadgeId(null);
                            }}
                            title={meta.description || meta.label}
                          >
                            <GripVertical size={12} style={{ color: 'var(--ink-muted)' }} />
                            <span className={`ree-badge-icon-btn tone-${meta.tone}`} style={{ width: 22, height: 22, borderRadius: 6, cursor: 'grab' }}>
                              {renderBadgeGlyph(bid, 12)}
                            </span>
                            <span style={{ fontSize: 12, fontWeight: 600 }}>{meta.label}</span>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              style={{ height: 20, padding: '0 4px', color: isPinned ? 'var(--lime)' : 'var(--ink-muted)' }}
                              title={
                                isPinned
                                  ? tr(lang, { ru: 'Открепить значок', uk: 'Відкріпити значок', en: 'Unpin badge' })
                                  : tr(lang, { ru: 'Закрепить в начале', uk: 'Закріпити на початку', en: 'Pin to front' })
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                const curPins = reeId.pinnedBadges || [];
                                const nextPins = isPinned
                                  ? curPins.filter((x) => x !== bid)
                                  : [bid, ...curPins.filter((x) => x !== bid)];
                                onUpdateReeId({ ...reeId, pinnedBadges: nextPins });
                              }}
                            >
                              <Pin size={11} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Redeem Admin Grant Code */}
                <div className="field">
                  <label className="field-label">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <KeyRound size={13} style={{ color: 'var(--ink-secondary)' }} />
                      <span>
                        {tr(lang, {
                          ru: 'Активировать код тега / значка от @Seniiree',
                          uk: 'Активувати код тега / значка від @Seniiree',
                          en: 'Redeem Admin Tag / Badge Code'
                        })}
                      </span>
                    </span>
                  </label>
                  <div className="field-row">
                    <input
                      type="text"
                      className="input mono"
                      style={{ fontSize: 12 }}
                      value={grantInput}
                      onChange={(e) => setGrantInput(e.target.value)}
                      placeholder="TAG-XXXX-XXXX"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!grantInput.trim() || grantBusy}
                      onClick={handleRedeemGrantCode}
                    >
                      {tr(lang, { ru: 'Применить', uk: 'Застосувати', en: 'Redeem' })}
                    </button>
                  </div>
                </div>

                {isOwnerAdmin && (
                  <div className="field">
                    <label className="field-label">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Shield size={13} style={{ color: 'var(--lime)' }} />
                        <span>
                          {lang === 'uk'
                            ? 'Значки розробника (тільки @Seniiree)'
                            : lang === 'ru'
                              ? 'Значки разработчика (только @Seniiree)'
                              : 'Developer Badges (@Seniiree only)'}
                        </span>
                      </span>
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {OWNER_BADGES.map((ob) => {
                        const has = activeBadges.includes(ob.id);
                        const label = lang === 'uk' ? ob.labelUk : lang === 'ru' ? ob.labelRu : ob.labelEn;
                        return (
                          <button
                            key={ob.id}
                            type="button"
                            className={`seg-btn ${has ? 'active' : ''}`}
                            style={{
                              border: has ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                              fontSize: 12,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5
                            }}
                            onClick={() => toggleBadge(ob.id)}
                          >
                            {has && <Check size={11} style={{ color: 'var(--lime)' }} />}
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {editorTab === 'gifts' && (() => {
              const allGifts = resolveGiftsList(reeId.gifts, receivedGifts);
              const sortedGifts = sortGiftsForDisplay(allGifts);
              const commitGifts = (next: ReceivedGift[]) => {
                if (onUpdateGifts) onUpdateGifts(next);
                else onUpdateReeId({ ...reeId, gifts: next });
              };
              const findScrollParent = (el: HTMLElement | null): HTMLElement | null => {
                let cur = el?.parentElement || null;
                while (cur) {
                  const style = window.getComputedStyle(cur);
                  if ((style.overflowY === 'auto' || style.overflowY === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
                    return cur;
                  }
                  cur = cur.parentElement;
                }
                return null;
              };
              const beginGiftDrag = (e: React.PointerEvent<HTMLDivElement>, g: ReceivedGift, idx: number) => {
                if (e.button !== 0) return;
                const targetEl = e.target as HTMLElement | null;
                if (targetEl?.closest('button, a, input, textarea')) return;
                if (sortedGifts.length < 2) return;

                dragCleanupRef.current?.();
                const rowEl = e.currentTarget;
                const listEl = giftListRef.current;
                if (!listEl) return;

                const isPinned = Boolean(g.pinned);
                let groupStart = idx;
                while (groupStart > 0 && Boolean(sortedGifts[groupStart - 1]?.pinned) === isPinned) {
                  groupStart--;
                }
                let groupEnd = idx;
                while (groupEnd < sortedGifts.length - 1 && Boolean(sortedGifts[groupEnd + 1]?.pinned) === isPinned) {
                  groupEnd++;
                }
                if (groupStart === groupEnd) return;

                const scrollEl = findScrollParent(listEl);
                const getBaseTop = () => (scrollEl ? scrollEl.getBoundingClientRect().top : 0);
                const getScrollTop = () => (scrollEl ? scrollEl.scrollTop : 0);

                const rowNodes = Array.from(listEl.querySelectorAll<HTMLElement>('.ree-gift-row'));
                const initBaseTop = getBaseTop();
                const initScrollTop = getScrollTop();
                const slots = rowNodes.map((node) => {
                  const r = node.getBoundingClientRect();
                  const topInContent = r.top - initBaseTop + initScrollTop;
                  return {
                    top: topInContent,
                    center: topInContent + r.height / 2,
                    height: r.height
                  };
                });
                if (!slots[idx]) return;

                const stepY =
                  slots.length > 1
                    ? Math.max(24, (slots[slots.length - 1].top - slots[0].top) / (slots.length - 1))
                    : slots[idx].height + 6;
                const startClientY = e.clientY;
                const startYInContent = e.clientY - initBaseTop + initScrollTop;
                let dragActivated = false;
                let currentTargetIdx = idx;
                let latestClientY = e.clientY;

                const computeTargetAndRender = () => {
                  const curBaseTop = getBaseTop();
                  const curScrollTop = getScrollTop();
                  const curYInContent = latestClientY - curBaseTop + curScrollTop;
                  const dy = curYInContent - startYInContent;
                  rowEl.style.transform = `translate3d(0, ${dy}px, 0)`;

                  let nextTarget = idx;
                  if (curYInContent < slots[idx].center) {
                    for (let i = idx - 1; i >= groupStart; i--) {
                      if (slots[i] && curYInContent <= slots[i].center) nextTarget = i;
                    }
                  } else {
                    for (let i = idx + 1; i <= groupEnd; i++) {
                      if (slots[i] && curYInContent >= slots[i].center) nextTarget = i;
                    }
                  }
                  if (nextTarget !== currentTargetIdx) {
                    currentTargetIdx = nextTarget;
                    setGiftDragPreview({
                      giftId: g.id,
                      startIdx: idx,
                      targetIdx: nextTarget,
                      slotStep: stepY
                    });
                  }
                };

                let autoScrollRaf = 0;
                const stepAutoScroll = () => {
                  autoScrollRaf = 0;
                  if (!dragActivated || !scrollEl) return;
                  const rect = scrollEl.getBoundingClientRect();
                  const edge = 48;
                  let delta = 0;
                  if (latestClientY < rect.top + edge) {
                    delta = -Math.ceil(((rect.top + edge - latestClientY) / edge) * 10);
                  } else if (latestClientY > rect.bottom - edge) {
                    delta = Math.ceil(((latestClientY - (rect.bottom - edge)) / edge) * 10);
                  }
                  if (delta !== 0) {
                    const prevTop = scrollEl.scrollTop;
                    scrollEl.scrollTop += delta;
                    if (scrollEl.scrollTop !== prevTop) {
                      computeTargetAndRender();
                    }
                    autoScrollRaf = window.requestAnimationFrame(stepAutoScroll);
                  }
                };

                const onPointerMove = (ev: PointerEvent) => {
                  latestClientY = ev.clientY;
                  if (!dragActivated) {
                    if (Math.abs(ev.clientY - startClientY) < 5) return;
                    dragActivated = true;
                    window.getSelection()?.removeAllRanges();
                    setGiftDragPreview({
                      giftId: g.id,
                      startIdx: idx,
                      targetIdx: idx,
                      slotStep: stepY
                    });
                  }
                  computeTargetAndRender();
                  if (!autoScrollRaf && scrollEl) {
                    const rect = scrollEl.getBoundingClientRect();
                    if (latestClientY < rect.top + 48 || latestClientY > rect.bottom - 48) {
                      autoScrollRaf = window.requestAnimationFrame(stepAutoScroll);
                    }
                  }
                };

                const finishDrag = (commit: boolean) => {
                  cleanup();
                  rowEl.style.transform = '';
                  setGiftDragPreview(null);
                  if (dragActivated) {
                    suppressGiftClickRef.current = true;
                    window.setTimeout(() => {
                      suppressGiftClickRef.current = false;
                    }, 0);
                    if (commit && currentTargetIdx !== idx) {
                      const reordered = [...sortedGifts];
                      const [moved] = reordered.splice(idx, 1);
                      reordered.splice(currentTargetIdx, 0, moved);
                      const orderById = new Map(reordered.map((item, orderIdx) => [item.id, orderIdx]));
                      const merged = latestGiftsRef.current.map((item) =>
                        orderById.has(item.id) ? { ...item, sortOrder: orderById.get(item.id)! } : item
                      );
                      commitGifts(merged);
                    }
                  }
                };

                const pointerTarget = e.currentTarget;
                try { pointerTarget.setPointerCapture?.(e.pointerId); } catch {}

                const onPointerUp = () => finishDrag(true);
                const onPointerCancel = () => finishDrag(false);

                const cleanup = () => {
                  if (autoScrollRaf) window.cancelAnimationFrame(autoScrollRaf);
                  try { pointerTarget.releasePointerCapture?.(e.pointerId); } catch {}
                  window.removeEventListener('pointermove', onPointerMove);
                  window.removeEventListener('pointerup', onPointerUp);
                  window.removeEventListener('pointercancel', onPointerCancel);
                  window.removeEventListener('blur', onPointerCancel);
                  if (dragCleanupRef.current === cleanup) {
                    dragCleanupRef.current = null;
                  }
                };

                dragCleanupRef.current = cleanup;
                window.addEventListener('pointermove', onPointerMove);
                window.addEventListener('pointerup', onPointerUp);
                window.addEventListener('pointercancel', onPointerCancel);
                window.addEventListener('blur', onPointerCancel);
              };
              const togglePin = (gid: string) => {
                commitGifts(allGifts.map((g) => (g.id === gid ? { ...g, pinned: !g.pinned } : g)));
              };
              const toggleHide = (gid: string) => {
                commitGifts(allGifts.map((g) => (g.id === gid ? { ...g, hidden: !g.hidden } : g)));
              };
              const removeGift = (gid: string) => {
                commitGifts(allGifts.filter((g) => g.id !== gid));
                if (selectedGiftModal?.id === gid) setSelectedGiftModal(null);
              };

              return (
                <div className="row-list" style={{ gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <div className="panel-meta" style={{ fontSize: 12 }}>
                      {tr(lang, {
                        ru: 'Перетаскивайте подарки для изменения порядка, закрепляйте любимые и скрывайте лишние — видимые сразу отображаются в карточке Ree ID.',
                        uk: 'Перетягуйте подарунки, щоб змінити порядок, закріплюйте улюблені та приховуйте зайві — видимі одразу відображаються у картці Ree ID.',
                        en: 'Drag gifts to reorder, pin favorites, or hide items from your public Ree ID showcase.'
                      })}
                    </div>
                    {onOpenCoins && (
                      <button type="button" className="btn btn-secondary" style={{ height: 30, fontSize: 12 }} onClick={onOpenCoins}>
                        <Gift size={13} style={{ color: 'var(--lime)' }} />
                        <span>{tr(lang, { ru: 'Магазин подарков', uk: 'Магазин подарунків', en: 'Gift Shop' })}</span>
                      </button>
                    )}
                  </div>

                  {sortedGifts.length === 0 ? (
                    <div className="panel" style={{ padding: 16, textAlign: 'center', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                      {tr(lang, {
                        ru: 'Подарков пока нет. Заработайте Ree Коины в кликере или получите подарок от друга в чате!',
                        uk: 'Подарунків поки немає. Заробіть Ree Коїни у клікері або отримайте від друга!',
                        en: 'No gifts yet. Earn Ree Coins or receive a gift from a friend in chat!'
                      })}
                    </div>
                  ) : (
                    <div
                      ref={giftListRef}
                      className={`row-list ${giftDragPreview ? 'ree-gift-list-dragging' : ''}`}
                      style={{ gap: 6, position: 'relative' }}
                    >
                      {sortedGifts.map((g, idx) => {
                        const meta = catalogById.get(g.giftId) || getGiftById(g.giftId);
                        const title = meta ? getGiftTitle(meta, lang) : g.customTitle || g.giftId;
                        const imgSrc = meta?.imageUrl || g.customImageUrl;
                        const isDragged = giftDragPreview?.giftId === g.id;
                        let shiftY = 0;
                        if (giftDragPreview && !isDragged) {
                          const { startIdx, targetIdx, slotStep } = giftDragPreview;
                          if (targetIdx > startIdx && idx > startIdx && idx <= targetIdx) {
                            shiftY = -slotStep;
                          } else if (targetIdx < startIdx && idx >= targetIdx && idx < startIdx) {
                            shiftY = slotStep;
                          }
                        }
                        return (
                          <div
                            key={g.id}
                            data-gift-id={g.id}
                            className={`instance-row ree-gift-row ${isDragged ? 'is-dragging' : ''}`}
                            style={{
                              padding: '8px 10px',
                              opacity: g.hidden && !isDragged ? 0.58 : 1,
                              ...(shiftY !== 0 ? { transform: `translate3d(0, ${shiftY}px, 0)` } : {})
                            }}
                            onPointerDown={(e) => beginGiftDrag(e, g, idx)}
                            onClick={() => {
                              if (suppressGiftClickRef.current) return;
                              setSelectedGiftModal(g);
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                              <span
                                className="ree-gift-drag-handle"
                                title={tr(lang, { ru: 'Перетащить', uk: 'Перетягнути', en: 'Drag to reorder' })}
                              >
                                <GripVertical size={14} />
                              </span>
                              <span className="ree-gift-thumb">
                                {imgSrc ? (
                                  <img src={imgSrc} alt="" draggable={false} style={{ width: 28, height: 28, objectFit: 'contain' }} />
                                ) : (
                                  <span style={{ fontSize: 20 }}>{meta?.emoji || '🎁'}</span>
                                )}
                              </span>
                              <div style={{ minWidth: 0 }}>
                                <div className="instance-title" style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <span>{title}</span>
                                  {g.upgraded && g.collectible && (
                                    <span className="spec-chip accent tabular" style={{ fontSize: 10, padding: '0 5px' }}>
                                      {meta?.limitedSupply ? `✦ #${g.collectible.collectibleNumber}` : '✦'}
                                    </span>
                                  )}
                                  {g.pinned && <span className="spec-chip lime" style={{ fontSize: 10, padding: '0 5px' }}>📌</span>}
                                  {g.hidden && (
                                    <span className="spec-chip" style={{ fontSize: 10, padding: '0 5px' }}>
                                      {tr(lang, { ru: 'Скрыт', uk: 'Схований', en: 'Hidden' })}
                                    </span>
                                  )}
                                </div>
                                <div className="instance-sub" style={{ fontSize: 11.5 }}>
                                  {(g.fromUsername || '').toLowerCase() === (reeId.username || '').toLowerCase()
                                    ? tr(lang, { ru: 'Личный трофей', uk: 'Особистий трофей', en: 'Self gift' })
                                    : `@${g.fromUsername}`}
                                  {g.note ? ` · «${g.note}»` : ''}
                                </div>
                              </div>
                            </div>

                            <div style={{ display: 'flex', gap: 4 }} onClick={(e) => e.stopPropagation()}>
                              {!g.upgraded && isGiftItemUpgradableEffective(meta) && onUpgradeGift && (
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ height: 28, padding: '0 8px', fontSize: 11, color: 'var(--lime)' }}
                                  disabled={reeCoinsBalance < getGiftUpgradeCost(meta)}
                                  title={tr(lang, { ru: `Улучшить в коллекционный за ${getGiftUpgradeCost(meta)} Ree Коинов`, uk: 'Покращити до колекційного', en: 'Upgrade to collectible' })}
                                  onClick={() => onUpgradeGift(g.id)}
                                >
                                  <Sparkles size={11} />
                                  <span>{getGiftUpgradeCost(meta)}</span>
                                </button>
                              )}
                              {onSellGift && (() => {
                                const sellInfo = computeGiftSellInfo(g, meta);
                                if (!sellInfo.canSell) return null;
                                return (
                                  <button
                                    type="button"
                                    className="btn btn-secondary"
                                    style={{ height: 28, padding: '0 8px', fontSize: 11, color: '#fbbf24' }}
                                    title={tr(lang, {
                                      ru: `Продать за ${formatReeCoins(sellInfo.refund)} Ree Коинов (комиссия 5%: -${formatReeCoins(sellInfo.fee)})`,
                                      uk: `Продати за ${formatReeCoins(sellInfo.refund)} Ree Коїнів (комісія 5%: -${formatReeCoins(sellInfo.fee)})`,
                                      en: `Sell for ${formatReeCoins(sellInfo.refund)} Ree Coins (5% fee: -${formatReeCoins(sellInfo.fee)})`
                                    })}
                                    onClick={() => setSellConfirmGift(g)}
                                  >
                                    <Coins size={11} />
                                    <span className="tabular">+{formatReeCoins(sellInfo.refund)}</span>
                                  </button>
                                );
                              })()}
                              <button
                                type="button"
                                className={`btn ${g.pinned ? 'btn-primary' : 'btn-ghost'}`}
                                style={{ height: 28, padding: '0 7px' }}
                                title={tr(lang, { ru: g.pinned ? 'Открепить' : 'Закрепить', uk: 'Закріпити', en: 'Pin' })}
                                onClick={() => togglePin(g.id)}
                              >
                                <Pin size={12} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost"
                                style={{ height: 28, padding: '0 7px' }}
                                title={tr(lang, { ru: g.hidden ? 'Показать в профиле' : 'Скрыть из профиля', uk: 'Показати / Сховати', en: 'Toggle visibility' })}
                                onClick={() => toggleHide(g.id)}
                              >
                                {g.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger-outline"
                                style={{ height: 28, padding: '0 7px' }}
                                title={tr(lang, { ru: 'Удалить подарок', uk: 'Видалити подарунок', en: 'Delete gift' })}
                                onClick={() => removeGift(g.id)}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {editorTab === 'oauth' && (
              <div className="row-list" style={{ gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <Link2 size={15} style={{ color: 'var(--ink-secondary)' }} />
                  <span className="panel-meta">
                    {lang === 'uk'
                      ? 'Привʼязані акаунти для швидкого входу в Ree ID'
                      : lang === 'ru'
                        ? 'Привязанные аккаунты для быстрого входа в Ree ID'
                        : 'Linked accounts for one-click Ree ID sign-in'}
                  </span>
                </div>

                {(
                  [
                    {
                      key: 'microsoft' as const,
                      label: 'Microsoft (Xbox / Minecraft)',
                      linkedName: linked.microsoft?.username
                    },
                    {
                      key: 'google' as const,
                      label: 'Google Account',
                      linkedName: linked.google?.email || linked.google?.username
                    },
                    {
                      key: 'elyby' as const,
                      label: 'Ely.by',
                      linkedName: linked.elyby?.username
                    }
                  ]
                ).map((row) => (
                  <div key={row.key} className="instance-row" style={{ padding: '9px 12px', cursor: 'default' }}>
                    <div>
                      <div className="instance-title">{row.label}</div>
                      <div className="instance-sub">
                        {row.linkedName
                          ? `${tr(lang, { ru: 'Привязан', uk: 'Привʼязано', en: 'Linked' })}: ${row.linkedName}`
                          : tr(lang, { ru: 'Не привязан', uk: 'Не привʼязано', en: 'Not linked' })}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      {row.linkedName ? (
                        <span
                          className="spec-chip lime"
                          style={{ height: 30, padding: '0 10px', fontSize: 11.5 }}
                          title={tr(lang, {
                            ru: 'Чтобы выбрать другой аккаунт, сначала отвяжите текущий',
                            uk: 'Щоб обрати інший акаунт, спочатку відвʼяжіть поточний',
                            en: 'Unlink the current account first to pick a different one'
                          })}
                        >
                          <Lock size={11} style={{ marginRight: 4 }} />
                          <span>{tr(lang, { ru: 'Привязан', uk: 'Привʼязано', en: 'Linked' })}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ height: 30, fontSize: 12 }}
                          disabled={authBusy !== null || elyBusy}
                          onClick={() => {
                            if (row.key === 'elyby') {
                              setElyOpen((v) => !v);
                            } else {
                              handleAuth(row.key);
                            }
                          }}
                        >
                          <LogIn size={13} />
                          <span>
                            {authBusy === row.key
                              ? '…'
                              : tr(lang, { ru: 'Привязать', uk: 'Привʼязати', en: 'Link' })}
                          </span>
                        </button>
                      )}
                      {row.linkedName && (
                        <button
                          type="button"
                          className="btn btn-danger-outline"
                          style={{ height: 30, padding: '0 8px' }}
                          onClick={() => setConfirmUnlink(row.key)}
                          title={tr(lang, { ru: 'Отвязать и стереть облачный бэкап', uk: 'Відвʼязати й видалити хмарний бекап', en: 'Unlink & wipe cloud backup' })}
                        >
                          <Unlink size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}

                {elyOpen && (
                  <form className="panel" onSubmit={handleElyBySubmit} style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div className="field-row" style={{ flexWrap: 'wrap' }}>
                      <input
                        type="text"
                        className="input"
                        value={elyUser}
                        onChange={(e) => setElyUser(e.target.value)}
                        placeholder={tr(lang, { ru: 'Ник или Email Ely.by', uk: 'Нік або Email Ely.by', en: 'Ely.by username or email' })}
                        required
                      />
                      <input
                        type="password"
                        className="input"
                        value={elyPass}
                        onChange={(e) => setElyPass(e.target.value)}
                        placeholder={tr(lang, { ru: 'Пароль', uk: 'Пароль', en: 'Password' })}
                        required
                      />
                      {elyNeeds2fa && (
                        <input
                          type="text"
                          className="input"
                          style={{ maxWidth: 110 }}
                          value={elyTotp}
                          onChange={(e) => setElyTotp(e.target.value)}
                          placeholder="2FA"
                        />
                      )}
                      <button type="submit" className="btn btn-primary" disabled={elyBusy}>
                        <LogIn size={14} />
                        <span>{elyBusy ? '…' : tr(lang, { ru: 'Привязать Ely.by', uk: 'Привʼязати Ely.by', en: 'Link Ely.by' })}</span>
                      </button>
                    </div>
                  </form>
                )}

                {(() => {
                  const activeMirrors = getActiveCloudMirrors(reeId);
                  const cloudTitle =
                    activeMirrors[0]?.provider === 'google'
                      ? 'Google Drive'
                      : lang === 'uk'
                        ? 'Хмара між ПК'
                        : lang === 'ru'
                          ? 'Облако между ПК'
                          : 'Cloud Sync';
                  const latestSync = activeMirrors
                    .map((m) => m.lastSyncedAt)
                    .filter(Boolean)
                    .sort()
                    .pop();

                  return (
                    <div className="instance-row" style={{ padding: '10px 12px', cursor: 'default', marginTop: 4 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <Cloud size={16} style={{ color: activeMirrors.length > 0 ? 'var(--lime)' : 'var(--ink-muted)' }} />
                        <div>
                          <div className="instance-title">{cloudTitle}</div>
                          <div className="instance-sub">
                            {activeMirrors.length > 0
                              ? `${
                                  lang === 'uk'
                                    ? 'Синхронізація активна'
                                    : lang === 'ru'
                                      ? 'Синхронизация активна'
                                      : 'Synced'
                                }${latestSync ? ` · ${new Date(latestSync).toLocaleTimeString()}` : ''}`
                              : lang === 'uk'
                                ? 'Привʼяжи Google вище для автосинхронізації між ПК'
                                : lang === 'ru'
                                  ? 'Привяжи Google выше для автосинхронизации между ПК'
                                  : 'Link Google above for cross-PC cloud sync'}
                          </div>
                        </div>
                      </div>
                      {activeMirrors.length > 0 && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ height: 28, fontSize: 12 }}
                            disabled={cloudBusy}
                            onClick={() => handleManualCloudSync('push')}
                          >
                            <RefreshCw size={12} />
                            <span>{cloudBusy ? '…' : lang === 'uk' ? 'Зберегти' : lang === 'ru' ? 'Сохранить' : 'Push'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost"
                            style={{ height: 28, fontSize: 12 }}
                            disabled={cloudBusy}
                            onClick={() => handleManualCloudSync('pull')}
                          >
                            <span>{lang === 'uk' ? 'Завантажити' : lang === 'ru' ? 'Загрузить' : 'Pull'}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })()}

                {onRemoveReeAccount && (
                  <div
                    className="instance-row"
                    style={{
                      padding: '10px 12px',
                      cursor: 'default',
                      marginTop: 6,
                      borderColor: 'rgba(239, 68, 68, 0.28)',
                      background: 'rgba(239, 68, 68, 0.05)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <Trash2 size={16} style={{ color: 'var(--negative)' }} />
                      <div>
                        <div className="instance-title" style={{ color: 'var(--negative)' }}>
                          {tr(lang, {
                            ru: 'Удаление аккаунта Ree ID',
                            uk: 'Видалення акаунту Ree ID',
                            en: 'Delete Ree ID Account'
                          })}
                        </div>
                        <div className="instance-sub">
                          {tr(lang, {
                            ru: `Удалит @${reeId.username} из списка, хранилища и с этого ПК (потребуется 3 подтверждения)`,
                            uk: `Видалить @${reeId.username} зі списку, сховища та цього ПК (потрібно 3 підтвердження)`,
                            en: `Removes @${reeId.username} locally and from saved vault (3 confirmations required)`
                          })}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-danger-outline"
                      style={{ height: 30, fontSize: 12 }}
                      onClick={() =>
                        startDeleteReeAccount({
                          id: reeId.accountKey || reeId.username.toLowerCase(),
                          username: reeId.username,
                          displayName: reeId.displayName,
                          avatarUrl: reeId.avatarUrl
                        })
                      }
                    >
                      <Trash2 size={12} />
                      <span>{tr(lang, { ru: 'Удалить аккаунт', uk: 'Видалити акаунт', en: 'Delete Account' })}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Right Column: Clean, Handcrafted Live Profile Card */}
          <section
            className={`ree-profile-card ree-effect-${activeEffect}`}
            style={
              {
                '--ree-primary': primaryTheme,
                '--ree-accent': accentTheme
              } as React.CSSProperties
            }
          >
            <button
              type="button"
              className="ree-card-banner ree-banner-clickable"
              onClick={() => pickPhoto('banner')}
              title={tr(lang, {
                ru: 'Нажми, чтобы загрузить своё фото баннера',
                uk: 'Натисни, щоб завантажити своє фото банера',
                en: 'Click to upload banner photo'
              })}
              style={{
                backgroundColor: reeId.bannerColor || '#231B36',
                overflow: 'hidden',
                position: 'relative'
              }}
            >
              {reeId.bannerImage && /^(data:image\/(png|jpe?g|gif|webp|avif);base64,|https:\/\/|reit-media:\/\/|\.\/)/i.test(reeId.bannerImage) && (
                <img
                  src={reeId.bannerImage}
                  alt=""
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', pointerEvents: 'none' }}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              )}
              <span className="ree-upload-overlay">
                <ImagePlus size={14} />
                <span>{tr(lang, { ru: 'Сменить баннер', uk: 'Змінити банер', en: 'Change banner' })}</span>
              </span>
            </button>

            <div className="ree-card-body">
              <div className="ree-card-avatar-row">
                <button
                  type="button"
                  className={`ree-card-avatar-wrap ree-avatar-clickable ree-deco-${activeDeco}`}
                  onClick={() => pickPhoto('avatar')}
                  title={tr(lang, {
                    ru: 'Нажми, чтобы загрузить своё фото аватара',
                    uk: 'Натисни, щоб завантажити своє фото аватара',
                    en: 'Click to upload avatar photo'
                  })}
                >
                  <img
                    src={displayAvatar}
                    alt={reeId.displayName}
                    className="ree-card-avatar"
                  />
                  <span className="ree-upload-overlay ree-avatar-upload-overlay">
                    <Camera size={16} />
                  </span>
                  <span
                    className="ree-presence-dot"
                    style={{ backgroundColor: presence.color }}
                    title={tr(lang, { ru: presence.labelRu, uk: presence.labelUk, en: presence.labelEn })}
                  />
                </button>

                {activeBadges.length > 0 && (
                  <div className="ree-badges-pill" style={{ background: 'transparent', border: 'none', padding: 0, boxShadow: 'none' }}>
                    <BadgeIconBar
                      badgeIds={activeBadges}
                      pinnedBadges={reeId.pinnedBadges}
                      badgeOrder={reeId.badgeOrder}
                      lang={lang}
                      maxVisible={4}
                    />
                  </div>
                )}
              </div>

              <div className="ree-identity-block">
                <div className="ree-display-name">{reeId.displayName || reeId.username}</div>
                <div className="ree-handle-row">
                  <span className="mono">@{reeId.username}</span>
                  {reeId.grantedTag && (
                    <span className="ree-badge-tag lime" style={{ fontSize: 10, padding: '1px 6px' }}>
                      {reeId.grantedTag}
                    </span>
                  )}
                  {reeId.pronouns && (
                    <>
                      <span className="ree-dot-sep">·</span>
                      <span>{reeId.pronouns}</span>
                    </>
                  )}
                </div>
              </div>

              {showStatusLine && (
                <div className="ree-status-bubble">
                  {reeId.statusEmoji && <span className="ree-status-glyph">{reeId.statusEmoji}</span>}
                  {reeId.statusText && <span>{reeId.statusText}</span>}
                </div>
              )}

              <div className="ree-card-section">
                <div className="ree-card-section-title">
                  {lang === 'ru' ? 'О себе' : lang === 'uk' ? 'Про себе' : 'About me'}
                </div>
                <div className="ree-bio-text">{reeId.bio || '—'}</div>
              </div>

              {(() => {
                const visibleGifts = sortGiftsForDisplay(
                  (reeId.gifts && reeId.gifts.length > 0 ? reeId.gifts : receivedGifts || []).filter((g) => !g.hidden)
                );
                return (
                  <div className="ree-card-section">
                    <div className="ree-card-section-title" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span>{tr(lang, { ru: `Подарки (${visibleGifts.length})`, uk: `Подарунки (${visibleGifts.length})`, en: `Gifts (${visibleGifts.length})` })}</span>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 20, padding: '0 4px', fontSize: 10.5 }}
                        onClick={() => setEditorTab('gifts')}
                      >
                        {tr(lang, { ru: 'Настроить', uk: 'Налаштувати', en: 'Manage' })}
                      </button>
                    </div>
                    {visibleGifts.length === 0 ? (
                      <div className="panel-meta" style={{ fontSize: 11.5, padding: '4px 0' }}>
                        {tr(lang, {
                          ru: 'Подарков пока нет — купите в Ree Коинах или покажите скрытые.',
                          uk: 'Подарунків поки немає — придбайте у Ree Коїнах або покажіть приховані.',
                          en: 'No visible gifts yet — buy one in Ree Coins or unhide existing gifts.'
                        })}
                      </div>
                    ) : (
                      <div className="ree-profile-gifts-grid">
                        {visibleGifts.map((g) => {
                          const meta = catalogById.get(g.giftId) || getGiftById(g.giftId);
                          const title = meta ? getGiftTitle(meta, lang) : g.customTitle || g.giftId;
                          const imgSrc = meta?.imageUrl || g.customImageUrl;
                          const col = g.upgraded ? g.collectible : undefined;
                          const effStyle = col?.modelFilterCss || getGiftEffectFilter(meta?.effectStyle, meta?.accentColor);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              className={`ree-profile-gift-tile ${g.pinned ? 'is-pinned' : ''} ${col ? 'ree-collectible-tile' : ''}`}
                              style={
                                col
                                  ? { background: col.backdropGradient }
                                  : meta?.cardBg
                                    ? { background: meta.cardBg, overflow: 'hidden', position: 'relative' }
                                    : undefined
                              }
                              onClick={() => setSelectedGiftModal(g)}
                              title={`${title}${col && meta?.limitedSupply ? ` #${col.collectibleNumber}` : ''}${g.note ? ` — «${g.note}»` : ''}`}
                            >
                              {col ? (
                                <CollectiblePatternBg glyph={col.symbolGlyph} compact />
                              ) : meta?.patternGlyph && meta.patternGlyph !== 'none' ? (
                                <CollectiblePatternBg glyph={meta.patternGlyph} compact />
                              ) : null}
                              {g.pinned && <span className="ree-gift-pin-dot">📌</span>}
                              {imgSrc ? (
                                <img
                                  src={imgSrc}
                                  alt={title}
                                  className="ree-profile-gift-img"
                                  loading="lazy"
                                  decoding="async"
                                  style={{
                                    position: 'relative',
                                    zIndex: 1,
                                    ...(effStyle ? { filter: effStyle } : {})
                                  }}
                                />
                              ) : (
                                <span className="ree-profile-gift-emoji" style={{ position: 'relative', zIndex: 1 }}>{meta?.emoji || '🎁'}</span>
                              )}
                              {col && meta?.limitedSupply ? (
                                <span className="ree-profile-gift-from tabular" style={{ color: '#fff', fontWeight: 700, position: 'relative', zIndex: 1, textShadow: '0 1px 2px rgba(0,0,0,0.75)' }}>
                                  #{col.collectibleNumber}
                                </span>
                              ) : meta?.limitedSupply && g.serial ? (
                                <span className="ree-profile-gift-from tabular" style={{ color: 'var(--lime)', fontWeight: 700, position: 'relative', zIndex: 1, textShadow: '0 1px 2px rgba(0,0,0,0.75)' }}>
                                  #{g.serial}/{meta.limitedSupply}
                                </span>
                              ) : g.fromUsername && g.fromUsername.toLowerCase() !== (reeId.username || '').toLowerCase() ? (
                                <span className="ree-profile-gift-from" style={col ? { color: '#fff', position: 'relative', zIndex: 1, textShadow: '0 1px 2px rgba(0,0,0,0.75)' } : { position: 'relative', zIndex: 1 }}>@{g.fromUsername.slice(0, 7)}</span>
                              ) : null}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {reeId.connected && (linked.microsoft || linked.google || linked.elyby) && (
                <div className="ree-card-section">
                  <div className="ree-card-section-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>{tr(lang, { ru: 'Подключения', uk: 'Підключення', en: 'Connections' })}</span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, color: 'var(--ink-muted)', textTransform: 'none', letterSpacing: 0 }}>
                      <Lock size={10} />
                      <span>{tr(lang, { ru: 'Видно только владельцу', uk: 'Видно лише власнику', en: 'Owner only' })}</span>
                    </span>
                  </div>
                  <div className="ree-connections-grid">
                    {linked.microsoft && (
                      <span className="ree-conn-item">
                        <UserCheck size={12} style={{ color: 'var(--lime)' }} />
                        <span>MS: {linked.microsoft.username}</span>
                      </span>
                    )}
                    {linked.google && (
                      <span className="ree-conn-item">
                        <Check size={12} style={{ color: 'var(--lime)' }} />
                        <span>Google: {linked.google.username}</span>
                      </span>
                    )}
                    {linked.elyby && (
                      <span className="ree-conn-item">
                        <Shield size={12} style={{ color: 'var(--lime)' }} />
                        <span>Ely.by: {linked.elyby.username}</span>
                      </span>
                    )}
                  </div>
                </div>
              )}

              {memberSince && (
                <div className="ree-card-section ree-card-footer-meta">
                  <span className="ree-card-section-title" style={{ margin: 0 }}>
                    {lang === 'ru' ? 'В Reit с' : lang === 'uk' ? 'У Reit з' : 'Member since'}
                  </span>
                  <span className="panel-meta tabular" style={{ fontSize: 12 }}>{memberSince}</span>
                </div>
              )}
            </div>
          </section>
          </div>
        </div>
      )}

      {selectedGiftModal && reeId && (() => {
        const allGifts = resolveGiftsList(reeId.gifts, receivedGifts);
        const liveGift = allGifts.find((x) => x.id === selectedGiftModal.id) || selectedGiftModal;
        const meta = catalogById.get(liveGift.giftId) || getGiftById(liveGift.giftId);
        const sellInfo = computeGiftSellInfo(liveGift, meta);
        const title = meta ? getGiftTitle(meta, lang) : liveGift.customTitle || liveGift.giftId;
        const modalImgSrc = meta?.imageUrl || liveGift.customImageUrl;
        const commitGifts = (next: ReceivedGift[]) => {
          if (onUpdateGifts) onUpdateGifts(next);
          else onUpdateReeId({ ...reeId, gifts: next });
        };
        return (
          <div className="modal-backdrop" onClick={() => setSelectedGiftModal(null)}>
            <div className="modal-card" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Gift size={18} style={{ color: 'var(--lime)' }} />
                  <h2 className="modal-title">{title}</h2>
                </div>
                <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 8px' }} onClick={() => setSelectedGiftModal(null)}>
                  <X size={15} />
                </button>
              </div>

              <div
                className={liveGift.upgraded && liveGift.collectible ? 'ree-collectible-stage' : 'ree-gift-modal-preview'}
                style={
                  liveGift.upgraded && liveGift.collectible
                    ? { background: liveGift.collectible.backdropGradient, textAlign: 'center' }
                    : meta?.cardBg
                      ? { background: meta.cardBg, justifyContent: 'center', flexDirection: 'column', textAlign: 'center', gap: 10, position: 'relative', overflow: 'hidden' }
                      : { justifyContent: 'center', flexDirection: 'column', textAlign: 'center', gap: 10, position: 'relative', overflow: 'hidden' }
                }
              >
                {liveGift.upgraded && liveGift.collectible ? (
                  <CollectiblePatternBg glyph={liveGift.collectible.symbolGlyph} />
                ) : meta?.patternGlyph && meta.patternGlyph !== 'none' ? (
                  <CollectiblePatternBg glyph={meta.patternGlyph} />
                ) : null}
                {modalImgSrc ? (
                  <img
                    src={modalImgSrc}
                    alt={title}
                    style={{
                      width: 96,
                      height: 96,
                      objectFit: 'contain',
                      position: 'relative',
                      zIndex: 1,
                      ...(liveGift.upgraded && liveGift.collectible?.modelFilterCss
                        ? { filter: liveGift.collectible.modelFilterCss }
                        : {})
                    }}
                  />
                ) : (
                  <span style={{ fontSize: 56, position: 'relative', zIndex: 1 }}>{meta?.emoji || '🎁'}</span>
                )}
                <div
                  style={{
                    fontSize: 13,
                    color: liveGift.upgraded || meta?.cardBg ? '#f4f4f6' : 'var(--ink-secondary)',
                    position: 'relative',
                    zIndex: 1,
                    ...(liveGift.upgraded || meta?.cardBg
                      ? {
                          padding: '3px 10px',
                          borderRadius: 8,
                          background: 'rgba(10, 9, 16, 0.54)',
                          textShadow: '0 1px 2px rgba(0,0,0,0.65)'
                        }
                      : {})
                  }}
                >
                  {(liveGift.fromUsername || '').toLowerCase() === (reeId.username || '').toLowerCase()
                    ? tr(lang, { ru: 'Личный подарок в коллекции', uk: 'Особистий подарунок', en: 'Collected personally' })
                    : `${tr(lang, { ru: 'От', uk: 'Від', en: 'From' })} @${liveGift.fromUsername}`}
                  {' · '}
                  <strong className="tabular">{formatReeCoins(liveGift.price)} {tr(lang, { ru: 'Ree Коинов', uk: 'Ree Коїнів', en: 'Ree Coins' })}</strong>
                  {meta?.limitedSupply && liveGift.serial && (
                    <span className="spec-chip lime tabular" style={{ marginLeft: 6, fontSize: 11, padding: '1px 6px' }}>
                      #{liveGift.serial} / {meta.limitedSupply}
                    </span>
                  )}
                </div>
                {liveGift.note && (
                  <div className="ree-gift-note-box" style={{ position: 'relative', zIndex: 1 }}>«{liveGift.note}»</div>
                )}

                {liveGift.upgraded && liveGift.collectible ? (
                  <div className="ree-collectible-traits-table" style={{ position: 'relative', zIndex: 1 }}>
                    <div className="ree-trait-row">
                      <span>{tr(lang, { ru: 'Модель', uk: 'Модель', en: 'Model' })}</span>
                      <strong>
                        {lang === 'uk' ? liveGift.collectible.modelNameUk : lang === 'ru' ? liveGift.collectible.modelNameRu : liveGift.collectible.modelNameEn}{' '}
                        <span className="mono" style={{ color: 'var(--lime)' }}>{liveGift.collectible.modelRarityPct}%</span>
                      </strong>
                    </div>
                    <div className="ree-trait-row">
                      <span>{tr(lang, { ru: 'Фон', uk: 'Фон', en: 'Backdrop' })}</span>
                      <strong>
                        {lang === 'uk' ? liveGift.collectible.backdropNameUk : lang === 'ru' ? liveGift.collectible.backdropNameRu : liveGift.collectible.backdropNameEn}{' '}
                        <span className="mono" style={{ color: 'var(--lime)' }}>{liveGift.collectible.backdropRarityPct}%</span>
                      </strong>
                    </div>
                    <div
                      className="ree-trait-row"
                      style={!meta?.limitedSupply ? { gridColumn: '1 / -1' } : undefined}
                    >
                      <span>{tr(lang, { ru: 'Узор', uk: 'Візерунок', en: 'Symbol' })}</span>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <CollectibleSymbolIcon glyph={liveGift.collectible.symbolGlyph} size={13} style={{ color: '#ffffff' }} />
                        <span>
                          {lang === 'uk' ? liveGift.collectible.symbolNameUk : lang === 'ru' ? liveGift.collectible.symbolNameRu : liveGift.collectible.symbolNameEn}
                        </span>
                        <span className="mono" style={{ color: 'var(--lime)' }}>{liveGift.collectible.symbolRarityPct}%</span>
                      </strong>
                    </div>
                    {Boolean(meta?.limitedSupply) && (
                      <div className="ree-trait-row">
                        <span>{tr(lang, { ru: 'Номер', uk: 'Номер', en: 'Number' })}</span>
                        <strong className="mono tabular" style={{ color: 'var(--lime)' }}>#{liveGift.collectible.collectibleNumber}</strong>
                      </div>
                    )}
                  </div>
                ) : isGiftItemUpgradableEffective(meta) && onUpgradeGift ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ marginTop: 4, height: 34, fontSize: 12.5 }}
                    disabled={reeCoinsBalance < getGiftUpgradeCost(meta)}
                    onClick={() => onUpgradeGift(liveGift.id)}
                  >
                    <Sparkles size={13} />
                    <span>
                      {tr(lang, {
                        ru: `Улучшить в коллекционный (${getGiftUpgradeCost(meta)} Ree Коинов)`,
                        uk: `Покращити до колекційного (${getGiftUpgradeCost(meta)})`,
                        en: `Upgrade to Collectible (${getGiftUpgradeCost(meta)})`
                      })}
                    </span>
                  </button>
                ) : (
                  <div className="panel-meta" style={{ fontSize: 11 }}>
                    {tr(lang, {
                      ru: 'Улучшать можно любых тюленчиков, а также Тилкайо и лимитные подарки от 500 Ree Коинов.',
                      uk: 'Покращувати можна будь-яких тюленчиків, а також Тілкайо й лімітні подарунки від 500 Ree Коїнів.',
                      en: 'All Seals, plus Tilkaio & limited gifts ≥ 500 Ree Coins can be upgraded.'
                    })}
                  </div>
                )}

                <div
                  className="panel-meta tabular"
                  style={{
                    fontSize: 11,
                    position: 'relative',
                    zIndex: 1,
                    ...(liveGift.upgraded || meta?.cardBg
                      ? { color: 'rgba(244, 244, 246, 0.88)', textShadow: '0 1px 2px rgba(0,0,0,0.68)' }
                      : {})
                  }}
                >
                  {(() => {
                    const d = new Date(liveGift.receivedAt);
                    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString();
                  })()}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className={`btn ${liveGift.pinned ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ height: 32, fontSize: 12 }}
                    onClick={() =>
                      commitGifts(allGifts.map((g) => (g.id === liveGift.id ? { ...g, pinned: !g.pinned } : g)))
                    }
                  >
                    <Pin size={12} />
                    <span>{liveGift.pinned ? tr(lang, { ru: 'Открепить', uk: 'Відкріпити', en: 'Unpin' }) : tr(lang, { ru: 'Закрепить', uk: 'Закріпити', en: 'Pin' })}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 32, fontSize: 12 }}
                    onClick={() =>
                      commitGifts(allGifts.map((g) => (g.id === liveGift.id ? { ...g, hidden: !g.hidden } : g)))
                    }
                  >
                    {liveGift.hidden ? <Eye size={12} /> : <EyeOff size={12} />}
                    <span>{liveGift.hidden ? tr(lang, { ru: 'Показать', uk: 'Показати', en: 'Show' }) : tr(lang, { ru: 'Скрыть', uk: 'Сховати', en: 'Hide' })}</span>
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {onSellGift && sellInfo.canSell && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, fontSize: 12, color: '#fbbf24' }}
                      onClick={() => setSellConfirmGift(liveGift)}
                    >
                      <Coins size={12} />
                      <span>
                        {tr(lang, {
                          ru: `Продать (+${formatReeCoins(sellInfo.refund)})`,
                          uk: `Продати (+${formatReeCoins(sellInfo.refund)})`,
                          en: `Sell (+${formatReeCoins(sellInfo.refund)})`
                        })}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger-outline"
                    style={{ height: 32, fontSize: 12 }}
                    onClick={() => {
                      commitGifts(allGifts.filter((g) => g.id !== liveGift.id));
                      setSelectedGiftModal(null);
                    }}
                  >
                    <Trash2 size={12} />
                    <span>{tr(lang, { ru: 'Удалить', uk: 'Видалити', en: 'Delete' })}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {sellConfirmGift && reeId && onSellGift && (() => {
        const allGifts = resolveGiftsList(reeId.gifts, receivedGifts);
        const liveGift = allGifts.find((x) => x.id === sellConfirmGift.id);
        if (!liveGift) return null;
        const meta = catalogById.get(liveGift.giftId) || getGiftById(liveGift.giftId);
        const title = meta ? getGiftTitle(meta, lang) : liveGift.customTitle || liveGift.giftId;
        const imgSrc = meta?.imageUrl || liveGift.customImageUrl;
        const sellInfo = computeGiftSellInfo(liveGift, meta);
        if (!sellInfo.canSell) return null;
        return (
          <div className="modal-backdrop" onClick={() => setSellConfirmGift(null)}>
            <div className="modal-card" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Coins size={18} style={{ color: '#fbbf24' }} />
                  <h2 className="modal-title">
                    {tr(lang, {
                      ru: 'Продать подарок?',
                      uk: 'Продати подарунок?',
                      en: 'Sell gift?'
                    })}
                  </h2>
                </div>
                <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 8px' }} onClick={() => setSellConfirmGift(null)}>
                  <X size={15} />
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', marginBottom: 12 }}>
                <span className="ree-gift-thumb" style={{ width: 42, height: 42 }}>
                  {imgSrc ? (
                    <img src={imgSrc} alt="" style={{ width: 32, height: 32, objectFit: 'contain' }} />
                  ) : (
                    <span style={{ fontSize: 24 }}>{meta?.emoji || '🎁'}</span>
                  )}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span>{title}</span>
                    {liveGift.upgraded && liveGift.collectible && (
                      <span className="spec-chip accent tabular" style={{ fontSize: 10, padding: '0 5px' }}>
                        {meta?.limitedSupply ? `✦ #${liveGift.collectible.collectibleNumber}` : '✦'}
                      </span>
                    )}
                  </div>
                  <div className="panel-meta" style={{ fontSize: 11.5 }}>
                    {(liveGift.fromUsername || '').toLowerCase() === (reeId.username || '').toLowerCase()
                      ? tr(lang, { ru: 'Личный трофей', uk: 'Особистий трофей', en: 'Self gift' })
                      : `@${liveGift.fromUsername}`}
                  </div>
                </div>
              </div>

              <div className="row-list" style={{ gap: 6, fontSize: 12.5, padding: '10px 12px', borderRadius: 10, background: 'var(--bg-active)', marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>{tr(lang, { ru: 'Стоимость подарка', uk: 'Вартість подарунка', en: 'Gift value' })}</span>
                  <strong className="tabular">{formatReeCoins(sellInfo.grossValue)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>{tr(lang, { ru: 'Комиссия (5%)', uk: 'Комісія (5%)', en: 'Commission (5%)' })}</span>
                  <strong className="tabular" style={{ color: 'var(--negative)' }}>-{formatReeCoins(sellInfo.fee)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border-subtle)', paddingTop: 6, marginTop: 2 }}>
                  <span style={{ fontWeight: 600 }}>{tr(lang, { ru: 'Вы получите', uk: 'Ви отримаєте', en: 'You receive' })}</span>
                  <strong className="tabular" style={{ color: 'var(--lime)' }}>+{formatReeCoins(sellInfo.refund)} Ree</strong>
                </div>
              </div>

              {(liveGift.upgraded || meta?.limitedSupply) && (
                <p style={{ margin: '0 0 12px', fontSize: 11.5, color: 'var(--warning)', lineHeight: 1.45 }}>
                  {tr(lang, {
                    ru: 'Подарок будет навсегда удалён из профиля без возможности восстановления номера или улучшений.',
                    uk: 'Подарунок буде назавжди видалено з профілю без можливості відновлення номера чи покращень.',
                    en: 'This gift will be permanently removed from your profile and cannot be restored.'
                  })}
                </p>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setSellConfirmGift(null)}>
                  {tr(lang, { ru: 'Отмена', uk: 'Скасувати', en: 'Cancel' })}
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const soldId = liveGift.id;
                    setSellConfirmGift(null);
                    if (selectedGiftModal?.id === soldId) setSelectedGiftModal(null);
                    onSellGift(soldId);
                  }}
                >
                  <Coins size={13} />
                  <span>
                    {tr(lang, {
                      ru: `Продать (+${formatReeCoins(sellInfo.refund)})`,
                      uk: `Продати (+${formatReeCoins(sellInfo.refund)})`,
                      en: `Sell (+${formatReeCoins(sellInfo.refund)})`
                    })}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {deleteAccountTarget && (
        <div className="modal-backdrop" onClick={() => setDeleteAccountTarget(null)}>
          <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Trash2 size={17} style={{ color: 'var(--negative)' }} />
                <h2 className="modal-title">
                  {tr(lang, {
                    ru: `Удаление @${deleteAccountTarget.username} (${deleteStep}/3)`,
                    uk: `Видалення @${deleteAccountTarget.username} (${deleteStep}/3)`,
                    en: `Delete @${deleteAccountTarget.username} (${deleteStep}/3)`
                  })}
                </h2>
              </div>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 28, padding: '0 8px' }}
                onClick={() => setDeleteAccountTarget(null)}
              >
                <X size={15} />
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
              {[1, 2, 3].map((step) => (
                <div
                  key={step}
                  style={{
                    flex: 1,
                    height: 4,
                    borderRadius: 99,
                    background: deleteStep >= step ? 'var(--negative)' : 'rgba(255,255,255,0.1)'
                  }}
                />
              ))}
            </div>

            {deleteStep === 1 && (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                {tr(lang, {
                  ru: `Шаг 1 из 3: Вы действительно хотите удалить аккаунт Ree ID «${deleteAccountTarget.displayName}» (@${deleteAccountTarget.username})? Все его локальные профильные данные, друзья, переписки и коины на этом ПК будут удалены.`,
                  uk: `Крок 1 з 3: Ви справді хочете видалити акаунт Ree ID «${deleteAccountTarget.displayName}» (@${deleteAccountTarget.username})? Усі його локальні дані, друзі, чати та коїни на цьому ПК будуть видалені.`,
                  en: `Step 1 of 3: Are you sure you want to delete Ree ID "${deleteAccountTarget.displayName}" (@${deleteAccountTarget.username})? Its local profile, chats, friends, and coins on this PC will be deleted.`
                })}
              </p>
            )}

            {deleteStep === 2 && (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                {tr(lang, {
                  ru: `Шаг 2 из 3: Подтвердите необратимость действия. Профиль @${deleteAccountTarget.username} также будет полностью вычищен из хранилища сохранённых ключей (reeIdVault), чтобы не восстанавливаться как дубликат.`,
                  uk: `Крок 2 з 3: Підтвердіть незворотність дії. Профіль @${deleteAccountTarget.username} також буде очищено зі сховища збережених ключів (reeIdVault), щоб не відновлюватися як дублікат.`,
                  en: `Step 2 of 3: This action cannot be undone. @${deleteAccountTarget.username} will also be wiped from reeIdVault so it never reappears as a duplicate.`
                })}
              </p>
            )}

            {deleteStep === 3 && (
              <div className="row-list" style={{ gap: 10 }}>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                  {tr(lang, {
                    ru: `Шаг 3 из 3 (финальный): введите ник аккаунта «${deleteAccountTarget.username}» для безвозвратного удаления:`,
                    uk: `Крок 3 з 3 (фінальний): введіть нік акаунта «${deleteAccountTarget.username}» для остаточного видалення:`,
                    en: `Step 3 of 3 (final): type "${deleteAccountTarget.username}" to confirm permanent deletion:`
                  })}
                </p>
                <input
                  type="text"
                  className="input mono"
                  value={deleteConfirmText}
                  autoFocus
                  placeholder={deleteAccountTarget.username}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                />
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setDeleteAccountTarget(null)}>
                {tr(lang, { ru: 'Отмена', uk: 'Скасувати', en: 'Cancel' })}
              </button>
              {deleteStep < 3 ? (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() => setDeleteStep((prev) => (prev === 1 ? 2 : 3))}
                >
                  <span>
                    {tr(lang, {
                      ru: `Подтвердить (${deleteStep}/3)`,
                      uk: `Підтвердити (${deleteStep}/3)`,
                      en: `Confirm (${deleteStep}/3)`
                    })}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  disabled={
                    deleteConfirmText.trim().replace(/^@/, '').toLowerCase() !==
                    deleteAccountTarget.username.trim().toLowerCase()
                  }
                  onClick={() => {
                    const target = deleteAccountTarget;
                    setDeleteAccountTarget(null);
                    setDeleteStep(1);
                    setDeleteConfirmText('');
                    onRemoveReeAccount?.(target.id);
                    toast.success(
                      tr(lang, {
                        ru: `Аккаунт Ree ID @${target.username} полностью удалён`,
                        uk: `Акаунт Ree ID @${target.username} повністю видалено`,
                        en: `Ree ID @${target.username} permanently deleted`
                      })
                    );
                  }}
                >
                  <Trash2 size={13} />
                  <span>
                    {tr(lang, {
                      ru: 'Удалить навсегда (3/3)',
                      uk: 'Видалити назавжди (3/3)',
                      en: 'Delete Forever (3/3)'
                    })}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmUnlink && (
        <div className="modal-backdrop" onClick={() => setConfirmUnlink(null)}>
          <div className="modal-card" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Unlink size={17} style={{ color: 'var(--negative)' }} />
                <h2 className="modal-title">
                  {tr(lang, {
                    ru: `Точно отвязать ${confirmUnlink.toUpperCase()}?`,
                    uk: `Точно відвʼязати ${confirmUnlink.toUpperCase()}?`,
                    en: `Unlink ${confirmUnlink.toUpperCase()}?`
                  })}
                </h2>
              </div>
              <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 8px' }} onClick={() => setConfirmUnlink(null)}>
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
              {tr(lang, {
                ru: 'Вы уверены, что хотите отвязать этот аккаунт от Ree ID? Вход через него отключится, а сохранённые на этом сервисе данные профиля и лаунчера будут стёрты.',
                uk: 'Ви впевнені, що хочете відвʼязати цей акаунт? Вхід вимкнеться, а збережені на цьому сервісі дані профілю та лаунчера будуть видалені.',
                en: 'Unlink this provider from Ree ID? Sign-in will stop and the cloud backup stored on that service will be erased.'
              })}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button type="button" className="btn btn-secondary" disabled={unlinkingBusy} onClick={() => setConfirmUnlink(null)}>
                {tr(lang, { ru: 'Отмена', uk: 'Скасувати', en: 'Cancel' })}
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={unlinkingBusy}
                onClick={() => void unlinkProvider(confirmUnlink)}
              >
                <Unlink size={13} />
                <span>{unlinkingBusy ? '…' : tr(lang, { ru: 'Да, отвязать и стереть', uk: 'Так, відвʼязати', en: 'Unlink & Erase' })}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <GoogleConsentModal
        open={googleConsentOpen}
        lang={lang}
        busy={authBusy === 'google'}
        onConfirm={executeGoogleAuth}
        onClose={() => setGoogleConsentOpen(false)}
      />
    </div>
  );
};
