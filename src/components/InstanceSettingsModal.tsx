import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Cloud,
  Download,
  FileText,
  FolderOpen,
  Globe,
  HardDrive,
  Image,
  Layers,
  Maximize2,
  Play,
  Search,
  Settings2,
  Sparkles,
  Swords,
  Terminal,
  Trash2,
  Wrench,
  X,
  Zap
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CloudWorldRecord,
  InstalledMod,
  InstanceInspection,
  LanguageCode,
  LoaderCompat,
  LogEntry,
  MinecraftInstance,
  ModrinthHit,
  MojangVersion,
  SavedServer
} from '../types/launcher';
import { t, tr } from '../lib/i18n';
import {
  deleteInstanceMod,
  getInstanceDir,
  installAssetToInstance,
  listInstanceMods,
  resolveCurseForgeFile,
  resolveModrinthFile,
  searchCurseForge,
  searchHorizonMods,
  searchModrinth,
  toggleInstanceMod
} from '../lib/bridge';
import { buildInstalledKeySet, isCatalogHitInstalled } from '../lib/catalogUtils';
import { useTranslatedDescriptions } from '../hooks/useTranslatedDescriptions';
import { FullscreenCatalogModal } from './FullscreenCatalogModal';

interface InstanceSettingsModalProps {
  instance: MinecraftInstance;
  gameDir: string;
  versions: MojangVersion[];
  loaderCompat: LoaderCompat | null;
  servers: SavedServer[];
  onModInstalled?: () => void;
  cloudWorlds?: CloudWorldRecord[];
  hasCloudSync?: boolean;
  systemRamGb: number;
  liveLogs: LogEntry[];
  lang: LanguageCode;
  initialTab?: PrismTab;
  onUploadWorldToCloud?: (instance: MinecraftInstance, worldName: string) => Promise<boolean>;
  onRestoreCloudWorld?: (record: CloudWorldRecord) => Promise<boolean>;
  onClose: () => void;
  onUpdateInstance: (updated: MinecraftInstance) => void;
  onModsChanged?: (instanceId: string, mods: InstalledMod[]) => void;
  onLaunch: (targetId: string, quickPlayWorld?: string, serverAddress?: string) => void;
}

export type PrismTab =
  | 'log'
  | 'version'
  | 'mods'
  | 'resourcepacks'
  | 'shaderpacks'
  | 'notes'
  | 'worlds'
  | 'servers'
  | 'screenshots'
  | 'settings';

