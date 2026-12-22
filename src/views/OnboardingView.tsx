import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  FileArchive,
  FolderOpen,
  HelpCircle,
  LogIn,
  Plus,
  Search,
  ShieldCheck,
  Sparkles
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
  LanguageCode,
  LauncherAccount,
  LauncherSettings,
  LauncherStats,
  LoaderCompat,
  LoaderType,
  LoaderVersionOption,
  MinecraftInstance,
  ModrinthHit,
  MojangVersion,
  ReceivedGift,
  ReeCoinsState,
  ReeIdProfile,
  SavedCape,
  SavedServer,
  SavedSkin
} from '../types/launcher';
import { LANGUAGES, t, tr } from '../lib/i18n';
import {
  authenticateElyBy,
  authenticateMicrosoft,
  fetchLoaderVersions,
  getAvailableLoaders,
  installCurseForgePackArchive,
  installMrpackArchive,
  resolveModrinthFile,
  searchCurseForge,
  searchModrinth
} from '../lib/bridge';
import { ReitLogo } from '../components/ReitLogo';
import { getTutorialSteps, HelpTopic, TutorialPreviewBox } from '../components/HelpFaqModal';
import { ThemeAppearanceControls } from '../components/ThemeAppearanceControls';
import { SkinEditorView } from './SkinEditorView';
import {
  getTilkaioLabel,
  PENGUIN_PET_SKINS_META,
  PenguinPetBadge,
  SEAL_PET_SKINS_META,
  SealPetBadge,
  TILKAIO_SKINS_META,
  TilkaioBadge
} from '../components/FunOverlay';
import { MicrosoftAuthSyncPayload } from './ReeIdView';
import { BedrockVersionItem } from '../types/launcher';

interface OnboardingViewProps {
  lang: LanguageCode;
  accounts: LauncherAccount[];
  activeAccount: LauncherAccount | undefined;
  instances: MinecraftInstance[];
  activeInstance: MinecraftInstance | undefined;
  savedSkins: SavedSkin[];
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
  reeId: ReeIdProfile | null;
  reeIdVault?: Record<string, ReeIdProfile>;
  versions: MojangVersion[];
  loaderCompat: LoaderCompat | null;
  settings: LauncherSettings;
  systemRamGb: number;
  supportsBedrock?: boolean;
  detectedJava: JavaRuntime[];
  onSetLanguage: (code: LanguageCode) => void;
  onAddAccount: (draft: Omit<LauncherAccount, 'id' | 'addedAt'>) => void;
  onCreateInstance: (
    draft: Omit<MinecraftInstance, 'id' | 'modsCount' | 'lastPlayed' | 'playTimeMinutes'>,
    explicitId?: string
  ) => void;
  onUpdateSettings: (next: LauncherSettings) => void;
  onUpdateReeId: (next: ReeIdProfile | null) => void;
  onApplyCloudBundle?: (bundle: CloudSyncBundle, accountKey?: string) => void;
  onMicrosoftAuthSuccess: (ms: MicrosoftAuthSyncPayload) => void;
  onElyByAuthSuccess?: (ely: { username: string; uuid: string; accessToken: string; clientToken: string }) => void;
  onSaveSkin: (skin: Omit<SavedSkin, 'id' | 'createdAt'>) => void;
  onDeleteSavedSkin: (id: string) => void;
  onApplySkinToAccount: (accountId: string, dataUrl: string, skinName?: string, capeId?: string) => void;
  onDetectJava: () => void;
  onOpenHelpFaq: (topic: HelpTopic) => void;
  onComplete: () => void;
}

