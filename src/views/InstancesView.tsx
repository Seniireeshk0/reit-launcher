import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Cloud,
  Copy,
  Download,
  FileArchive,
  FolderOpen,
  Globe,
  HardDrive,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trash2,
  Upload,
  Wrench,
  X,
  Zap
} from 'lucide-react';
import { toast } from 'sonner';
import {
  BedrockVersionItem,
  CloudArchivedInstance,
  CloudWorldRecord,
  LanguageCode,
  LoaderCompat,
  LoaderType,
  LoaderVersionOption,
  MinecraftInstance,
  ModrinthHit,
  MojangVersion
} from '../types/launcher';
import { t, tr } from '../lib/i18n';
import { HoldToDeleteButton } from '../components/HoldToDeleteButton';
import {
  fetchLoaderVersions,
  getAvailableLoaders,
  getInstanceDir,
  installCurseForgePackArchive,
  installMrpackArchive,
  isHiddenSystemMod,
  listInstanceMods,
  resolveModrinthFile,
  searchCurseForge,
  searchModrinth
} from '../lib/bridge';

interface InstancesViewProps {
  instances: MinecraftInstance[];
  archivedInstances: CloudArchivedInstance[];
  cloudWorlds?: CloudWorldRecord[];
  hasCloudSync: boolean;
  activeInstanceId: string;
  versions: MojangVersion[];
  loaderCompat: LoaderCompat | null;
  systemRamGb: number;
  supportsBedrock?: boolean;
  gameDir: string;
  lang: LanguageCode;
  editingInstance: MinecraftInstance | null;
  requestedCreateMode: 'custom' | 'modpack' | 'import' | null;
  onClearRequestedCreateMode: () => void;
  onSetEditingInstance: (inst: MinecraftInstance | null) => void;
  onSelectInstance: (id: string) => void;
  onCreateInstance: (
    inst: Omit<MinecraftInstance, 'id' | 'modsCount' | 'lastPlayed' | 'playTimeMinutes'>,
    explicitId?: string
  ) => void;
  onUpdateInstance: (inst: MinecraftInstance) => void;
  onDeleteInstance: (id: string, mode: 'purge' | 'cloud', saveWorldsToo?: boolean) => Promise<boolean | 'needs-google-reauth'> | void;
  onRestoreCloudInstance: (archive: CloudArchivedInstance) => Promise<boolean>;
  onDeleteCloudArchive: (id: string) => void;
  onRestoreCloudWorld?: (record: CloudWorldRecord, targetInstanceId: string) => Promise<boolean>;
  onDeleteCloudWorld?: (record: CloudWorldRecord) => void;
  onPlayInstance: (id: string) => void;
  onOpenPrismSettings: (inst: MinecraftInstance) => void;
  onLaunchSandbox: (inst: MinecraftInstance) => void;
  onRepairInstance: (inst: MinecraftInstance) => void;
}

const LOADERS: { id: 'all' | LoaderType; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'vanilla', label: 'Vanilla' },
  { id: 'fabric', label: 'Fabric' },
  { id: 'quilt', label: 'Quilt' },
  { id: 'forge', label: 'Forge' },
  { id: 'neoforge', label: 'NeoForge' },
  { id: 'horizon', label: 'Horizon (Rust)' },
  { id: 'bedrock', label: 'Bedrock' }
];

type VersionKindFilter = 'release' | 'snapshot' | 'old_beta' | 'old_alpha' | 'all';

