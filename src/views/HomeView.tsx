import React from 'react';
import { toast } from 'sonner';
import {
  Cpu,
  Download,
  FileArchive,
  FolderOpen,
  Globe,
  PackageOpen,
  Play,
  Plus,
  Settings2,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  Wrench,
  X
} from 'lucide-react';
import {
  HostedServerProfile,
  InstalledMod,
  LanguageCode,
  LaunchProgress,
  LauncherAccount,
  LauncherSettings,
  LauncherStats,
  LogEntry,
  MinecraftInstance,
  NavTab,
  ReeIdProfile,
  SavedServer
} from '../types/launcher';
import { t, tr } from '../lib/i18n';
import { getInstanceDir } from '../lib/bridge';
import { PrismTab } from '../components/InstanceSettingsModal';

interface HomeViewProps {
  instances: MinecraftInstance[];
  activeInstance: MinecraftInstance | undefined;
  activeMods: InstalledMod[];
  accounts: LauncherAccount[];
  activeAccount: LauncherAccount | undefined;
  servers: SavedServer[];
  activeHostedServer?: HostedServerProfile | null;
  hostedServerStatus?: { running: boolean; serverId?: string; address?: string; port?: number };
  tunnelStatus?: { running: boolean; directAddress?: string; domainAddress?: string; localPort?: number };
  stats?: LauncherStats;
  achievementsUnlocked?: number;
  achievementsTotal?: number;
  savedSkinsCount?: number;
  savedCapesCount?: number;
  reeId?: ReeIdProfile | null;
  settings: LauncherSettings;
  systemRamGb: number;
  javaVersion: string | null;
  launchProgress: LaunchProgress;
  recentLogs: LogEntry[];
  lang: LanguageCode;
  onSelectInstance: (id: string) => void;
  onSelectAccount: (id: string) => void;
  onLaunch: (targetId?: string) => void;
  onJoinServer: (address: string) => void;
  onStop: () => void;
  onNavigate: (tab: NavTab) => void;
  onOpenCreateMode: (mode: 'custom' | 'modpack' | 'import') => void;
  onOpenEditInstance: (instance: MinecraftInstance, initialTab?: PrismTab) => void;
  onLaunchSandbox: (instance: MinecraftInstance) => void;
  onRepairActive: (instance: MinecraftInstance) => void;
  onQuickHorizon: () => void;
  onDetectJava: () => void;
}

function formatLoader(loader: MinecraftInstance['loader']): string {
  switch (loader) {
    case 'fabric':
      return 'Fabric';
    case 'quilt':
      return 'Quilt';
    case 'forge':
      return 'Forge';
    case 'neoforge':
      return 'NeoForge';
    case 'horizon':
      return 'Horizon (Rust)';
    default:
      return 'Vanilla';
  }
}