export const InstanceSettingsModal: React.FC<InstanceSettingsModalProps> = ({
  instance,
  gameDir,
  servers,
  onModInstalled,
  cloudWorlds = [],
  hasCloudSync = false,
  systemRamGb,
  liveLogs,
  lang,
  initialTab = 'log',
  onUploadWorldToCloud,
  onRestoreCloudWorld,
  onClose,
  onUpdateInstance,
  onModsChanged,
  onLaunch
}) => {
  const [worldCloudBusy, setWorldCloudBusy] = useState<string | null>(null);
  const [tab, setTab] = useState<PrismTab>(initialTab);
  const [draft, setDraft] = useState<MinecraftInstance>({ ...instance });
  const [mods, setMods] = useState<InstalledMod[]>([]);
  const [inspection, setInspection] = useState<InstanceInspection>({
    logs: [],
    resourcepacks: [],
    shaderpacks: [],
    worlds: [],
    screenshots: []
  });
  const [repairReport, setRepairReport] = useState<{ issuesFound: string[]; fixesApplied: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [catalogSource, setCatalogSource] = useState<'modrinth' | 'curseforge' | 'horizon'>(
    instance.loader === 'horizon' ? 'horizon' : 'modrinth'
  );
  const [catalogQuery, setCatalogQuery] = useState('');
  const [catalogHits, setCatalogHits] = useState<ModrinthHit[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false);
  const [catalogHasMore, setCatalogHasMore] = useState(true);
  const [catalogFullscreenOpen, setCatalogFullscreenOpen] = useState(false);
  const catalogOffsetRef = useRef(0);
  const catalogLoadingMoreRef = useRef(false);
  const [installingIds, setInstallingIds] = useState<Set<string>>(() => new Set());
  const installingId = installingIds.size > 0 ? Array.from(installingIds)[0] : null;
  const searchSeqRef = useRef(0);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const instanceDir = getInstanceDir(gameDir, instance);
  const pathSep = instanceDir.includes('\\') ? '\\' : '/';

  useEffect(() => {
    setDraft({ ...instance });
    setTab(initialTab);
    setCatalogOpen(false);
    setCatalogSource(instance.loader === 'horizon' ? 'horizon' : 'modrinth');
    setCatalogQuery('');
    setCatalogHits([]);
    setRepairReport(null);
    depsCheckedRef.current = '';
  }, [initialTab, instance.id, instance.loader]);

  const isCatalogTab = tab === 'mods' || tab === 'resourcepacks' || tab === 'shaderpacks';
  const isVanillaModsUnsupported = (tab === 'mods' || tab === 'shaderpacks') && instance.loader === 'vanilla';
  const isBedrockCatalogUnsupported = isCatalogTab && instance.loader === 'bedrock';
  const translatedCatalogDescs = useTranslatedDescriptions(catalogHits, lang);
  const currentInstalledItems =
    tab === 'mods' ? mods : tab === 'resourcepacks' ? inspection.resourcepacks : inspection.shaderpacks;
  const installedCatalogKeys = React.useMemo(
    () => buildInstalledKeySet(currentInstalledItems),
    [currentInstalledItems]
  );
  const depsCheckedRef = useRef<string>('');

  const runCatalogSearch = useCallback(
    async (targetTab: PrismTab, source: 'modrinth' | 'curseforge' | 'horizon', queryText: string, append = false) => {
      if (targetTab !== 'mods' && targetTab !== 'resourcepacks' && targetTab !== 'shaderpacks') return;
      if (instance.loader === 'bedrock' || ((targetTab === 'mods' || targetTab === 'shaderpacks') && instance.loader === 'vanilla')) {
        setCatalogHits([]);
        setCatalogHasMore(false);
        return;
      }
      const seq = append ? searchSeqRef.current : ++searchSeqRef.current;
      const offset = append ? catalogOffsetRef.current : 0;
      const pType = targetTab === 'mods' ? 'mod' : targetTab === 'shaderpacks' ? 'shader' : 'resourcepack';
      const isHorizon = instance.loader === 'horizon';
      const effectiveSource = isHorizon
        ? targetTab === 'resourcepacks' && source === 'modrinth'
          ? 'modrinth'
          : 'horizon'
        : source === 'horizon'
          ? 'modrinth'
          : source;
      const effectiveLoader =
        targetTab === 'mods' && !isHorizon && instance.loader !== 'vanilla'
          ? instance.loader
          : undefined;
      if (append && catalogLoadingMoreRef.current) return;
      if (append) {
        catalogLoadingMoreRef.current = true;
        setCatalogLoadingMore(true);
      } else {
        catalogOffsetRef.current = 0;
        setCatalogHasMore(true);
        setCatalogLoading(true);
      }
      try {
        const hits =
          effectiveSource === 'horizon'
            ? append
              ? []
              : await searchHorizonMods({
                  query: queryText,
                  projectType: pType,
                  mcVersion: instance.version
                })
            : effectiveSource === 'curseforge'
              ? await searchCurseForge({
                  query: queryText,
                  projectType: pType,
                  mcVersion: instance.version,
                  loader: effectiveLoader,
                  offset
                })
              : await searchModrinth({
                  query: queryText,
                  projectType: pType,
                  loader: effectiveLoader,
                  mcVersion: instance.version,
                  offset,
                  limit: 24
                });
        if (seq !== searchSeqRef.current) return;
        if (append) {
          catalogOffsetRef.current = offset + hits.length;
          setCatalogHasMore(hits.length >= (effectiveSource === 'curseforge' ? 8 : 14));
          setCatalogHits((prev) => {
            const seen = new Set(prev.map((x) => x.project_id));
            const extra = hits.filter((x) => !seen.has(x.project_id));
            return [...prev, ...extra];
          });
        } else {
          catalogOffsetRef.current = hits.length;
          setCatalogHasMore(effectiveSource !== 'horizon' && hits.length >= (effectiveSource === 'curseforge' ? 8 : 14));
          setCatalogHits(hits);
        }
      } catch (err) {
        if (seq !== searchSeqRef.current) return;
        toast.error(err instanceof Error ? err.message : `${effectiveSource} error`);
      } finally {
        if (append) catalogLoadingMoreRef.current = false;
        if (seq === searchSeqRef.current) {
          setCatalogLoading(false);
          setCatalogLoadingMore(false);
        }
      }
    },
    [instance.loader, instance.version]
  );

  // Reset search query & results cleanly when switching tab or catalog source; search fires from single debounced effect below
  useEffect(() => {
    searchSeqRef.current += 1;
    setCatalogQuery('');
    setCatalogHits([]);
  }, [tab, catalogSource]);

  // Auto-open & load catalog immediately when switching to Mods / ResourcePacks / ShaderPacks
  useEffect(() => {
    if (isCatalogTab && !isBedrockCatalogUnsupported && !isVanillaModsUnsupported) {
      setCatalogOpen(true);
    }
  }, [tab, isCatalogTab, isBedrockCatalogUnsupported, isVanillaModsUnsupported]);

  useEffect(() => {
    if ((!catalogOpen && !catalogFullscreenOpen) || !isCatalogTab) return;
    if (catalogFullscreenOpen && !catalogOpen && catalogHits.length > 0) return;
    const timer = window.setTimeout(() => {
      void runCatalogSearch(tab, catalogSource, catalogQuery);
    }, catalogQuery.trim() ? 220 : 10);
    return () => window.clearTimeout(timer);
  }, [catalogQuery, catalogOpen, catalogFullscreenOpen, isCatalogTab, tab, catalogSource, runCatalogSearch]);

  const refreshAll = useCallback(async () => {
    try {
      const modList = await listInstanceMods(gameDir, instance);
      if (!mountedRef.current) return;
      setMods(modList);
      onModsChanged?.(instance.id, modList);
      if (modList.length !== draft.modsCount) {
        setDraft((prev) => (prev.id === instance.id ? { ...prev, modsCount: modList.length } : prev));
      }
      if (window.obsidianAPI?.tools) {
        const insp = await window.obsidianAPI.tools.inspectInstance(instanceDir);
        if (mountedRef.current) setInspection(insp);
      }
    } catch {
      // ignore non-fatal inspection error
    }
  }, [gameDir, instance, instanceDir, draft.modsCount, onModsChanged]);

  useEffect(() => {
    void refreshAll();
  }, [instance.id]);

  // Ensure missing dependencies are downloaded when opening Mods tab (covers manual/old mods)
  useEffect(() => {
    if (tab !== 'mods' || !window.obsidianAPI?.tools?.ensureDependencies) return;
    if (!['fabric', 'quilt', 'forge', 'neoforge'].includes(instance.loader)) return;
    const key = `${instance.id}:${instance.version}:${instance.loader}`;
    if (depsCheckedRef.current === key) return;
    depsCheckedRef.current = key;
    window.obsidianAPI.tools
      .ensureDependencies({ instanceDir, mcVersion: instance.version, loader: instance.loader })
      .then((res) => {
        if (res?.installedDeps?.length && mountedRef.current) {
          const names = res.installedDeps.map((d) => d.title || d.fileName).slice(0, 4).join(', ');
          toast.success(
            tr(lang, {
              ru: `Автоматически докачаны зависимости (${res.installedDeps.length}): ${names}`,
              uk: `Автоматично довантажено залежності (${res.installedDeps.length}): ${names}`,
              en: `Auto-installed dependencies (${res.installedDeps.length}): ${names}`
            })
          );
          void refreshAll();
        }
      })
      .catch(() => {});
  }, [tab, instance.id, instance.version, instance.loader, instanceDir, lang, refreshAll]);

  const handleSave = () => {
    onUpdateInstance(draft);
  };

  const handleRepair = async () => {
    if (!window.obsidianAPI?.tools) return;
    setBusy(true);
    try {
      const res = await window.obsidianAPI.tools.repairInstance({
        instanceDir,
        version: draft.version,
        loader: draft.loader,
        gameDir
      });
      setRepairReport({ issuesFound: res.issuesFound, fixesApplied: res.fixesApplied });
      toast.success(t(lang, 'repairDoneToast'));
      refreshAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Repair failed');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleFpsBoost = async () => {
    if (!window.obsidianAPI?.tools?.boostInstanceFps) return;
    if (draft.loader === 'vanilla' || draft.loader === 'bedrock') {
      toast.warning(tr(lang, { ru: 'Для модов оптимизации выберите Fabric, Forge, NeoForge или Horizon', uk: 'Для модів оптимізації оберіть Fabric, Forge, NeoForge або Horizon', en: 'Requires Fabric, Forge, NeoForge, or Horizon' }));
      return;
    }
    setBusy(true);
    try {
      const res = await window.obsidianAPI.tools.boostInstanceFps({
        instanceDir,
        version: draft.version,
        loader: draft.loader
      });
      const updatedMods = await listInstanceMods(gameDir, draft);
      setMods(updatedMods);
      onModsChanged?.(draft.id, updatedMods);
      setDraft((prev) => ({ ...prev, modsCount: updatedMods.length }));
      onUpdateInstance({ ...draft, modsCount: updatedMods.length });
      if (res.installed.length > 0) {
        toast.success(
          tr(lang, {
            ru: `Буст FPS установлен: ${res.installed.join(', ')}`,
            uk: `Буст FPS встановлено: ${res.installed.join(', ')}`,
            en: `FPS Boost installed: ${res.installed.join(', ')}`
          })
        );
      } else if (res.skipped && res.skipped.length > 0) {
        toast.info(
          tr(lang, {
            ru: 'Оптимизирующие моды уже установлены!',
            uk: 'Моди оптимізації вже встановлені!',
            en: 'FPS optimization mods already installed!'
          })
        );
      } else {
        toast.warning(
          res.error ||
            tr(lang, {
              ru: `Для ${draft.loader} ${draft.version} совместимых модов оптимизации не найдено`,
              uk: `Для ${draft.loader} ${draft.version} сумісних модів оптимізації не знайдено`,
              en: `No compatible FPS mods found for ${draft.loader} ${draft.version}`
            })
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'FPS boost failed');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleInstallPvp = async () => {
    if (!window.obsidianAPI?.tools?.installPvpPack) return;
    if (draft.loader === 'vanilla' || draft.loader === 'horizon' || draft.loader === 'bedrock') {
      toast.warning(tr(lang, { ru: 'PvP-набор устанавливается на Fabric, Quilt, Forge или NeoForge', uk: 'PvP-набір встановлюється на Fabric, Quilt, Forge або NeoForge', en: 'Requires Fabric, Quilt, Forge, or NeoForge' }));
      return;
    }
    setBusy(true);
    try {
      const res = await window.obsidianAPI.tools.installPvpPack({
        instanceDir,
        version: draft.version,
        loader: draft.loader
      });
      const updatedMods = await listInstanceMods(gameDir, draft);
      setMods(updatedMods);
      onModsChanged?.(draft.id, updatedMods);
      setDraft((prev) => ({ ...prev, modsCount: updatedMods.length }));
      onUpdateInstance({ ...draft, modsCount: updatedMods.length });
      toast.success(
        res.installed.length > 0
          ? tr(lang, { ru: `PvP-фишки установлены: ${res.installed.join(', ')}`, uk: `PvP-фішки встановлено: ${res.installed.join(', ')}`, en: `PvP Suite installed: ${res.installed.join(', ')}` })
          : tr(lang, { ru: 'PvP-моды уже в сборке!', uk: 'PvP-моди вже у збірці!', en: 'PvP mods already installed!' })
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PvP install failed');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleSandbox = async () => {
    if (!window.obsidianAPI?.tools) {
      onLaunch(instance.id);
      return;
    }
    setBusy(true);
    try {
      const res = await window.obsidianAPI.tools.prepareSandbox({
        instanceDir,
        version: draft.version
      });
      if (res.ok && res.worldFolder) {
        toast.success(t(lang, 'sandboxLaunching'));
        onLaunch(instance.id, res.worldFolder);
        onClose();
      } else {
        toast.error(res.error || 'Sandbox error');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sandbox error');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const handleExport = async () => {
    if (!window.obsidianAPI?.system || !window.obsidianAPI?.tools) return;
    const dest = await window.obsidianAPI.system.saveExportFile(draft.name);
    if (!dest) return;
    setBusy(true);
    try {
      const res = await window.obsidianAPI.tools.exportInstance({
        instanceDir,
        instanceMeta: draft,
        destPath: dest
      });
      if (res.ok) toast.success(`${t(lang, 'exportSuccess')}: ${dest}`);
      else toast.error(res.error || 'Export error');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export error');
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const tabs: { id: PrismTab; label: string; icon: React.ReactNode }[] = [
    { id: 'log', label: t(lang, 'prismTabLog'), icon: <Terminal size={15} /> },
    { id: 'version', label: t(lang, 'prismTabVersion'), icon: <Layers size={15} /> },
    { id: 'mods', label: t(lang, 'navMods'), icon: <Sparkles size={15} /> },
    { id: 'resourcepacks', label: t(lang, 'prismTabResourcePacks'), icon: <Image size={15} /> },
    { id: 'shaderpacks', label: t(lang, 'prismTabShaderPacks'), icon: <Sparkles size={15} /> },
    { id: 'notes', label: t(lang, 'prismTabNotes'), icon: <FileText size={15} /> },
    { id: 'worlds', label: t(lang, 'prismTabWorlds'), icon: <HardDrive size={15} /> },
    { id: 'servers', label: t(lang, 'navServers'), icon: <Globe size={15} /> },
    { id: 'screenshots', label: t(lang, 'prismTabScreenshots'), icon: <Camera size={15} /> },
    { id: 'settings', label: t(lang, 'navSettings'), icon: <Settings2 size={15} /> }
  ];

  const displayedLogs =
    liveLogs.length > 0 ? liveLogs.slice(-80).map((l) => `${l.time} ${l.level} ${l.text}`) : inspection.logs;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card prism-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header" style={{ paddingBottom: 12, borderBottom: '1px solid var(--border-subtle)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span className="instance-mark">{draft.name.slice(0, 2).toUpperCase()}</span>
            <div style={{ minWidth: 0 }}>
              <h2 className="modal-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{draft.name}</h2>
              <span className="panel-meta tabular">{draft.version} · {draft.loader} · {(draft.ramMb / 1024).toFixed(1)} GB</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {draft.loader !== 'vanilla' && draft.loader !== 'bedrock' && (
              <>
                <button type="button" className="btn btn-secondary" onClick={handleFpsBoost} disabled={busy}>
                  <Zap size={14} style={{ color: 'var(--lime)' }} />
                  <span>{tr(lang, { ru: 'Буст FPS', uk: 'Буст FPS', en: 'FPS Boost' })}</span>
                </button>
                {draft.loader !== 'horizon' && (
                  <button type="button" className="btn btn-secondary" onClick={handleInstallPvp} disabled={busy}>
                    <Swords size={14} style={{ color: 'var(--violet-soft)' }} />
                    <span>PvP</span>
                  </button>
                )}
              </>
            )}
            <button type="button" className="btn btn-secondary" onClick={handleRepair} disabled={busy}>
              <Wrench size={14} style={{ color: 'var(--warning)' }} />
              <span>{t(lang, 'repairBtn')}</span>
            </button>
            <button type="button" className="btn btn-lime-soft" onClick={handleSandbox} disabled={busy}>
              <Sparkles size={14} />
              <span>{t(lang, 'sandboxBtn')}</span>
            </button>
            <button
              type="button"
              className="btn btn-play"
              style={{ height: 36, padding: '0 16px' }}
              onClick={() => {
                onUpdateInstance(draft);
                onLaunch(draft.id);
                onClose();
              }}
            >
              <Play size={14} fill="currentColor" />
              <span>{t(lang, 'play')}</span>
            </button>
            <button type="button" className="btn btn-ghost" style={{ height: 32, padding: '0 8px' }} onClick={onClose}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="prism-body">
          <nav className="prism-tabs" aria-label="Instance sections">
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`prism-tab-btn ${tab === item.id ? 'active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="prism-pane">
            {repairReport && (
              <div className="empty-state-box" style={{ marginBottom: 12, borderColor: 'var(--lime-border)' }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{t(lang, 'repairSummaryTitle')}</div>
                {repairReport.issuesFound.map((iss, idx) => (
                  <div key={idx} style={{ fontSize: 12, color: 'var(--warning)' }}>• {iss}</div>
                ))}
                {repairReport.fixesApplied.map((fx, idx) => (
                  <div key={idx} style={{ fontSize: 12, color: 'var(--lime)' }}>✓ {fx}</div>
                ))}
              </div>
            )}

            {tab === 'log' && (
              <div className="prism-log-box">
                <pre className="console-logs" style={{ flex: 1, minHeight: 280 }}>
                  {displayedLogs.length === 0
                    ? t(lang, 'noLogsYet')
                    : displayedLogs.map((ln, idx) => (
                        <div key={idx} className="log-line">
                          <span>{ln}</span>
                        </div>
                      ))}
                </pre>
              </div>
            )}

            {tab === 'version' && (
              <div className="row-list" style={{ gap: 14 }}>
                <div className="empty-state-box" style={{ gap: 10 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <span className="spec-chip lime">Minecraft {instance.version}</span>
                    <span className="spec-chip accent">
                      {instance.loader === 'horizon' ? 'Horizon (Rust MC)' : instance.loader}
                      {instance.loaderVersion ? ` · ${instance.loaderVersion}` : ''}
                    </span>
                    <span className="spec-chip tabular">{(instance.ramMb / 1024).toFixed(1)} GB RAM</span>
                  </div>
                  <div className="panel-meta" style={{ fontSize: 12 }}>
                    {lang === 'uk'
                      ? 'Версія та завантажувач фіксуються для цієї збірки, щоб не ламалися встановлені моди й світи. Для іншої версії створіть новий профіль.'
                      : lang === 'ru'
                        ? 'Версия и загрузчик зафиксированы для этой сборки, чтобы не сломать установленные моды и миры. Для другой версии создай новый профиль.'
                        : 'Minecraft version and loader are locked on existing builds so mods and worlds never break. Create a new profile for another version.'}
                  </div>
                  <div className="mono panel-meta" style={{ fontSize: 11, wordBreak: 'break-all' }}>
                    {instanceDir}
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="btn btn-secondary" onClick={() => window.obsidianAPI?.system.openPath(instanceDir)}>
                    <FolderOpen size={14} />
                    <span>{t(lang, 'openFolder')}</span>
                  </button>
                  <button type="button" className="btn btn-lime-soft" onClick={handleSandbox}>{t(lang, 'sandboxBtn')}</button>
                </div>
              </div>
            )}

            {(tab === 'mods' || tab === 'resourcepacks' || tab === 'shaderpacks') && (() => {
              const effectiveLoader =
                tab === 'mods' && instance.loader !== 'vanilla' && instance.loader !== 'horizon' && instance.loader !== 'bedrock'
                  ? instance.loader
                  : undefined;
              const installHit = async (hit: ModrinthHit) => {
                setInstallingIds((prev) => {
                  const next = new Set(prev);
                  next.add(hit.project_id);
                  return next;
                });
                try {
                  let f: { url: string; fileName: string; versionNumber?: string; gameVersions?: string[]; loaders?: string[]; requiredDeps?: string[] } | null = null;
                  if (hit.source === 'curseforge') {
                    if (hit.directDownloadUrl) {
                      f = {
                        url: hit.directDownloadUrl,
                        fileName: hit.directFileName || `${hit.slug || hit.project_id}.jar`
                      };
                      const cfMeta = await resolveCurseForgeFile(
                        hit.project_id,
                        instance.version,
                        effectiveLoader,
                        tab === 'mods' ? 'mod' : tab === 'shaderpacks' ? 'shader' : 'resourcepack'
                      ).catch(() => null);
                      if (cfMeta?.url) f.url = cfMeta.url;
                      if (cfMeta?.fileName) f.fileName = cfMeta.fileName;
                      if (cfMeta?.requiredDeps?.length) f.requiredDeps = cfMeta.requiredDeps;
                      if (cfMeta?.versionNumber) f.versionNumber = cfMeta.versionNumber;
                    } else {
                      f = await resolveCurseForgeFile(
                        hit.project_id,
                        instance.version,
                        effectiveLoader,
                        tab === 'mods' ? 'mod' : tab === 'shaderpacks' ? 'shader' : 'resourcepack'
                      );
                    }
                  } else if (hit.source === 'horizon' && hit.directDownloadUrl) {
                    f = {
                      url: hit.directDownloadUrl,
                      fileName: hit.directFileName || `${hit.slug || hit.project_id}.hmod`
                    };
                  } else {
                    f = await resolveModrinthFile(
                      hit.project_id,
                      instance.version,
                      effectiveLoader
                    );
                  }
                  if (!f) {
                    toast.error(
                      tr(lang, {
                        ru: `Совместимый файл для ${instance.version} (${instance.loader}) не найден`,
                        uk: `Сумісний файл для ${instance.version} (${instance.loader}) не знайдено`,
                        en: `Compatible file for ${instance.version} (${instance.loader}) not found`
                      })
                    );
                    return;
                  }
                  const installRes = await installAssetToInstance(gameDir, instance, tab, {
                    url: f.url,
                    fileName: f.fileName,
                    source: hit.source || 'modrinth',
                    projectId: hit.project_id,
                    title: hit.title,
                    iconUrl: hit.icon_url || undefined,
                    modVersion: f.versionNumber || undefined,
                    mcVersion: instance.version,
                    loader: effectiveLoader || instance.loader,
                    cfRequiredDeps: f.requiredDeps
                  });
                  if (tab === 'mods') onModInstalled?.();
                  if (installRes?.installedDeps?.length) {
                    const depNames = installRes.installedDeps.map((d) => d.title || d.fileName).slice(0, 4).join(', ');
                    toast.success(
                      tr(lang, {
                        ru: `${hit.title} + зависимости (${installRes.installedDeps.length}): ${depNames}`,
                        uk: `${hit.title} + залежності (${installRes.installedDeps.length}): ${depNames}`,
                        en: `${hit.title} + deps (${installRes.installedDeps.length}): ${depNames}`
                      })
                    );
                  } else {
                    toast.success(`${hit.title} → ${instance.name}`);
                  }
                  await refreshAll();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Install failed');
                } finally {
                  setInstallingIds((prev) => {
                    const next = new Set(prev);
                    next.delete(hit.project_id);
                    return next;
                  });
                }
              };
              const list = tab === 'mods' ? mods : tab === 'resourcepacks' ? inspection.resourcepacks : inspection.shaderpacks;

              return (
                <div className="row-list" style={{ gap: 10 }}>
                  {isBedrockCatalogUnsupported ? (
                    <div className="empty-state-box">
                      <span className="panel-meta">
                        {tr(lang, {
                          ru: 'Для Minecraft Bedrock Edition каталог Java/Rust-модов недоступен — аддоны и миры управляются внутри игры.',
                          uk: 'Для Minecraft Bedrock Edition каталог Java/Rust-модів недоступний.',
                          en: 'The Java/Rust catalog does not apply to Minecraft Bedrock Edition.'
                        })}
                      </span>
                    </div>
                  ) : isVanillaModsUnsupported ? (
                    <div className="empty-state-box" style={{ gap: 6 }}>
                      <strong style={{ fontSize: 13 }}>
                        {tab === 'shaderpacks'
                          ? tr(lang, {
                              ru: 'На чистом Minecraft (Vanilla) шейдеры не работают без Iris/OptiFine',
                              uk: 'На чистому Minecraft (Vanilla) шейдери не працюють без Iris/OptiFine',
                              en: 'Vanilla Minecraft does not support shaders without Iris or OptiFine'
                            })
                          : tr(lang, {
                              ru: 'На чистом Minecraft (Vanilla) моды не поддерживаются',
                              uk: 'На чистому Minecraft (Vanilla) моди не підтримуються',
                              en: 'Vanilla Minecraft does not support Java mods'
                            })}
                      </strong>
                      <span className="panel-meta" style={{ fontSize: 12.5 }}>
                        {tr(lang, {
                          ru: 'Создайте сборку с загрузчиком Fabric, Quilt, Forge или NeoForge, чтобы устанавливать моды и шейдеры (с Iris/Oculus). На Vanilla работают ресурспаки.',
                          uk: 'Створіть збірку з Fabric, Quilt, Forge або NeoForge для встановлення модів та шейдерів. На Vanilla працюють ресурспаки.',
                          en: 'Create a profile using Fabric, Quilt, Forge, or NeoForge to install mods and shaders. Resource packs remain available on Vanilla.'
                        })}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                        <button
                          type="button"
                          className="btn btn-lime-soft"
                          onClick={() => {
                            setCatalogOpen((prev) => !prev);
                          }}
                        >
                          <Download size={14} />
                          <span>
                            {catalogOpen
                              ? t(lang, 'closeBtn')
                              : instance.loader === 'horizon' && tab === 'mods'
                                ? tr(lang, { ru: 'Каталог Horizon (.hmod)', uk: 'Каталог Horizon (.hmod)', en: 'Horizon Catalog (.hmod)' })
                                : t(lang, 'manageMods')}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => window.obsidianAPI?.system.openPath(`${instanceDir}${pathSep}${tab}`)}
                        >
                          <FolderOpen size={14} />
                          <span>{t(lang, 'openFolder')}</span>
                        </button>
                      </div>

                      {catalogOpen && (
                        <div className="empty-state-box" style={{ gap: 10 }}>
                          <div className="field-row" style={{ flexWrap: 'wrap' }}>
                            <div className="segmented">
                              {instance.loader === 'horizon' ? (
                                <>
                                  <button
                                    type="button"
                                    className={`seg-btn ${catalogSource === 'horizon' ? 'active' : ''}`}
                                    onClick={() => setCatalogSource('horizon')}
                                  >
                                    Horizon Official
                                  </button>
                                  {tab === 'resourcepacks' && (
                                    <button
                                      type="button"
                                      className={`seg-btn ${catalogSource === 'modrinth' ? 'active' : ''}`}
                                      onClick={() => setCatalogSource('modrinth')}
                                    >
                                      Modrinth
                                    </button>
                                  )}
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className={`seg-btn ${catalogSource === 'modrinth' ? 'active' : ''}`}
                                    onClick={() => setCatalogSource('modrinth')}
                                  >
                                    Modrinth
                                  </button>
                                  <button
                                    type="button"
                                    className={`seg-btn ${catalogSource === 'curseforge' ? 'active' : ''}`}
                                    onClick={() => setCatalogSource('curseforge')}
                                  >
                                    CurseForge
                                  </button>
                                </>
                              )}
                            </div>
                            <div className="search-box" style={{ flex: 1, minWidth: 160, maxWidth: 'none' }}>
                              <Search size={14} className="search-icon" />
                              <input
                                className="input"
                                value={catalogQuery}
                                onChange={(e) => setCatalogQuery(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void runCatalogSearch(tab, catalogSource, catalogQuery);
                                  }
                                }}
                                placeholder={t(lang, 'searchVersionsPlaceholder')}
                              />
                            </div>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => void runCatalogSearch(tab, catalogSource, catalogQuery)}
                              disabled={catalogLoading}
                            >
                              <Search size={14} />
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '0 9px' }}
                              title={tr(lang, { ru: 'Открыть на весь экран', uk: 'Відкрити на весь екран', en: 'Open fullscreen catalog' })}
                              onClick={() => setCatalogFullscreenOpen(true)}
                            >
                              <Maximize2 size={14} />
                            </button>
                          </div>
                          <div
                            className="row-list"
                            style={{ maxHeight: 360, overflowY: 'auto' }}
                            onScroll={(e) => {
                              const el = e.currentTarget;
                              if (
                                catalogHasMore &&
                                !catalogLoading &&
                                !catalogLoadingMore &&
                                el.scrollHeight - el.scrollTop - el.clientHeight < 90
                              ) {
                                void runCatalogSearch(tab, catalogSource, catalogQuery, true);
                              }
                            }}
                          >
                            {catalogLoading ? (
                              <div className="panel-meta">…</div>
                            ) : catalogHits.length === 0 ? (
                              <div className="panel-meta">
                                {tr(lang, {
                                  ru: `Ничего не найдено для ${instance.version} (${instance.loader}).`,
                                  uk: `Нічого не знайдено для ${instance.version} (${instance.loader}).`,
                                  en: `No matching results found for ${instance.version} (${instance.loader}).`
                                })}
                              </div>
                            ) : (
                              <>
                                {catalogHits.map((hit) => {
                                  const isInst = isCatalogHitInstalled(hit, installedCatalogKeys);
                                  const descText = translatedCatalogDescs[hit.project_id] || hit.description;
                                  return (
                                  <div key={hit.project_id} className="mod-row" style={{ padding: '8px 10px' }}>
                                    {hit.icon_url ? (
                                      <img src={hit.icon_url} alt={hit.title} className="mod-icon" />
                                    ) : (
                                      <div className="mod-icon" />
                                    )}
                                    <div className="mod-info">
                                      <div className="mod-title">
                                        {hit.title}{' '}
                                        {hit.source === 'horizon' && (
                                          <span className="spec-chip lime" style={{ fontSize: 10, padding: '1px 5px', marginLeft: 4 }}>
                                            Horizon
                                          </span>
                                        )}
                                      </div>
                                      <p className="mod-desc">{descText}</p>
                                    </div>
                                    <button
                                      type="button"
                                      className={`btn ${isInst ? 'btn-lime-soft' : 'btn-primary'}`}
                                      style={{ height: 30, fontSize: 12 }}
                                      disabled={isInst || installingIds.has(hit.project_id)}
                                      onClick={() => installHit(hit)}
                                    >
                                      {isInst ? <Check size={13} /> : <Download size={13} />}
                                      <span>
                                        {installingIds.has(hit.project_id)
                                          ? '…'
                                          : isInst
                                            ? tr(lang, { ru: 'Установлено', uk: 'Встановлено', en: 'Installed' })
                                            : t(lang, 'install')}
                                      </span>
                                    </button>
                                  </div>
                                  );
                                })}
                                {catalogLoadingMore && (
                                  <div className="panel-meta" style={{ textAlign: 'center', padding: 8, fontSize: 12 }}>
                                    {tr(lang, { ru: 'Загрузка ещё…', uk: 'Завантаження ще…', en: 'Loading more…' })}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 8,
                      padding: 12,
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                      border: '1px solid var(--border-subtle)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="field-label" style={{ margin: 0 }}>
                        {tr(lang, { ru: 'Установлено', uk: 'Встановлено', en: 'Installed' })} ({list.length})
                      </span>
                    </div>
                    {list.length === 0 ? (
                      <div className="panel-meta" style={{ fontSize: 12.5 }}>{t(lang, 'noModsYet')}</div>
                    ) : (
                      list.map((m) => {
                        const metaParts = [
                          m.modVersion ? `v${m.modVersion}` : '',
                          m.mcVersion ? `MC ${m.mcVersion}` : '',
                          m.loader || '',
                          m.sizeBytes ? `${(m.sizeBytes / 1024).toFixed(0)} KB` : ''
                        ].filter(Boolean);
                        return (
                        <div key={m.fileName} className="instance-row" style={{ padding: '8px 12px', cursor: 'default' }}>
                          <span className="instance-row-left" style={{ gap: 10, minWidth: 0 }}>
                            {m.iconUrl ? (
                              <img
                                src={m.iconUrl}
                                alt=""
                                style={{ width: 34, height: 34, borderRadius: 7, objectFit: 'cover', flexShrink: 0, background: 'var(--bg-elevated)', opacity: m.enabled ? 1 : 0.45 }}
                              />
                            ) : (
                              <span
                                style={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: 7,
                                  background: 'var(--bg-elevated)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  flexShrink: 0,
                                  border: '1px solid var(--border-subtle)'
                                }}
                              >
                                <Sparkles size={15} style={{ color: m.enabled ? 'var(--lime)' : 'var(--ink-muted)' }} />
                              </span>
                            )}
                            <div style={{ minWidth: 0 }}>
                              <div className="instance-title" style={{ opacity: m.enabled ? 1 : 0.55, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {m.title || m.displayName}
                              </div>
                              <div className="instance-sub mono" style={{ fontSize: 11 }}>
                                {metaParts.join(' · ') || m.fileName}
                              </div>
                            </div>
                          </span>
                          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ height: 28, fontSize: 12 }}
                              onClick={async () => {
                                try {
                                  if (tab === 'mods') await toggleInstanceMod(gameDir, instance, m.fileName);
                                  else await window.obsidianAPI?.tools.toggleAsset({ dir: `${instanceDir}${pathSep}${tab}`, fileName: m.fileName });
                                  refreshAll();
                                } catch (err) {
                                  toast.error(err instanceof Error ? err.message : 'Toggle failed');
                                }
                              }}
                            >
                              {m.enabled ? 'ON' : 'OFF'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger-outline"
                              style={{ height: 28, padding: '0 8px' }}
                              onClick={async () => {
                                try {
                                  if (tab === 'mods') await deleteInstanceMod(gameDir, instance, m.fileName);
                                  else await window.obsidianAPI?.tools.deleteAsset({ dir: `${instanceDir}${pathSep}${tab}`, fileName: m.fileName });
                                  refreshAll();
                                } catch (err) {
                                  toast.error(err instanceof Error ? err.message : 'Delete failed');
                                }
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })()}

            {tab === 'notes' && (
              <div className="field">
                <label className="field-label">{t(lang, 'prismTabNotes')}</label>
                <textarea
                  className="textarea"
                  style={{ minHeight: 240 }}
                  value={draft.notes || ''}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  placeholder={t(lang, 'notesPlaceholder')}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                  <button type="button" className="btn btn-primary" onClick={handleSave}>{t(lang, 'saveSettings')}</button>
                </div>
              </div>
            )}

            {tab === 'worlds' && (
              <div className="row-list">
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <button type="button" className="btn btn-lime-soft" onClick={handleSandbox}>
                    <Sparkles size={14} />
                    <span>{t(lang, 'sandboxBtn')}</span>
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => window.obsidianAPI?.system.openPath(`${instanceDir}${pathSep}saves`)}>
                    <FolderOpen size={14} />
                    <span>{t(lang, 'openFolder')}</span>
                  </button>
                </div>
                {inspection.worlds.length === 0 ? (
                  <div className="panel-meta">{t(lang, 'noWorldsYet')}</div>
                ) : (
                  inspection.worlds.map((w) => {
                    const isSavedInCloud = cloudWorlds.some(
                      (cw) => cw.sourceInstanceId === instance.id && cw.worldName === w.name
                    );
                    const isBusyWorld = worldCloudBusy === `up:${w.name}`;
                    return (
                      <div key={w.name} className="instance-row" style={{ padding: '10px 12px', cursor: 'default' }}>
                        <div>
                          <div className="instance-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span>{w.name}</span>
                            {isSavedInCloud && (
                              <span className="spec-chip accent" style={{ fontSize: 10, padding: '1px 6px' }}>
                                <Check size={10} /> {tr(lang, { ru: 'В облаке', uk: 'У хмарі', en: 'In Cloud' })}
                              </span>
                            )}
                          </div>
                          <div className="instance-sub tabular">{(w.sizeBytes / (1024 * 1024)).toFixed(1)} MB</div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {onUploadWorldToCloud && (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={!hasCloudSync || Boolean(worldCloudBusy)}
                              title={
                                hasCloudSync
                                  ? tr(lang, { ru: 'Сохранить мир в облако', uk: 'Зберегти світ у хмару', en: 'Save world to cloud' })
                                  : tr(lang, { ru: 'Подключите Google Drive в Ree ID', uk: 'Підключіть Google Drive у Ree ID', en: 'Connect Google Drive in Ree ID' })
                              }
                              style={{ height: 30, padding: '0 9px', fontSize: 12 }}
                              onClick={async () => {
                                setWorldCloudBusy(`up:${w.name}`);
                                try {
                                  await onUploadWorldToCloud(instance, w.name);
                                } finally {
                                  setWorldCloudBusy(null);
                                }
                              }}
                            >
                              <Cloud size={12} />
                              <span>
                                {isBusyWorld
                                  ? '…'
                                  : isSavedInCloud
                                    ? tr(lang, { ru: 'Обновить', uk: 'Оновити', en: 'Update' })
                                    : tr(lang, { ru: 'В облако', uk: 'У хмару', en: 'Save Cloud' })}
                              </span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ height: 30, color: 'var(--lime)' }}
                            onClick={() => {
                              onLaunch(instance.id, w.name);
                              onClose();
                            }}
                          >
                            <Play size={12} fill="currentColor" />
                            <span>{t(lang, 'play')}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger-outline"
                            style={{ height: 30, padding: '0 8px' }}
                            onClick={async () => {
                              try {
                                await window.obsidianAPI?.tools.deleteWorld({ instanceDir, worldName: w.name });
                                refreshAll();
                              } catch (err) {
                                toast.error(err instanceof Error ? err.message : 'Failed to delete world');
                              }
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}

                {cloudWorlds.length > 0 && onRestoreCloudWorld && (
                  <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
                    <div className="panel-sub" style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Cloud size={13} style={{ color: 'var(--lime)' }} />
                      <span>
                        {tr(lang, {
                          ru: `Миры из облака Ree ID (${cloudWorlds.length}) — скачать в эту сборку`,
                          uk: `Світи з хмари Ree ID (${cloudWorlds.length}) — завантажити у цю збірку`,
                          en: `Ree ID Cloud Worlds (${cloudWorlds.length}) — import into this build`
                        })}
                      </span>
                    </div>
                    <div className="row-list" style={{ gap: 6 }}>
                      {cloudWorlds.map((cw) => (
                        <div key={cw.worldId} className="instance-row" style={{ padding: '8px 12px', cursor: 'default' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            {cw.iconDataUrl ? (
                              <img src={cw.iconDataUrl} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover' }} />
                            ) : (
                              <Globe size={18} style={{ color: 'var(--violet-soft)' }} />
                            )}
                            <div>
                              <div className="instance-title">{cw.worldName}</div>
                              <div className="instance-sub tabular">
                                {cw.mcVersion} · {cw.loader} · {(cw.compressedBytes / (1024 * 1024)).toFixed(1)} MB
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={Boolean(worldCloudBusy)}
                            style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                            onClick={async () => {
                              setWorldCloudBusy(`dl:${cw.worldId}`);
                              try {
                                const ok = await onRestoreCloudWorld(cw);
                                if (ok) refreshAll();
                              } finally {
                                setWorldCloudBusy(null);
                              }
                            }}
                          >
                            <Download size={12} />
                            <span>
                              {worldCloudBusy === `dl:${cw.worldId}`
                                ? '…'
                                : tr(lang, { ru: 'Скачать сюда', uk: 'Завантажити сюди', en: 'Import' })}
                            </span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'servers' && (
              <div className="row-list">
                {servers.length === 0 ? (
                  <div className="panel-meta">{t(lang, 'noServersYet')}</div>
                ) : (
                  servers.map((srv) => (
                    <div key={srv.id} className="instance-row" style={{ padding: '10px 12px', cursor: 'default' }}>
                      <div>
                        <div className="instance-title">{srv.name}</div>
                        <div className="instance-sub mono">{srv.address}</div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 30, color: 'var(--lime)' }}
                        onClick={() => {
                          onLaunch(instance.id, undefined, srv.address);
                          onClose();
                        }}
                      >
                        <Play size={12} fill="currentColor" />
                        <span>{t(lang, 'play')}</span>
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'screenshots' && (
              <div className="row-list" style={{ gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="panel-meta">{t(lang, 'prismTabScreenshots')}</span>
                  <button type="button" className="btn btn-secondary" onClick={() => window.obsidianAPI?.system.openPath(`${instanceDir}${pathSep}screenshots`)}>
                    <FolderOpen size={14} />
                    <span>{t(lang, 'openFolder')}</span>
                  </button>
                </div>
                {inspection.screenshots.length === 0 ? (
                  <div className="empty-state-box" style={{ padding: '24px 18px', textAlign: 'center' }}>
                    <div className="panel-meta">{t(lang, 'noScreenshotsYet')}</div>
                  </div>
                ) : (
                  <div className="shots-grid">
                    {inspection.screenshots.map((s) => (
                      <div key={s.fileName} className="shot-card">
                        <img src={s.dataUrl} alt={s.fileName} loading="lazy" decoding="async" />
                        <div className="shot-name">{s.fileName}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'settings' && (
              <div className="row-list" style={{ gap: 14 }}>
                <div className="field">
                  <label className="field-label">{t(lang, 'buildNameLabel')}</label>
                  <input
                    className="input"
                    value={draft.name}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </div>
                <div className="field">
                  <label className="field-label">
                    <span>{t(lang, 'ramLabel')}</span>
                    <span className="tabular">{(draft.ramMb / 1024).toFixed(1)} GB</span>
                  </label>
                  <input
                    type="range"
                    className="range-input"
                    min={1024}
                    max={Math.max(4096, systemRamGb * 1024)}
                    step={512}
                    value={draft.ramMb}
                    onChange={(e) => setDraft({ ...draft, ramMb: Number(e.target.value) })}
                  />
                </div>
                <div className="field-row">
                  <div className="field" style={{ flex: 1 }}>
                    <label className="field-label">Width</label>
                    <input
                      type="number"
                      className="input"
                      value={draft.width}
                      onChange={(e) => setDraft({ ...draft, width: Number(e.target.value) || 1280 })}
                    />
                  </div>
                  <div className="field" style={{ flex: 1 }}>
                    <label className="field-label">Height</label>
                    <input
                      type="number"
                      className="input"
                      value={draft.height}
                      onChange={(e) => setDraft({ ...draft, height: Number(e.target.value) || 720 })}
                    />
                  </div>
                </div>
                <div className="field">
                  <label className="field-label">{t(lang, 'defaultJvmArgsLabel')}</label>
                  <input
                    className="input mono"
                    value={draft.jvmArgs}
                    onChange={(e) => setDraft({ ...draft, jvmArgs: e.target.value })}
                  />
                </div>
                {draft.loader === 'bedrock' && (
                  <div className="field" style={{ gap: 8 }}>
                    <label className="field-label">Bedrock Edition</label>
                    <div className="segmented" style={{ width: '100%' }}>
                      <button
                        type="button"
                        className={`seg-btn ${(draft.bedrockMode || 'official') === 'official' ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => setDraft({ ...draft, bedrockMode: 'official' })}
                      >
                        Microsoft Store (Лицензия)
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${draft.bedrockMode === 'custom' ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => setDraft({ ...draft, bedrockMode: 'custom' })}
                      >
                        Пиратский / Свой .exe
                      </button>
                    </div>
                    {draft.bedrockMode === 'custom' && (
                      <div className="field-row">
                        <input
                          className="input mono"
                          style={{ flex: 1 }}
                          value={draft.customExePath || ''}
                          onChange={(e) => setDraft({ ...draft, customExePath: e.target.value })}
                          placeholder="C:\\...\\Minecraft.Windows.exe"
                        />
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={async () => {
                            const exe = await window.obsidianAPI?.system.pickExecutable?.();
                            if (exe) setDraft({ ...draft, customExePath: exe });
                          }}
                        >
                          <FolderOpen size={14} />
                        </button>
                      </div>
                    )}
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8 }}>
                  <button type="button" className="btn btn-secondary" onClick={handleExport} disabled={busy}>
                    <Download size={14} />
                    <span>{t(lang, 'exportMrpackBtn')}</span>
                  </button>
                  <button type="button" className="btn btn-primary" onClick={handleSave}>
                    {t(lang, 'saveSettings')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {isCatalogTab && (
        <FullscreenCatalogModal
          open={catalogFullscreenOpen}
          title={
            tab === 'mods'
              ? tr(lang, { ru: `Моды для «${instance.name}»`, uk: `Моди для «${instance.name}»`, en: `Mods for ${instance.name}` })
              : tab === 'shaderpacks'
                ? tr(lang, { ru: `Шейдеры для «${instance.name}»`, uk: `Шейдери для «${instance.name}»`, en: `Shaders for ${instance.name}` })
                : tr(lang, { ru: `Ресурспаки для «${instance.name}»`, uk: `Ресурспаки для «${instance.name}»`, en: `Resource Packs for ${instance.name}` })
          }
          subtitle={`${instance.loader.toUpperCase()} ${instance.version}`}
          lang={lang}
          sources={
            instance.loader === 'horizon'
              ? tab === 'resourcepacks'
                ? [
                    { id: 'horizon', label: 'Horizon Official' },
                    { id: 'modrinth', label: 'Modrinth' }
                  ]
                : [{ id: 'horizon', label: 'Horizon Official' }]
              : [
                  { id: 'modrinth', label: 'Modrinth' },
                  { id: 'curseforge', label: 'CurseForge' }
                ]
          }
          activeSource={catalogSource}
          onChangeSource={(src) => setCatalogSource(src)}
          query={catalogQuery}
          onChangeQuery={setCatalogQuery}
          onSubmitSearch={() => void runCatalogSearch(tab, catalogSource, catalogQuery, false)}
          items={catalogHits}
          loading={catalogLoading}
          loadingMore={catalogLoadingMore}
          hasMore={catalogHasMore}
          onLoadMore={() => void runCatalogSearch(tab, catalogSource, catalogQuery, true)}
          installingId={installingId}
          installingIds={installingIds}
          isInstalled={(hit) => isCatalogHitInstalled(hit, installedCatalogKeys)}
          onInstall={async (hit) => {
            setInstallingIds((prev) => {
              const next = new Set(prev);
              next.add(hit.project_id);
              return next;
            });
            try {
              const effLoader =
                tab === 'mods' && instance.loader !== 'vanilla' && instance.loader !== 'horizon' && instance.loader !== 'bedrock'
                  ? instance.loader
                  : undefined;
              let f: { url: string; fileName: string; versionNumber?: string; requiredDeps?: string[] } | null = null;
              if (hit.source === 'curseforge') {
                if (hit.directDownloadUrl) {
                  f = {
                    url: hit.directDownloadUrl,
                    fileName: hit.directFileName || `${hit.slug || hit.project_id}.jar`
                  };
                  const cfMeta = await resolveCurseForgeFile(
                    hit.project_id,
                    instance.version,
                    effLoader,
                    tab === 'mods' ? 'mod' : tab === 'shaderpacks' ? 'shader' : 'resourcepack'
                  ).catch(() => null);
                  if (cfMeta?.url) f.url = cfMeta.url;
                  if (cfMeta?.fileName) f.fileName = cfMeta.fileName;
                  if (cfMeta?.requiredDeps?.length) f.requiredDeps = cfMeta.requiredDeps;
                  if (cfMeta?.versionNumber) f.versionNumber = cfMeta.versionNumber;
                } else {
                  f = await resolveCurseForgeFile(
                    hit.project_id,
                    instance.version,
                    effLoader,
                    tab === 'mods' ? 'mod' : tab === 'shaderpacks' ? 'shader' : 'resourcepack'
                  );
                }
              } else if (hit.source === 'horizon' && hit.directDownloadUrl) {
                f = {
                  url: hit.directDownloadUrl,
                  fileName: hit.directFileName || `${hit.slug || hit.project_id}.hmod`
                };
              } else {
                f = await resolveModrinthFile(hit.project_id, instance.version, effLoader);
              }
              if (!f) {
                toast.error(
                  tr(lang, {
                    ru: `Совместимый файл для ${instance.version} (${instance.loader}) не найден`,
                    uk: `Сумісний файл для ${instance.version} (${instance.loader}) не знайдено`,
                    en: `Compatible file not found`
                  })
                );
                return;
              }
              const installRes = await installAssetToInstance(gameDir, instance, tab, {
                url: f.url,
                fileName: f.fileName,
                source: hit.source || 'modrinth',
                projectId: hit.project_id,
                title: hit.title,
                iconUrl: hit.icon_url || undefined,
                modVersion: f.versionNumber || undefined,
                mcVersion: instance.version,
                loader: effLoader || instance.loader,
                cfRequiredDeps: f.requiredDeps
              });
              if (tab === 'mods') onModInstalled?.();
              if (installRes?.installedDeps?.length) {
                const depNames = installRes.installedDeps.map((d) => d.title || d.fileName).slice(0, 4).join(', ');
                toast.success(
                  tr(lang, {
                    ru: `${hit.title} + зависимости (${installRes.installedDeps.length}): ${depNames}`,
                    uk: `${hit.title} + залежності (${installRes.installedDeps.length}): ${depNames}`,
                    en: `${hit.title} + deps (${installRes.installedDeps.length}): ${depNames}`
                  })
                );
              } else {
                toast.success(`${hit.title} → ${instance.name}`);
              }
              await refreshAll();
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Install failed');
            } finally {
              setInstallingIds((prev) => {
                const next = new Set(prev);
                next.delete(hit.project_id);
                return next;
              });
            }
          }}
          onClose={() => setCatalogFullscreenOpen(false)}
        />
      )}
    </div>
  );
};
