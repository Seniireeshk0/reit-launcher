import React, { useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  ExternalLink,
  FolderOpen,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  SearchCheck,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CloudArchivedInstance,
  CloudSyncBundle,
  CloudWorldRecord,
  FriendMessage,
  FriendRecord,
  HostedServerProfile,
  JavaRuntime,
  JunkScanReport,
  LanguageCode,
  LauncherAccount,
  LauncherSettings,
  LauncherStats,
  ReceivedGift,
  ReeCoinsState,
  ReeIdProfile,
  ResolvedAppUpdate,
  SavedCape,
  SavedServer,
  SavedSkin
} from '../types/launcher';
import { LANGUAGES, t, tr } from '../lib/i18n';
import {
  authenticateGoogleReeId,
  authenticateMicrosoft
} from '../lib/bridge';
import { resolveReeIdOAuthLogin } from '../lib/reeSync';
import { HoldToDeleteButton } from '../components/HoldToDeleteButton';
import { GoogleConsentModal } from '../components/GoogleConsentModal';
import { ThemeAppearanceControls } from '../components/ThemeAppearanceControls';
import {
  PENGUIN_PET_SKINS_META,
  PenguinPetBadge,
  SEAL_PET_SKINS_META,
  SealPetBadge,
  TILKAIO_SKINS_META,
  TilkaioBadge,
  getTilkaioLabel
} from '../components/FunOverlay';
import { MicrosoftAuthSyncPayload } from './ReeIdView';

interface SettingsViewProps {
  settings: LauncherSettings;
  systemRamGb: number;
  detectedJava: JavaRuntime[];
  reeId: ReeIdProfile | null;
  reeIdVault?: Record<string, ReeIdProfile>;
  savedSkins?: SavedSkin[];
  savedCapes?: SavedCape[];
  servers?: SavedServer[];
  hostedServers?: HostedServerProfile[];
  archivedInstances?: CloudArchivedInstance[];
  cloudWorlds?: CloudWorldRecord[];
  friends?: FriendRecord[];
  friendMessages?: Record<string, FriendMessage[]>;
  activeAccountId?: string;
  reeCoinsState?: ReeCoinsState;
  receivedGifts?: ReceivedGift[];
  stats?: LauncherStats;
  accounts: LauncherAccount[];
  lang: LanguageCode;
  appVersion?: string;
  availableUpdate?: ResolvedAppUpdate | null;
  checkingUpdate?: boolean;
  onCheckUpdate?: () => void;
  onUpdateSettings: (next: LauncherSettings) => void;
  onUpdateReeId: (next: ReeIdProfile | null) => void;
  onApplyCloudBundle?: (bundle: CloudSyncBundle, accountKey?: string) => void;
  onMicrosoftAuthSuccess: (ms: MicrosoftAuthSyncPayload) => void;
  onOpenReeIdTab?: () => void;
  onCleanJunkDone?: () => void;
  onDetectJava: () => void;
  onRerunWizard: () => void;
  onOpenHelpFaq: () => void;
  onResetSettings: () => void;
  onFactoryReset: () => void;
}

const RES_PRESETS = [
  { label: '1280 × 720 (HD)', w: 1280, h: 720 },
  { label: '1600 × 900 (HD+)', w: 1600, h: 900 },
  { label: '1920 × 1080 (Full HD)', w: 1920, h: 1080 },
  { label: '2560 × 1440 (QHD)', w: 2560, h: 1440 }
];