export const HomeView: React.FC<HomeViewProps> = React.memo(({
  instances,
  activeInstance,
  activeMods,
  accounts,
  activeAccount,
  servers,
  activeHostedServer,
  hostedServerStatus,
  tunnelStatus,
  stats,
  achievementsUnlocked = 0,
  achievementsTotal = 0,
  savedSkinsCount = 0,
  savedCapesCount = 0,
  reeId,
  settings,
  systemRamGb,
  javaVersion,
  launchProgress,
  recentLogs,
  lang,
  onSelectInstance,
  onSelectAccount,
  onLaunch,
  onJoinServer,
  onStop,
  onNavigate,
  onOpenCreateMode,
  onOpenEditInstance,
  onLaunchSandbox,
  onRepairActive,
  onQuickHorizon,
  onDetectJava
}) => {
  const isBusy = launchProgress.phase === 'preparing' || launchProgress.phase === 'downloading';
  const isRunning = launchProgress.phase === 'running';
  const javaConfigured = Boolean(settings.javaPath);

  const handleOpenFolder = (inst: MinecraftInstance) => {
    const dir = getInstanceDir(settings.gameDir, inst);
    window.obsidianAPI?.system.openPath(dir);
  };

  if (!activeInstance) {
    return (
      <div className="view-container">
        <section className="launch-strip">
          <div className="launch-info">
            <h1 className="launch-title">{t(lang, 'appTitle')}</h1>
            <p className="page-subtitle">{t(lang, 'noBuildsYet')}</p>
          </div>
          <div className="launch-cta-row">
            <button
              type="button"
              className="btn btn-play"
              onClick={() => onOpenCreateMode('custom')}
            >
              <Plus size={16} />
              <span>{t(lang, 'newBuild')}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: 44 }}
              onClick={() => onOpenCreateMode('modpack')}
            >
              <Download size={15} />
              <span>{t(lang, 'downloadModpack')}</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  const ramPercent = Math.min(
    100,
    Math.max(8, Math.round((activeInstance.ramMb / Math.max(1024, systemRamGb * 1024)) * 100))
  );

  return (
    <div className="view-container">
      {/* Top Hero Launch Deck */}
      <section className="launch-strip" aria-label={t(lang, 'activeProfile')}>
        <div className="launch-info">
          <h1 className="launch-title">{activeInstance.name}</h1>

          <div className="quick-controls-row">
            <span className="spec-chip lime tabular">MC {activeInstance.version}</span>
            <span className="spec-chip accent">{formatLoader(activeInstance.loader)}</span>

            <select
              className="inline-select"
              value={activeAccount?.id || ''}
              onChange={(e) => onSelectAccount(e.target.value)}
              aria-label={t(lang, 'accountLabel')}
            >
              {accounts.length === 0 ? (
                <option value="">{t(lang, 'noAccountYet')}</option>
              ) : (
                accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.username} ({acc.type === 'elyby' ? 'Ely.by' : acc.type === 'microsoft' ? 'MS' : t(lang, 'offlineShort')})
                  </option>
                ))
              )}
            </select>

            <span className="panel-meta mono tabular" style={{ marginLeft: 4 }}>
              {(activeInstance.ramMb / 1024).toFixed(1)} GB · {activeInstance.width}×{activeInstance.height}
            </span>
          </div>
        </div>

        <div className="launch-cta">
          <div className="launch-cta-row">
            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: 44 }}
              onClick={() => onOpenEditInstance(activeInstance)}
              title={t(lang, 'configure')}
              aria-label={t(lang, 'configure')}
            >
              <Settings2 size={16} />
            </button>

            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: 44 }}
              onClick={() => handleOpenFolder(activeInstance)}
              title={t(lang, 'openFolder')}
              aria-label={t(lang, 'openFolder')}
            >
              <FolderOpen size={16} />
            </button>

            {isRunning ? (
              <button
                type="button"
                className="btn btn-danger-outline"
                style={{ height: 44, padding: '0 22px' }}
                onClick={onStop}
              >
                <Square size={14} />
                <span>{t(lang, 'stopGame')}</span>
              </button>
            ) : isBusy ? (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 44, padding: '0 22px' }}
                onClick={onStop}
              >
                <X size={15} />
                <span>{t(lang, 'cancelLaunch')}</span>
              </button>
            ) : (
              <button type="button" className="btn btn-play" onClick={() => onLaunch()}>
                <Play size={16} fill="currentColor" />
                <span>{t(lang, 'play')}</span>
              </button>
            )}
          </div>

          {isBusy && (() => {
            const safePct = Math.max(0, Math.min(100, Number(launchProgress.percent) || 0));
            return (
            <div style={{ width: '100%' }}>
              <div
                className="progress-track"
                role="progressbar"
                aria-valuenow={safePct}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="progress-fill"
                  style={{
                    width:
                      launchProgress.phase === 'preparing' && safePct === 0
                        ? '100%'
                        : `${safePct}%`,
                    opacity: launchProgress.phase === 'preparing' && safePct === 0 ? 0.35 : 1
                  }}
                />
              </div>
              <div className="progress-label">
                {launchProgress.phase === 'preparing' && safePct === 0
                  ? launchProgress.label
                  : `${launchProgress.label} · ${safePct}%`}
              </div>
            </div>
            );
          })()}
        </div>
      </section>

      {/* Full-Canvas 2-Column Bento Workspace */}
      <div className="home-workspace-grid">
        {/* Primary Column: Builds + Activity Log */}
        <div className="home-col-primary">
          <section className="panel">
            <div className="panel-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h2 className="panel-title">
                  {t(lang, 'quickSwitch')} ({instances.length})
                </h2>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 28, padding: '0 8px', fontSize: 12 }}
                  onClick={() => onNavigate('instances')}
                >
                  {t(lang, 'allArrow')}
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-lime-soft"
                  style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                  onClick={() => onOpenCreateMode('custom')}
                >
                  <Plus size={14} />
                  <span>{t(lang, 'newBuild')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                  onClick={() => onOpenCreateMode('modpack')}
                >
                  <Download size={13} />
                  <span>{t(lang, 'downloadModpack')}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                  onClick={() => onOpenCreateMode('import')}
                >
                  <FileArchive size={13} />
                  <span>.mrpack</span>
                </button>
              </div>
            </div>

            <div className="builds-home-grid">
              {instances.slice(0, 6).map((inst) => {
                const selected = inst.id === activeInstance.id;
                return (
                  <div
                    key={inst.id}
                    className={`build-tile ${selected ? 'selected' : ''}`}
                  >
                    <button
                      type="button"
                      className="build-tile-main"
                      onClick={() => onSelectInstance(inst.id)}
                    >
                      <span className="instance-mark">
                        {inst.name.slice(0, 2).toUpperCase()}
                      </span>
                      <span style={{ minWidth: 0 }}>
                        <span className="instance-title" style={{ display: 'block' }}>
                          {inst.name}
                        </span>
                        <span className="instance-sub tabular" style={{ display: 'block' }}>
                          {inst.version} · {formatLoader(inst.loader)} · {(inst.ramMb / 1024).toFixed(1)} GB
                        </span>
                      </span>
                    </button>

                    <div className="build-tile-actions">
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 30, padding: '0 8px', fontSize: 12 }}
                        onClick={() => onOpenEditInstance(inst)}
                        aria-label={t(lang, 'configure')}
                        title={t(lang, 'configure')}
                      >
                        <Settings2 size={14} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 30, padding: '0 10px', fontSize: 12, color: 'var(--lime)' }}
                        disabled={isBusy || isRunning}
                        onClick={() => onLaunch(inst.id)}
                      >
                        <Play size={12} fill="currentColor" />
                        <span>{t(lang, 'runShort')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {instances.length < 4 && (
                <button
                  type="button"
                  className="build-tile-add"
                  onClick={() => onOpenCreateMode('custom')}
                >
                  <Plus size={16} />
                  <span>{t(lang, 'newBuild')}</span>
                </button>
              )}
            </div>
          </section>

          <section className="panel home-log-panel">
            <div className="panel-header">
              <h2 className="panel-title">{t(lang, 'activityLog')}</h2>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 28, padding: '0 8px', fontSize: 12 }}
                onClick={() => onNavigate('console')}
              >
                {t(lang, 'openConsole')}
              </button>
            </div>

            <pre className="console-logs" style={{ padding: 0, flex: 1, minHeight: 140 }}>
              {recentLogs.slice(-12).map((line) => (
                <div key={line.id} className="log-line">
                  <span className="log-time tabular">{line.time}</span>
                  <span className={`log-lvl ${line.level}`}>{line.level}</span>
                  <span>{line.text}</span>
                </div>
              ))}
            </pre>
          </section>
        </div>

        {/* Secondary Column: Readiness + Mods + Servers/Quick Actions */}
        <div className="home-col-secondary">
          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title">{t(lang, 'systemReadiness')}</h2>
              {!javaConfigured && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ height: 28, padding: '0 10px', fontSize: 12 }}
                  onClick={onDetectJava}
                >
                  {t(lang, 'detectJava')}
                </button>
              )}
            </div>

            <div className="readiness-grid">
              <div className="readiness-cell">
                <span className="readiness-label">{t(lang, 'javaLabel')}</span>
                <span className="readiness-value tabular">
                  {javaConfigured ? javaVersion || 'Java' : '—'}
                </span>
                <span className={`readiness-note ${javaConfigured ? 'ok' : 'warn'}`}>
                  {javaConfigured
                    ? t(lang, 'readyStatus')
                    : t(lang, 'javaMissingStatus')}
                </span>
              </div>

              <div className="readiness-cell">
                <span className="readiness-label">{t(lang, 'ramLabel')}</span>
                <span className="readiness-value tabular">
                  {(activeInstance.ramMb / 1024).toFixed(1)} GB
                </span>
                <span className="readiness-note tabular">
                  {tr(lang, {
                    ru: `из ${systemRamGb} ГБ ОЗУ`,
                    uk: `із ${systemRamGb} ГБ ОЗП`,
                    en: `of ${systemRamGb} GB RAM`
                  })}
                </span>
                <div className="ram-mini-bar" aria-hidden="true">
                  <div className="ram-mini-fill" style={{ width: `${ramPercent}%` }} />
                </div>
              </div>

              <div className="readiness-cell">
                <span className="readiness-label">{t(lang, 'accountLabel')}</span>
                <span className="readiness-value" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {activeAccount?.username || tr(lang, { ru: 'Игрок', uk: 'Гравець', en: 'Player' })}
                </span>
                <span className="readiness-note">
                  {activeAccount?.type === 'microsoft'
                    ? 'Microsoft'
                    : activeAccount?.type === 'elyby'
                      ? 'Ely.by'
                      : t(lang, 'offlineShort')}
                </span>
              </div>
            </div>

            <div className="home-stats-strip">
              <div className="home-stat-cell">
                <span className="home-stat-k">{tr(lang, { ru: 'Запусков', uk: 'Запусків', en: 'Launches' })}</span>
                <span className="home-stat-v">{stats?.launches || 0}</span>
              </div>
              <div className="home-stat-cell">
                <span className="home-stat-k">{tr(lang, { ru: 'Достижения', uk: 'Досягнення', en: 'Achievements' })}</span>
                <span className="home-stat-v">{achievementsUnlocked}/{achievementsTotal || 0}</span>
              </div>
              <div className="home-stat-cell">
                <span className="home-stat-k">{tr(lang, { ru: 'Скины / плащи', uk: 'Скіни / плащі', en: 'Skins / capes' })}</span>
                <span className="home-stat-v">{savedSkinsCount}/{savedCapesCount}</span>
              </div>
              <div className="home-stat-cell">
                <span className="home-stat-k">Ree ID</span>
                <span className="home-stat-v" style={{ maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {reeId?.connected ? `@${reeId.username}` : tr(lang, { ru: 'Не вошли', uk: 'Гість', en: 'Guest' })}
                </span>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title">
                {t(lang, 'installedMods')} ({activeMods.length})
              </h2>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 28, padding: '0 8px', fontSize: 12 }}
                onClick={() => onOpenEditInstance(activeInstance, 'mods')}
              >
                {t(lang, 'manageMods')}
              </button>
            </div>

            {activeMods.length === 0 ? (
              <div className="empty-state-box">
                <div className="empty-state-text">
                  <PackageOpen size={16} style={{ color: 'var(--ink-muted)', flexShrink: 0 }} />
                  <span>{t(lang, 'noModsYet')}</span>
                </div>
                <div className="empty-state-actions">
                  <button
                    type="button"
                    className="btn btn-lime-soft"
                    style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                    onClick={() => onOpenEditInstance(activeInstance, 'mods')}
                  >
                    <Download size={13} />
                    <span>{t(lang, 'manageMods')}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 30, padding: '0 12px', fontSize: 12 }}
                    onClick={() => {
                      const instDir = getInstanceDir(settings.gameDir, activeInstance);
                      const sep = instDir.includes('/') && !instDir.includes('\\') ? '/' : '\\';
                      window.obsidianAPI?.system.openPath(`${instDir}${sep}mods`);
                    }}
                  >
                    <FolderOpen size={13} />
                    <span>{t(lang, 'openFolder')}</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="row-list">
                {activeMods.slice(0, 4).map((mod) => {
                  const metaParts = [
                    mod.modVersion ? `v${mod.modVersion}` : '',
                    mod.mcVersion ? `MC ${mod.mcVersion}` : '',
                    mod.loader || '',
                    `${(mod.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
                  ].filter(Boolean);
                  return (
                    <div
                      key={mod.fileName}
                      className="instance-row"
                      style={{ cursor: 'default', padding: '8px 12px', gap: 10 }}
                    >
                      <span className="instance-row-left" style={{ gap: 10, minWidth: 0, flex: 1 }}>
                        {mod.iconUrl ? (
                          <img
                            src={mod.iconUrl}
                            alt=""
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 8,
                              objectFit: 'cover',
                              flexShrink: 0,
                              background: 'var(--bg-elevated)',
                              opacity: mod.enabled ? 1 : 0.45
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              width: 34,
                              height: 34,
                              borderRadius: 8,
                              background: 'var(--bg-elevated)',
                              border: '1px solid var(--border-subtle)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0
                            }}
                          >
                            <Sparkles size={15} style={{ color: mod.enabled ? 'var(--lime)' : 'var(--ink-muted)' }} />
                          </span>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            className="instance-title"
                            style={{
                              opacity: mod.enabled ? 1 : 0.55,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis'
                            }}
                          >
                            {mod.title || mod.displayName}
                          </div>
                          <div className="instance-sub mono" style={{ fontSize: 11, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {metaParts.join(' · ')}
                          </div>
                        </div>
                      </span>
                      <span
                        className={`status-dot ${mod.enabled ? 'ready' : ''}`}
                        aria-hidden="true"
                        style={{ flexShrink: 0 }}
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title">{t(lang, 'navServers')}</h2>
              <button
                type="button"
                className="btn btn-ghost"
                style={{ height: 28, padding: '0 8px', fontSize: 12 }}
                onClick={() => onNavigate('servers')}
              >
                {t(lang, 'allArrow')}
              </button>
            </div>

            {(() => {
              const isSrvRunning = Boolean(
                hostedServerStatus?.running &&
                  activeHostedServer &&
                  hostedServerStatus.serverId === activeHostedServer.id
              );
              const srvAddr =
                (tunnelStatus?.running && (tunnelStatus.domainAddress || tunnelStatus.directAddress)) ||
                hostedServerStatus?.address ||
                (activeHostedServer ? `127.0.0.1:${activeHostedServer.port}` : '');
              return (
                <div className={`home-server-banner ${isSrvRunning ? 'online' : ''}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
                    <span className={`status-dot ${isSrvRunning ? 'ready' : ''}`} aria-hidden="true" />
                    <div style={{ minWidth: 0 }}>
                      <div className="instance-title" style={{ fontSize: 13 }}>
                        {isSrvRunning
                          ? `${activeHostedServer?.name || 'Minecraft Server'} · ${tr(lang, { ru: 'Онлайн', uk: 'Онлайн', en: 'Online' })}`
                          : activeHostedServer
                            ? `${activeHostedServer.name} · ${tr(lang, { ru: 'Офлайн', uk: 'Офлайн', en: 'Offline' })}`
                            : tr(lang, { ru: 'Локальный сервер · Офлайн', uk: 'Локальний сервер · Офлайн', en: 'Hosted Server · Offline' })}
                      </div>
                      <div className="instance-sub mono" style={{ fontSize: 11.5 }}>
                        {isSrvRunning
                          ? `${srvAddr}${tunnelStatus?.running ? ' (Ree Connect)' : ''}`
                          : activeHostedServer
                            ? `${activeHostedServer.software.toUpperCase()} ${activeHostedServer.version}`
                            : tr(lang, { ru: 'Нажми «Серверы» для создания', uk: 'Натисни «Сервери» для створення', en: 'Open Servers to create one' })}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 28, padding: '0 10px', fontSize: 12, flexShrink: 0 }}
                    onClick={() => {
                      if (isSrvRunning && srvAddr && navigator.clipboard) {
                        navigator.clipboard
                          .writeText(srvAddr)
                          .then(() => {
                            toast.success(tr(lang, { ru: 'IP сервера скопирован!', uk: 'IP сервера скопійовано!', en: 'Server IP copied!' }));
                          })
                          .catch(() => {});
                      } else {
                        onNavigate('servers');
                      }
                    }}
                  >
                    <span>
                      {isSrvRunning
                        ? tr(lang, { ru: 'Копировать IP', uk: 'Копіювати IP', en: 'Copy IP' })
                        : tr(lang, { ru: 'Открыть', uk: 'Відкрити', en: 'Open' })}
                    </span>
                  </button>
                </div>
              );
            })()}

            {servers.length > 0 ? (
              <div className="row-list">
                {servers.slice(0, 3).map((srv) => (
                  <div key={srv.id} className="instance-row" style={{ padding: '10px 12px', cursor: 'default' }}>
                    <span className="instance-row-left">
                      <Globe size={15} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                      <span style={{ minWidth: 0 }}>
                        <span className="instance-title" style={{ display: 'block' }}>{srv.name}</span>
                        <span className="instance-sub mono" style={{ display: 'block', fontSize: 12 }}>{srv.address}</span>
                      </span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 30, padding: '0 10px', fontSize: 12, color: 'var(--lime)' }}
                      disabled={isBusy || isRunning}
                      onClick={() => onJoinServer(srv.address)}
                    >
                      <Play size={12} fill="currentColor" />
                      <span>{t(lang, 'play')}</span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="quick-actions-grid">
                <button
                  type="button"
                  className="quick-action-btn"
                  onClick={() => onNavigate('servers')}
                >
                  <Globe size={16} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                  <span style={{ minWidth: 0, textAlign: 'left' }}>
                    <span className="instance-title" style={{ display: 'block' }}>
                      {t(lang, 'navServers')}
                    </span>
                    <span className="instance-sub" style={{ display: 'block', fontSize: 12 }}>
                      {tr(lang, { ru: 'Локальная сеть / e4mc', uk: 'Локальна мережа / e4mc', en: 'LAN / e4mc' })}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  className="quick-action-btn"
                  onClick={() => onNavigate(reeId?.connected ? 'reeid_account' : 'accounts')}
                >
                  <UserCheck size={16} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
                  <span style={{ minWidth: 0, textAlign: 'left' }}>
                    <span className="instance-title" style={{ display: 'block' }}>
                      {t(lang, 'navAccounts')}
                    </span>
                    <span className="instance-sub" style={{ display: 'block', fontSize: 12 }}>
                      {activeAccount?.username || tr(lang, { ru: 'Игрок', uk: 'Гравець', en: 'Player' })}
                    </span>
                  </span>
                </button>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Bottom Power Bar: eliminates dead bottom space on 1080p screens */}
      <section className="home-tools-strip" aria-label="Quick tools">
        <button
          type="button"
          className="home-tool-card"
          onClick={() => onLaunchSandbox(activeInstance)}
        >
          <Sparkles size={16} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div className="instance-title">{t(lang, 'sandboxBtn')}</div>
            <div className="instance-sub">
              {tr(lang, {
                ru: 'Тестовый плоский мир',
                uk: 'Тестовий плоский світ',
                en: '5-sec flat test world'
              })}
            </div>
          </div>
        </button>

        <button
          type="button"
          className="home-tool-card"
          onClick={() => onRepairActive(activeInstance)}
        >
          <Wrench size={16} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div className="instance-title">{t(lang, 'repairBtn')}</div>
            <div className="instance-sub">
              {tr(lang, {
                ru: 'Авто-лечение вылетов',
                uk: 'Авто-виправлення збоїв',
                en: 'Auto-fix crashes'
              })}
            </div>
          </div>
        </button>

        <button
          type="button"
          className="home-tool-card"
          onClick={onQuickHorizon}
        >
          <Cpu size={16} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div className="instance-title">Horizon (Rust MC)</div>
            <div className="instance-sub">
              {tr(lang, {
                ru: 'Нативный клиент без Java',
                uk: 'Нативний клієнт без Java',
                en: 'Native Rust engine'
              })}
            </div>
          </div>
        </button>

        <button
          type="button"
          className="home-tool-card"
          onClick={() => onNavigate('settings')}
        >
          <Trash2 size={16} style={{ color: 'var(--ink-secondary)', flexShrink: 0 }} />
          <div style={{ minWidth: 0, textAlign: 'left' }}>
            <div className="instance-title">{t(lang, 'cleanerTitle')}</div>
            <div className="instance-sub">
              {tr(lang, {
                ru: 'Логи, дубликаты, кэши',
                uk: 'Логи, дублікати, кеші',
                en: 'Clean logs & caches'
              })}
            </div>
          </div>
        </button>
      </section>
    </div>
  );
});