type ObStep = 0 | 1 | 2 | 3 | 4 | 5 | 6;
const STEP_TOPICS: HelpTopic[] = ['language', 'appearance', 'account', 'build', 'skins', 'fun', 'tutorial'];

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  lang,
  accounts,
  activeAccount,
  instances,
  savedSkins,
  versions,
  loaderCompat,
  settings,
  systemRamGb,
  supportsBedrock = true,
  onSetLanguage,
  onAddAccount,
  onCreateInstance,
  onUpdateSettings,
  onMicrosoftAuthSuccess,
  onElyByAuthSuccess,
  onSaveSkin,
  onDeleteSavedSkin,
  onApplySkinToAccount,
  onOpenHelpFaq,
  onComplete
}) => {
  const [step, setStep] = useState<ObStep>(0);
  const [obTutIdx, setObTutIdx] = useState(0);

  // Account step state (step 2)
  const [authMode, setAuthMode] = useState<'offline' | 'elyby' | 'microsoft'>('offline');
  const [nickname, setNickname] = useState('');
  const [elyUser, setElyUser] = useState('');
  const [elyPass, setElyPass] = useState('');
  const [elyTotp, setElyTotp] = useState('');
  const [elyNeeds2fa, setElyNeeds2fa] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  // First build step state (step 3)
  const [buildMode, setBuildMode] = useState<'custom' | 'modpack' | 'import'>('custom');
  const [buildEdition, setBuildEdition] = useState<'java' | 'horizon' | 'bedrock'>('java');
  const [buildName, setBuildName] = useState('');
  const [buildVersion, setBuildVersion] = useState('1.21.4');
  const [versionKind, setVersionKind] = useState<'release' | 'snapshot' | 'old_beta' | 'old_alpha' | 'all'>('release');
  const [versionSearch, setVersionSearch] = useState('');
  const [buildLoader, setBuildLoader] = useState<LoaderType>('fabric');
  const [loaderVersions, setLoaderVersions] = useState<LoaderVersionOption[]>([]);
  const [selectedLoaderVersion, setSelectedLoaderVersion] = useState('');
  const [loadingLoaders, setLoadingLoaders] = useState(false);
  const [bedrockVersions, setBedrockVersions] = useState<BedrockVersionItem[]>([
    { id: '1.21.114.1', uuid: '3738c248-0603-4560-abf4-fdd66e7cd852', type: 'release' },
    { id: '1.21.111.1', uuid: '85aed8c1-14a5-4f3f-8a66-66e86c29e588', type: 'release' },
    { id: '1.21.120.20', uuid: 'c1872dc3-ddf8-4a91-844b-8dca1b681324', type: 'preview' }
  ]);
  const [selectedBedrockVersion, setSelectedBedrockVersion] = useState('1.21.114.1');
  const [buildDraftDirty, setBuildDraftDirty] = useState(false);
  const savedOnNextRef = useRef(false);

  // Modrinth / CurseForge modpack search
  const [packSource, setPackSource] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [packQuery, setPackQuery] = useState('');
  const [packHits, setPackHits] = useState<ModrinthHit[]>([]);
  const [packsLoading, setPacksLoading] = useState(false);
  const [installingPackId, setInstallingPackId] = useState<string | null>(null);
  const [importingLocal, setImportingLocal] = useState(false);

  const filteredVersions = useMemo(() => {
    const q = versionSearch.trim().toLowerCase();
    return versions.filter((v) => {
      if (versionKind !== 'all' && v.type !== versionKind) return false;
      if (q && !v.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [versions, versionKind, versionSearch]);

  const availableLoaders = useMemo(
    () =>
      getAvailableLoaders(buildVersion, loaderCompat).filter(
        (l): l is Exclude<LoaderType, 'bedrock' | 'horizon'> => l !== 'bedrock' && l !== 'horizon'
      ),
    [buildVersion, loaderCompat]
  );

  useEffect(() => {
    if (buildEdition === 'java' && !availableLoaders.some((l) => l === buildLoader)) {
      setBuildLoader('vanilla');
    }
  }, [buildEdition, availableLoaders, buildLoader]);

  useEffect(() => {
    if (!supportsBedrock && buildEdition === 'bedrock') {
      setBuildEdition('java');
    }
  }, [supportsBedrock, buildEdition]);

  useEffect(() => {
    if (step !== 3 || buildEdition !== 'bedrock') return;
    let alive = true;
    (window.obsidianAPI?.bedrock?.fetchVersions?.() || Promise.resolve([]))
      .then((list: BedrockVersionItem[]) => {
        if (!alive || !Array.isArray(list) || list.length === 0) return;
        setBedrockVersions(list);
        const rel = list.find((v) => v.type === 'release') || list[0];
        if (rel?.id) setSelectedBedrockVersion((prev) => (list.some((x) => x.id === prev) ? prev : rel.id));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [step, buildEdition]);

  useEffect(() => {
    if (filteredVersions.length > 0 && !filteredVersions.some((v) => v.id === buildVersion)) {
      setBuildVersion(filteredVersions[0].id);
    }
  }, [filteredVersions]);

  useEffect(() => {
    if (step !== 3 || buildMode !== 'custom') return;
    if (buildEdition === 'bedrock' || (buildEdition === 'java' && buildLoader === 'vanilla')) {
      setLoaderVersions([]);
      setSelectedLoaderVersion('');
      setLoadingLoaders(false);
      return;
    }
    if (buildEdition === 'horizon') {
      let alive = true;
      setLoadingLoaders(true);
      (window.obsidianAPI?.horizon?.fetchReleases?.(settings.gameDir) || Promise.resolve([]))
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
    let alive = true;
    setLoadingLoaders(true);
    fetchLoaderVersions(buildLoader, buildVersion)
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
  }, [step, buildMode, buildEdition, buildLoader, buildVersion, settings.gameDir]);

  const modpackSearchSeqRef = useRef(0);
  const runModpackSearch = async () => {
    const seq = ++modpackSearchSeqRef.current;
    setPacksLoading(true);
    try {
      const results =
        packSource === 'curseforge'
          ? await searchCurseForge({ query: packQuery, projectType: 'modpack' })
          : await searchModrinth({ query: packQuery, projectType: 'modpack' });
      if (seq !== modpackSearchSeqRef.current) return;
      setPackHits(results);
    } catch (err) {
      if (seq !== modpackSearchSeqRef.current) return;
      toast.error(err instanceof Error ? err.message : `${packSource === 'curseforge' ? 'CurseForge' : 'Modrinth'} error`);
    } finally {
      if (seq === modpackSearchSeqRef.current) setPacksLoading(false);
    }
  };

  useEffect(() => {
    if (step === 3 && buildMode === 'modpack') {
      setPackHits([]);
      runModpackSearch();
    }
  }, [step, buildMode, packSource]);

  const handleAddOffline = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nickname.trim();
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(clean)) {
      toast.error('3–16: a-z, 0-9, _');
      return;
    }
    onAddAccount({ username: clean, type: 'offline', skinDataUrl: null });
    setNickname('');
    setStep(3);
  };

  const handleElyLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!elyUser.trim() || !elyPass) return;
    setAuthBusy(true);
    try {
      const res = await authenticateElyBy({
        username: elyUser.trim(),
        password: elyPass,
        totp: elyNeeds2fa ? elyTotp.trim() : undefined
      });
      if (!res.ok) {
        if (res.needs2fa) setElyNeeds2fa(true);
        else toast.error(res.error || 'Ely.by login failed');
        return;
      }
      if (onElyByAuthSuccess) {
        onElyByAuthSuccess({
          username: res.username || elyUser.trim(),
          uuid: res.uuid || '',
          accessToken: res.accessToken || '',
          clientToken: res.clientToken || ''
        });
      } else {
        onAddAccount({
          username: res.username || elyUser.trim(),
          type: 'elyby',
          uuid: res.uuid,
          accessToken: res.accessToken,
          clientToken: res.clientToken,
          skinDataUrl: null
        });
      }
      setElyPass('');
      setElyTotp('');
      setStep(3);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Ely.by login failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleMsLogin = async () => {
    setAuthBusy(true);
    try {
      const res = await authenticateMicrosoft();
      if (!res.ok) {
        if (!res.cancelled) {
          toast.error(res.error || 'Microsoft login failed');
        }
        return;
      }
      onMicrosoftAuthSuccess({
        username: res.username || 'Player',
        uuid: res.uuid || '',
        mclcAuth: res.mclcAuth,
        refreshToken: res.refreshToken
      });
      setElyPass('');
      setElyTotp('');
      setStep(3);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Microsoft login failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const saveCustomBuildFromDraft = () => {
    const finalLoader: LoaderType =
      buildEdition === 'horizon' ? 'horizon' : buildEdition === 'bedrock' ? 'bedrock' : buildLoader;
    const effectiveVer =
      buildEdition === 'horizon'
        ? '26.3'
        : buildEdition === 'bedrock'
          ? selectedBedrockVersion || '1.21.114.1'
          : buildVersion;
    const matched = versions.find((v) => v.id === effectiveVer);
    const defaultLabel =
      finalLoader === 'horizon'
        ? `Horizon Rust ${effectiveVer}`
        : finalLoader === 'bedrock'
          ? `Bedrock ${effectiveVer}`
          : finalLoader === 'vanilla'
            ? `Minecraft ${effectiveVer}`
            : `${finalLoader.toUpperCase()} ${effectiveVer}`;
    const finalName = buildName.trim() || defaultLabel;
    onCreateInstance({
      name: finalName,
      version: effectiveVer,
      versionType: matched?.type || 'release',
      loader: finalLoader,
      loaderVersion:
        finalLoader === 'vanilla' || finalLoader === 'bedrock'
          ? undefined
          : selectedLoaderVersion || undefined,
      ramMb: settings.defaultRamMb,
      width: settings.resolutionWidth,
      height: settings.resolutionHeight,
      jvmArgs: '',
      ...(finalLoader === 'bedrock' ? { bedrockMode: 'official' as const } : {})
    });
    savedOnNextRef.current = true;
    setBuildDraftDirty(false);
  };

  const handleCreateCustomBuild = (e: React.FormEvent) => {
    e.preventDefault();
    saveCustomBuildFromDraft();
    setStep(4);
  };

  const handleInstallPack = async (hit: ModrinthHit) => {
    setInstallingPackId(hit.project_id);
    try {
      const instanceId = `pack-${hit.slug}-${Date.now().toString(36)}`;
      if (hit.source === 'curseforge') {
        if (!hit.directDownloadUrl) {
          toast.error('CurseForge archive URL missing');
          return;
        }
        const res = await installCurseForgePackArchive({
          url: hit.directDownloadUrl,
          instanceId,
          gameDir: settings.gameDir
        });
        if (!res.ok) throw new Error(res.error || 'CurseForge pack install failed');
        onCreateInstance(
          {
            name: hit.title,
            version: res.version || '1.20.1',
            versionType: 'release',
            loader: res.loader || 'forge',
            loaderVersion: res.loaderVersion || undefined,
            ramMb: settings.defaultRamMb,
            width: settings.resolutionWidth,
            height: settings.resolutionHeight,
            jvmArgs: ''
          },
          instanceId
        );
        setStep(4);
        return;
      }

      const file = await resolveModrinthFile(hit.project_id);
      if (!file) {
        toast.error('No .mrpack found');
        return;
      }
      const res = await installMrpackArchive({
        url: file.url,
        instanceId,
        gameDir: settings.gameDir
      });
      onCreateInstance(
        {
          name: hit.title,
          version: res.version,
          versionType: 'release',
          loader: res.loader,
          loaderVersion: res.loaderVersion || undefined,
          ramMb: settings.defaultRamMb,
          width: settings.resolutionWidth,
          height: settings.resolutionHeight,
          jvmArgs: ''
        },
        instanceId
      );
      setStep(4);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Install failed');
    } finally {
      setInstallingPackId(null);
    }
  };

  const handleImportArchive = async () => {
    if (!window.obsidianAPI) return;
    const localPath = await window.obsidianAPI.system.pickAnyArchive();
    if (!localPath) return;
    setImportingLocal(true);
    try {
      const instanceId = `imp-${Date.now().toString(36)}`;
      const res = await window.obsidianAPI.tools.importBundle({
        archivePath: localPath,
        instanceId,
        gameDir: settings.gameDir
      });
      if (!res.ok) throw new Error(res.error || 'Import failed');
      onCreateInstance(
        {
          name: res.name || 'Imported Build',
          version: res.version || '1.21.1',
          versionType: 'release',
          loader: res.loader || 'vanilla',
          loaderVersion: res.loaderVersion || undefined,
          ramMb: settings.defaultRamMb,
          width: settings.resolutionWidth,
          height: settings.resolutionHeight,
          jvmArgs: ''
        },
        instanceId
      );
      setStep(4);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImportingLocal(false);
    }
  };

  const stepsMeta: {
    id: ObStep;
    label: string;
    title: string;
    sub: string;
    skippable: boolean;
    done: boolean;
  }[] = [
    { id: 0, label: t(lang, 'obStepLang'), title: t(lang, 'obTitleLang'), sub: t(lang, 'obSubLang'), skippable: false, done: step > 0 },
    {
      id: 1,
      label: tr(lang, { ru: 'Оформление', uk: 'Оформлення', en: 'Appearance' }),
      title: tr(lang, { ru: 'Оформление и тема Reit', uk: 'Оформлення та тема Reit', en: 'Theme & Accent Palette' }),
      sub: tr(lang, {
        ru: 'Выберите поверхность окна и фирменную палитру или задайте свои цвета.',
        uk: 'Оберіть поверхню вікна та фірмову палітру або власні кольори.',
        en: 'Choose surface theme and accent colors — presets or your own custom palette.'
      }),
      skippable: true,
      done: step > 1
    },
    { id: 2, label: t(lang, 'obStepAccount'), title: t(lang, 'obTitleAccount'), sub: t(lang, 'obSubAccount'), skippable: false, done: accounts.length > 0 },
    { id: 3, label: t(lang, 'obStepBuild'), title: t(lang, 'obTitleBuild'), sub: t(lang, 'obSubBuild'), skippable: true, done: instances.length > 0 },
    { id: 4, label: t(lang, 'obStepSkins'), title: t(lang, 'obTitleSkins'), sub: t(lang, 'obSubSkins'), skippable: true, done: savedSkins.length > 0 || step > 4 },
    { id: 5, label: t(lang, 'obStepFun'), title: t(lang, 'obTitleFun'), sub: t(lang, 'obSubFun'), skippable: true, done: step > 5 },
    { id: 6, label: t(lang, 'obStepTutorial'), title: t(lang, 'obTitleTutorial'), sub: t(lang, 'obSubTutorial'), skippable: true, done: false }
  ];

  const cur = stepsMeta[step];
  const fun = settings.fun;

  const canGoNext = () => {
    if (step === 2) return accounts.length > 0;
    return true;
  };

  const goNext = () => {
    if (step === 2 && accounts.length === 0) {
      toast.warning(t(lang, 'obNeedAccount'));
      return;
    }
    if (step === 3 && buildMode === 'custom' && (!savedOnNextRef.current || buildDraftDirty) && (instances.length === 0 || buildDraftDirty)) {
      saveCustomBuildFromDraft();
    }
    if (step < 6) setStep((step + 1) as ObStep);
    else onComplete();
  };

  return (
    <div className="onboarding-shell">
      {/* Left Vertical Rail — eliminates void on wide screens */}
      <aside className="onboarding-rail">
        <div className="onboarding-rail-top">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <ReitLogo size={38} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Reit Launcher</div>
              <div className="panel-meta tabular">{step + 1} / 7</div>
            </div>
          </div>

          <div className="onboarding-rail-list">
            {stepsMeta.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`ob-rail-item ${step === s.id ? 'active' : ''} ${s.done && step !== s.id ? 'done' : ''}`}
                onClick={() => {
                  if (s.id <= step || (s.id > 2 ? accounts.length > 0 : true)) {
                    setStep(s.id);
                  }
                }}
              >
                <span className="ob-rail-num">{s.done && step !== s.id ? <Check size={12} /> : s.id + 1}</span>
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Fluid Workspace */}
      <main className="onboarding-stage">
        <div className="onboarding-stage-head">
          <div>
            <h1 className="page-title">{cur.title}</h1>
            <p className="page-subtitle">{cur.sub}</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onOpenHelpFaq(STEP_TOPICS[step])}
          >
            <HelpCircle size={15} style={{ color: 'var(--lime)' }} />
            <span>
              {lang === 'uk' ? 'Допомога по розділу' : lang === 'ru' ? 'Помощь по разделу' : 'Section Help'}
            </span>
          </button>
        </div>

        <section className="panel ob-stage-card">
          {/* STEP 0: Language */}
          {step === 0 && (
            <div className="ob-step-pane" style={{ gap: 16 }}>
              <div className="lang-grid-wide">
                {LANGUAGES.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    className={`lang-card ${lang === item.code ? 'selected' : ''}`}
                    onClick={() => onSetLanguage(item.code)}
                  >
                    <span style={{ fontWeight: 600, fontSize: 15 }}>{item.nativeName}</span>
                    <span className="spec-chip tabular">{item.region}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* STEP 1: Dedicated Appearance & Colors Step */}
          {step === 1 && (
            <div className="ob-step-pane" style={{ gap: 14 }}>
              <div className="panel" style={{ padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <ThemeAppearanceControls
                  lang={lang}
                  settings={settings}
                  onUpdateSettings={onUpdateSettings}
                  stacked
                />
              </div>
            </div>
          )}

          {/* STEP 2: Mandatory Game Account */}
          {step === 2 && (
            <div className="ob-step-pane">
              <div className="segmented">
                <button type="button" className={`seg-btn ${authMode === 'offline' ? 'active' : ''}`} onClick={() => setAuthMode('offline')}>
                  {t(lang, 'offlineTag')}
                </button>
                <button type="button" className={`seg-btn ${authMode === 'elyby' ? 'active' : ''}`} onClick={() => setAuthMode('elyby')}>
                  Ely.by
                </button>
                <button type="button" className={`seg-btn ${authMode === 'microsoft' ? 'active' : ''}`} onClick={() => setAuthMode('microsoft')}>
                  Microsoft
                </button>
              </div>

              {authMode === 'offline' && (
                <form className="field-row" onSubmit={handleAddOffline}>
                  <input
                    className="input"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder={t(lang, 'nicknamePlaceholder')}
                    autoFocus
                  />
                  <button type="submit" className="btn btn-primary">
                    <Plus size={14} />
                    <span>{t(lang, 'createAccount')}</span>
                  </button>
                </form>
              )}

              {authMode === 'elyby' && (
                <form className="row-list" onSubmit={handleElyLogin}>
                  <div className="field-row">
                    <input className="input" value={elyUser} onChange={(e) => setElyUser(e.target.value)} placeholder="Ely.by login" required />
                    <input type="password" className="input" value={elyPass} onChange={(e) => setElyPass(e.target.value)} placeholder="Password" required />
                    {elyNeeds2fa && <input className="input" value={elyTotp} onChange={(e) => setElyTotp(e.target.value)} placeholder="2FA" />}
                    <button type="submit" className="btn btn-primary" disabled={authBusy}>
                      <LogIn size={14} />
                      <span>Ely.by</span>
                    </button>
                  </div>
                </form>
              )}

              {authMode === 'microsoft' && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'var(--ink-secondary)' }}>
                    {lang === 'uk'
                      ? 'Офіційний вхід Microsoft (ліцензія)'
                      : lang === 'ru'
                        ? 'Официальный вход Microsoft (лицензия)'
                        : 'Official Microsoft Sign-In'}
                  </span>
                  <button type="button" className="btn btn-primary" disabled={authBusy} onClick={handleMsLogin}>
                    <ShieldCheck size={14} />
                    <span>Microsoft</span>
                  </button>
                </div>
              )}

              {accounts.length > 0 && (
                <div className="row-list">
                  {accounts.map((acc) => {
                    const needsConfirm = acc.type === 'microsoft' && !acc.mclcAuth && !acc.refreshToken;
                    return (
                      <div key={acc.id} className="instance-row selected" style={{ cursor: 'default', gap: 10 }}>
                        <span className="instance-title">
                          {acc.username} ({acc.type === 'microsoft' ? 'Microsoft' : acc.type === 'elyby' ? 'Ely.by' : t(lang, 'offlineShort')})
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          {needsConfirm && (
                            <span className="panel-meta" style={{ fontSize: 11.5 }}>
                              {tr(lang, {
                                ru: 'Восстановлен из Ree ID',
                                uk: 'Відновлено з Ree ID',
                                en: 'Synced from Ree ID'
                              })}
                            </span>
                          )}
                          <span className="spec-chip lime">OK</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: First Build (Skippable, Java + Horizon Rust + Bedrock; auto-saves on Next) */}
          {step === 3 && (
            <div className="ob-step-pane">
              <div className="segmented">
                <button type="button" className={`seg-btn ${buildMode === 'custom' ? 'active' : ''}`} onClick={() => setBuildMode('custom')}>
                  {t(lang, 'newBuild')}
                </button>
                <button type="button" className={`seg-btn ${buildMode === 'modpack' ? 'active' : ''}`} onClick={() => setBuildMode('modpack')}>
                  Modrinth / CurseForge
                </button>
                <button type="button" className={`seg-btn ${buildMode === 'import' ? 'active' : ''}`} onClick={() => setBuildMode('import')}>
                  {tr(lang, {
                    ru: 'Импорт (.mrpack / папка)',
                    uk: 'Імпорт (.mrpack / папка)',
                    en: 'Import (.mrpack / folder)'
                  })}
                </button>
              </div>

              {buildMode === 'custom' && (
                <form onSubmit={handleCreateCustomBuild} className="row-list" style={{ gap: 12 }}>
                  <input
                    className="input"
                    value={buildName}
                    onChange={(e) => {
                      setBuildName(e.target.value);
                      setBuildDraftDirty(true);
                    }}
                    placeholder={t(lang, 'buildNameLabel')}
                  />

                  <div className="segmented" style={{ width: '100%' }}>
                    <button
                      type="button"
                      className={`seg-btn ${buildEdition === 'java' ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => {
                        setBuildEdition('java');
                        setBuildDraftDirty(true);
                      }}
                    >
                      Java
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${buildEdition === 'horizon' ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      onClick={() => {
                        setBuildEdition('horizon');
                        setBuildDraftDirty(true);
                      }}
                    >
                      Horizon (Rust)
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${buildEdition === 'bedrock' ? 'active' : ''}`}
                      style={{ flex: 1 }}
                      disabled={!supportsBedrock}
                      title={!supportsBedrock ? tr(lang, { ru: 'Bedrock доступен только на Windows 10/11', uk: 'Bedrock доступний лише на Windows 10/11', en: 'Bedrock requires Windows 10/11' }) : undefined}
                      onClick={() => {
                        setBuildEdition('bedrock');
                        setBuildDraftDirty(true);
                      }}
                    >
                      Bedrock
                    </button>
                  </div>

                  {buildEdition === 'java' && (
                    <>
                      <div className="field-row">
                        <div className="search-box" style={{ flex: 1, maxWidth: 'none' }}>
                          <Search size={15} className="search-icon" />
                          <input
                            className="input"
                            value={versionSearch}
                            onChange={(e) => setVersionSearch(e.target.value)}
                            placeholder={t(lang, 'searchVersionsPlaceholder')}
                          />
                        </div>
                        <select
                          className="select"
                          style={{ width: 140 }}
                          value={versionKind}
                          onChange={(e) => setVersionKind(e.target.value as typeof versionKind)}
                        >
                          <option value="release">Release</option>
                          <option value="snapshot">Snapshot</option>
                          <option value="all">All</option>
                        </select>
                      </div>

                      <select
                        className="select"
                        value={buildVersion}
                        onChange={(e) => {
                          setBuildVersion(e.target.value);
                          setBuildDraftDirty(true);
                        }}
                      >
                        {filteredVersions.map((v) => (
                          <option key={v.id} value={v.id}>{v.id} ({v.type})</option>
                        ))}
                      </select>

                      <div className="segmented" style={{ width: '100%' }}>
                        {availableLoaders.map((ld) => (
                          <button
                            key={ld}
                            type="button"
                            className={`seg-btn ${buildLoader === ld ? 'active' : ''}`}
                            style={{ flex: 1 }}
                            onClick={() => {
                              setBuildLoader(ld);
                              setBuildDraftDirty(true);
                            }}
                          >
                            {ld === 'neoforge' ? 'NeoForge' : ld.charAt(0).toUpperCase() + ld.slice(1)}
                          </button>
                        ))}
                      </div>

                      {buildLoader !== 'vanilla' && (
                        <select
                          className="select"
                          value={selectedLoaderVersion}
                          onChange={(e) => {
                            setSelectedLoaderVersion(e.target.value);
                            setBuildDraftDirty(true);
                          }}
                          disabled={loadingLoaders}
                        >
                          {loaderVersions.map((lv) => (
                            <option key={lv.version} value={lv.version}>{lv.version}</option>
                          ))}
                        </select>
                      )}
                    </>
                  )}

                  {buildEdition === 'horizon' && (
                    <div className="row-list" style={{ gap: 10 }}>
                      <div className="instance-row" style={{ cursor: 'default' }}>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600 }}>Minecraft 26.3 (Horizon Rust Engine)</div>
                          <div className="panel-meta" style={{ fontSize: 11.5 }}>
                            {tr(lang, {
                              ru: 'Нативный Rust-клиент с автоматической загрузкой при первом запуске.',
                              uk: 'Нативний Rust-клієнт з автоматичним завантаженням при першому запуску.',
                              en: 'Native Rust client — downloaded automatically on first Play.'
                            })}
                          </div>
                        </div>
                      </div>
                      <select
                        className="select"
                        value={selectedLoaderVersion}
                        onChange={(e) => {
                          setSelectedLoaderVersion(e.target.value);
                          setBuildDraftDirty(true);
                        }}
                        disabled={loadingLoaders}
                      >
                        {loaderVersions.map((lv) => (
                          <option key={lv.version} value={lv.version}>{lv.version}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {buildEdition === 'bedrock' && (
                    <div className="row-list" style={{ gap: 10 }}>
                      <select
                        className="select"
                        value={selectedBedrockVersion}
                        onChange={(e) => {
                          setSelectedBedrockVersion(e.target.value);
                          setBuildDraftDirty(true);
                        }}
                      >
                        {bedrockVersions.map((bv) => (
                          <option key={bv.id} value={bv.id}>
                            {bv.id} ({bv.type})
                          </option>
                        ))}
                      </select>
                      <div className="panel-meta" style={{ fontSize: 12 }}>
                        {tr(lang, {
                          ru: 'Bedrock сохранится как профиль. Загрузка и запуск — прямо с главной страницы.',
                          uk: 'Bedrock збережеться як профіль. Завантаження й запуск — прямо з головної.',
                          en: 'Bedrock profile will be created and ready to launch from Home.'
                        })}
                      </div>
                    </div>
                  )}

                  <div className="panel-meta" style={{ fontSize: 12, textAlign: 'right' }}>
                    {tr(lang, {
                      ru: 'Нажмите «Далее» — сборка сохранится автоматически.',
                      uk: 'Натисніть «Далі» — збірка збережеться автоматично.',
                      en: 'Press Next to save this profile automatically.'
                    })}
                  </div>
                </form>
              )}

              {buildMode === 'modpack' && (
                <div className="row-list" style={{ gap: 10, minHeight: 0, flex: 1 }}>
                  <div className="field-row" style={{ flexWrap: 'wrap' }}>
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
                        className="input"
                        value={packQuery}
                        onChange={(e) => setPackQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            runModpackSearch();
                          }
                        }}
                        placeholder={t(lang, 'searchVersionsPlaceholder')}
                      />
                    </div>
                    <button type="button" className="btn btn-secondary" onClick={runModpackSearch}>
                      <Search size={14} />
                    </button>
                  </div>
                  <div className="row-list" style={{ maxHeight: 280, overflowY: 'auto', paddingRight: 2 }}>
                    {packsLoading ? (
                      <div className="panel-meta">…</div>
                    ) : packHits.length === 0 ? (
                      <div className="panel-meta" style={{ padding: 8 }}>
                        {tr(lang, {
                          ru: 'Ничего не найдено по запросу.',
                          uk: 'Нічого не знайдено за запитом.',
                          en: 'No modpacks found.'
                        })}
                      </div>
                    ) : (
                      packHits.map((hit) => (
                        <div key={hit.project_id} className="mod-row" style={{ padding: '8px 12px' }}>
                          {hit.icon_url ? (
                            <img src={hit.icon_url} alt={hit.title} className="mod-icon" />
                          ) : (
                            <div className="mod-icon" />
                          )}
                          <div className="mod-info">
                            <div className="mod-title">{hit.title}</div>
                            <p className="mod-desc">{hit.description}</p>
                          </div>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={installingPackId === hit.project_id}
                            onClick={() => handleInstallPack(hit)}
                          >
                            <Download size={13} />
                            <span>{installingPackId === hit.project_id ? '…' : t(lang, 'install')}</span>
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {buildMode === 'import' && (
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-primary" disabled={importingLocal} onClick={handleImportArchive}>
                    <FileArchive size={14} />
                    <span>
                      {tr(lang, {
                        ru: 'Архив (.mrpack / .zip)',
                        uk: 'Архів (.mrpack / .zip)',
                        en: 'Archive (.mrpack / .zip)'
                      })}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={importingLocal}
                    onClick={async () => {
                      const folder = await window.obsidianAPI?.system.pickDir();
                      if (!folder) return;
                      setImportingLocal(true);
                      try {
                        const id = `imp-${Date.now().toString(36)}`;
                        const res = await window.obsidianAPI?.tools.importBundle({ folderPath: folder, instanceId: id, gameDir: settings.gameDir });
                        if (res?.ok) {
                          onCreateInstance(
                            {
                              name: res.name || 'Imported Build',
                              version: res.version || '1.21.4',
                              loader: res.loader || 'vanilla',
                              ...(res.loaderVersion ? { loaderVersion: res.loaderVersion } : {}),
                              ramMb: settings.defaultRamMb,
                              width: settings.resolutionWidth,
                              height: settings.resolutionHeight,
                              jvmArgs: ''
                            },
                            id
                          );
                          setStep(4);
                        } else if (res?.error) {
                          toast.error(res.error);
                        }
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Import failed');
                      } finally {
                        setImportingLocal(false);
                      }
                    }}
                  >
                    <FolderOpen size={14} />
                    <span>
                      {tr(lang, {
                        ru: 'Готовая папка сборки',
                        uk: 'Готова папка збірки',
                        en: 'Existing Game Folder'
                      })}
                    </span>
                  </button>
                </div>
              )}

              <div className="panel" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10, marginTop: 4 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="field-label">{tr(lang, { ru: 'Оперативная память для Minecraft', uk: 'Оперативна памʼять для Minecraft', en: 'Allocated RAM for Minecraft' })}</span>
                  <span className="spec-chip lime tabular">{(settings.defaultRamMb / 1024).toFixed(1)} GB</span>
                </div>
                <input
                  type="range"
                  min={1024}
                  max={Math.max(4096, Math.min(16384, systemRamGb * 1024 - 1024))}
                  step={512}
                  value={settings.defaultRamMb}
                  onChange={(e) => onUpdateSettings({ ...settings, defaultRamMb: Number(e.target.value) })}
                />
                <div className="switch-row" style={{ padding: 0 }}>
                  <span className="field-label" style={{ fontSize: 12.5 }}>
                    {tr(lang, {
                      ru: 'Переносить графику, язык и FOV между сборками',
                      uk: 'Переносити графіку, мову та FOV між збірками',
                      en: 'Sync graphics, language & FOV across builds'
                    })}
                  </span>
                  <button
                    type="button"
                    className={`switch ${settings.syncGameOptions ? 'on' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, syncGameOptions: !settings.syncGameOptions })}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Built-in Skin Editor (Skippable) */}
          {step === 4 && (
            <div className="ob-step-pane">
              <SkinEditorView
                compact
                accounts={accounts}
                activeAccount={activeAccount}
                savedSkins={savedSkins}
                lang={lang}
                onSaveSkin={onSaveSkin}
                onDeleteSavedSkin={onDeleteSavedSkin}
                onApplySkinToAccount={onApplySkinToAccount}
              />
            </div>
          )}

          {/* STEP 5: Смешнявки (Skippable) */}
          {step === 5 && (
            <div className="ob-step-pane" style={{ gap: 12 }}>
              <div className="switch-row">
                <div className="field-label">
                  <Sparkles size={15} style={{ color: 'var(--violet)', marginRight: 6 }} />
                  {tr(lang, {
                    ru: 'Бегающие тюленчики (ещё милее!)',
                    uk: 'Тюленчики, що бігають',
                    en: 'Cute Running Seals'
                  })}
                </div>
                <button
                  type="button"
                  className={`switch ${fun.sealsEnabled ? 'on' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, fun: { ...fun, sealsEnabled: !fun.sealsEnabled } })}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="tilkaio-skins-grid">
                {SEAL_PET_SKINS_META.slice(0, 8).map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    className={`tilkaio-skin-card ${(fun.sealPetSkin || 'orig') === sk.id ? 'selected' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, fun: { ...fun, sealPetSkin: sk.id, sealsEnabled: true } })}
                  >
                    <SealPetBadge skin={sk.id} size={42} />
                    <span className="instance-title" style={{ fontSize: 12 }}>
                      {lang === 'uk' ? sk.labelUk : lang === 'ru' ? sk.labelRu : sk.labelEn}
                    </span>
                    <span className="panel-meta" style={{ fontSize: 11 }}>{sk.author}</span>
                  </button>
                ))}
              </div>

              <div className="switch-row">
                <div className="field-label">
                  <Sparkles size={15} style={{ color: 'var(--lime)', marginRight: 6 }} />
                  {tr(lang, {
                    ru: 'Бегающие тилкайо',
                    uk: 'Тілкайо, що бігають',
                    en: 'Running Tilkaio pets'
                  })}
                </div>
                <button
                  type="button"
                  className={`switch ${fun.tilkaioEnabled ? 'on' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, fun: { ...fun, tilkaioEnabled: !fun.tilkaioEnabled } })}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="tilkaio-skins-grid">
                {TILKAIO_SKINS_META.filter((sk) => sk.id !== 'custom').slice(0, 6).map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    className={`tilkaio-skin-card ${fun.tilkaioSkin === sk.id ? 'selected' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, fun: { ...fun, tilkaioSkin: sk.id, tilkaioEnabled: true } })}
                  >
                    <TilkaioBadge skin={sk.id} size={40} />
                    <span className="instance-title" style={{ fontSize: 12 }}>{getTilkaioLabel(sk, lang)}</span>
                    <span className="panel-meta" style={{ fontSize: 11 }}>{sk.author}</span>
                  </button>
                ))}
              </div>

              <div className="switch-row">
                <div className="field-label">
                  <Sparkles size={15} style={{ color: 'var(--lime)', marginRight: 6 }} />
                  {tr(lang, {
                    ru: 'Бегающие пингвинчики',
                    uk: 'Пінгвінчики, що бігають',
                    en: 'Running Penguins'
                  })}
                </div>
                <button
                  type="button"
                  className={`switch ${fun.penguinsEnabled ? 'on' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, fun: { ...fun, penguinsEnabled: !fun.penguinsEnabled } })}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="tilkaio-skins-grid">
                {PENGUIN_PET_SKINS_META.filter((sk) => sk.id !== 'custom').map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    className={`tilkaio-skin-card ${(fun.penguinPetSkin || 'penguin_chick') === sk.id ? 'selected' : ''}`}
                    onClick={() => onUpdateSettings({ ...settings, fun: { ...fun, penguinPetSkin: sk.id, penguinsEnabled: true } })}
                  >
                    <PenguinPetBadge skin={sk.id} size={42} />
                    <span className="instance-title" style={{ fontSize: 12 }}>
                      {lang === 'uk' ? sk.labelUk : lang === 'ru' ? sk.labelRu : sk.labelEn}
                    </span>
                    <span className="panel-meta" style={{ fontSize: 11 }}>{sk.author}</span>
                  </button>
                ))}
              </div>

              <div className="switch-row">
                <div className="field-label">
                  {tr(lang, {
                    ru: 'Снег на окнах и кнопках',
                    uk: 'Сніг на вікнах і кнопках',
                    en: 'Interactive snowfall on UI'
                  })}
                </div>
                <button
                  type="button"
                  className={`switch ${fun.snowEnabled ? 'on' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, fun: { ...fun, snowEnabled: !fun.snowEnabled } })}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div className="switch-row">
                <div className="field-label">
                  {tr(lang, {
                    ru: 'Частицы портала и конфетти при клике',
                    uk: 'Частинки порталу та конфетті при кліку',
                    en: 'Portal particles & click confetti'
                  })}
                </div>
                <button
                  type="button"
                  className={`switch ${fun.portalParticles || fun.clickConfetti ? 'on' : ''}`}
                  onClick={() => {
                    const next = !(fun.portalParticles || fun.clickConfetti);
                    onUpdateSettings({ ...settings, fun: { ...fun, portalParticles: next, clickConfetti: next } });
                  }}
                >
                  <span className="switch-knob" />
                </button>
              </div>
            </div>
          )}

          {/* STEP 8: Interactive Illustrated Tutorial (Skippable) */}
          {step === 6 && (() => {
            const tutSteps = getTutorialSteps(lang);
            const curTut = tutSteps[obTutIdx] || tutSteps[0];
            return (
              <div className="ob-step-pane">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {tutSteps.map((st, idx) => (
                    <button
                      key={idx}
                      type="button"
                      className={`seg-btn ${obTutIdx === idx ? 'active' : ''}`}
                      style={{
                        border: obTutIdx === idx ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                        padding: '6px 10px',
                        fontSize: 12
                      }}
                      onClick={() => setObTutIdx(idx)}
                    >
                      {idx + 1}. {st.shortTab}
                    </button>
                  ))}
                </div>

                <div className="empty-state-box" style={{ gap: 10, padding: 18 }}>
                  <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--ink-primary)' }}>
                    {curTut.title}
                  </div>
                  <div className="spec-chip lime" style={{ alignSelf: 'flex-start' }}>
                    {curTut.where}
                  </div>
                  <TutorialPreviewBox diagramKey={curTut.diagramKey} lang={lang} />
                  <ol style={{ margin: '4px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--ink-secondary)', fontSize: 13 }}>
                    {curTut.steps.map((st, i) => (
                      <li key={i}>{st}</li>
                    ))}
                  </ol>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={obTutIdx === 0}
                    onClick={() => setObTutIdx((i) => Math.max(0, i - 1))}
                  >
                    <ArrowLeft size={14} />
                    <span>{t(lang, 'obBack')}</span>
                  </button>
                  <span className="panel-meta tabular">{obTutIdx + 1} / {tutSteps.length}</span>
                  <button
                    type="button"
                    className="btn btn-lime-soft"
                    onClick={() => {
                      if (obTutIdx < tutSteps.length - 1) setObTutIdx((i) => i + 1);
                      else onComplete();
                    }}
                  >
                    <span>{obTutIdx < tutSteps.length - 1 ? t(lang, 'obNext') : t(lang, 'obFinish')}</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            );
          })()}
        </section>

        {/* Bottom Wizard Navigation */}
        <footer className="onboarding-footer">
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={step === 0}
              onClick={() => setStep(Math.max(0, step - 1) as ObStep)}
            >
              <ArrowLeft size={14} />
              <span>{t(lang, 'obBack')}</span>
            </button>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            {cur.skippable && step < 6 && (
              <button type="button" className="btn btn-ghost" onClick={() => setStep((step + 1) as ObStep)}>
                <span>{t(lang, 'obSkip')}</span>
              </button>
            )}
            {step < 6 ? (
              <button type="button" className="btn btn-primary" disabled={!canGoNext()} onClick={goNext}>
                <span>{t(lang, 'obNext')}</span>
                <ArrowRight size={14} />
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={onComplete}>
                <span>{t(lang, 'obFinish')}</span>
                <ArrowRight size={14} />
              </button>
            )}
          </div>
        </footer>
      </main>
    </div>
  );
};