function formatDownloads(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

export const InstancesView: React.FC<InstancesViewProps> = ({
  instances,
  archivedInstances,
  cloudWorlds = [],
  hasCloudSync,
  activeInstanceId,
  versions,
  loaderCompat,
  systemRamGb,
  supportsBedrock = true,
  gameDir,
  lang,
  editingInstance,
  requestedCreateMode,
  onClearRequestedCreateMode,
  onSetEditingInstance,
  onSelectInstance,
  onCreateInstance,
  onUpdateInstance,
  onDeleteInstance,
  onRestoreCloudInstance,
  onDeleteCloudArchive,
  onRestoreCloudWorld,
  onDeleteCloudWorld,
  onPlayInstance,
  onOpenPrismSettings,
  onLaunchSandbox,
  onRepairInstance
}) => {
  const [query, setQuery] = useState('');
  const [loaderFilter, setLoaderFilter] = useState<'all' | LoaderType>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [createMode, setCreateMode] = useState<'custom' | 'modpack' | 'import'>('custom');

  useEffect(() => {
    if (requestedCreateMode) {
      setCreateMode(requestedCreateMode);
      setCreateOpen(true);
      onClearRequestedCreateMode();
    }
  }, [requestedCreateMode, onClearRequestedCreateMode]);

  // Custom instance form state (separated by Edition: Java | Horizon Rust | Bedrock)
  const [newEdition, setNewEdition] = useState<'java' | 'horizon' | 'bedrock'>('java');
  const [newName, setNewName] = useState('');
  const [newLoader, setNewLoader] = useState<LoaderType>('fabric');
  const [newVersion, setNewVersion] = useState('1.21.4');
  const [versionKind, setVersionKind] = useState<VersionKindFilter>('release');
  const [versionSearch, setVersionSearch] = useState('');
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionOption[]>([]);
  const [selectedLoaderVersion, setSelectedLoaderVersion] = useState('');
  const [loadingLoaders, setLoadingLoaders] = useState(false);
  const [newRamMb, setNewRamMb] = useState(4096);
  const [bedrockVersions, setBedrockVersions] = useState<BedrockVersionItem[]>([
    { id: '1.21.114.1', uuid: '3738c248-0603-4560-abf4-fdd66e7cd852', type: 'release' },
    { id: '1.21.111.1', uuid: '85aed8c1-14a5-4f3f-8a66-66e86c29e588', type: 'release' },
    { id: '1.21.120.20', uuid: 'c1872dc3-ddf8-4a91-844b-8dca1b681324', type: 'preview' }
  ]);
  const [bedrockKind, setBedrockKind] = useState<'all' | 'release' | 'preview' | 'beta'>('release');
  const [bedrockVersionSearch, setBedrockVersionSearch] = useState('');
  const [selectedBedrockVersion, setSelectedBedrockVersion] = useState('1.21.114.1');
  const [bedrockMode, setBedrockMode] = useState<'official' | 'custom'>('official');
  const [bedrockCustomExe, setBedrockCustomExe] = useState('');

  // Modrinth / CurseForge modpack search state
  const [packSource, setPackSource] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [packQuery, setPackQuery] = useState('');
  const [packHits, setPackHits] = useState<ModrinthHit[]>([]);
  const [packsLoading, setPacksLoading] = useState(false);
  const [packsLoadingMore, setPacksLoadingMore] = useState(false);
  const [packsHasMore, setPacksHasMore] = useState(true);
  const packOffsetRef = React.useRef(0);
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);
  const [importingLocal, setImportingLocal] = useState(false);
  const [boostingId, setBoostingId] = useState<string | null>(null);
  const [instancesTab, setInstancesTab] = useState<'local' | 'cloud'>('local');
  const [deleteChoiceInst, setDeleteChoiceInst] = useState<MinecraftInstance | null>(null);
  const [deleteBusyMode, setDeleteBusyMode] = useState<'purge' | 'cloud' | null>(null);
  const [saveWorldsWithCloud, setSaveWorldsWithCloud] = useState(true);
  const [restoringArchiveId, setRestoringArchiveId] = useState<string | null>(null);
  const [restoringWorldId, setRestoringWorldId] = useState<string | null>(null);
  const [worldTargetById, setWorldTargetById] = useState<Record<string, string>>({});
  const [pvpBusyId, setPvpBusyId] = useState<string | null>(null);
  const [bedrockInstalling, setBedrockInstalling] = useState(false);
  const [bedrockInfo, setBedrockInfo] = useState<{
    installed: boolean;
    version: string;
    previewInstalled: boolean;
    previewVersion: string;
    xboxExePath?: string;
  } | null>(null);

  const handleInstallSelectedBedrock = async () => {
    const bvObj = bedrockVersions.find((b) => b.id === selectedBedrockVersion);
    if (!bvObj || !bvObj.uuid || !window.obsidianAPI?.bedrock?.installVersion) {
      toast.warning(
        tr(lang, {
          ru: 'Для этой версии нет прямого пакета в базе MS Store — выберите версию с поддержкой установки (например 1.21.114.1) или используйте уже установленный клиент.',
          uk: 'Для цієї версії немає пакета MS Store — оберіть 1.21.114.1 або вже встановлений клієнт.',
          en: 'No direct MS Store package UUID for this build — pick a supported release (e.g. 1.21.114.1) or use your installed Store client.'
        })
      );
      return;
    }
    setBedrockInstalling(true);
    try {
      toast.info(tr(lang, { ru: `Скачивание Bedrock ${bvObj.id} с Microsoft Store…`, uk: `Завантаження Bedrock ${bvObj.id} з Microsoft Store…`, en: `Downloading Bedrock ${bvObj.id} from Microsoft Store…` }));
      const res = await window.obsidianAPI.bedrock.installVersion({
        versionId: bvObj.id,
        uuid: bvObj.uuid,
        gameDir
      });
      if (!res.ok) {
        toast.error(res.error || 'Install failed');
      } else {
        toast.success(tr(lang, { ru: `Bedrock ${bvObj.id} установлен!`, uk: `Bedrock ${bvObj.id} встановлено!`, en: `Bedrock ${bvObj.id} installed!` }));
        const fresh = await window.obsidianAPI.bedrock.getStatus();
        setBedrockInfo(fresh);
      }
    } finally {
      setBedrockInstalling(false);
    }
  };

  const filteredVersions = useMemo(() => {
    const q = versionSearch.trim().toLowerCase();
    return versions.filter((v) => {
      if (versionKind !== 'all' && v.type !== versionKind) return false;
      if (q && !v.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [versions, versionKind, versionSearch]);

  const javaLoaders = useMemo(
    () => getAvailableLoaders(newVersion, loaderCompat).filter((ld) => ld !== 'horizon' && ld !== 'bedrock'),
    [newVersion, loaderCompat]
  );

  const filteredBedrockVersions = useMemo(() => {
    const q = bedrockVersionSearch.trim().toLowerCase();
    return bedrockVersions.filter((bv) => {
      if (bedrockKind !== 'all' && bv.type !== bedrockKind) return false;
      if (q && !bv.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [bedrockVersions, bedrockKind, bedrockVersionSearch]);

  useEffect(() => {
    if (newEdition === 'java' && !(javaLoaders as LoaderType[]).includes(newLoader)) {
      setNewLoader('vanilla');
    }
  }, [newEdition, javaLoaders, newLoader]);

  useEffect(() => {
    if (filteredVersions.length > 0 && !filteredVersions.some((v) => v.id === newVersion)) {
      setNewVersion(filteredVersions[0].id);
    }
  }, [filteredVersions]);

  useEffect(() => {
    if (filteredBedrockVersions.length > 0 && !filteredBedrockVersions.some((bv) => bv.id === selectedBedrockVersion)) {
      setSelectedBedrockVersion(filteredBedrockVersions[0].id);
    }
  }, [filteredBedrockVersions]);

  useEffect(() => {
    if (!supportsBedrock && newEdition === 'bedrock') {
      setNewEdition('java');
    }
  }, [supportsBedrock, newEdition]);

  useEffect(() => {
    if (!createOpen || createMode !== 'custom') return;
    if (newEdition === 'bedrock') {
      let alive = true;
      setLoadingLoaders(true);
      Promise.all([
        (window.obsidianAPI?.bedrock?.fetchVersions?.() || Promise.resolve([])).catch(() => []),
        (window.obsidianAPI?.bedrock?.getStatus() || Promise.resolve(null)).catch(() => null)
      ])
        .then(([bVers, st]) => {
          if (!alive) return;
          if (Array.isArray(bVers) && bVers.length > 0) {
            setBedrockVersions(bVers);
            setSelectedBedrockVersion((prev) => (bVers.some((bv) => bv.id === prev) ? prev : bVers[0].id));
          }
          if (st) {
            setBedrockInfo(st);
            setSelectedLoaderVersion('release');
          }
        })
        .finally(() => {
          if (alive) setLoadingLoaders(false);
        });
      return () => {
        alive = false;
      };
    }
    if (newEdition === 'horizon') {
      let alive = true;
      setLoadingLoaders(true);
      (window.obsidianAPI?.horizon.fetchReleases(gameDir) || Promise.resolve([]))
        .then((list) => {
          if (!alive) return;
          const opts = list.map((r) => ({ version: r.tag, stable: !r.tag.includes('nightly') }));
          setLoaderVersions(opts.length ? opts : [{ version: 'nightly', stable: false }, { version: 'official-nightly', stable: true }]);
          setSelectedLoaderVersion(opts[0]?.version || 'nightly');
        })
        .catch(() => {
          if (!alive) return;
          setLoaderVersions([{ version: 'nightly', stable: false }, { version: 'official-nightly', stable: true }]);
          setSelectedLoaderVersion('nightly');
        })
        .finally(() => {
          if (alive) setLoadingLoaders(false);
        });
      return () => {
        alive = false;
      };
    }
    if (newLoader === 'vanilla') {
      setLoaderVersions([]);
      setSelectedLoaderVersion('');
      setLoadingLoaders(false);
      return;
    }
    let alive = true;
    setLoadingLoaders(true);
    setSelectedLoaderVersion('');
    fetchLoaderVersions(newLoader, newVersion)
      .then((list) => {
        if (!alive) return;
        setLoaderVersions(list);
        const preferred = list.find((l) => l.stable) || list[0];
        setSelectedLoaderVersion(preferred?.version || '');
      })
      .catch(() => {
        if (alive) setLoaderVersions([]);
      })
      .finally(() => {
        if (alive) setLoadingLoaders(false);
      });
    return () => {
      alive = false;
    };
  }, [createOpen, createMode, newEdition, newLoader, newVersion]);

  const modpackSearchSeqRef = React.useRef(0);
  const packsLoadingMoreRef = React.useRef(false);
  const runModpackSearch = async (append = false) => {
    if (append && packsLoadingMoreRef.current) return;
    const seq = append ? modpackSearchSeqRef.current : ++modpackSearchSeqRef.current;
    const offset = append ? packOffsetRef.current : 0;
    if (append) {
      packsLoadingMoreRef.current = true;
      setPacksLoadingMore(true);
    } else {
      packOffsetRef.current = 0;
      setPacksHasMore(true);
      setPacksLoading(true);
    }
    try {
      const results =
        packSource === 'curseforge'
          ? await searchCurseForge({
              query: packQuery,
              projectType: 'modpack',
              offset
            })
          : await searchModrinth({
              query: packQuery,
              projectType: 'modpack',
              offset,
              limit: 24
            });
      if (seq !== modpackSearchSeqRef.current) return;
      if (append) {
        packOffsetRef.current = offset + results.length;
        setPacksHasMore(results.length >= 16);
        setPackHits((prev) => {
          const seen = new Set(prev.map((x) => x.project_id));
          const extra = results.filter((x) => !seen.has(x.project_id));
          return [...prev, ...extra];
        });
      } else {
        packOffsetRef.current = results.length;
        setPacksHasMore(results.length >= 16);
        setPackHits(results);
      }
    } catch (err) {
      if (seq !== modpackSearchSeqRef.current) return;
      toast.error(err instanceof Error ? err.message : `${packSource === 'curseforge' ? 'CurseForge' : 'Modrinth'} error`);
    } finally {
      if (append) packsLoadingMoreRef.current = false;
      if (seq === modpackSearchSeqRef.current) {
        setPacksLoading(false);
        setPacksLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    if (createOpen && createMode === 'modpack') {
      setPackHits([]);
      runModpackSearch();
    }
  }, [createOpen, createMode, packSource]);

  const filteredInstances = useMemo(() => {
    const q = query.trim().toLowerCase();
    return instances.filter((inst) => {
      if (loaderFilter !== 'all' && inst.loader !== loaderFilter) return false;
      if (!q) return true;
      return (
        inst.name.toLowerCase().includes(q) ||
        inst.version.toLowerCase().includes(q) ||
        inst.loader.toLowerCase().includes(q)
      );
    });
  }, [instances, query, loaderFilter]);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newEdition === 'bedrock') {
      const bvObj = bedrockVersions.find((b) => b.id === selectedBedrockVersion);
      const channelTag = bvObj?.type === 'preview' ? 'preview' : 'release';
      const trimmed = newName.trim() || `Bedrock ${selectedBedrockVersion}`;
      onCreateInstance({
        name: trimmed,
        version: selectedBedrockVersion || '1.21.114.1',
        versionType: bvObj?.type || 'release',
        loader: 'bedrock',
        loaderVersion: channelTag,
        bedrockMode,
        customExePath: bedrockMode === 'custom' ? bedrockCustomExe.trim() : undefined,
        ramMb: 4096,
        width: 1920,
        height: 1080,
        jvmArgs: ''
      });
      setNewName('');
      setCreateOpen(false);
      return;
    }
    const finalLoader: LoaderType = newEdition === 'horizon' ? 'horizon' : newLoader;
    const finalVersion = newEdition === 'horizon' ? '26.3' : newVersion;
    const matchedVer = versions.find((v) => v.id === finalVersion);
    const trimmed = newName.trim() || `${finalLoader === 'vanilla' ? 'Minecraft' : finalLoader.toUpperCase()} ${finalVersion}`;
    onCreateInstance({
      name: trimmed,
      version: finalVersion,
      versionType: matchedVer?.type || 'release',
      loader: finalLoader,
      loaderVersion: finalLoader === 'vanilla' ? undefined : selectedLoaderVersion || undefined,
      ramMb: newRamMb,
      width: 1920,
      height: 1080,
      jvmArgs: ''
    });
    setNewName('');
    setCreateOpen(false);
  };

  const handleInstallModrinthPack = async (hit: ModrinthHit) => {
    setInstallingPackId(hit.project_id);
    try {
      const instanceId = `pack-${hit.slug}-${Date.now().toString(36)}`;
      toast.info(tr(lang, { ru: `Скачивание сборки «${hit.title}»…`, uk: `Завантаження збірки «${hit.title}»…`, en: `Installing "${hit.title}"…` }));

      if (hit.source === 'curseforge') {
        if (!hit.directDownloadUrl) {
          toast.error('CurseForge archive URL missing');
          return;
        }
        const res = await installCurseForgePackArchive({
          url: hit.directDownloadUrl,
          instanceId,
          gameDir
        });
        if (!res.ok) throw new Error(res.error || 'CurseForge install failed');
        onCreateInstance(
          {
            name: hit.title,
            version: res.version || '1.20.1',
            versionType: 'release',
            loader: res.loader || 'forge',
            loaderVersion: res.loaderVersion || undefined,
            ramMb: 4096,
            width: 1920,
            height: 1080,
            jvmArgs: ''
          },
          instanceId
        );
        setCreateOpen(false);
        return;
      }

      const file = await resolveModrinthFile(hit.project_id);
      if (!file) {
        toast.error(tr(lang, { ru: 'Не найден .mrpack файл сборки', uk: 'Не знайдено .mrpack файл збірки', en: 'No .mrpack file found' }));
        return;
      }
      const res = await installMrpackArchive({
        url: file.url,
        instanceId,
        gameDir
      });
      onCreateInstance(
        {
          name: hit.title,
          version: res.version,
          versionType: 'release',
          loader: res.loader,
          loaderVersion: res.loaderVersion || undefined,
          ramMb: 4096,
          width: 1920,
          height: 1080,
          jvmArgs: ''
        },
        instanceId
      );
      setCreateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Modpack install failed');
    } finally {
      setInstallingPackId(null);
    }
  };

  const handleImportLocalMrpack = async () => {
    if (!window.obsidianAPI) {
      toast.warning(
        tr(lang, {
          ru: 'Импорт сборок работает в десктопном .exe',
          uk: 'Імпорт збірок працює у десктопному .exe',
          en: 'Bundle import works in the desktop app'
        })
      );
      return;
    }
    const localPath = await window.obsidianAPI.system.pickAnyArchive();
    if (!localPath) return;

    setImportingLocal(true);
    try {
      const instanceId = `imp-${Date.now().toString(36)}`;
      const res = await window.obsidianAPI.tools.importBundle({
        archivePath: localPath,
        instanceId,
        gameDir
      });
      if (!res.ok) throw new Error(res.error || 'Import failed');
      onCreateInstance(
        {
          name: res.name || 'Imported Pack',
          version: res.version || '1.21.1',
          versionType: 'release',
          loader: res.loader || 'vanilla',
          loaderVersion: res.loaderVersion || undefined,
          ramMb: 4096,
          width: 1920,
          height: 1080,
          jvmArgs: ''
        },
        instanceId
      );
      toast.success(`${res.detectedSource || 'Modpack'} → ${res.name}`);
      setCreateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImportingLocal(false);
    }
  };

  const handleImportFolder = async () => {
    if (!window.obsidianAPI) return;
    const folderPath = await window.obsidianAPI.system.pickDir();
    if (!folderPath) return;
    setImportingLocal(true);
    try {
      const instanceId = `tl-${Date.now().toString(36)}`;
      const res = await window.obsidianAPI.tools.importBundle({
        folderPath,
        instanceId,
        gameDir
      });
      if (!res.ok) throw new Error(res.error || 'Folder import failed');
      onCreateInstance(
        {
          name: res.name || 'Imported Build',
          version: res.version || '1.21.4',
          versionType: 'release',
          loader: res.loader || 'vanilla',
          ...(res.loaderVersion ? { loaderVersion: res.loaderVersion } : {}),
          ramMb: 4096,
          width: 1920,
          height: 1080,
          jvmArgs: ''
        },
        instanceId
      );
      toast.success(`Folder → ${res.name}`);
      setCreateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Folder import failed');
    } finally {
      setImportingLocal(false);
    }
  };

  const handleExportMrpack = async (inst: MinecraftInstance) => {
    if (!window.obsidianAPI?.system?.saveExportFile || !window.obsidianAPI?.tools?.exportInstance) return;
    const safeName = inst.name.replace(/[^a-zA-Z0-9а-яА-Я_-]+/g, '-').toLowerCase() || 'reit-modpack';
    const destPath = await window.obsidianAPI.system.saveExportFile(safeName);
    if (!destPath) return;
    const res = await window.obsidianAPI.tools.exportInstance({
      instanceDir: getInstanceDir(gameDir, inst),
      instanceMeta: inst,
      destPath
    });
    if (res.ok) {
      toast.success(
        tr(lang, {
          ru: `Экспортирован .mrpack «${inst.name}»`,
          uk: `Експортовано .mrpack «${inst.name}»`,
          en: `Exported .mrpack "${inst.name}"`
        })
      );
    } else {
      toast.error(res.error || 'Export failed');
    }
  };

  const handleBoostFps = async (inst: MinecraftInstance) => {
    if (!window.obsidianAPI?.tools?.boostInstanceFps) return;
    setBoostingId(inst.id);
    try {
      const res = await window.obsidianAPI.tools.boostInstanceFps({
        instanceDir: getInstanceDir(gameDir, inst),
        version: inst.version,
        loader: inst.loader
      });
      if (res.installed.length > 0) {
        const realCount = await listInstanceMods(gameDir, inst).then((m) => m.length).catch(() => inst.modsCount + res.installed.length + ((res as { installedDeps?: unknown[] }).installedDeps?.length || 0));
        onUpdateInstance({ ...inst, modsCount: realCount });
        toast.success(
          tr(lang, {
            ru: `Буст FPS (${inst.name}): +${res.installed.join(', ')}`,
            uk: `Буст FPS (${inst.name}): +${res.installed.join(', ')}`,
            en: `FPS Boost (${inst.name}): +${res.installed.join(', ')}`
          })
        );
      } else if (res.skipped && res.skipped.length > 0) {
        toast.info(tr(lang, { ru: 'Оптимизирующие моды уже установлены', uk: 'Оптимізуючі моди вже встановлені', en: 'FPS optimization mods already installed' }));
      } else {
        toast.warning(
          res.error ||
            tr(lang, {
              ru: `Для ${inst.loader} ${inst.version} совместимых модов оптимизации не найдено`,
              uk: `Для ${inst.loader} ${inst.version} сумісних модів оптимізації не знайдено`,
              en: `No compatible FPS mods found for ${inst.loader} ${inst.version}`
            })
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'FPS Boost error');
    } finally {
      setBoostingId(null);
    }
  };

  const handleInstallPvp = async (inst: MinecraftInstance) => {
    if (!window.obsidianAPI?.tools?.installPvpPack) return;
    setPvpBusyId(inst.id);
    try {
      const res = await window.obsidianAPI.tools.installPvpPack({
        instanceDir: getInstanceDir(gameDir, inst),
        version: inst.version,
        loader: inst.loader
      });
      if (res.installed.length > 0) {
        const realCount = await listInstanceMods(gameDir, inst).then((m) => m.length).catch(() => inst.modsCount + res.installed.length);
        onUpdateInstance({ ...inst, modsCount: realCount });
        toast.success(
          tr(lang, {
            ru: `PvP-набор (${inst.name}): +${res.installed.join(', ')}`,
            uk: `PvP-набір (${inst.name}): +${res.installed.join(', ')}`,
            en: `PvP Pack (${inst.name}): +${res.installed.join(', ')}`
          })
        );
      } else {
        toast.info(res.error || tr(lang, { ru: 'PvP-моды уже установлены', uk: 'PvP-моди вже встановлені', en: 'PvP mods already installed' }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'PvP Pack error');
    } finally {
      setPvpBusyId(null);
    }
  };

  const handleDuplicate = (inst: MinecraftInstance) => {
    onCreateInstance({
      name: `${inst.name} (копия)`,
      version: inst.version,
      versionType: inst.versionType,
      loader: inst.loader,
      loaderVersion: inst.loaderVersion,
      ramMb: inst.ramMb,
      width: inst.width,
      height: inst.height,
      jvmArgs: inst.jvmArgs,
      ...(inst.notes ? { notes: inst.notes } : {}),
      ...(inst.bedrockMode ? { bedrockMode: inst.bedrockMode } : {}),
      ...(inst.customExePath ? { customExePath: inst.customExePath } : {})
    });
  };

  const maxRamMb = Math.max(4096, systemRamGb * 1024);

  return (
    <div className="view-container">
      <header className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'navInstances')}</h1>
          <p className="page-subtitle">
            {tr(lang, {
              ru: `Все версии Minecraft (${versions.length}), загрузчики, импорт архивов и модпаки`,
              uk: `Усі версії Minecraft (${versions.length}), завантажувачі, імпорт архівів та модпаки`,
              en: `All Minecraft versions (${versions.length}), loaders, archive import, and modpacks`
            })}
          </p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setCreateMode('import');
              setCreateOpen(true);
            }}
          >
            <Upload size={14} />
            <span>{tr(lang, { ru: 'Импорт', uk: 'Імпорт', en: 'Import' })}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setCreateMode('custom');
              setCreateOpen(true);
            }}
          >
            <Plus size={15} />
            <span>{t(lang, 'newProfile')}</span>
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="segmented" role="tablist" aria-label="Storage location">
          <button
            type="button"
            role="tab"
            aria-selected={instancesTab === 'local'}
            className={`seg-btn ${instancesTab === 'local' ? 'active' : ''}`}
            onClick={() => setInstancesTab('local')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <HardDrive size={13} />
            <span>{tr(lang, { ru: `На ПК (${instances.length})`, uk: `На ПК (${instances.length})`, en: `On PC (${instances.length})` })}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={instancesTab === 'cloud'}
            className={`seg-btn ${instancesTab === 'cloud' ? 'active' : ''}`}
            onClick={() => setInstancesTab('cloud')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <Cloud size={13} />
            <span>{tr(lang, { ru: `В облаке (${archivedInstances.length + cloudWorlds.length})`, uk: `У хмарі (${archivedInstances.length + cloudWorlds.length})`, en: `In Cloud (${archivedInstances.length + cloudWorlds.length})` })}</span>
          </button>
        </div>

        <div className="search-box">
          <Search size={15} className="search-icon" />
          <input
            type="text"
            className="input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t(lang, 'searchProfiles')}
            aria-label={t(lang, 'searchProfiles')}
          />
        </div>

        {instancesTab === 'local' && (
          <div className="segmented" role="tablist" aria-label="Loader filter">
            {LOADERS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={loaderFilter === item.id}
                className={`seg-btn ${loaderFilter === item.id ? 'active' : ''}`}
                onClick={() => setLoaderFilter(item.id)}
              >
                {item.id === 'all' ? t(lang, 'allLoaders') : item.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {instancesTab === 'cloud' ? (
        archivedInstances.length === 0 && cloudWorlds.length === 0 ? (
          <div className="panel" style={{ color: 'var(--ink-secondary)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Cloud size={18} style={{ color: 'var(--violet-soft)' }} />
              <span>
                {tr(lang, {
                  ru: 'В облаке пока нет сохранённых сборок и миров. При удалении сборки выберите «Сохранить в облако» или сохраните мир во вкладке «Миры».',
                  uk: 'У хмарі ще немає збережених збірок і світів. Під час видалення збірки оберіть «Зберегти в хмару» або збережіть світ у вкладці «Світи».',
                  en: 'No cloud builds or worlds yet. Choose "Save to Cloud" when deleting an instance or save a world inside the Worlds tab.'
                })}
              </span>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {archivedInstances.length > 0 && (
              <div className="cards-grid">
                {archivedInstances
                  .filter((arch) => {
                    const q = query.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      arch.name.toLowerCase().includes(q) ||
                      arch.version.toLowerCase().includes(q) ||
                      arch.loader.toLowerCase().includes(q)
                    );
                  })
                  .map((arch) => {
                    const isRestoring = restoringArchiveId === arch.id;
                    const modsCount = arch.items.filter((i) => i.subDir === 'mods' && !isHiddenSystemMod(i.fileName)).length;
                    const rpCount = arch.items.filter((i) => i.subDir === 'resourcepacks' && !isHiddenSystemMod(i.fileName)).length;
                    const shCount = arch.items.filter((i) => i.subDir === 'shaderpacks').length;
                    return (
                      <article key={arch.id} className="profile-card">
                        <div className="profile-card-top">
                          <div className="instance-row-left">
                            <span className="instance-mark" style={{ background: 'rgba(139, 92, 246, 0.16)', color: 'var(--violet-soft)' }}>
                              <Cloud size={16} />
                            </span>
                            <div>
                              <h2 className="panel-title">{arch.name}</h2>
                              <div className="instance-sub tabular" style={{ marginTop: 3 }}>
                                Minecraft {arch.version} · {arch.loader}
                                {arch.loaderVersion ? ` ${arch.loaderVersion}` : ''}
                              </div>
                            </div>
                          </div>
                          <span className="spec-chip accent">
                            {tr(lang, { ru: 'В облаке', uk: 'У хмарі', en: 'Cloud' })}
                          </span>
                        </div>

                        <div className="profile-card-actions" style={{ marginTop: 10 }}>
                          <span className="spec-chip">
                            {tr(lang, {
                              ru: `Моды: ${modsCount} · Ресурсы: ${rpCount} · Шейдеры: ${shCount}`,
                              uk: `Моди: ${modsCount} · Ресурси: ${rpCount} · Шейдери: ${shCount}`,
                              en: `Mods: ${modsCount} · Packs: ${rpCount} · Shaders: ${shCount}`
                            })}
                          </span>
                          <span className="spec-chip">
                            {tr(lang, {
                              ru: `${arch.catalogCount} из каталога · ${arch.customFileCount} файлами`,
                              uk: `${arch.catalogCount} з каталогу · ${arch.customFileCount} файлами`,
                              en: `${arch.catalogCount} catalog · ${arch.customFileCount} files`
                            })}
                          </span>
                        </div>

                        <div className="profile-card-footer" style={{ marginTop: 12 }}>
                          <HoldToDeleteButton
                            idleLabel={tr(lang, { ru: 'Удалить из облака', uk: 'Видалити з хмари', en: 'Delete Cloud' })}
                            holdLabel={tr(lang, { ru: 'Удерживайте…', uk: 'Тримайте…', en: 'Hold…' })}
                            onConfirm={() => onDeleteCloudArchive(arch.id)}
                          />
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={isRestoring}
                            style={{ height: 32, padding: '0 14px', fontSize: 12 }}
                            onClick={async () => {
                              setRestoringArchiveId(arch.id);
                              try {
                                const ok = await onRestoreCloudInstance(arch);
                                if (ok) setInstancesTab('local');
                              } finally {
                                setRestoringArchiveId(null);
                              }
                            }}
                          >
                            <Download size={13} />
                            <span>
                              {isRestoring
                                ? tr(lang, { ru: 'Восстановление…', uk: 'Відновлення…', en: 'Restoring…' })
                                : tr(lang, { ru: 'Скачать на ПК', uk: 'Завантажити на ПК', en: 'Restore to PC' })}
                            </span>
                          </button>
                        </div>
                      </article>
                    );
                  })}
              </div>
            )}

            {cloudWorlds.length > 0 && (
              <div>
                <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                  <Globe size={16} style={{ color: 'var(--lime)' }} />
                  <span>
                    {tr(lang, {
                      ru: `Облачные миры (${cloudWorlds.length})`,
                      uk: `Хмарні світи (${cloudWorlds.length})`,
                      en: `Cloud Worlds (${cloudWorlds.length})`
                    })}
                  </span>
                </h2>
                <div className="cards-grid">
                  {cloudWorlds
                    .filter((cw) => {
                      const q = query.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        cw.worldName.toLowerCase().includes(q) ||
                        cw.sourceInstanceName.toLowerCase().includes(q) ||
                        cw.mcVersion.toLowerCase().includes(q)
                      );
                    })
                    .map((cw) => {
                      const targetId =
                        worldTargetById[cw.worldId] ||
                        (instances.some((i) => i.id === cw.sourceInstanceId)
                          ? cw.sourceInstanceId
                          : activeInstanceId || instances[0]?.id || '');
                      const busyW = restoringWorldId === cw.worldId;
                      return (
                        <article key={cw.worldId} className="profile-card">
                          <div className="profile-card-top">
                            <div className="instance-row-left">
                              {cw.iconDataUrl ? (
                                <img
                                  src={cw.iconDataUrl}
                                  alt=""
                                  style={{ width: 38, height: 38, borderRadius: 10, objectFit: 'cover', border: '1px solid var(--border-subtle)' }}
                                />
                              ) : (
                                <span className="instance-mark" style={{ background: 'color-mix(in srgb, var(--lime) 14%, transparent)', color: 'var(--lime)' }}>
                                  <Globe size={16} />
                                </span>
                              )}
                              <div>
                                <h3 className="panel-title">{cw.worldName}</h3>
                                <div className="instance-sub tabular" style={{ marginTop: 3 }}>
                                  {cw.sourceInstanceName || cw.mcVersion} · {cw.mcVersion} {cw.loader} · {(cw.compressedBytes / (1024 * 1024)).toFixed(1)} MB
                                </div>
                              </div>
                            </div>
                          </div>

                          {instances.length > 0 && (
                            <div style={{ marginTop: 10 }}>
                              <select
                                className="select"
                                value={targetId}
                                onChange={(e) =>
                                  setWorldTargetById((prev) => ({ ...prev, [cw.worldId]: e.target.value }))
                                }
                                style={{ height: 32, fontSize: 12 }}
                              >
                                {instances.map((inst) => (
                                  <option key={inst.id} value={inst.id}>
                                    → {inst.name} ({inst.version} · {inst.loader})
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          <div className="profile-card-footer" style={{ marginTop: 12 }}>
                            {onDeleteCloudWorld ? (
                              <HoldToDeleteButton
                                idleLabel={tr(lang, { ru: 'Удалить из облака', uk: 'Видалити з хмари', en: 'Delete Cloud' })}
                                holdLabel={tr(lang, { ru: 'Удерживайте…', uk: 'Тримайте…', en: 'Hold…' })}
                                onConfirm={() => onDeleteCloudWorld(cw)}
                              />
                            ) : (
                              <span />
                            )}
                            {onRestoreCloudWorld && instances.length > 0 && (
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={busyW || !targetId}
                                style={{ height: 32, padding: '0 14px', fontSize: 12 }}
                                onClick={async () => {
                                  setRestoringWorldId(cw.worldId);
                                  try {
                                    await onRestoreCloudWorld(cw, targetId);
                                  } finally {
                                    setRestoringWorldId(null);
                                  }
                                }}
                              >
                                <Download size={13} />
                                <span>
                                  {busyW
                                    ? tr(lang, { ru: 'Загрузка…', uk: 'Завантаження…', en: 'Downloading…' })
                                    : tr(lang, { ru: 'Скачать мир', uk: 'Завантажити світ', en: 'Restore World' })}
                                </span>
                              </button>
                            )}
                          </div>
                        </article>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        )
      ) : filteredInstances.length === 0 ? (
        <div className="panel" style={{ color: 'var(--ink-secondary)' }}>
          {tr(lang, {
            ru: 'Профили по текущему фильтру не найдены.',
            uk: 'Профілі за поточним фільтром не знайдено.',
            en: 'No profiles match the current filter.'
          })}
        </div>
      ) : (
        <div className="cards-grid">
          {filteredInstances.map((inst) => {
            const isActive = inst.id === activeInstanceId;
            return (
              <article
                key={inst.id}
                className={`profile-card ${isActive ? 'active' : ''}`}
              >
                <div className="profile-card-top">
                  <div className="instance-row-left">
                    <span className="instance-mark">
                      {inst.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <h2 className="panel-title">{inst.name}</h2>
                      <div className="instance-sub tabular" style={{ marginTop: 3 }}>
                        {inst.loader === 'bedrock'
                          ? `Bedrock Edition · ${inst.version} · ${inst.bedrockMode === 'custom' ? 'Custom .exe' : 'Microsoft Store'}`
                          : `Minecraft ${inst.version} · ${inst.loader}${inst.loaderVersion ? ` ${inst.loaderVersion}` : ''} · ${(inst.ramMb / 1024).toFixed(1)} GB`}
                      </div>
                    </div>
                  </div>
                  {isActive && (
                    <span className="spec-chip accent">
                      {tr(lang, { ru: 'Выбран', uk: 'Обрано', en: 'Selected' })}
                    </span>
                  )}
                </div>

                <div className="profile-card-actions">
                  <div className="profile-card-utils">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                      onClick={() => onOpenPrismSettings(inst)}
                    >
                      <SlidersHorizontal size={13} />
                      <span>{t(lang, 'configure')}</span>
                    </button>

                    {inst.loader !== 'bedrock' && (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ height: 30, padding: '0 8px', fontSize: 12 }}
                          onClick={() => onLaunchSandbox(inst)}
                          title={t(lang, 'sandboxBtn')}
                        >
                          <Sparkles size={14} style={{ color: 'var(--lime)' }} />
                        </button>

                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ height: 30, padding: '0 8px', fontSize: 12 }}
                          onClick={() => onRepairInstance(inst)}
                          title={t(lang, 'repairBtn')}
                        >
                          <Wrench size={14} style={{ color: 'var(--warning)' }} />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ height: 30, padding: '0 8px', fontSize: 12 }}
                      onClick={() => handleDuplicate(inst)}
                      title={tr(lang, { ru: 'Дублировать сборку', uk: 'Дублювати збірку', en: 'Duplicate' })}
                      aria-label={tr(lang, { ru: 'Дублировать сборку', uk: 'Дублювати збірку', en: 'Duplicate' })}
                    >
                      <Copy size={14} />
                    </button>

                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ height: 30, padding: '0 8px', fontSize: 12 }}
                      onClick={() =>
                        window.obsidianAPI?.system.openPath(getInstanceDir(gameDir, inst))
                      }
                      aria-label={t(lang, 'openFolder')}
                      title={t(lang, 'openFolder')}
                    >
                      <FolderOpen size={14} />
                    </button>

                    {inst.loader !== 'bedrock' && inst.loader !== 'horizon' && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 30, padding: '0 8px', fontSize: 12 }}
                        onClick={() => void handleExportMrpack(inst)}
                        title={tr(lang, { ru: 'Экспорт сборки в .mrpack (1 клик)', uk: 'Експорт збірки в .mrpack', en: 'Export .mrpack' })}
                      >
                        <Download size={14} />
                      </button>
                    )}

                    {inst.loader !== 'vanilla' && inst.loader !== 'bedrock' && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 30, padding: '0 9px', fontSize: 12, color: 'var(--lime)' }}
                        disabled={boostingId === inst.id}
                        onClick={() => handleBoostFps(inst)}
                        title={tr(lang, { ru: 'Буст FPS: авто-установка Sodium/Lithium/Embeddium и др.', uk: 'Буст FPS: авто-встановлення оптимізації', en: 'FPS Boost: install optimization mods' })}
                      >
                        <Zap size={13} />
                        <span>{boostingId === inst.id ? '…' : tr(lang, { ru: 'Буст FPS', uk: 'Буст FPS', en: 'FPS Boost' })}</span>
                      </button>
                    )}

                    {inst.loader !== 'vanilla' && inst.loader !== 'horizon' && inst.loader !== 'bedrock' && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 30, padding: '0 9px', fontSize: 12, color: 'var(--violet-soft)' }}
                        disabled={pvpBusyId === inst.id}
                        onClick={() => handleInstallPvp(inst)}
                        title={tr(lang, { ru: 'PvP HUD (Armor Status, Keystrokes/CPS, TotemCounter, Chat Heads, ViaFabricPlus, ToggleSprint, Crosshair)', uk: 'PvP HUD: Armor Status, Keystrokes, TotemCounter, Chat Heads, ViaFabricPlus', en: 'PvP HUD Suite (Armor, Keystrokes, Totems, Chat Heads, ViaFabricPlus)' })}
                      >
                        <Swords size={13} />
                        <span>{pvpBusyId === inst.id ? '…' : 'PvP'}</span>
                      </button>
                    )}
                  </div>

                  <div className="profile-card-footer">
                    <div>
                      {instances.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ height: 32, padding: '0 12px', fontSize: 12, color: 'var(--danger)' }}
                          onClick={() => setDeleteChoiceInst(inst)}
                        >
                          <Trash2 size={13} />
                          <span>{tr(lang, { ru: 'Удалить', uk: 'Видалити', en: 'Delete' })}</span>
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {!isActive && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                          onClick={() => onSelectInstance(inst.id)}
                        >
                          {tr(lang, { ru: 'Выбрать', uk: 'Обрати', en: 'Select' })}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ height: 32, padding: '0 14px', fontSize: 12 }}
                        onClick={() => onPlayInstance(inst.id)}
                      >
                        <Play size={13} fill="currentColor" />
                        <span>{t(lang, 'play')}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Prism-style Create Profile / Modpack Modal */}
      {createOpen && (
        <div className="modal-backdrop" onClick={() => setCreateOpen(false)}>
          <div
            className="modal-card"
            style={{ maxWidth: 640 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 className="modal-title">{t(lang, 'newProfile')}</h2>
              <button
                type="button"
                className="win-btn"
                onClick={() => setCreateOpen(false)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="segmented" style={{ width: '100%' }}>
              <button
                type="button"
                className={`seg-btn ${createMode === 'custom' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setCreateMode('custom')}
              >
                {tr(lang, { ru: 'Своя сборка', uk: 'Своя збірка', en: 'Custom instance' })}
              </button>
              <button
                type="button"
                className={`seg-btn ${createMode === 'modpack' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setCreateMode('modpack')}
              >
                {tr(lang, { ru: 'Модпаки', uk: 'Модпаки', en: 'Modpacks' })}
              </button>
              <button
                type="button"
                className={`seg-btn ${createMode === 'import' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setCreateMode('import')}
              >
                {tr(lang, { ru: 'Импорт .mrpack', uk: 'Імпорт .mrpack', en: 'Import .mrpack' })}
              </button>
            </div>

            {createMode === 'custom' && (
              <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <div className="field">
                  <span className="field-label">{tr(lang, { ru: 'Издание / Платформа', uk: 'Видання / Платформа', en: 'Edition / Platform' })}</span>
                  <div className="segmented" style={{ width: '100%' }}>
                    <button
                      type="button"
                      className={`seg-btn ${newEdition === 'java' ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => setNewEdition('java')}
                    >
                      Java Edition
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${newEdition === 'horizon' ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => setNewEdition('horizon')}
                    >
                      Horizon (Rust)
                    </button>
                    {supportsBedrock && (
                      <button
                        type="button"
                        className={`seg-btn ${newEdition === 'bedrock' ? 'active' : ''}`}
                        style={{ flex: 1 }}
                        onClick={() => setNewEdition('bedrock')}
                      >
                        Bedrock Edition
                      </button>
                    )}
                  </div>
                </div>

                <div className="field">
                  <label className="field-label" htmlFor="new-prof-name">
                    {tr(lang, { ru: 'Название сборки', uk: 'Назва збірки', en: 'Profile name' })}
                  </label>
                  <input
                    id="new-prof-name"
                    type="text"
                    className="input"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder={
                      newEdition === 'bedrock'
                        ? 'Bedrock Survival 1.21'
                        : newEdition === 'horizon'
                          ? 'Horizon Rust 1.21.4'
                          : tr(lang, { ru: 'Например: Hardcore 1.21.4', uk: 'Наприклад: Hardcore 1.21.4', en: 'e.g. Hardcore 1.21.4' })
                    }
                    autoFocus
                  />
                </div>

                {newEdition === 'bedrock' ? (
                  <>
                    <div className="field">
                      <div className="field-label">
                        <span>{tr(lang, { ru: 'Версия Bedrock (0.13 / 1.0.0 – последняя)', uk: 'Версія Bedrock (0.13 / 1.0.0 – остання)', en: 'Bedrock Version (0.13 / 1.0.0 – latest)' })}</span>
                        <span className="panel-meta tabular">{filteredBedrockVersions.length}</span>
                      </div>
                      <div className="field-row" style={{ flexWrap: 'wrap' }}>
                        <div className="search-box" style={{ flex: 1, minWidth: 150, maxWidth: 'none' }}>
                          <Search size={15} className="search-icon" />
                          <input
                            type="text"
                            className="input"
                            value={bedrockVersionSearch}
                            onChange={(e) => setBedrockVersionSearch(e.target.value)}
                            placeholder="1.21 / 1.16 / 1.0.0…"
                          />
                        </div>
                        <div className="segmented">
                          {(
                            [
                              { id: 'release', label: tr(lang, { ru: 'Релизы', uk: 'Релізи', en: 'Release' }) },
                              { id: 'preview', label: 'Preview' },
                              { id: 'beta', label: 'Beta' },
                              { id: 'all', label: tr(lang, { ru: 'Все', uk: 'Усі', en: 'All' }) }
                            ] as const
                          ).map((bk) => (
                            <button
                              key={bk.id}
                              type="button"
                              className={`seg-btn ${bedrockKind === bk.id ? 'active' : ''}`}
                              style={{ padding: '0 8px', fontSize: 12 }}
                              onClick={() => setBedrockKind(bk.id)}
                            >
                              {bk.label}
                            </button>
                          ))}
                        </div>
                      </div>
                      <select
                        className="select"
                        value={selectedBedrockVersion}
                        onChange={(e) => setSelectedBedrockVersion(e.target.value)}
                      >
                        {filteredBedrockVersions.map((bv) => (
                          <option key={`${bv.id}-${bv.type}`} value={bv.id}>
                            {bv.id} ({bv.type})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <span className="field-label">{tr(lang, { ru: 'Тип запуска Bedrock', uk: 'Тип запуску Bedrock', en: 'Bedrock Launch Mode' })}</span>
                      <div className="segmented" style={{ width: '100%' }}>
                        <button
                          type="button"
                          className={`seg-btn ${bedrockMode === 'official' ? 'active' : ''}`}
                          style={{ flex: 1 }}
                          onClick={() => setBedrockMode('official')}
                        >
                          {tr(lang, { ru: 'Лицензия (MS Store)', uk: 'Ліцензія (MS Store)', en: 'Official (MS Store)' })}
                        </button>
                        <button
                          type="button"
                          className={`seg-btn ${bedrockMode === 'custom' ? 'active' : ''}`}
                          style={{ flex: 1 }}
                          onClick={() => setBedrockMode('custom')}
                        >
                          {tr(lang, { ru: 'Пиратка / Свой клиент (.exe)', uk: 'Піратка / Свій клієнт (.exe)', en: 'Unofficial / Custom (.exe)' })}
                        </button>
                      </div>

                      {bedrockMode === 'official' ? (
                        <div className="empty-state-box" style={{ marginTop: 8, padding: '10px 12px', gap: 8 }}>
                          <div style={{ fontSize: 12.5, fontWeight: 600, color: bedrockInfo?.installed ? 'var(--lime)' : 'var(--ink-primary)' }}>
                            {bedrockInfo?.installed
                              ? tr(lang, { ru: `Установлен Microsoft Store Bedrock (${bedrockInfo.version})`, uk: `Встановлено Microsoft Store Bedrock (${bedrockInfo.version})`, en: `Installed MS Store Bedrock (${bedrockInfo.version})` })
                              : tr(lang, { ru: 'Microsoft Store Bedrock ещё не установлен на ПК', uk: 'Microsoft Store Bedrock ще не встановлено на ПК', en: 'Microsoft Store Bedrock not yet installed' })}
                          </div>
                          <div className="panel-meta" style={{ fontSize: 11.5 }}>
                            {tr(lang, {
                              ru: 'Reit скачивает официальный .appx-пакет выбранной версии прямо с серверов Microsoft Store (используется ваша лицензия Windows/Xbox). Для игры с Java без лицензии можно включить GeyserMC на сервере.',
                              uk: 'Reit завантажує офіційний .appx-пакет обраної версії прямо з серверів Microsoft Store (використовується ваша ліцензія Microsoft).',
                              en: 'Reit downloads the official signed .appx directly from Microsoft Store servers using your Windows/Xbox license.'
                            })}
                          </div>
                          {(() => {
                            const selObj = bedrockVersions.find((b) => b.id === selectedBedrockVersion);
                            return (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                style={{ height: 30, fontSize: 12, alignSelf: 'flex-start' }}
                                disabled={bedrockInstalling || !selObj?.uuid}
                                onClick={() => void handleInstallSelectedBedrock()}
                              >
                                <Download size={13} />
                                <span>
                                  {bedrockInstalling
                                    ? tr(lang, { ru: 'Установка пакета MS Store…', uk: 'Встановлення MS Store…', en: 'Installing MS Store package…' })
                                    : selObj?.uuid
                                      ? tr(lang, { ru: `Скачать и установить ${selObj.id} (MS Store)`, uk: `Завантажити та встановити ${selObj.id}`, en: `Download & Install ${selObj.id}` })
                                      : tr(lang, { ru: 'Доступен только запуск установленной Store-версии', uk: 'Доступний лише запуск встановленої версії', en: 'Launch installed Store build only' })}
                                </span>
                              </button>
                            );
                          })()}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                          <div
                            style={{
                              padding: '10px 12px',
                              borderRadius: 'var(--radius-md)',
                              background: 'rgba(239, 68, 68, 0.1)',
                              border: '1px solid rgba(239, 68, 68, 0.35)',
                              display: 'flex',
                              gap: 10,
                              alignItems: 'flex-start'
                            }}
                          >
                            <AlertTriangle size={16} style={{ color: '#F87171', flexShrink: 0, marginTop: 2 }} />
                            <div style={{ fontSize: 12, lineHeight: 1.45, color: '#FECACA' }}>
                              {tr(lang, {
                                ru: 'Мы не ручаемся за последствия с вашим ПК при использовании неофициальных клиентов/патчеров — всё на ваш страх и риск. Если будут проблемы, не писать нам. Reit не содержит и не скачивает взломы DRM.',
                                uk: 'Ми не ручаємося за наслідки для вашого ПК при використанні неофіційних клієнтів/патчерів — усе на ваш страх і ризик. Якщо будуть проблеми, не писати нам.',
                                en: 'We take zero responsibility for any consequences to your PC when using third-party/unofficial Bedrock clients — use strictly at your own risk. Reit does not bundle DRM cracks.'
                              })}
                            </div>
                          </div>
                          <div className="field-row">
                            <input
                              className="input mono"
                              style={{ flex: 1 }}
                              value={bedrockCustomExe}
                              onChange={(e) => setBedrockCustomExe(e.target.value)}
                              placeholder={tr(lang, { ru: 'Путь к .exe локального клиента / MCLauncher…', uk: 'Шлях до .exe клієнта / MCLauncher…', en: 'Path to local client .exe…' })}
                            />
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={async () => {
                                const exe = await window.obsidianAPI?.system.pickExecutable?.();
                                if (exe) setBedrockCustomExe(exe);
                              }}
                            >
                              <FolderOpen size={14} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                ) : newEdition === 'horizon' ? (
                  <>
                    <div className="field">
                      <div className="field-label">
                        <span>{tr(lang, { ru: 'Версия Minecraft для Horizon (Rust)', uk: 'Версія Minecraft для Horizon (Rust)', en: 'Minecraft Version for Horizon (Rust)' })}</span>
                        <span className="spec-chip lime" style={{ fontSize: 11 }}>26.3 Only</span>
                      </div>
                      <div className="empty-state-box" style={{ padding: '10px 12px', gap: 4 }}>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>Minecraft 26.3 (Horizon Rust Engine)</div>
                        <div className="panel-meta" style={{ fontSize: 11.5 }}>
                          {tr(lang, {
                            ru: 'Нативный движок на Rust работает только на версии 26.3 и не требует установки Java для запуска клиента.',
                            uk: 'Нативний рушій на Rust працює лише на версії 26.3 і не потребує Java для клієнта.',
                            en: 'Native Rust client strictly targets Minecraft 26.3 (no other versions exist upstream).'
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="field">
                      <label className="field-label" htmlFor="loader-ver-select">
                        <span>{tr(lang, { ru: 'Ветка Horizon (Rust)', uk: 'Гілка Horizon (Rust)', en: 'Horizon Rust Branch' })}</span>
                        {loadingLoaders && (
                          <span className="panel-meta">
                            {tr(lang, { ru: 'Загрузка…', uk: 'Завантаження…', en: 'Loading…' })}
                          </span>
                        )}
                      </label>
                      <select
                        id="loader-ver-select"
                        className="select"
                        value={selectedLoaderVersion}
                        onChange={(e) => setSelectedLoaderVersion(e.target.value)}
                        disabled={loadingLoaders || loaderVersions.length === 0}
                      >
                        {loaderVersions.map((lv) => (
                          <option key={lv.version} value={lv.version}>
                            {lv.version} {lv.stable ? '(stable)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="field">
                      <div className="field-label">
                        <span>{tr(lang, { ru: 'Версия Minecraft', uk: 'Версія Minecraft', en: 'Minecraft version' })}</span>
                        <span className="panel-meta tabular">{filteredVersions.length}</span>
                      </div>

                      <div className="field-row" style={{ flexWrap: 'wrap' }}>
                        <div className="search-box" style={{ flex: 1, minWidth: 160, maxWidth: 'none' }}>
                          <Search size={15} className="search-icon" />
                          <input
                            type="text"
                            className="input"
                            value={versionSearch}
                            onChange={(e) => setVersionSearch(e.target.value)}
                            placeholder={t(lang, 'searchVersionsPlaceholder')}
                          />
                        </div>
                        <div className="segmented">
                          {(
                            [
                              { id: 'release', ru: 'Релизы', uk: 'Релізи', en: 'Release' },
                              { id: 'snapshot', ru: 'Снапшоты', uk: 'Снапшоти', en: 'Snapshot' },
                              { id: 'old_beta', ru: 'Beta', uk: 'Beta', en: 'Beta' },
                              { id: 'old_alpha', ru: 'Alpha', uk: 'Alpha', en: 'Alpha' },
                              { id: 'all', ru: 'Все', uk: 'Усі', en: 'All' }
                            ] as const
                          ).map((vk) => (
                            <button
                              key={vk.id}
                              type="button"
                              className={`seg-btn ${versionKind === vk.id ? 'active' : ''}`}
                              style={{ padding: '0 8px', fontSize: 12 }}
                              onClick={() => setVersionKind(vk.id)}
                            >
                              {tr(lang, { ru: vk.ru, uk: vk.uk, en: vk.en })}
                            </button>
                          ))}
                        </div>
                      </div>

                      <select
                        id="new-prof-version"
                        className="select"
                        value={newVersion}
                        onChange={(e) => setNewVersion(e.target.value)}
                      >
                        {filteredVersions.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.id} ({v.type})
                          </option>
                        ))}
                      </select>
                    </div>

                    {newEdition === 'java' && (
                      <div className="field">
                        <span className="field-label">{tr(lang, { ru: 'Загрузчик модов', uk: 'Завантажувач модів', en: 'Mod loader' })}</span>
                        <div className="segmented" style={{ width: '100%' }}>
                          {javaLoaders.map((ld) => (
                            <button
                              key={ld}
                              type="button"
                              className={`seg-btn ${newLoader === ld ? 'active' : ''}`}
                              style={{ flex: 1 }}
                              onClick={() => setNewLoader(ld)}
                            >
                              {ld === 'neoforge'
                                ? 'NeoForge'
                                : ld.charAt(0).toUpperCase() + ld.slice(1)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {newLoader !== 'vanilla' && (
                      <div className="field">
                        <label className="field-label" htmlFor="loader-ver-select">
                          <span>
                            {tr(lang, { ru: 'Версия загрузчика', uk: 'Версія завантажувача', en: 'Loader version' })}
                          </span>
                          {loadingLoaders && (
                            <span className="panel-meta">
                              {tr(lang, { ru: 'Загрузка…', uk: 'Завантаження…', en: 'Loading…' })}
                            </span>
                          )}
                        </label>
                        <select
                          id="loader-ver-select"
                          className="select"
                          value={selectedLoaderVersion}
                          onChange={(e) => setSelectedLoaderVersion(e.target.value)}
                          disabled={loadingLoaders || loaderVersions.length === 0}
                        >
                          {loaderVersions.length === 0 ? (
                            <option value="">
                              {loadingLoaders
                                ? '…'
                                : tr(lang, {
                                    ru: 'Нет готовых сборок для этой версии',
                                    uk: 'Немає готових збірок для цієї версії',
                                    en: 'No loader builds for this version'
                                  })}
                            </option>
                          ) : (
                            loaderVersions.map((lv) => (
                              <option key={lv.version} value={lv.version}>
                                {lv.version} {lv.stable ? '(stable)' : ''}
                              </option>
                            ))
                          )}
                        </select>
                      </div>
                    )}

                    <div className="field">
                      <div className="field-label">
                        <span>{t(lang, 'ramLabel')}</span>
                        <span className="tabular">{(newRamMb / 1024).toFixed(1)} GB ({newRamMb} MB)</span>
                      </div>
                      <input
                        type="range"
                        className="range-input"
                        min={1024}
                        max={maxRamMb}
                        step={512}
                        value={newRamMb}
                        onChange={(e) => setNewRamMb(Number(e.target.value))}
                      />
                    </div>
                  </>
                )}

                <div className="modal-footer">
                  <span />
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => setCreateOpen(false)}
                    >
                      {t(lang, 'cancelLaunch')}
                    </button>
                    <button type="submit" className="btn btn-primary">
                      {tr(lang, { ru: 'Создать профиль', uk: 'Створити профіль', en: 'Create profile' })}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {createMode === 'modpack' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <form
                  className="field-row"
                  style={{ flexWrap: 'wrap' }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    runModpackSearch();
                  }}
                >
                  <div className="segmented">
                    <button
                      type="button"
                      className={`seg-btn ${packSource === 'modrinth' ? 'active' : ''}`}
                      onClick={() => setPackSource('modrinth')}
                    >
                      Modrinth
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${packSource === 'curseforge' ? 'active' : ''}`}
                      onClick={() => setPackSource('curseforge')}
                    >
                      CurseForge
                    </button>
                  </div>
                  <div className="search-box" style={{ flex: 1, minWidth: 160, maxWidth: 'none' }}>
                    <Search size={15} className="search-icon" />
                    <input
                      type="text"
                      className="input"
                      value={packQuery}
                      onChange={(e) => setPackQuery(e.target.value)}
                      placeholder={t(lang, 'searchVersionsPlaceholder')}
                    />
                  </div>
                  <button type="submit" className="btn btn-secondary">
                    <Search size={14} />
                    <span>{tr(lang, { ru: 'Найти', uk: 'Знайти', en: 'Search' })}</span>
                  </button>
                </form>

                <div
                  className="row-list"
                  style={{ maxHeight: 360, overflowY: 'auto' }}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (
                      packsHasMore &&
                      !packsLoading &&
                      !packsLoadingMore &&
                      el.scrollHeight - el.scrollTop - el.clientHeight < 90
                    ) {
                      void runModpackSearch(true);
                    }
                  }}
                >
                  {packsLoading ? (
                    <div style={{ color: 'var(--ink-secondary)', padding: 12 }}>
                      {tr(lang, { ru: 'Загрузка модпаков…', uk: 'Завантаження модпаків…', en: 'Loading modpacks…' })}
                    </div>
                  ) : packHits.length === 0 ? (
                    <div style={{ color: 'var(--ink-secondary)', padding: 12 }}>
                      {tr(lang, { ru: 'Сборки не найдены.', uk: 'Збірки не знайдено.', en: 'No modpacks found.' })}
                    </div>
                  ) : (
                    packHits.map((hit) => {
                      const busy = installingPackId === hit.project_id;
                      return (
                        <div key={hit.project_id} className="mod-row" style={{ padding: '10px 12px' }}>
                          {hit.icon_url ? (
                            <img src={hit.icon_url} alt={hit.title} className="mod-icon" />
                          ) : (
                            <div className="mod-icon" />
                          )}
                          <div className="mod-info">
                            <div className="mod-title-line">
                              <span className="mod-title">{hit.title}</span>
                              <span className="mod-author tabular">{formatDownloads(hit.downloads)}</span>
                            </div>
                            <p className="mod-desc">{hit.description}</p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-primary"
                            style={{ height: 32, padding: '0 12px', fontSize: 12 }}
                            disabled={busy}
                            onClick={() => handleInstallModrinthPack(hit)}
                          >
                            <Download size={13} />
                            <span>{busy ? '…' : tr(lang, { ru: 'Установить', uk: 'Встановити', en: 'Install' })}</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                  {packsLoadingMore && (
                    <div className="panel-meta" style={{ textAlign: 'center', padding: 8, fontSize: 12 }}>
                      {tr(lang, { ru: 'Загрузка ещё сборок…', uk: 'Завантаження ще збірок…', en: 'Loading more…' })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {createMode === 'import' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>
                  {tr(lang, {
                    ru: 'Поддерживаются архивы Modrinth (.mrpack), CurseForge (.zip), Prism / MultiMC, ATLauncher, GDLauncher и перенос готовой папки игры.',
                    uk: 'Підтримуються архіви Modrinth (.mrpack), CurseForge (.zip), Prism / MultiMC, ATLauncher, GDLauncher та теки гри.',
                    en: 'Supports Modrinth (.mrpack), CurseForge (.zip), Prism / MultiMC, ATLauncher, GDLauncher archives and game folders.'
                  })}
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={importingLocal}
                    onClick={handleImportLocalMrpack}
                  >
                    <FileArchive size={15} />
                    <span>
                      {importingLocal
                        ? tr(lang, { ru: 'Импорт…', uk: 'Імпорт…', en: 'Importing…' })
                        : tr(lang, { ru: 'Архив (.mrpack / .zip)', uk: 'Архів (.mrpack / .zip)', en: 'Archive (.mrpack / .zip)' })}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={importingLocal}
                    onClick={handleImportFolder}
                  >
                    <FolderOpen size={15} />
                    <span>{tr(lang, { ru: 'Готовая папка сборки', uk: 'Готова папка збірки', en: 'Existing Game Folder' })}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Profile Modal */}
      {editingInstance && (
        <div className="modal-backdrop" onClick={() => onSetEditingInstance(null)}>
          <form
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              onUpdateInstance(editingInstance);
              onSetEditingInstance(null);
            }}
          >
            <div className="modal-header">
              <h2 className="modal-title">{editingInstance.name}</h2>
              <button
                type="button"
                className="win-btn"
                onClick={() => onSetEditingInstance(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="edit-prof-name">
                {tr(lang, { ru: 'Название', uk: 'Назва', en: 'Name' })}
              </label>
              <input
                id="edit-prof-name"
                type="text"
                className="input"
                value={editingInstance.name}
                onChange={(e) =>
                  onSetEditingInstance({ ...editingInstance, name: e.target.value })
                }
              />
            </div>

            <div className="field">
              <div className="field-label">
                <span>{t(lang, 'ramLabel')}</span>
                <span className="tabular">
                  {(editingInstance.ramMb / 1024).toFixed(1)} GB ({editingInstance.ramMb} MB)
                </span>
              </div>
              <input
                type="range"
                className="range-input"
                min={1024}
                max={maxRamMb}
                step={512}
                value={editingInstance.ramMb}
                onChange={(e) =>
                  onSetEditingInstance({
                    ...editingInstance,
                    ramMb: Number(e.target.value)
                  })
                }
              />
            </div>

            <div className="field-row">
              <div className="field" style={{ flex: 1 }}>
                <label className="field-label" htmlFor="edit-w">
                  {tr(lang, { ru: 'Ширина окна', uk: 'Ширина вікна', en: 'Window width' })}
                </label>
                <input
                  id="edit-w"
                  type="number"
                  className="input tabular"
                  value={editingInstance.width}
                  onChange={(e) =>
                    onSetEditingInstance({
                      ...editingInstance,
                      width: Number(e.target.value) || 1280
                    })
                  }
                />
              </div>
              <div className="field" style={{ flex: 1 }}>
                <label className="field-label" htmlFor="edit-h">
                  {tr(lang, { ru: 'Высота окна', uk: 'Висота вікна', en: 'Window height' })}
                </label>
                <input
                  id="edit-h"
                  type="number"
                  className="input tabular"
                  value={editingInstance.height}
                  onChange={(e) =>
                    onSetEditingInstance({
                      ...editingInstance,
                      height: Number(e.target.value) || 720
                    })
                  }
                />
              </div>
            </div>

            <div className="field">
              <label className="field-label" htmlFor="edit-jvm">
                {tr(lang, { ru: 'Аргументы JVM', uk: 'Аргументи JVM', en: 'JVM Arguments' })}
              </label>
              <textarea
                id="edit-jvm"
                className="textarea mono"
                style={{ fontSize: 12 }}
                value={editingInstance.jvmArgs}
                onChange={(e) =>
                  onSetEditingInstance({ ...editingInstance, jvmArgs: e.target.value })
                }
                placeholder="-XX:+UseG1GC"
              />
            </div>

            <div className="modal-footer">
              {instances.length > 1 ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ color: 'var(--danger)' }}
                  onClick={() => {
                    const target = editingInstance;
                    onSetEditingInstance(null);
                    setDeleteChoiceInst(target);
                  }}
                >
                  <Trash2 size={14} />
                  <span>{tr(lang, { ru: 'Удалить сборку', uk: 'Видалити збірку', en: 'Delete Profile' })}</span>
                </button>
              ) : (
                <span />
              )}

              <div style={{ display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onSetEditingInstance(null)}
                >
                  {t(lang, 'cancelLaunch')}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t(lang, 'saveSettings')}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {deleteChoiceInst && (
        <div
          className="modal-backdrop"
          onClick={() => {
            if (!deleteBusyMode) setDeleteChoiceInst(null);
          }}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 500 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div style={{ minWidth: 0 }}>
                <h2 className="modal-title">
                  {tr(lang, {
                    ru: `Удаление «${deleteChoiceInst.name}»`,
                    uk: `Видалення «${deleteChoiceInst.name}»`,
                    en: `Delete "${deleteChoiceInst.name}"`
                  })}
                </h2>
                <div
                  className="mono"
                  style={{
                    fontSize: 11,
                    color: 'var(--ink-muted)',
                    marginTop: 4,
                    wordBreak: 'break-all'
                  }}
                >
                  {deleteChoiceInst.version} · {deleteChoiceInst.loader} · {getInstanceDir(gameDir, deleteChoiceInst)}
                </div>
              </div>
              <button
                type="button"
                className="win-btn"
                disabled={Boolean(deleteBusyMode)}
                onClick={() => setDeleteChoiceInst(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {hasCloudSync && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 12.5,
                    color: 'var(--ink-primary)',
                    cursor: deleteBusyMode ? 'not-allowed' : 'pointer',
                    padding: '6px 4px'
                  }}
                >
                  <input
                    type="checkbox"
                    checked={saveWorldsWithCloud}
                    disabled={Boolean(deleteBusyMode)}
                    onChange={(e) => setSaveWorldsWithCloud(e.target.checked)}
                  />
                  <span>
                    {tr(lang, {
                      ru: 'Также сохранить миры сборки в облако',
                      uk: 'Також зберегти світи збірки у хмару',
                      en: 'Also back up worlds from this build to cloud'
                    })}
                  </span>
                </label>
              )}
              <button
                type="button"
                className="panel"
                disabled={!hasCloudSync || Boolean(deleteBusyMode)}
                onClick={async () => {
                  setDeleteBusyMode('cloud');
                  try {
                    const res = await onDeleteInstance(deleteChoiceInst.id, 'cloud', saveWorldsWithCloud);
                    if (res !== false) setDeleteChoiceInst(null);
                  } finally {
                    setDeleteBusyMode(null);
                  }
                }}
                style={{
                  textAlign: 'left',
                  padding: '14px 16px',
                  borderRadius: 12,
                  cursor: hasCloudSync && !deleteBusyMode ? 'pointer' : 'not-allowed',
                  opacity: hasCloudSync ? 1 : 0.55,
                  border: '1px solid color-mix(in srgb, var(--lime) 42%, transparent)',
                  background: 'color-mix(in srgb, var(--lime) 9%, var(--bg-surface))'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14, color: 'var(--lime)' }}>
                    <Cloud size={16} />
                    <span>
                      {deleteBusyMode === 'cloud'
                        ? tr(lang, { ru: 'Сохраняем в облако и очищаем папку…', uk: 'Зберігаємо в хмару…', en: 'Saving to cloud…' })
                        : tr(lang, { ru: 'Сохранить в облако и удалить с ПК', uk: 'Зберегти в хмару та видалити з ПК', en: 'Save to Cloud & Delete from PC' })}
                    </span>
                  </div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 6, lineHeight: 1.45 }}>
                  {hasCloudSync
                    ? tr(lang, {
                        ru: 'Сохранит версию и список модов, шейдеров и ресурспаков (без ассетов Minecraft). Сторонние файлы не из Modrinth/CurseForge сохранятся целиком, а папка сборки удалится с диска.',
                        uk: 'Збереже версію та список модів, шейдерів і ресурспаків (без асетів Minecraft). Сторонні файли не з каталогу збережуться цілком, а тека збірки видалиться з диска.',
                        en: 'Saves version and mods/shaders/packs list (no Minecraft assets). Third-party files outside Modrinth/CurseForge are stored as files, and the instance folder is removed from disk.'
                      })
                    : tr(lang, {
                        ru: 'Подключите Google Drive в разделе Ree ID, чтобы сохранять сборки в облако.',
                        uk: 'Підключіть Google Drive у розділі Ree ID, щоб зберігати збірки в хмару.',
                        en: 'Connect Google Drive in Ree ID to save instances to the cloud.'
                      })}
                </div>
              </button>

              <button
                type="button"
                className="panel"
                disabled={Boolean(deleteBusyMode)}
                onClick={async () => {
                  setDeleteBusyMode('purge');
                  try {
                    const ok = await onDeleteInstance(deleteChoiceInst.id, 'purge');
                    if (ok !== false) setDeleteChoiceInst(null);
                  } finally {
                    setDeleteBusyMode(null);
                  }
                }}
                style={{
                  textAlign: 'left',
                  padding: '14px 16px',
                  borderRadius: 12,
                  cursor: deleteBusyMode ? 'not-allowed' : 'pointer',
                  border: '1px solid rgba(255, 77, 109, 0.42)',
                  background: 'color-mix(in srgb, #ff4d6d 9%, var(--bg-surface))'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14, color: 'var(--danger)' }}>
                  <Trash2 size={16} />
                  <span>
                    {deleteBusyMode === 'purge'
                      ? tr(lang, { ru: 'Удаляем с диска…', uk: 'Видаляємо з диска…', en: 'Deleting from disk…' })
                      : tr(lang, { ru: 'Удалить полностью', uk: 'Видалити повністю', en: 'Delete Permanently' })}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 6, lineHeight: 1.45 }}>
                  {tr(lang, {
                    ru: 'Безвозвратно удалит профиль из лаунчера и сотрёт всю папку сборки с компьютера (включая миры, моды и конфиги).',
                    uk: 'Безповоротно видалить профіль із лаунчера та зітре всю теку збірки з комп’ютера.',
                    en: 'Permanently removes the profile and deletes the entire instance folder from your PC.'
                  })}
                </div>
              </button>
            </div>

            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={Boolean(deleteBusyMode)}
                onClick={() => setDeleteChoiceInst(null)}
              >
                {t(lang, 'cancelLaunch')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