const JVM_PRESETS = [
  {
    label: 'G1GC',
    args: '-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions -XX:G1NewSizePercent=20'
  },
  {
    label: 'ZGC (Java 21)',
    args: '-XX:+UseZGC -XX:+ZGenerational'
  }
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  systemRamGb,
  detectedJava,
  reeId,
  reeIdVault,
  savedSkins,
  savedCapes,
  servers,
  hostedServers,
  archivedInstances,
  cloudWorlds,
  friends,
  friendMessages,
  activeAccountId,
  reeCoinsState,
  receivedGifts,
  stats,
  accounts,
  lang,
  appVersion: _appVersion = 'Beta',
  availableUpdate = null,
  checkingUpdate = false,
  onCheckUpdate,
  onUpdateSettings,
  onUpdateReeId,
  onApplyCloudBundle,
  onMicrosoftAuthSuccess,
  onOpenReeIdTab,
  onCleanJunkDone,
  onDetectJava,
  onRerunWizard,
  onOpenHelpFaq,
  onResetSettings,
  onFactoryReset
}) => {
  const maxRamMb = Math.max(4096, systemRamGb * 1024);
  const [junkReport, setJunkReport] = useState<JunkScanReport | null>(null);
  const [selectedCats, setSelectedCats] = useState<string[]>([
    'duplicateMods',
    'oldLogs',
    'shaderAndTempCache',
    'brokenConfigs'
  ]);
  const [scanning, setScanning] = useState(false);
  const [reeAuthBusy, setReeAuthBusy] = useState<'google' | 'microsoft' | null>(null);
  const [googleConsentOpen, setGoogleConsentOpen] = useState(false);
  const avatarFileRef = useRef<HTMLInputElement | null>(null);

  const fun = settings.fun;
  const updateFun = (patch: Partial<LauncherSettings['fun']>) => {
    onUpdateSettings({ ...settings, fun: { ...fun, ...patch } });
  };

  const handleScanJunk = async () => {
    if (!window.obsidianAPI?.tools) return;
    setScanning(true);
    try {
      const report = await window.obsidianAPI.tools.scanJunk(settings.gameDir);
      setJunkReport(report);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Scan error');
    } finally {
      setScanning(false);
    }
  };

  const handleCleanJunk = async () => {
    if (!window.obsidianAPI?.tools) return;
    setScanning(true);
    try {
      const res = await window.obsidianAPI.tools.cleanJunk({
        gameDir: settings.gameDir,
        categories: selectedCats
      });
      const mb = (res.freedBytes / (1024 * 1024)).toFixed(1);
      onCleanJunkDone?.();
      toast.success(
        tr(lang, {
          ru: `Очищено ${res.removedFiles} файлов (${mb} MB освобождено)`,
          uk: `Очищено ${res.removedFiles} файлів (${mb} MB звільнено)`,
          en: `Cleaned ${res.removedFiles} files (${mb} MB freed)`
        })
      );
      await handleScanJunk();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cleanup error');
    } finally {
      setScanning(false);
    }
  };

  const executeGoogleConnect = async () => {
    setGoogleConsentOpen(false);
    setReeAuthBusy('google');
    try {
      const res = await authenticateGoogleReeId(settings.googleClientId || '', lang);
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
            refreshToken: 'refreshToken' in res ? res.refreshToken : undefined,
            driveGranted: res.driveGranted
          },
          currentReeId: reeId,
          vault: reeIdVault,
          localSeed: { settings, savedSkins, savedCapes, servers, hostedServers, archivedInstances, cloudWorlds, friends, friendMessages, activeAccountId, reeCoinsState, receivedGifts, stats, accounts }
        });
        onUpdateReeId(profile);
        if (cloudBundle && onApplyCloudBundle) onApplyCloudBundle(cloudBundle, profile.accountKey || profile.username);
        toast.success(
          pulledFromCloud
            ? tr(lang, {
                ru: `Ree ID → ${profile.displayName} (Google, загружены данные с самого нового облака)`,
                uk: `Ree ID → ${profile.displayName} (Google, завантажено дані з найновішої хмари)`,
                en: `Ree ID → ${profile.displayName} (Google, synced)`
              })
            : `Ree ID → ${profile.displayName} (Google)`
        );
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
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Google OAuth error');
    } finally {
      setReeAuthBusy(null);
    }
  };

  const handleConnectReeIdProvider = async (provider: 'google' | 'microsoft') => {
    if (provider === 'google') {
      setGoogleConsentOpen(true);
      return;
    }
    setReeAuthBusy(provider);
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
            localSeed: { settings, savedSkins, savedCapes, servers, hostedServers, archivedInstances, cloudWorlds, friends, friendMessages, activeAccountId, reeCoinsState, receivedGifts, stats, accounts }
          });
          onUpdateReeId(profile);
          if (cloudBundle && onApplyCloudBundle) onApplyCloudBundle(cloudBundle, profile.accountKey || profile.username);
          toast.success(`Ree ID & Microsoft → ${res.username}`);
        } else if (!res.cancelled) {
          toast.error(res.error || 'Microsoft sign-in failed');
        }
        return;
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `${provider} OAuth error`);
    } finally {
      setReeAuthBusy(null);
    }
  };

  const handlePickJava = async () => {
    try {
      const picked = await window.obsidianAPI?.system.pickJava();
      if (picked?.path) {
        onUpdateSettings({ ...settings, javaPath: picked.path });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to pick Java');
    }
  };

  const handlePickGameDir = async () => {
    try {
      const picked = await window.obsidianAPI?.system.pickDir();
      if (picked) {
        onUpdateSettings({ ...settings, gameDir: picked });
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to pick directory');
    }
  };

  const handleOpenAdoptium = () => {
    const url = 'https://adoptium.net/temurin/releases/?version=21';
    if (window.obsidianAPI) {
      window.obsidianAPI.system.openExternal(url);
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  return (
    <div className="view-container">
      <header className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'settingsTitle')}</h1>
          <p className="page-subtitle">{t(lang, 'settingsSubtitle')}</p>
        </div>

        <div className="page-actions">
          <span className="spec-chip tabular">Beta</span>
          <button type="button" className="btn btn-secondary" onClick={onOpenHelpFaq}>
            <BookOpen size={14} />
            <span>{t(lang, 'helpAndFaqTitle')}</span>
          </button>
          <button type="button" className="btn btn-secondary" onClick={onResetSettings}>
            <RotateCcw size={14} />
            <span>{t(lang, 'resetSettingsBtn')}</span>
          </button>
        </div>
      </header>

      {/* Section 1: Appearance & Language (top so language change is immediately visible) */}
      <section className="settings-section">
        <div className="settings-label-col">
          <h2>{lang === 'uk' ? 'Мова та зовнішній вигляд' : lang === 'ru' ? 'Язык и внешний вид' : 'Language & appearance'}</h2>
          <p>
            {lang === 'uk'
              ? 'Мова інтерфейсу, акцентна палітра та компактність.'
              : lang === 'ru'
                ? 'Язык интерфейса, акцентная палитра и плотность элементов.'
                : 'Interface language, accent palette, and layout density.'}
          </p>
        </div>

        <div className="settings-panel">
          <div className="switch-row">
            <div className="field-label">{t(lang, 'languageLabel')}</div>
            <select
              className="select"
              style={{ width: 220 }}
              value={settings.language}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  language: e.target.value as LanguageCode
                })
              }
              aria-label={t(lang, 'languageLabel')}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.nativeName} ({l.region})
                </option>
              ))}
            </select>
          </div>

          <ThemeAppearanceControls
            lang={lang}
            settings={settings}
            onUpdateSettings={onUpdateSettings}
          />

          <div className="switch-row">
            <div>
              <div className="field-label">
                {tr(lang, {
                  ru: 'Перенести настройки (графика, язык, FOV, клавиши)',
                  uk: 'Перенести налаштування (графіка, мова, FOV, клавіші)',
                  en: 'Sync Vanilla Game Settings Across Instances'
                })}
              </div>
              <div className="panel-meta" style={{ fontSize: 11.5 }}>
                {tr(lang, {
                  ru: 'Язык игры, настройки видео, звук и бинды синхронизируются между всеми сборками автоматически.',
                  uk: 'Мова гри, відео, звук і бінди автоматично переносяться між усіма збірками.',
                  en: 'Automatically shares language, video, FOV, sound & keybinds between builds.'
                })}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 30, fontSize: 12 }}
                onClick={async () => {
                  try {
                    const res = await window.obsidianAPI?.tools?.syncGameOptions?.({ gameDir: settings.gameDir });
                    toast.success(
                      tr(lang, {
                        ru: `Синхронизировано сборок: ${res?.updatedCount ?? 0}`,
                        uk: `Синхронізовано збірок: ${res?.updatedCount ?? 0}`,
                        en: `Synced instances: ${res?.updatedCount ?? 0}`
                      })
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Sync failed');
                  }
                }}
              >
                {tr(lang, { ru: 'Применить ко всем', uk: 'Застосувати до всіх', en: 'Sync Now' })}
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={settings.syncGameOptions !== false}
                className={`switch ${settings.syncGameOptions !== false ? 'on' : ''}`}
                onClick={() =>
                  onUpdateSettings({ ...settings, syncGameOptions: settings.syncGameOptions === false })
                }
              >
                <span className="switch-knob" />
              </button>
            </div>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'compactModeLabel')}</div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.compactMode}
              className={`switch ${settings.compactMode ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({ ...settings, compactMode: !settings.compactMode })
              }
            >
              <span className="switch-knob" />
            </button>
          </div>
        </div>
      </section>

      {/* Section 2: Java & Performance */}
      <section className="settings-section">
        <div className="settings-label-col">
          <h2>{t(lang, 'javaLabel')}</h2>
          <p>
            {tr(lang, {
              ru: 'Java Runtime, объём ОЗУ, глобальные аргументы JVM и скорость скачивания файлов.',
              uk: 'Java Runtime, обсяг ОЗП, глобальні аргументи JVM та швидкість завантаження файлів.',
              en: 'Java runtime path, memory allocation, global JVM flags, and parallel download threads.'
            })}
          </p>
        </div>

        <div className="settings-panel">
          <div className="field">
            <label className="field-label" htmlFor="java-path-input">
              <span>{tr(lang, { ru: 'Путь к java.exe', uk: 'Шлях до java.exe', en: 'Path to java.exe' })}</span>
            </label>
            <div className="field-row">
              <input
                id="java-path-input"
                type="text"
                className="input mono"
                style={{ fontSize: 12 }}
                value={settings.javaPath}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, javaPath: e.target.value })
                }
                placeholder="C:\Program Files\Eclipse Adoptium\jdk-21\bin\java.exe"
              />
              <button type="button" className="btn btn-secondary" onClick={handlePickJava}>
                {t(lang, 'browse')}
              </button>
              <button type="button" className="btn btn-secondary" onClick={onDetectJava}>
                <SearchCheck size={14} />
                <span>{t(lang, 'detectJava')}</span>
              </button>
            </div>
          </div>

          {detectedJava.length > 0 ? (
            <div className="field">
              <span className="field-label">
                {tr(lang, { ru: 'Найденные версии Java', uk: 'Знайдені версії Java', en: 'Detected runtimes' })}
              </span>
              <div className="row-list">
                {detectedJava.map((j) => (
                  <button
                    key={j.path}
                    type="button"
                    className={`instance-row ${settings.javaPath === j.path ? 'selected' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, javaPath: j.path })}
                    title={j.path}
                  >
                    <span className="instance-sub mono java-path-text" style={{ fontSize: 12 }}>
                      {j.path}
                    </span>
                    <span className="spec-chip tabular">{j.version}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                {tr(lang, {
                  ru: 'Если Java не установлена, скачайте Eclipse Temurin 21 (LTS).',
                  uk: 'Якщо Java не встановлена, завантажте Eclipse Temurin 21 (LTS).',
                  en: 'If Java is missing, install Eclipse Temurin 21 (LTS).'
                })}
              </span>
              <button type="button" className="btn btn-secondary" onClick={handleOpenAdoptium}>
                <ExternalLink size={14} />
                <span>Adoptium</span>
              </button>
            </div>
          )}

          <div className="field">
            <div className="field-label">
              <span>{t(lang, 'ramLabel')}</span>
              <span className="tabular">
                {(settings.defaultRamMb / 1024).toFixed(1)} GB / {systemRamGb} GB
              </span>
            </div>
            <input
              type="range"
              className="range-input"
              min={1024}
              max={maxRamMb}
              step={512}
              value={settings.defaultRamMb}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  defaultRamMb: Number(e.target.value)
                })
              }
            />
          </div>

          <div className="field">
            <div className="field-label">
              <label htmlFor="default-jvm-args">{t(lang, 'defaultJvmArgsLabel')}</label>
              <div style={{ display: 'flex', gap: 6 }}>
                {JVM_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                    onClick={() =>
                      onUpdateSettings({ ...settings, defaultJvmArgs: p.args })
                    }
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                  onClick={() => onUpdateSettings({ ...settings, defaultJvmArgs: '' })}
                >
                  {t(lang, 'clearLogs')}
                </button>
              </div>
            </div>
            <textarea
              id="default-jvm-args"
              className="textarea mono"
              style={{ fontSize: 12, minHeight: 58 }}
              value={settings.defaultJvmArgs}
              onChange={(e) =>
                onUpdateSettings({ ...settings, defaultJvmArgs: e.target.value })
              }
              placeholder="-XX:+UseG1GC"
            />
          </div>

          <div className="field">
            <div className="field-label">
              <span>{t(lang, 'concurrentDownloadsLabel')}</span>
              <span className="tabular">{settings.maxConcurrentDownloads}</span>
            </div>
            <input
              type="range"
              className="range-input"
              min={2}
              max={16}
              step={1}
              value={settings.maxConcurrentDownloads}
              onChange={(e) =>
                onUpdateSettings({
                  ...settings,
                  maxConcurrentDownloads: Number(e.target.value)
                })
              }
            />
          </div>
        </div>
      </section>

      {/* Section 2: Directories, Window & Launch Behaviour */}
      <section className="settings-section">
        <div className="settings-label-col">
          <h2>{tr(lang, { ru: 'Директория и запуск', uk: 'Директорія та запуск', en: 'Directory & launch' })}</h2>
          <p>
            {tr(lang, {
              ru: 'Корневая папка сборок, параметры окна игры и поведение лаунчера при старте.',
              uk: 'Коренева папка збірок, параметри вікна гри та поведінка лаунчера при старті.',
              en: 'Root folder for profiles, game window dimensions, and launch behaviour.'
            })}
          </p>
        </div>

        <div className="settings-panel">
          <div className="field">
            <label className="field-label" htmlFor="game-dir-input">
              {tr(lang, { ru: 'Папка сборок', uk: 'Папка збірок', en: 'Instances directory' })}
            </label>
            <div className="field-row">
              <input
                id="game-dir-input"
                type="text"
                className="input mono"
                style={{ fontSize: 12 }}
                value={settings.gameDir}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, gameDir: e.target.value })
                }
              />
              <button type="button" className="btn btn-secondary" onClick={handlePickGameDir}>
                {t(lang, 'browse')}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => window.obsidianAPI?.system.openPath(settings.gameDir)}
                aria-label={t(lang, 'openFolder')}
              >
                <FolderOpen size={14} />
              </button>
            </div>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="res-preset">
              {tr(lang, { ru: 'Разрешение окна игры', uk: 'Роздільна здатність вікна гри', en: 'Game window resolution' })}
            </label>
            <select
              id="res-preset"
              className="select"
              value={`${settings.resolutionWidth}x${settings.resolutionHeight}`}
              onChange={(e) => {
                const [w, h] = e.target.value.split('x').map(Number);
                onUpdateSettings({
                  ...settings,
                  resolutionWidth: w || 1280,
                  resolutionHeight: h || 720
                });
              }}
            >
              {!RES_PRESETS.some((r) => `${r.w}x${r.h}` === `${settings.resolutionWidth}x${settings.resolutionHeight}`) && (
                <option value={`${settings.resolutionWidth}x${settings.resolutionHeight}`}>
                  {settings.resolutionWidth} × {settings.resolutionHeight}
                </option>
              )}
              {RES_PRESETS.map((r) => (
                <option key={r.label} value={`${r.w}x${r.h}`}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'fullscreenLabel')}</div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.fullscreen}
              className={`switch ${settings.fullscreen ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({ ...settings, fullscreen: !settings.fullscreen })
              }
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'closeOnLaunch')}</div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.closeOnLaunch}
              className={`switch ${settings.closeOnLaunch ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  closeOnLaunch: !settings.closeOnLaunch
                })
              }
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'restoreOnGameExitLabel')}</div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.restoreOnGameExit !== false}
              className={`switch ${settings.restoreOnGameExit !== false ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  restoreOnGameExit: settings.restoreOnGameExit === false
                })
              }
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'minimizeToTrayOnCloseLabel')}</div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.minimizeToTrayOnClose !== false}
              className={`switch ${settings.minimizeToTrayOnClose !== false ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  minimizeToTrayOnClose: settings.minimizeToTrayOnClose === false
                })
              }
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'showConsoleOnLaunchLabel')}</div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.showConsoleOnLaunch}
              className={`switch ${settings.showConsoleOnLaunch ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  showConsoleOnLaunch: !settings.showConsoleOnLaunch
                })
              }
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row" style={{ gap: 12, flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="field-label" style={{ marginBottom: 2 }}>
                {tr(lang, {
                  ru: 'Горячая клавиша скрытия оверлея (сообщения и звонки)',
                  uk: 'Гаряча клавіша приховування оверлею (повідомлення і дзвінки)',
                  en: 'Overlay dismiss hotkey (messages & calls)'
                })}
              </div>
              <div className="panel-meta" style={{ fontSize: 11.5 }}>
                {tr(lang, {
                  ru: 'Нажмите кнопку и введите комбинацию (например Ctrl+Shift+H)',
                  uk: 'Натисніть кнопку та введіть комбінацію (напр. Ctrl+Shift+H)',
                  en: 'Click and press any key combo (e.g. Ctrl+Shift+H)'
                })}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-secondary mono"
                style={{ height: 32, minWidth: 145, fontSize: 12, justifyContent: 'center' }}
                onKeyDown={async (e) => {
                  if (e.key === 'Tab') return;
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    e.currentTarget.blur();
                    return;
                  }
                  e.preventDefault();
                  e.stopPropagation();
                  if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
                  const code = e.code || '';
                  let k = '';
                  if (/^Key[A-Z]$/.test(code)) k = code.slice(3);
                  else if (/^Digit[0-9]$/.test(code)) k = code.slice(5);
                  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) k = code;
                  else if (code === 'Space') k = 'Space';
                  else if (code === 'ArrowUp') k = 'Up';
                  else if (code === 'ArrowDown') k = 'Down';
                  else if (code === 'ArrowLeft') k = 'Left';
                  else if (code === 'ArrowRight') k = 'Right';
                  else if (['Enter', 'Backspace', 'Delete', 'Insert', 'Home', 'End', 'PageUp', 'PageDown'].includes(code)) k = code;
                  else if (e.key.length === 1) k = e.key.toUpperCase();
                  else return;
                  const hasMod = e.ctrlKey || e.metaKey || e.altKey || e.shiftKey;
                  const isFnKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(k);
                  if (!hasMod && !isFnKey) {
                    toast.warning(
                      tr(lang, {
                        ru: 'Добавьте модификатор (Ctrl / Alt / Shift) или выберите F1–F24',
                        uk: 'Додайте модифікатор (Ctrl / Alt / Shift) або оберіть F1–F24',
                        en: 'Include Ctrl / Alt / Shift or use F1–F24'
                      })
                    );
                    return;
                  }
                  const parts: string[] = [];
                  if (e.ctrlKey || e.metaKey) parts.push('CommandOrControl');
                  if (e.altKey) parts.push('Alt');
                  if (e.shiftKey) parts.push('Shift');
                  parts.push(k);
                  const combo = parts.join('+');
                  if (window.obsidianAPI?.overlay?.setHotkey) {
                    const res = await window.obsidianAPI.overlay.setHotkey({ hotkey: combo }).catch(() => ({ ok: false, error: 'Failed' }));
                    if (res?.ok === false) {
                      toast.error(
                        tr(lang, {
                          ru: `Комбинация недоступна: ${combo.replace('CommandOrControl', 'Ctrl')}`,
                          uk: `Комбінація недоступна: ${combo.replace('CommandOrControl', 'Ctrl')}`,
                          en: `Shortcut unavailable: ${combo.replace('CommandOrControl', 'Ctrl')}`
                        })
                      );
                      return;
                    }
                  }
                  onUpdateSettings({ ...settings, overlayHotkey: combo });
                  toast.success(
                    tr(lang, {
                      ru: `Комбинация сохранена: ${combo.replace('CommandOrControl', 'Ctrl')}`,
                      uk: `Комбінацію збережено: ${combo.replace('CommandOrControl', 'Ctrl')}`,
                      en: `Saved hotkey: ${combo.replace('CommandOrControl', 'Ctrl')}`
                    })
                  );
                }}
              >
                {(settings.overlayHotkey ?? 'CommandOrControl+Shift+H').replace('CommandOrControl', 'Ctrl') || tr(lang, { ru: 'Откл.', uk: 'Вимк.', en: 'Off' })}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 32, fontSize: 12, padding: '0 8px' }}
                onClick={() => {
                  onUpdateSettings({ ...settings, overlayHotkey: '' });
                  void window.obsidianAPI?.overlay?.setHotkey({ hotkey: '' });
                }}
              >
                {tr(lang, { ru: 'Сброс', uk: 'Скинути', en: 'Clear' })}
              </button>
            </div>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'skipIntroLabel')}</div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.skipIntroAnimation}
              className={`switch ${settings.skipIntroAnimation ? 'on' : ''}`}
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  skipIntroAnimation: !settings.skipIntroAnimation
                })
              }
            >
              <span className="switch-knob" />
            </button>
          </div>
        </div>
      </section>

      {/* Section 4: Ree ID Account */}
      <section className="settings-section">
        <div className="settings-label-col">
          <h2>{t(lang, 'reeIdTitle')}</h2>
          <p>{t(lang, 'reeIdDesc')}</p>
        </div>

        <div className="settings-panel">
          {reeId?.connected ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="instance-row" style={{ cursor: 'default' }}>
                <div className="instance-row-left">
                  <img
                    src={reeId.avatarUrl || `https://mc-heads.net/avatar/${encodeURIComponent(reeId.username)}/64`}
                    alt={reeId.displayName}
                    className="skin-head"
                    style={{ width: 40, height: 40 }}
                  />
                  <div>
                    <div className="instance-title">{reeId.displayName} (@{reeId.username})</div>
                    <div className="instance-sub">{reeId.provider.toUpperCase()} · {reeId.bio}</div>
                  </div>
                </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {onOpenReeIdTab && (
                  <button type="button" className="btn btn-lime-soft" onClick={onOpenReeIdTab}>
                    <span>{lang === 'uk' ? 'Відкрити профіль Ree ID' : lang === 'ru' ? 'Открыть профиль Ree ID' : 'Open Ree ID Profile'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() => {
                    const msg =
                      lang === 'ru'
                        ? 'Выйти из текущего Ree ID? Все локальные данные сохранятся.'
                        : lang === 'uk'
                          ? 'Вийти з поточного Ree ID? Усі локальні дані збережуться.'
                          : 'Sign out of this Ree ID? Local data will be preserved.';
                    if (window.confirm(msg)) {
                      onUpdateReeId({ ...reeId, connected: false });
                    }
                  }}
                >
                  <LogOut size={14} />
                  <span>{lang === 'ru' ? 'Выйти (сохранить данные)' : lang === 'uk' ? 'Вийти (зберегти дані)' : 'Log out'}</span>
                </button>
              </div>
              </div>
              <div className="field-row">
                <input
                  className="input"
                  value={reeId.displayName}
                  onChange={(e) => onUpdateReeId({ ...reeId, displayName: e.target.value })}
                  placeholder="Display Name"
                />
                <input
                  className="input"
                  value={reeId.bio}
                  maxLength={reeId.bioLimit === 0 ? undefined : (reeId.bioLimit || 300)}
                  onChange={(e) => {
                    const lim = reeId.bioLimit === 0 ? undefined : (reeId.bioLimit || 300);
                    onUpdateReeId({ ...reeId, bio: lim ? e.target.value.slice(0, lim) : e.target.value });
                  }}
                  placeholder="Bio"
                />
                <input
                  ref={avatarFileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: 'none' }}
                  onChange={(ev) => {
                    const f = ev.target.files?.[0];
                    ev.target.value = '';
                    if (!f || !/^image\/(png|jpeg|jpg|webp|gif)$/i.test(f.type)) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      const url = typeof reader.result === 'string' ? reader.result : '';
                      if (url && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(url)) {
                        onUpdateReeId({ ...reeId, avatarUrl: url });
                      }
                    };
                    reader.readAsDataURL(f);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={async () => {
                    if (window.obsidianAPI?.system?.pickImage) {
                      try {
                        const img = await window.obsidianAPI.system.pickImage();
                        if (img?.dataUrl) onUpdateReeId({ ...reeId, avatarUrl: img.dataUrl });
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Failed to load avatar');
                      }
                      return;
                    }
                    avatarFileRef.current?.click();
                  }}
                >
                  <Upload size={14} />
                  <span>Avatar</span>
                </button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {reeId && !reeId.connected && reeId.username && reeId.provider === 'google' && (
                <div className="instance-row" style={{ borderColor: 'var(--lime-border)', cursor: 'default' }}>
                  <div className="instance-row-left">
                    <img
                      src={reeId.avatarUrl || `https://mc-heads.net/avatar/${encodeURIComponent(reeId.username)}/64`}
                      alt={reeId.displayName}
                      className="skin-head"
                      style={{ width: 36, height: 36, borderRadius: '50%' }}
                    />
                    <div>
                      <div className="instance-title">{reeId.displayName} (@{reeId.username})</div>
                      <div className="instance-sub">
                        {tr(lang, {
                          ru: 'Профиль сохранён — войдите обратно в 1 клик',
                          uk: 'Профіль збережено — увійдіть назад в 1 клік',
                          en: 'Saved profile — sign back in'
                        })}
                      </div>
                    </div>
                  </div>
                  <button type="button" className="btn btn-primary" onClick={() => onUpdateReeId({ ...reeId, connected: true })}>
                    <LogIn size={14} />
                    <span>{lang === 'ru' ? 'Войти' : lang === 'uk' ? 'Увійти' : 'Sign in'}</span>
                  </button>
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={reeAuthBusy !== null}
                  onClick={() => handleConnectReeIdProvider('google')}
                >
                  <LogIn size={14} />
                  <span>{reeAuthBusy === 'google' ? '…' : lang === 'ru' ? 'Войти через Google' : lang === 'uk' ? 'Увійти через Google' : 'Google'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Section 5: Smart Junk Cleaner */}
      <section className="settings-section">
        <div className="settings-label-col">
          <h2>{t(lang, 'cleanerTitle')}</h2>
          <p>{t(lang, 'cleanerDesc')}</p>
        </div>

        <div className="settings-panel">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between', alignItems: 'center' }}>
            <button type="button" className="btn btn-lime-soft" disabled={scanning} onClick={handleScanJunk}>
              <Trash2 size={14} />
              <span>{scanning ? '…' : t(lang, 'cleanerScanBtn')}</span>
            </button>
            {junkReport && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <span className="spec-chip tabular">
                  {(junkReport.totalBytes / (1024 * 1024)).toFixed(1)} MB · {junkReport.totalFiles} files
                </span>
                {junkReport.totalFiles > 0 && (
                  <button type="button" className="btn btn-primary" disabled={scanning} onClick={handleCleanJunk}>
                    <Check size={14} />
                    <span>{t(lang, 'cleanerCleanBtn')}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {junkReport && (
            <div className="row-list">
              {junkReport.categories.map((cat) => {
                const checked = selectedCats.includes(cat.id);
                const labelMap: Record<string, string> = {
                  duplicateMods: tr(lang, { ru: 'Дубликаты модов', uk: 'Дублікати модів', en: 'Duplicate mods' }),
                  oldLogs: tr(lang, { ru: 'Старые логи и crash-reports', uk: 'Старі логи та crash-reports', en: 'Old logs & crashes' }),
                  shaderAndTempCache: tr(lang, { ru: 'Кэш шейдеров / нативов / загрузок', uk: 'Кеш шейдерів / нативів / завантажень', en: 'Shader & temp cache' }),
                  brokenConfigs: tr(lang, { ru: 'Повреждённые конфиги', uk: 'Пошкоджені конфіги', en: 'Broken configs' })
                };
                return (
                  <button
                    key={cat.id}
                    type="button"
                    className={`instance-row ${checked ? 'selected' : ''}`}
                    style={{ padding: '8px 12px' }}
                    onClick={() =>
                      setSelectedCats((prev) =>
                        prev.includes(cat.id) ? prev.filter((x) => x !== cat.id) : [...prev, cat.id]
                      )
                    }
                  >
                    <span className="instance-title">{labelMap[cat.id] || cat.id}</span>
                    <span className="spec-chip tabular">
                      {(cat.bytes / (1024 * 1024)).toFixed(1)} MB ({cat.files})
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Section 6: Смешнявки */}
      <section className="settings-section">
        <div className="settings-label-col">
          <h2>{t(lang, 'funTitle')}</h2>
          <p>{t(lang, 'funDesc')}</p>
        </div>

        <div className="settings-panel">
          <div className="switch-row">
            <div className="field-label" style={{ gap: 8, justifyContent: 'flex-start' }}>
              <Sparkles size={15} style={{ color: 'var(--lime)' }} />
              <span>{tr(lang, { ru: 'Бегающие тилкайо', uk: 'Тілкайо, що бігають', en: 'Running Tilkaio pets' })}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={fun.tilkaioEnabled}
              className={`switch ${fun.tilkaioEnabled ? 'on' : ''}`}
              onClick={() => updateFun({ tilkaioEnabled: !fun.tilkaioEnabled })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="tilkaio-skins-grid">
            {TILKAIO_SKINS_META.map((sk) => (
              <button
                key={sk.id}
                type="button"
                className={`tilkaio-skin-card ${fun.tilkaioSkin === sk.id ? 'selected' : ''}`}
                onClick={async () => {
                  if (sk.id === 'custom') {
                    try {
                      const img = await window.obsidianAPI?.system.pickImage();
                      if (img?.dataUrl) {
                        updateFun({ tilkaioSkin: 'custom', tilkaioCustomPng: img.dataUrl, tilkaioEnabled: true });
                      }
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Failed to load image');
                    }
                  } else {
                    updateFun({ tilkaioSkin: sk.id, tilkaioEnabled: true });
                  }
                }}
              >
                <TilkaioBadge skin={sk.id} customPng={fun.tilkaioCustomPng} size={42} />
                <span className="instance-title" style={{ fontSize: 12 }}>
                  {getTilkaioLabel(sk, lang)}
                </span>
                <span className="panel-meta" style={{ fontSize: 11 }}>{sk.author}</span>
              </button>
            ))}
          </div>

          <div className="switch-row" style={{ marginTop: 8 }}>
            <div className="field-label" style={{ gap: 8, justifyContent: 'flex-start' }}>
              <Sparkles size={15} style={{ color: 'var(--violet)' }} />
              <span>{tr(lang, { ru: 'Бегающие тюленчики (ещё милее!)', uk: 'Тюленчики, що бігають', en: 'Cute Running Seals' })}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(fun.sealsEnabled)}
              className={`switch ${fun.sealsEnabled ? 'on' : ''}`}
              onClick={() => updateFun({ sealsEnabled: !fun.sealsEnabled })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="tilkaio-skins-grid">
            {SEAL_PET_SKINS_META.map((sk) => (
              <button
                key={sk.id}
                type="button"
                className={`tilkaio-skin-card ${(fun.sealPetSkin || 'orig') === sk.id ? 'selected' : ''}`}
                onClick={async () => {
                  if (sk.id === 'custom') {
                    try {
                      const img = await window.obsidianAPI?.system.pickImage();
                      if (img?.dataUrl) {
                        updateFun({ sealPetSkin: 'custom', sealCustomPng: img.dataUrl, sealsEnabled: true });
                      }
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Failed to load image');
                    }
                  } else {
                    updateFun({ sealPetSkin: sk.id, sealsEnabled: true });
                  }
                }}
              >
                <SealPetBadge skin={sk.id} customPng={fun.sealCustomPng} size={44} />
                <span className="instance-title" style={{ fontSize: 12 }}>
                  {lang === 'uk' ? sk.labelUk : lang === 'ru' ? sk.labelRu : sk.labelEn}
                </span>
                <span className="panel-meta" style={{ fontSize: 11 }}>{sk.author}</span>
              </button>
            ))}
          </div>

          <div className="switch-row" style={{ marginTop: 8 }}>
            <div className="field-label" style={{ gap: 8, justifyContent: 'flex-start' }}>
              <Sparkles size={15} style={{ color: 'var(--lime)' }} />
              <span>{tr(lang, { ru: 'Бегающие пингвинчики', uk: 'Пінгвінчики, що бігають', en: 'Running Penguins' })}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(fun.penguinsEnabled)}
              className={`switch ${fun.penguinsEnabled ? 'on' : ''}`}
              onClick={() => updateFun({ penguinsEnabled: !fun.penguinsEnabled })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="tilkaio-skins-grid">
            {PENGUIN_PET_SKINS_META.map((sk) => (
              <button
                key={sk.id}
                type="button"
                className={`tilkaio-skin-card ${(fun.penguinPetSkin || 'penguin_chick') === sk.id ? 'selected' : ''}`}
                onClick={async () => {
                  if (sk.id === 'custom') {
                    try {
                      const img = await window.obsidianAPI?.system.pickImage();
                      if (img?.dataUrl) {
                        updateFun({ penguinPetSkin: 'custom', penguinCustomPng: img.dataUrl, penguinsEnabled: true });
                      }
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Failed to load image');
                    }
                  } else {
                    updateFun({ penguinPetSkin: sk.id, penguinsEnabled: true });
                  }
                }}
              >
                <PenguinPetBadge skin={sk.id} customPng={fun.penguinCustomPng} size={44} />
                <span className="instance-title" style={{ fontSize: 12 }}>
                  {lang === 'uk' ? sk.labelUk : lang === 'ru' ? sk.labelRu : sk.labelEn}
                </span>
                <span className="panel-meta" style={{ fontSize: 11 }}>{sk.author}</span>
              </button>
            ))}
          </div>

          <div className="switch-row">
            <div className="field-label">{tr(lang, { ru: 'Снег, падающий на окна и кнопки', uk: 'Сніг, що падає на вікна та кнопки', en: 'Interactive snowfall on UI' })}</div>
            <button
              type="button"
              role="switch"
              aria-checked={fun.snowEnabled}
              className={`switch ${fun.snowEnabled ? 'on' : ''}`}
              onClick={() => updateFun({ snowEnabled: !fun.snowEnabled })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{tr(lang, { ru: 'Частицы портала Края / Незера', uk: 'Частинки порталу Краю / Незера', en: 'Ender portal particles' })}</div>
            <button
              type="button"
              role="switch"
              aria-checked={fun.portalParticles}
              className={`switch ${fun.portalParticles ? 'on' : ''}`}
              onClick={() => updateFun({ portalParticles: !fun.portalParticles })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{tr(lang, { ru: 'Конфетти при кликах', uk: 'Конфетті при кліках', en: 'Click confetti burst' })}</div>
            <button
              type="button"
              role="switch"
              aria-checked={fun.clickConfetti}
              className={`switch ${fun.clickConfetti ? 'on' : ''}`}
              onClick={() => updateFun({ clickConfetti: !fun.clickConfetti })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{tr(lang, { ru: 'Диско-перелив акцента', uk: 'Диско-перелив акценту', en: 'Disco rainbow accent' })}</div>
            <button
              type="button"
              role="switch"
              aria-checked={fun.discoAccent}
              className={`switch ${fun.discoAccent ? 'on' : ''}`}
              onClick={() => updateFun({ discoAccent: !fun.discoAccent })}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{tr(lang, { ru: 'Моноширинный пиксельный стиль текста', uk: 'Моноширинний піксельний стиль тексту', en: 'Monospace / Pixel vibe text' })}</div>
            <button
              type="button"
              role="switch"
              aria-checked={fun.pixelFont}
              className={`switch ${fun.pixelFont ? 'on' : ''}`}
              onClick={() => updateFun({ pixelFont: !fun.pixelFont })}
            >
              <span className="switch-knob" />
            </button>
          </div>
        </div>
      </section>

      {/* Section 7: Reset & Maintenance */}
      <section className="settings-section">
        <div className="settings-label-col">
          <h2>{t(lang, 'resetSectionTitle')}</h2>
          <p>{t(lang, 'resetSectionDesc')}</p>
        </div>

        <div className="settings-panel">
          <div className="switch-row">
            <div>
              <div className="field-label">{t(lang, 'versionOnlyLabel')}</div>
              {availableUpdate && (
                <div className="panel-meta" style={{ fontSize: 11.5, color: 'var(--lime)', marginTop: 2 }}>
                  {tr(lang, {
                    ru: 'Доступно обновление Reit Launcher Beta',
                    uk: 'Доступне оновлення Reit Launcher Beta',
                    en: 'Reit Launcher Beta update available'
                  })}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="spec-chip lime tabular">Reit Launcher Beta</span>
              {onCheckUpdate && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ height: 32, fontSize: 12 }}
                  disabled={checkingUpdate}
                  onClick={onCheckUpdate}
                >
                  <RefreshCw size={13} />
                  <span>
                    {checkingUpdate
                      ? tr(lang, { ru: 'Проверка…', uk: 'Перевірка…', en: 'Checking…' })
                      : tr(lang, { ru: 'Проверить обновления', uk: 'Перевірити оновлення', en: 'Check for Updates' })}
                  </span>
                </button>
              )}
            </div>
          </div>

          <div className="switch-row">
            <div>
              <div className="field-label">
                {tr(lang, {
                  ru: 'Подробный туториал по всем разделам и FAQ',
                  uk: 'Детальний туторіал по всіх розділах і FAQ',
                  en: 'Full Launcher Tutorial & FAQ'
                })}
              </div>
              <div className="panel-meta" style={{ fontSize: 11.5, marginTop: 2 }}>
                {tr(lang, {
                  ru: 'Главная, Сборки, Моды, Скины, Серверы и Ree Connect, Достижения, Ree ID, Консоль, Настройки',
                  uk: 'Головна, Збірки, Моди, Скіни, Сервери і Ree Connect, Досягнення, Ree ID, Консоль, Налаштування',
                  en: 'Covers Home, Builds, Mods, Skins, Servers & Ree Connect, Achievements, Ree ID, Console, Settings'
                })}
              </div>
            </div>
            <button type="button" className="btn btn-lime-soft" style={{ height: 36 }} onClick={onOpenHelpFaq}>
              <BookOpen size={14} />
              <span>{tr(lang, { ru: 'Открыть туториал', uk: 'Відкрити туторіал', en: 'Open Tutorial' })}</span>
            </button>
          </div>
          <div className="switch-row">
            <div className="field-label">{t(lang, 'rerunWizard')}</div>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: 34 }}
              onClick={onRerunWizard}
            >
              <RotateCcw size={13} />
              <span>{t(lang, 'rerunWizard')}</span>
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label">{t(lang, 'resetSettingsBtn')}</div>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: 34 }}
              onClick={onResetSettings}
            >
              <RotateCcw size={13} />
              <span>{t(lang, 'resetSettingsBtn')}</span>
            </button>
          </div>

          <div className="switch-row">
            <div className="field-label" style={{ color: 'var(--negative)' }}>
              {t(lang, 'factoryResetBtn')}
            </div>
            <HoldToDeleteButton
              idleLabel={t(lang, 'factoryResetBtn')}
              holdLabel={t(lang, 'deleting')}
              onConfirm={onFactoryReset}
            />
          </div>
        </div>
      </section>

      <GoogleConsentModal
        open={googleConsentOpen}
        lang={lang}
        busy={reeAuthBusy === 'google'}
        onConfirm={executeGoogleConnect}
        onClose={() => setGoogleConsentOpen(false)}
      />
    </div>
  );
};
