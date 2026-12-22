import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Download,
  FolderOpen,
  Globe,
  HardDrive,
  Maximize2,
  Package,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Server,
  Settings2,
  Shield,
  Square,
  Terminal,
  Trash2,
  Upload,
  Users,
  Wifi
} from 'lucide-react';
import { toast } from 'sonner';
import {
  HostedServerProfile,
  InstalledMod,
  LanguageCode,
  LauncherAccount,
  MinecraftInstance,
  ModrinthHit,
  MojangVersion,
  SavedServer,
  ServerSoftware
} from '../types/launcher';
import { isHiddenSystemMod, installModToInstance, listInstanceMods, resolveCurseForgeFile, resolveModrinthFile, searchCurseForge, searchModrinth } from '../lib/bridge';
import { buildInstalledKeySet, isCatalogHitInstalled } from '../lib/catalogUtils';
import { useTranslatedDescriptions } from '../hooks/useTranslatedDescriptions';
import { t, tr } from '../lib/i18n';
import { HoldToDeleteButton } from '../components/HoldToDeleteButton';
import { FullscreenCatalogModal } from '../components/FullscreenCatalogModal';

interface ServersViewProps {
  servers: SavedServer[];
  hostedServers: HostedServerProfile[];
  activeHostedServerId: string | null;
  versions: MojangVersion[];
  systemRamGb: number;
  activeInstance: MinecraftInstance | undefined;
  instances?: MinecraftInstance[];
  activeAccount: LauncherAccount | undefined;
  gameDir: string;
  lang: LanguageCode;
  onAddServer: (server: Omit<SavedServer, 'id'>) => void;
  onDeleteServer: (id: string) => void;
  onSelectHostedServer: (id: string) => void;
  onCreateHostedServer: (draft: Omit<HostedServerProfile, 'id' | 'createdAt'>) => string;
  onUpdateHostedServer: (id: string, patch: Partial<HostedServerProfile>) => void;
  onDeleteHostedServer: (id: string) => void;
  onCreateInstance?: (
    draft: Omit<MinecraftInstance, 'id' | 'modsCount' | 'lastPlayed' | 'playTimeMinutes'>,
    explicitId?: string
  ) => void;
  onUpdateInstance?: (updated: MinecraftInstance) => void;
  onSelectInstance?: (id: string) => void;
  onJoinServer: (address: string, instanceId?: string) => void;
  onModsInstalled?: () => void;
  onServerHosted?: () => void;
}

type ServerStudioTab = 'console' | 'addons' | 'worlds' | 'settings' | 'players' | 'multiplayer';

const ENGINES: {
  id: ServerSoftware;
  name: string;
  kindRu: string;
  kindUk: string;
  kindEn: string;
  descRu: string;
  descUk: string;
  descEn: string;
}[] = [
  {
    id: 'paper',
    name: 'Paper',
    kindRu: 'Плагины (Spigot/Bukkit)',
    kindUk: 'Плагіни (Spigot/Bukkit)',
    kindEn: 'Plugins (Spigot/Bukkit)',
    descRu: 'Лучший выбор для серверов с плагинами, высокой TPS-оптимизацией и поддержкой 1.12–26.4.',
    descUk: 'Найкращий вибір для серверів із плагінами та високою оптимізацією TPS.',
    descEn: 'High-performance Spigot/Bukkit fork for plugins.'
  },
  {
    id: 'purpur',
    name: 'Purpur',
    kindRu: 'Плагины + кастомизация',
    kindUk: 'Плагіни + кастомізація',
    kindEn: 'Plugins + Extra Configs',
    descRu: 'Форк Paper с расширенными настройками геймплея и поддержкой всех плагинов.',
    descUk: 'Форк Paper із розширеними налаштуваннями геймплею та всіма плагінами.',
    descEn: 'Paper fork with deep gameplay tweaks and plugin support.'
  },
  {
    id: 'fabric',
    name: 'Fabric',
    kindRu: 'Моды (Fabric)',
    kindUk: 'Моди (Fabric)',
    kindEn: 'Mods (Fabric)',
    descRu: 'Лёгкий и быстрый сервер под современные моды Fabric (Simple Voice Chat, Lithium и др.).',
    descUk: 'Легкий і швидкий сервер під сучасні моди Fabric.',
    descEn: 'Lightweight modded server for Fabric mods.'
  },
  {
    id: 'forge',
    name: 'Forge',
    kindRu: 'Моды (Forge)',
    kindUk: 'Моди (Forge)',
    kindEn: 'Mods (Forge)',
    descRu: 'Классический мод-сервер под крупные сборки Forge.',
    descUk: 'Класичний мод-сервер під великі збірки Forge.',
    descEn: 'Classic modded server for Forge modpacks.'
  },
  {
    id: 'neoforge',
    name: 'NeoForge',
    kindRu: 'Моды (NeoForge 1.20.2+)',
    kindUk: 'Моди (NeoForge 1.20.2+)',
    kindEn: 'Mods (NeoForge 1.20.2+)',
    descRu: 'Современный мод-сервер NeoForge для новых версий Minecraft.',
    descUk: 'Сучасний мод-сервер NeoForge для нових версій Minecraft.',
    descEn: 'Modern modded server for NeoForge.'
  },
  {
    id: 'vanilla',
    name: 'Vanilla',
    kindRu: 'Чистый сервер Mojang',
    kindUk: 'Чистий сервер Mojang',
    kindEn: 'Official Mojang Server',
    descRu: 'Оригинальный сервер от Mojang без модов и плагинов.',
    descUk: 'Оригінальний сервер від Mojang без модів і плагінів.',
    descEn: 'Pure unmodified Minecraft server.'
  }
];

const QUICK_PLUGINS = [
  { id: 'hXiIvTyT', title: 'EssentialsX', desc: 'Команды /home, /tpa, /spawn, экономика', iconUrl: 'https://cdn.modrinth.com/data/hXiIvTyT/e621675be1d0421b43b65ab8082507532d937009_96.webp' },
  { id: 'Vebnzrzj', title: 'LuckPerms', desc: 'Права, группы, префиксы игроков', iconUrl: 'https://cdn.modrinth.com/data/Vebnzrzj/90943902cc650e95b8f2d7c893f82c8f4_96.webp' },
  { id: 'wKkoqHrH', title: 'GeyserMC', desc: 'Вход друзей с Bedrock на Java-сервер', iconUrl: 'https://cdn.modrinth.com/data/wKkoqHrH/6e8e781d5669ecef9e19a73b5c2eed060d6f73e7_96.webp' },
  { id: '1u6JkXh5', title: 'WorldEdit', desc: 'Быстрое строительство и выделение зон', iconUrl: 'https://cdn.modrinth.com/data/1u6JkXh5/30698991048ced77e60c4e8284007d3782f2e6a3_96.webp' },
  { id: 'P1OZGk5p', title: 'ViaVersion', desc: 'Вход с новых версий клиента', iconUrl: 'https://cdn.modrinth.com/data/P1OZGk5p/ad14260a7308dc9e4c3385f3f6b5bdabfe17f295_96.webp' },
  { id: 'fALzjamp', title: 'Chunky', desc: 'Прогрузка чанков без лагов', iconUrl: 'https://cdn.modrinth.com/data/fALzjamp/e1954413665e57b7bae1feef44eda530270c7d47_96.webp' }
];

const QUICK_MODS = [
  { id: 'P7dR8mSH', title: 'Fabric API', desc: 'Базовая библиотека для модов Fabric', iconUrl: 'https://cdn.modrinth.com/data/P7dR8mSH/icon.png' },
  { id: 'gvQqBUqZ', title: 'Lithium', desc: 'Мощная оптимизация тикрейта сервера', iconUrl: 'https://cdn.modrinth.com/data/gvQqBUqZ/bcc8686c13af0143adf4285d741256af824f70b7_96.webp' },
  { id: '9eGKb6K1', title: 'Simple Voice Chat', desc: 'Голосовой чат прямо в игре', iconUrl: 'https://cdn.modrinth.com/data/9eGKb6K1/icon.png' },
  { id: 'uXXizFIs', title: 'FerriteCore', desc: 'Снижение потребления RAM сервера', iconUrl: 'https://cdn.modrinth.com/data/uXXizFIs/222a126f26f8f9ae1eb339f3b767677f18bff31f_96.webp' }
];

const CURATED_SERVER_MAPS = [
  {
    id: 'nOiuj1XT',
    title: 'OneBlock Classic (Datapack)',
    desc: 'Один блок в пустоте с фазами биомов и боссами',
    projectType: 'datapack' as const,
    mode: 'datapack' as const
  },
  {
    id: 'bbtyQ1Po',
    title: 'SkyBlock Standard',
    desc: 'Классический остров выживания в небе (Datapack)',
    projectType: 'datapack' as const,
    mode: 'datapack' as const
  },
  {
    id: 'LQG2KlS9',
    title: 'SkyBlock Biome Islands',
    desc: 'Острова всех биомов и данжей в небе',
    projectType: 'datapack' as const,
    mode: 'datapack' as const
  },
  {
    id: 'YVMr2l79',
    title: 'SkyBlock Infinite',
    desc: 'Бесконечная генерация островов SkyBlock',
    projectType: 'datapack' as const,
    mode: 'datapack' as const
  },
  {
    id: 'gMMDcC2d',
    title: 'OneBlock Paper/Bukkit Plugin',
    desc: 'Плагин Один Блок с прогрессом (для Paper/Purpur)',
    projectType: 'plugin' as const,
    mode: 'plugin' as const
  }
];

export const ServersView: React.FC<ServersViewProps> = ({
  servers,
  hostedServers,
  activeHostedServerId,
  versions,
  systemRamGb,
  activeInstance,
  instances = [],
  activeAccount,
  gameDir,
  lang,
  onAddServer,
  onDeleteServer,
  onSelectHostedServer,
  onCreateHostedServer,
  onUpdateHostedServer,
  onDeleteHostedServer,
  onCreateInstance,
  onUpdateInstance,
  onSelectInstance,
  onJoinServer,
  onModsInstalled,
  onServerHosted
}) => {
  const [studioTab, setStudioTab] = useState<ServerStudioTab>('console');
  const [showCreateForm, setShowCreateForm] = useState(hostedServers.length === 0);

  // Create server form
  const [newName, setNewName] = useState('Reit SMP');
  const [newSoftware, setNewSoftware] = useState<ServerSoftware>('paper');
  const [newVersion, setNewVersion] = useState(activeInstance?.version || '1.21.4');
  const [newPort, setNewPort] = useState(25565);
  const [newRamMb, setNewRamMb] = useState(Math.min(4096, Math.max(2048, systemRamGb * 256)));
  const [newOnlineMode, setNewOnlineMode] = useState(false);

  // Hosted server runtime & inspection state
  const [hostRunning, setHostRunning] = useState(false);
  const [hostReady, setHostReady] = useState(false);
  const [runningServerId, setRunningServerId] = useState<string | null>(null);
  const [hostAddress, setHostAddress] = useState('');
  const [hostStarting, setHostStarting] = useState(false);
  const [serverLogs, setServerLogs] = useState<string[]>([]);
  const [consoleCmd, setConsoleCmd] = useState('');
  const [tunnelRunning, setTunnelRunning] = useState(false);
  const [tunnelBusy, setTunnelBusy] = useState(false);
  const [tunnelMode, setTunnelMode] = useState<'pinggy' | 'playit'>('pinggy');
  const [tunnelDirectIp, setTunnelDirectIp] = useState('');
  const [tunnelDomain, setTunnelDomain] = useState('');
  const [mapQuery, setMapQuery] = useState('');
  const [mapResults, setMapResults] = useState<ModrinthHit[]>([]);
  const [searchingMaps, setSearchingMaps] = useState(false);
  const [installingMapId, setInstallingMapId] = useState<string | null>(null);

  const [serverDir, setServerDir] = useState('');
  const [addonsSubDir, setAddonsSubDir] = useState<'plugins' | 'mods'>('plugins');
  const [addons, setAddons] = useState<InstalledMod[]>([]);
  const [propsMap, setPropsMap] = useState<Record<string, string>>({});
  const [worlds, setWorlds] = useState<{ name: string; path: string; sizeBytes: number }[]>([]);
  const [soloWorlds, setSoloWorlds] = useState<{ instanceId: string; name: string; path: string }[]>([]);
  const [opsList, setOpsList] = useState<{ name: string; level?: number }[]>([]);
  const [whitelist, setWhitelist] = useState<{ name: string }[]>([]);
  const [playerInput, setPlayerInput] = useState(activeAccount?.username || '');

  // Modrinth / CurseForge search for server addons
  const [addonSource, setAddonSource] = useState<'modrinth' | 'curseforge'>('modrinth');
  const [addonQuery, setAddonQuery] = useState('');
  const [addonResults, setAddonResults] = useState<ModrinthHit[]>([]);
  const [searchingAddons, setSearchingAddons] = useState(false);
  const [loadingMoreAddons, setLoadingMoreAddons] = useState(false);
  const [addonsHasMore, setAddonsHasMore] = useState(true);
  const addonOffsetRef = React.useRef(0);
  const [addonFullscreenOpen, setAddonFullscreenOpen] = useState(false);
  const [mapFullscreenOpen, setMapFullscreenOpen] = useState(false);
  const [loadingMoreMaps, setLoadingMoreMaps] = useState(false);
  const [mapsHasMore, setMapsHasMore] = useState(true);
  const mapOffsetRef = React.useRef(0);
  const [syncingClientPack, setSyncingClientPack] = useState(false);
  const [installingAddonId, setInstallingAddonId] = useState<string | null>(null);
  const installedAddonKeys = useMemo(() => buildInstalledKeySet(addons), [addons]);
  const translatedAddonDescs = useTranslatedDescriptions(addonResults, lang);

  // Classic multiplayer bookmark state
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [installingE4mc, setInstallingE4mc] = useState(false);

  const activeServer = useMemo(
    () => hostedServers.find((s) => s.id === activeHostedServerId) || hostedServers[0] || null,
    [hostedServers, activeHostedServerId]
  );

  const releaseVersions = useMemo(() => {
    const rels = versions.filter((v) => v.type === 'release').map((v) => v.id);
    return rels.length > 0 ? rels : ['26.3', '1.21.4', '1.21.1', '1.20.1', '1.19.4', '1.16.5', '1.12.2'];
  }, [versions]);

  const inspectSeqRef = React.useRef(0);
  const refreshInspection = useCallback(async () => {
    if (!activeServer || !window.obsidianAPI?.server) return;
    const seq = ++inspectSeqRef.current;
    try {
      const info = await window.obsidianAPI.server.inspect({
        serverId: activeServer.id,
        software: activeServer.software,
        gameDir
      });
      if (seq !== inspectSeqRef.current) return;
      setServerDir(info.serverDir);
      setAddonsSubDir(info.addonsSubDir);
      setAddons(info.addons || []);
      setPropsMap(info.properties || {});
      setWorlds(info.worlds || []);
      setSoloWorlds(info.soloWorlds || []);
      setOpsList(info.ops || []);
      setWhitelist(info.whitelist || []);
    } catch {
      // ignore inspect failures before first run
    }
  }, [activeServer, gameDir]);

  const refreshInspectionRef = React.useRef(refreshInspection);
  refreshInspectionRef.current = refreshInspection;
  const timersRef = React.useRef<number[]>([]);
  const scheduleInspect = (ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      void refreshInspectionRef.current();
    }, ms);
    timersRef.current.push(id);
  };

  useEffect(() => {
    setAddonResults([]);
    setMapResults([]);
    setAddonQuery('');
    setMapQuery('');
    addonOffsetRef.current = 0;
    mapOffsetRef.current = 0;
    setAddonsHasMore(true);
    setMapsHasMore(true);
    setLoadingMoreAddons(false);
    setLoadingMoreMaps(false);
    if (activeServer && (activeServer.software === 'paper' || activeServer.software === 'purpur')) {
      setAddonSource('modrinth');
    }
  }, [activeServer?.id, activeServer?.software]);

  useEffect(() => {
    refreshInspection();
  }, [refreshInspection]);

  useEffect(() => {
    if (!window.obsidianAPI?.tools) return;
    let alive = true;
    window.obsidianAPI.server?.status?.().then((st) => {
      if (!alive) return;
      if (st?.running) {
        setHostRunning(true);
        setHostReady(Boolean(st.ready));
        setRunningServerId(st.serverId || null);
        if (st.address) setHostAddress(st.address);
      }
    }).catch(() => {});
    window.obsidianAPI.server?.tunnelStatus?.().then((ts) => {
      if (!alive) return;
      if (ts?.running) {
        setTunnelRunning(true);
        setTunnelDirectIp(ts.directAddress || '');
        setTunnelDomain(ts.domainAddress || '');
      }
    }).catch(() => {});
    const u1 = window.obsidianAPI.tools.onServerLog((e) => {
      setServerLogs((prev) => [...prev.slice(-120), e.text]);
    });
    const u2 = window.obsidianAPI.tools.onServerStatus((st) => {
      setHostRunning(st.running);
      setHostReady(Boolean(st.running && st.ready));
      setRunningServerId(st.running ? st.serverId || null : null);
      if (st.address) setHostAddress(st.address);
      if (!st.running) {
        scheduleInspect(400);
      }
    });
    const u3 = window.obsidianAPI.server?.onTunnelStatus?.((ts) => {
      setTunnelRunning(Boolean(ts.running));
      setTunnelDirectIp(ts.running ? ts.directAddress || '' : '');
      setTunnelDomain(ts.running ? ts.domainAddress || '' : '');
    });
    return () => {
      alive = false;
      for (const tid of timersRef.current) window.clearTimeout(tid);
      timersRef.current = [];
      u1();
      u2();
      u3?.();
    };
  }, []);

  const isThisServerRunning = hostRunning && (!runningServerId || runningServerId === activeServer?.id);

  const handleToggleTunnel = async () => {
    if (!window.obsidianAPI?.server) return;
    if (tunnelRunning) {
      setTunnelBusy(true);
      try {
        await window.obsidianAPI.server.stopTunnel();
        setTunnelRunning(false);
        setTunnelDirectIp('');
        setTunnelDomain('');
        toast.info(
          tr(lang, {
            ru: 'Ree Connect отключён',
            uk: 'Ree Connect вимкнено',
            en: 'Ree Connect stopped'
          })
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to stop Ree Connect');
      } finally {
        setTunnelBusy(false);
      }
      return;
    }
    if (!isThisServerRunning) {
      toast.warning(
        tr(lang, {
          ru: 'Сначала запустите сервер, затем включайте Ree Connect',
          uk: 'Спочатку запустіть сервер, а потім вмикайте Ree Connect',
          en: 'Start the server first before enabling Ree Connect'
        })
      );
      return;
    }
    if (!hostReady) {
      toast.warning(
        tr(lang, {
          ru: 'Дождитесь полной загрузки сервера перед включением Ree Connect',
          uk: 'Дочекайтеся повного запуску сервера перед увімкненням Ree Connect',
          en: 'Wait for the server to finish starting before enabling Ree Connect'
        })
      );
      return;
    }
    setTunnelBusy(true);
    try {
      const targetPort = Number(propsMap['server-port']) || activeServer?.port || 25565;
      const res = await window.obsidianAPI.server.startTunnel({
        port: targetPort,
        mode: tunnelMode,
        gameDir
      } as { port: number; gameDir?: string });
      if (res?.ok && res.directAddress) {
        setTunnelRunning(true);
        setTunnelDirectIp(res.directAddress);
        setTunnelDomain(res.domainAddress || '');
        navigator.clipboard?.writeText(res.directAddress);
        toast.success(
          tr(lang, {
            ru: `Ree Connect запущен! Адрес скопирован: ${res.directAddress}`,
            uk: `Ree Connect запущено! Адресу скопійовано: ${res.directAddress}`,
            en: `Ree Connect active! Copied: ${res.directAddress}`
          })
        );
      } else if (res && !res.ok && res.error) {
        toast.error(res.error);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Ree Connect failed');
    } finally {
      setTunnelBusy(false);
    }
  };

  const linkedClientInstance = useMemo(() => {
    if (!activeServer) return undefined;
    return instances.find((i) => i.notes?.includes(`hostedServerId:${activeServer.id}`));
  }, [instances, activeServer]);

  const handleSyncClientModpack = async () => {
    if (!activeServer || !onCreateInstance) return;
    setSyncingClientPack(true);
    try {
      const clientLoader =
        activeServer.software === 'fabric' || activeServer.software === 'forge' || activeServer.software === 'neoforge'
          ? activeServer.software
          : 'vanilla';
      let targetInst = linkedClientInstance;
      const targetId = targetInst?.id || `srv-pack-${activeServer.id}`;
      if (!targetInst) {
        onCreateInstance(
          {
            name: activeServer.name,
            version: activeServer.version,
            versionType: 'release',
            loader: clientLoader,
            ramMb: Math.max(2048, activeServer.ramMb || 4096),
            width: 1280,
            height: 720,
            jvmArgs: '',
            notes: `hostedServerId:${activeServer.id}`
          },
          targetId
        );
      }
      let copiedCount = 0;
      if (window.obsidianAPI?.server?.syncClientModpack) {
        const res = await window.obsidianAPI.server.syncClientModpack({
          serverId: activeServer.id,
          software: activeServer.software,
          gameDir,
          instanceId: targetId
        });
        copiedCount = res?.copiedCount || 0;
      }
      const totalModsCount = await listInstanceMods(gameDir, {
        id: targetId,
        name: activeServer.name,
        version: activeServer.version,
        versionType: 'release',
        loader: clientLoader,
        modsCount: copiedCount,
        lastPlayed: '',
        playTimeMinutes: 0,
        ramMb: Math.max(2048, activeServer.ramMb || 4096),
        width: 1280,
        height: 720,
        jvmArgs: ''
      })
        .then((list) => list.length)
        .catch(() => Math.max(targetInst?.modsCount || 0, copiedCount));
      if (targetInst && onUpdateInstance) {
        onUpdateInstance({ ...targetInst, version: activeServer.version, loader: clientLoader, modsCount: totalModsCount });
      } else if (!targetInst && totalModsCount > 0 && onUpdateInstance) {
        onUpdateInstance({
          id: targetId,
          name: activeServer.name,
          version: activeServer.version,
          versionType: 'release',
          loader: clientLoader,
          modsCount: totalModsCount,
          lastPlayed: '',
          playTimeMinutes: 0,
          ramMb: Math.max(2048, activeServer.ramMb || 4096),
          width: 1280,
          height: 720,
          jvmArgs: '',
          notes: `hostedServerId:${activeServer.id}`
        });
      }
      onSelectInstance?.(targetId);
      onModsInstalled?.();
      toast.success(
        tr(lang, {
          ru:
            copiedCount > 0
              ? `Сборка «${activeServer.name}» готова в Профилях (${copiedCount} модов)!`
              : `Сборка «${activeServer.name}» создана в Профилях — можно запускать!`,
          uk:
            copiedCount > 0
              ? `Збірку «${activeServer.name}» готово у Профілях (${copiedCount} модів)!`
              : `Збірку «${activeServer.name}» створено у Профілях!`,
          en:
            copiedCount > 0
              ? `Client profile "${activeServer.name}" synced (${copiedCount} mods)!`
              : `Client profile "${activeServer.name}" created!`
        })
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sync failed');
    } finally {
      setSyncingClientPack(false);
    }
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const createdId = onCreateHostedServer({
      name: newName.trim() || `${newSoftware} ${newVersion}`,
      software: newSoftware,
      version: newVersion,
      port: Number(newPort) || 25565,
      ramMb: Number(newRamMb) || 2048,
      onlineMode: newOnlineMode,
      motd: `${newName.trim() || 'Reit Server'} · ${newSoftware.toUpperCase()} ${newVersion}`
    });
    if (window.obsidianAPI?.server?.prepareSkinSupport) {
      void window.obsidianAPI.server.prepareSkinSupport({
        serverId: createdId,
        software: newSoftware,
        version: newVersion,
        gameDir
      }).catch(() => {});
    }
    onSelectHostedServer(createdId);
    setShowCreateForm(false);
    toast.success(
      tr(lang, {
        ru: `Сервер «${newName.trim() || newSoftware}» создан!`,
        uk: `Сервер «${newName.trim() || newSoftware}» створено!`,
        en: 'Server profile created!'
      })
    );
  };

  const handleStartOrStop = async () => {
    if (!activeServer || !window.obsidianAPI?.server) return;
    if (hostRunning) {
      await window.obsidianAPI.server.stop();
      toast.info(tr(lang, { ru: 'Остановка сервера (stop)…', uk: 'Зупинка сервера (stop)…', en: 'Stopping server…' }));
      return;
    }
    setHostStarting(true);
    setServerLogs([]);
    try {
      const res = await window.obsidianAPI.server.start({
        serverId: activeServer.id,
        software: activeServer.software,
        version: activeServer.version,
        port: activeServer.port || 25565,
        ramMb: activeServer.ramMb || 2048,
        onlineMode: activeServer.onlineMode,
        motd: activeServer.motd,
        gameDir
      });
      if (res.error) {
        toast.error(res.error);
      } else {
        setHostRunning(true);
        setHostReady(Boolean((res as { ready?: boolean }).ready));
        setRunningServerId(activeServer.id);
        setHostAddress(res.localAddress || `127.0.0.1:${activeServer.port}`);
        onServerHosted?.();
        toast.info(
          tr(lang, {
            ru: `Запуск сервера (${activeServer.software} ${activeServer.version})… Дождитесь статуса «Онлайн»`,
            uk: `Запуск сервера (${activeServer.software} ${activeServer.version})… Дочекайтеся статусу «Онлайн»`,
            en: `Starting server (${activeServer.software} ${activeServer.version})… Wait until Ready`
          })
        );
        scheduleInspect(1000);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Server start failed');
    } finally {
      setHostStarting(false);
    }
  };

  const handleSendCommand = async (rawCmd?: string) => {
    const cmd = (rawCmd ?? consoleCmd).trim();
    if (!cmd || !window.obsidianAPI?.server) return;
      const ok = await window.obsidianAPI.server.command(cmd);
      if (!ok) {
        toast.warning(tr(lang, { ru: 'Сначала запустите сервер', uk: 'Спочатку запустіть сервер', en: 'Start server first' }));
        return;
      }
      setServerLogs((prev) => [...prev.slice(-120), `> /${cmd.replace(/^\/+/, '')}`]);
      if (rawCmd === undefined) {
        setConsoleCmd('');
      } else {
        const cleanCmd = cmd.replace(/^\/+/, '');
        const opMatch = cleanCmd.match(/^op\s+(.+)/i);
        const deopMatch = cleanCmd.match(/^deop\s+(.+)/i);
        const wlAddMatch = cleanCmd.match(/^whitelist\s+add\s+(.+)/i);
        const wlRemMatch = cleanCmd.match(/^whitelist\s+remove\s+(.+)/i);
        const kickMatch = cleanCmd.match(/^kick\s+(.+)/i);
        const banMatch = cleanCmd.match(/^ban\s+(.+)/i);
        if (opMatch) toast.success(tr(lang, { ru: `Игроку ${opMatch[1]} выданы права OP`, uk: `Гравцю ${opMatch[1]} видано права OP`, en: `Granted OP to ${opMatch[1]}` }));
        else if (deopMatch) toast.success(tr(lang, { ru: `У игрока ${deopMatch[1]} сняты права OP`, uk: `У гравця ${deopMatch[1]} забрано права OP`, en: `Removed OP from ${deopMatch[1]}` }));
        else if (wlAddMatch) toast.success(tr(lang, { ru: `${wlAddMatch[1]} добавлен в Whitelist`, uk: `${wlAddMatch[1]} додано у Whitelist`, en: `Added ${wlAddMatch[1]} to whitelist` }));
        else if (wlRemMatch) toast.success(tr(lang, { ru: `${wlRemMatch[1]} удалён из Whitelist`, uk: `${wlRemMatch[1]} видалено з Whitelist`, en: `Removed ${wlRemMatch[1]} from whitelist` }));
        else if (kickMatch) toast.success(tr(lang, { ru: `Игрок ${kickMatch[1]} кикнут`, uk: `Гравця ${kickMatch[1]} кікнуто`, en: `Kicked ${kickMatch[1]}` }));
        else if (banMatch) toast.success(tr(lang, { ru: `Игрок ${banMatch[1]} забанен`, uk: `Гравця ${banMatch[1]} забанено`, en: `Banned ${banMatch[1]}` }));
      }
      scheduleInspect(500);
  };

  const handleSaveProperties = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!activeServer || !window.obsidianAPI?.server) return;
    try {
      await window.obsidianAPI.server.saveProperties({
        serverId: activeServer.id,
        gameDir,
        properties: propsMap
      });
      onUpdateHostedServer(activeServer.id, {
        port: Number(propsMap['server-port']) || activeServer.port,
        onlineMode: propsMap['online-mode'] === 'true',
        motd: propsMap.motd
      });
      toast.success(tr(lang, { ru: 'Настройки server.properties сохранены', uk: 'Налаштування server.properties збережено', en: 'server.properties saved' }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save properties');
    }
  };

  const addonSearchSeqRef = React.useRef(0);
  const addonsLoadingMoreRef = React.useRef(false);
  const handleSearchAddons = async (e?: React.FormEvent, overrideSource?: 'modrinth' | 'curseforge', append = false) => {
    e?.preventDefault();
    if (!activeServer) return;
    if (append) {
      if (addonsLoadingMoreRef.current) return;
      addonsLoadingMoreRef.current = true;
    }
    const seq = append ? addonSearchSeqRef.current : ++addonSearchSeqRef.current;
    const src = overrideSource || addonSource;
    const offset = append ? addonOffsetRef.current : 0;
    if (append) setLoadingMoreAddons(true);
    else {
      addonsLoadingMoreRef.current = false;
      addonOffsetRef.current = 0;
      setAddonsHasMore(true);
      setSearchingAddons(true);
    }
    try {
      const isPlug = activeServer.software === 'paper' || activeServer.software === 'purpur';
      const loaderCat = activeServer.software;
      const rawHits = !isPlug && src === 'curseforge'
        ? await searchCurseForge({
            query: addonQuery.trim(),
            projectType: 'mod',
            loader: loaderCat,
            mcVersion: activeServer.version,
            offset
          })
        : await searchModrinth({
            query: addonQuery.trim(),
            projectType: isPlug ? 'plugin' : 'mod',
            loader: loaderCat,
            mcVersion: activeServer.version,
            offset,
            limit: 24
          });
      if (seq !== addonSearchSeqRef.current) return;
      const hits = rawHits.filter((h) => h.project_id !== 'TsLS8Py5' && !isHiddenSystemMod(h.title));
      if (append) {
        addonOffsetRef.current = offset + rawHits.length;
        setAddonsHasMore(rawHits.length >= (src === 'curseforge' ? 8 : 14));
        setAddonResults((prev) => {
          const seen = new Set(prev.map((x) => x.project_id));
          const extra = hits.filter((x) => !seen.has(x.project_id));
          return [...prev, ...extra];
        });
      } else {
        addonOffsetRef.current = rawHits.length;
        setAddonsHasMore(rawHits.length >= (src === 'curseforge' ? 8 : 14));
        setAddonResults(hits);
      }
    } catch (err) {
      if (seq !== addonSearchSeqRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Search error');
    } finally {
      if (append) addonsLoadingMoreRef.current = false;
      if (seq === addonSearchSeqRef.current) {
        setSearchingAddons(false);
        setLoadingMoreAddons(false);
      }
    }
  };

  const mapSearchSeqRef = React.useRef(0);
  const mapsLoadingMoreRef = React.useRef(false);
  const handleSearchMaps = async (append = false) => {
    if (!activeServer) return;
    if (append) {
      if (mapsLoadingMoreRef.current) return;
      mapsLoadingMoreRef.current = true;
    }
    const seq = append ? mapSearchSeqRef.current : ++mapSearchSeqRef.current;
    const offset = append ? mapOffsetRef.current : 0;
    if (append) setLoadingMoreMaps(true);
    else {
      mapsLoadingMoreRef.current = false;
      mapOffsetRef.current = 0;
      setMapsHasMore(true);
      setSearchingMaps(true);
    }
    try {
      const hits = await searchModrinth({
        query: mapQuery.trim() || 'skyblock',
        projectType: 'datapack',
        mcVersion: activeServer.version,
        offset,
        limit: 24
      });
      if (seq !== mapSearchSeqRef.current) return;
      if (append) {
        mapOffsetRef.current = offset + hits.length;
        setMapsHasMore(hits.length >= 14);
        setMapResults((prev) => {
          const seen = new Set(prev.map((x) => x.project_id));
          const extra = hits.filter((x) => !seen.has(x.project_id));
          return [...prev, ...extra];
        });
      } else {
        mapOffsetRef.current = hits.length;
        setMapsHasMore(hits.length >= 14);
        setMapResults(hits);
      }
    } catch (err) {
      if (seq !== mapSearchSeqRef.current) return;
      toast.error(err instanceof Error ? err.message : 'Map search failed');
    } finally {
      if (append) mapsLoadingMoreRef.current = false;
      if (seq === mapSearchSeqRef.current) {
        setSearchingMaps(false);
        setLoadingMoreMaps(false);
      }
    }
  };

  const handleInstallMapHit = async (hit: ModrinthHit) => {
    if (!activeServer || !window.obsidianAPI?.server?.installWorldUrl) return;
    setInstallingMapId(hit.project_id);
    try {
      const file = await resolveModrinthFile(hit.project_id, activeServer.version);
      if (!file) {
        toast.error(tr(lang, { ru: `Нет файла карты для ${activeServer.version}`, uk: `Немає файлу карти для ${activeServer.version}`, en: 'No compatible release found' }));
        return;
      }
      await window.obsidianAPI.server.installWorldUrl({
        serverId: activeServer.id,
        gameDir,
        url: file.url,
        fileName: file.fileName,
        mode: 'datapack'
      });
      await refreshInspection();
      toast.success(tr(lang, { ru: `Карта «${hit.title}» установлена!`, uk: `Карту «${hit.title}» встановлено!`, en: `Installed "${hit.title}"!` }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Map install failed');
    } finally {
      setInstallingMapId(null);
    }
  };

  // Auto-load mods/plugins immediately when entering the Addons tab or changing source/server
  useEffect(() => {
    if (studioTab !== 'addons' || !activeServer || activeServer.software === 'vanilla') return;
    const tId = window.setTimeout(() => {
      void handleSearchAddons(undefined, addonSource, false);
    }, addonQuery.trim() ? 240 : 10);
    return () => window.clearTimeout(tId);
  }, [addonQuery, studioTab, addonSource, activeServer?.id]);

  // Auto-load maps immediately when entering Worlds tab
  useEffect(() => {
    if (studioTab !== 'worlds' || !activeServer) return;
    const tId = window.setTimeout(() => {
      void handleSearchMaps(false);
    }, mapQuery.trim() ? 260 : 10);
    return () => window.clearTimeout(tId);
  }, [studioTab, activeServer?.id, mapQuery]);

  const handleInstallAddonHit = async (hit: ModrinthHit) => {
    if (!activeServer || !window.obsidianAPI?.server) return;
    if (activeServer.software === 'vanilla') {
      toast.warning(tr(lang, { ru: 'Vanilla не поддерживает плагины/моды — переключите ядро на Paper или Fabric', uk: 'Vanilla не підтримує плагіни/моди — змініть ядро на Paper або Fabric', en: 'Switch engine to Paper/Fabric to install addons' }));
      return;
    }
    if (hit.source === 'curseforge') {
      setInstallingAddonId(hit.project_id);
      try {
        let dlUrl = hit.directDownloadUrl || '';
        let fName = hit.directFileName || `${hit.slug || hit.project_id}.jar`;
        let cfRequiredDeps: string[] | undefined;
        let modVer: string | undefined;
        const resolved = await resolveCurseForgeFile(hit.project_id, activeServer.version, activeServer.software, 'mod').catch(() => null);
        if (resolved) {
          if (!dlUrl) dlUrl = resolved.url;
          if (!hit.directFileName) fName = resolved.fileName;
          if (resolved.requiredDeps?.length) cfRequiredDeps = resolved.requiredDeps;
          if (resolved.versionNumber) modVer = resolved.versionNumber;
        }
        if (!dlUrl) {
          toast.error(tr(lang, { ru: `Нет файла «${hit.title}» для ${activeServer.software} ${activeServer.version}`, uk: `Немає файлу «${hit.title}» для ${activeServer.software} ${activeServer.version}`, en: `No compatible release found` }));
          return;
        }
        const res = await window.obsidianAPI.server.installAddonUrl({
          serverId: activeServer.id,
          software: activeServer.software,
          gameDir,
          url: dlUrl,
          fileName: fName,
          source: 'curseforge',
          projectId: hit.project_id,
          title: hit.title,
          iconUrl: hit.icon_url || undefined,
          modVersion: modVer,
          mcVersion: activeServer.version,
          ...(cfRequiredDeps ? { cfRequiredDeps } : {})
        } as Parameters<NonNullable<typeof window.obsidianAPI.server>['installAddonUrl']>[0]);
        await refreshInspection();
        const deps = (res as { installedDeps?: { title?: string; fileName: string }[] } | undefined)?.installedDeps;
        toast.success(
          deps?.length
            ? tr(lang, { ru: `Установлено ${hit.title} + зависимости (${deps.length})`, uk: `Встановлено ${hit.title} + залежності (${deps.length})`, en: `Installed ${hit.title} + deps (${deps.length})` })
            : tr(lang, { ru: `Установлено (CurseForge): ${fName}`, uk: `Встановлено (CurseForge): ${fName}`, en: `Installed (CurseForge): ${fName}` })
        );
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Install failed');
      } finally {
        setInstallingAddonId(null);
      }
      return;
    }
    return handleInstallModrinthAddon(hit.project_id, hit.title, hit.icon_url);
  };

  const handleInstallModrinthAddon = async (projectId: string, title: string, iconUrl?: string) => {
    if (!activeServer || !window.obsidianAPI?.server) return;
    if (activeServer.software === 'vanilla') {
      toast.warning(tr(lang, { ru: 'Vanilla не поддерживает плагины/моды — переключите ядро на Paper или Fabric', uk: 'Vanilla не підтримує плагіни/моди — змініть ядро на Paper або Fabric', en: 'Switch engine to Paper/Fabric to install addons' }));
      return;
    }
    setInstallingAddonId(projectId);
    try {
      const loaderSlug = activeServer.software === 'purpur' ? 'paper' : activeServer.software;
      const file = await resolveModrinthFile(projectId, activeServer.version, loaderSlug);
      if (!file) {
        toast.error(tr(lang, { ru: `Нет версии «${title}» для ${activeServer.software} ${activeServer.version}`, uk: `Немає версії «${title}» для ${activeServer.software} ${activeServer.version}`, en: `No compatible release found for ${title}` }));
        return;
      }
      const res = await window.obsidianAPI.server.installAddonUrl({
        serverId: activeServer.id,
        software: activeServer.software,
        gameDir,
        url: file.url,
        fileName: file.fileName,
        source: 'modrinth',
        projectId,
        title,
        iconUrl: iconUrl || undefined,
        modVersion: file.versionNumber || undefined,
        mcVersion: activeServer.version
      });
      await refreshInspection();
      const deps = (res as { installedDeps?: { title?: string; fileName: string }[] } | undefined)?.installedDeps;
      toast.success(
        deps?.length
          ? tr(lang, { ru: `Установлено ${title} + зависимости (${deps.length})`, uk: `Встановлено ${title} + залежності (${deps.length})`, en: `Installed ${title} + deps (${deps.length})` })
          : tr(lang, { ru: `Установлено: ${file.fileName}`, uk: `Встановлено: ${file.fileName}`, en: `Installed: ${file.fileName}` })
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Install failed');
    } finally {
      setInstallingAddonId(null);
    }
  };

  const handleUploadLocalJars = async () => {
    if (!activeServer || !window.obsidianAPI?.system?.pickServerJars || !window.obsidianAPI?.server) return;
    const files = await window.obsidianAPI.system.pickServerJars();
    if (!files || files.length === 0) return;
    try {
      const res = await window.obsidianAPI.server.installLocalAddons({
        serverId: activeServer.id,
        software: activeServer.software,
        gameDir,
        filePaths: files,
        mcVersion: activeServer.version
      } as Parameters<NonNullable<typeof window.obsidianAPI.server>['installLocalAddons']>[0]);
      await refreshInspection();
      const deps = (res as { installedDeps?: { title?: string; fileName: string }[] } | undefined)?.installedDeps;
      toast.success(
        deps?.length
          ? tr(lang, { ru: `Добавлено файлов: ${files.length} + зависимости (${deps.length})`, uk: `Додано файлів: ${files.length} + залежності (${deps.length})`, en: `Added ${files.length} file(s) + deps (${deps.length})` })
          : tr(lang, { ru: `Добавлено файлов: ${files.length}`, uk: `Додано файлів: ${files.length}`, en: `Added ${files.length} file(s)` })
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed');
    }
  };

  const handleImportWorldZip = async () => {
    if (!activeServer || !window.obsidianAPI?.system?.pickWorldArchive || !window.obsidianAPI?.server) return;
    const archivePath = await window.obsidianAPI.system.pickWorldArchive();
    if (!archivePath) return;
    try {
      const res = await window.obsidianAPI.server.importWorld({ serverId: activeServer.id, gameDir, archivePath });
      await refreshInspection();
      toast.success(tr(lang, { ru: `Мир «${res.worldName}» загружен на сервер!`, uk: `Світ «${res.worldName}» завантажено на сервер!`, en: `World "${res.worldName}" imported!` }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'World import error');
    }
  };

  const handleImportWorldFolder = async (folderPath?: string) => {
    if (!activeServer || !window.obsidianAPI?.server) return;
    const picked = folderPath || (await window.obsidianAPI.system?.pickWorldDir?.());
    if (!picked) return;
    try {
      const res = await window.obsidianAPI.server.importWorld({ serverId: activeServer.id, gameDir, folderPath: picked });
      await refreshInspection();
      toast.success(tr(lang, { ru: `Мир перенесён в «${res.worldName}»!`, uk: `Світ перенесено у «${res.worldName}»!`, en: `World imported into "${res.worldName}"!` }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'World import error');
    }
  };

  const handleBackupWorld = async () => {
    if (!activeServer || !window.obsidianAPI?.system?.saveWorldBackup || !window.obsidianAPI?.server) return;
    const destZipPath = await window.obsidianAPI.system.saveWorldBackup(`${activeServer.name.replace(/\s+/g, '-')}-world`);
    if (!destZipPath) return;
    try {
      await window.obsidianAPI.server.backupWorld({ serverId: activeServer.id, gameDir, destZipPath });
      toast.success(tr(lang, { ru: 'Бэкап мира сохранён!', uk: 'Бэкап світу збережено!', en: 'World backup saved!' }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Backup failed');
    }
  };

  const handleResetWorld = async () => {
    if (!activeServer || !window.obsidianAPI?.server) return;
    if (isThisServerRunning) {
      toast.warning(tr(lang, { ru: 'Остановите сервер перед пересозданием мира', uk: 'Зупиніть сервер перед перестворенням світу', en: 'Stop server first' }));
      return;
    }
    try {
      await window.obsidianAPI.server.resetWorld({ serverId: activeServer.id, gameDir });
      await refreshInspection();
      toast.success(tr(lang, { ru: 'Мир удалён — при следующем запуске создастся новый', uk: 'Світ видалено — при запуску створиться новий', en: 'World reset for next boot' }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reset failed');
    }
  };

  const handleAddBookmark = (e: React.FormEvent) => {
    e.preventDefault();
    if (!address.trim()) return;
    onAddServer({ name: name.trim() || address.trim(), address: address.trim(), note: note.trim() });
    setName('');
    setAddress('');
    setNote('');
    toast.success(tr(lang, { ru: 'Сервер добавлен в закладки', uk: 'Сервер додано в закладки', en: 'Server bookmarked' }));
  };

  const handleInstallE4mc = async () => {
    if (!activeInstance) {
      toast.warning(t(lang, 'noBuildsYet'));
      return;
    }
    if (activeInstance.loader === 'vanilla' || activeInstance.loader === 'horizon' || activeInstance.loader === 'bedrock') {
      toast.warning(tr(lang, { ru: 'Для e4mc выберите сборку на Fabric, Quilt, Forge или NeoForge', uk: 'Для e4mc оберіть збірку на Fabric, Quilt, Forge або NeoForge', en: 'Select a Fabric/Forge/NeoForge profile for e4mc' }));
      return;
    }
    setInstallingE4mc(true);
    try {
      const file = await resolveModrinthFile('qANg5Jrr', activeInstance.version, activeInstance.loader);
      if (!file) {
        toast.error(tr(lang, { ru: `Не найдена версия e4mc для ${activeInstance.version}`, uk: `Не знайдено версію e4mc для ${activeInstance.version}`, en: 'No compatible e4mc release found' }));
        return;
      }
      await installModToInstance(gameDir, activeInstance, file);
      onModsInstalled?.();
      toast.success(tr(lang, { ru: `e4mc установлен в «${activeInstance.name}»`, uk: `e4mc встановлено у «${activeInstance.name}»`, en: 'e4mc installed!' }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'e4mc failed');
    } finally {
      setInstallingE4mc(false);
    }
  };

  const handleDeleteActiveServer = async () => {
    if (!activeServer) return;
    if (isThisServerRunning) {
      toast.warning(tr(lang, {
        ru: 'Сначала остановите сервер перед удалением',
        uk: 'Спочатку зупиніть сервер перед видаленням',
        en: 'Stop the server before deleting'
      }));
      return;
    }
    try {
      await window.obsidianAPI?.server?.deleteDir?.({ serverId: activeServer.id, gameDir });
    } catch {
      // ignore missing directory on unstarted server
    }
    onDeleteHostedServer(activeServer.id);
    setServerDir('');
    setAddons([]);
    setWorlds([]);
    setOpsList([]);
    setWhitelist([]);
    if (hostedServers.length <= 1) {
      setShowCreateForm(true);
    }
    toast.info(tr(lang, { ru: 'Сервер удалён', uk: 'Сервер видалено', en: 'Server deleted' }));
  };

  return (
    <div className="view-container">
      <header className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">{t(lang, 'navServers')}</h1>
          <p className="page-subtitle">
            {tr(lang, {
              ru: 'Собственные серверы: Paper, Purpur, Fabric, Forge, NeoForge, плагины, моды, миры и живая консоль',
              uk: 'Власні сервери: Paper, Purpur, Fabric, Forge, NeoForge, плагіни, моди, світи та жива консоль',
              en: 'Self-hosted servers: Paper, Purpur, Fabric, Forge, NeoForge, plugins, mods, worlds & live console'
            })}
          </p>
        </div>

        <div className="page-actions" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowCreateForm((v) => !v)}
          >
            <Plus size={14} />
            <span>{tr(lang, { ru: 'Новый сервер', uk: 'Новий сервер', en: 'New Server' })}</span>
          </button>

          {activeServer && (
            <button
              type="button"
              className={`btn ${isThisServerRunning ? 'btn-danger-outline' : 'btn-play'}`}
              disabled={hostStarting || (hostRunning && !isThisServerRunning)}
              onClick={handleStartOrStop}
            >
              {isThisServerRunning ? <Square size={14} /> : <Play size={14} fill="currentColor" />}
              <span>
                {hostStarting
                  ? tr(lang, { ru: 'Подготовка ядра…', uk: 'Підготовка ядра…', en: 'Preparing…' })
                  : isThisServerRunning
                    ? tr(lang, { ru: 'Остановить', uk: 'Зупинити', en: 'Stop Server' })
                    : tr(lang, { ru: 'Запустить сервер', uk: 'Запустити сервер', en: 'Start Server' })}
              </span>
            </button>
          )}
        </div>
      </header>

      {/* Create Server Wizard */}
      {showCreateForm && (
        <form className="panel" onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <h2 className="panel-title">
              {tr(lang, { ru: 'Создать новый сервер', uk: 'Створити новий сервер', en: 'Create New Server' })}
            </h2>
            {hostedServers.length > 0 && (
              <button type="button" className="btn btn-ghost" style={{ height: 26, fontSize: 12 }} onClick={() => setShowCreateForm(false)}>
                ✕
              </button>
            )}
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: 2 }}>
              <label className="field-label">{tr(lang, { ru: 'Название сервера', uk: 'Назва сервера', en: 'Server Name' })}</label>
              <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} required />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">{tr(lang, { ru: 'Версия Minecraft', uk: 'Версія Minecraft', en: 'MC Version' })}</label>
              <select className="select" value={newVersion} onChange={(e) => setNewVersion(e.target.value)}>
                {releaseVersions.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
            <div className="field" style={{ width: 100 }}>
              <label className="field-label">{tr(lang, { ru: 'Порт', uk: 'Порт', en: 'Port' })}</label>
              <input className="input mono" type="number" value={newPort} onChange={(e) => setNewPort(Number(e.target.value))} />
            </div>
            <div className="field" style={{ width: 130 }}>
              <label className="field-label">RAM (MB)</label>
              <input className="input mono" type="number" step={512} min={1024} max={systemRamGb * 1024} value={newRamMb} onChange={(e) => setNewRamMb(Number(e.target.value))} />
            </div>
          </div>

          <div className="field">
            <label className="field-label">{tr(lang, { ru: 'Ядро сервера (движок)', uk: 'Ядро сервера (рушій)', en: 'Server Engine' })}</label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 8 }}>
              {ENGINES.map((eng) => {
                const picked = newSoftware === eng.id;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    className={`panel ${picked ? 'selected' : ''}`}
                    onClick={() => setNewSoftware(eng.id)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      cursor: 'pointer',
                      border: picked ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                      background: picked ? 'var(--lime-muted)' : 'var(--bg-raised)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: 13 }}>
                      <span>{eng.name}</span>
                      {picked && <Check size={14} style={{ color: 'var(--lime)' }} />}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--lime)', marginTop: 2 }}>
                      {tr(lang, { ru: eng.kindRu, uk: eng.kindUk, en: eng.kindEn })}
                    </div>
                    <div className="panel-meta" style={{ fontSize: 11, marginTop: 4 }}>
                      {tr(lang, { ru: eng.descRu, uk: eng.descUk, en: eng.descEn })}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input
                type="checkbox"
                checked={!newOnlineMode}
                onChange={(e) => setNewOnlineMode(!e.target.checked)}
              />
              <span>
                {tr(lang, {
                  ru: 'Пиратский режим (online-mode=false — могут зайти друзья с любых аккаунтов)',
                  uk: 'Піратський режим (online-mode=false — можуть зайти друзі з будь-яких акаунтів)',
                  en: 'Cracked support (online-mode=false)'
                })}
              </span>
            </label>

            <button type="submit" className="btn btn-primary">
              <Plus size={14} />
              <span>{tr(lang, { ru: 'Создать сервер', uk: 'Створити сервер', en: 'Create Server' })}</span>
            </button>
          </div>
        </form>
      )}

      {/* Hosted Servers Switcher */}
      {hostedServers.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {hostedServers.map((hs) => {
            const active = hs.id === activeServer?.id;
            const live = hostRunning && runningServerId === hs.id;
            return (
              <div
                key={hs.id}
                onClick={() => onSelectHostedServer(hs.id)}
                className={`seg-btn ${active ? 'active' : ''}`}
                style={{
                  cursor: 'pointer',
                  padding: '6px 12px',
                  border: active ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: live ? 'var(--lime)' : 'var(--ink-muted)'
                  }}
                />
                <span style={{ fontWeight: 600 }}>{hs.name}</span>
                <span className="panel-meta mono" style={{ fontSize: 11 }}>
                  {hs.software.toUpperCase()} {hs.version}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Server Studio Sub-Tabs */}
      <div className="segmented-tabs" style={{ flexWrap: 'wrap' }}>
        <button type="button" className={`seg-btn ${studioTab === 'console' ? 'active' : ''}`} onClick={() => setStudioTab('console')}>
          <Terminal size={13} />
          <span>{tr(lang, { ru: 'Консоль и Запуск', uk: 'Консоль і Запуск', en: 'Console' })}</span>
        </button>
        <button type="button" className={`seg-btn ${studioTab === 'addons' ? 'active' : ''}`} onClick={() => setStudioTab('addons')}>
          <Package size={13} />
          <span>
            {activeServer?.software === 'paper' || activeServer?.software === 'purpur'
              ? tr(lang, { ru: `Плагины (${addons.length})`, uk: `Плагіни (${addons.length})`, en: `Plugins (${addons.length})` })
              : tr(lang, { ru: `Моды (${addons.length})`, uk: `Моди (${addons.length})`, en: `Mods (${addons.length})` })}
          </span>
        </button>
        <button type="button" className={`seg-btn ${studioTab === 'worlds' ? 'active' : ''}`} onClick={() => setStudioTab('worlds')}>
          <HardDrive size={13} />
          <span>{tr(lang, { ru: `Миры (${worlds.length})`, uk: `Світи (${worlds.length})`, en: `Worlds (${worlds.length})` })}</span>
        </button>
        <button type="button" className={`seg-btn ${studioTab === 'settings' ? 'active' : ''}`} onClick={() => setStudioTab('settings')}>
          <Settings2 size={13} />
          <span>{tr(lang, { ru: 'Ядро и Настройки', uk: 'Ядро і Налаштування', en: 'Settings' })}</span>
        </button>
        <button type="button" className={`seg-btn ${studioTab === 'players' ? 'active' : ''}`} onClick={() => setStudioTab('players')}>
          <Users size={13} />
          <span>{tr(lang, { ru: 'Игроки / OP', uk: 'Гравці / OP', en: 'Players / OP' })}</span>
        </button>
        <button type="button" className={`seg-btn ${studioTab === 'multiplayer' ? 'active' : ''}`} onClick={() => setStudioTab('multiplayer')}>
          <Globe size={13} />
          <span>{tr(lang, { ru: `Список и e4mc (${servers.length})`, uk: `Список і e4mc (${servers.length})`, en: `Bookmarks & e4mc (${servers.length})` })}</span>
        </button>
      </div>

      {/* TAB 1: CONSOLE & STATUS */}
      {studioTab === 'console' && activeServer && (
        <div className="row-list" style={{ gap: 14 }}>
          <section className="panel" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Server size={16} style={{ color: isThisServerRunning ? 'var(--lime)' : 'var(--ink-secondary)' }} />
                <span style={{ fontWeight: 700, fontSize: 16 }}>{activeServer.name}</span>
                <span className={`spec-chip ${isThisServerRunning && hostReady ? 'lime' : ''}`} style={{ fontSize: 11 }}>
                  {isThisServerRunning
                    ? hostReady
                      ? tr(lang, { ru: 'Онлайн', uk: 'Онлайн', en: 'Online' })
                      : tr(lang, { ru: 'Запускается…', uk: 'Запускається…', en: 'Starting…' })
                    : tr(lang, { ru: 'Офлайн', uk: 'Офлайн', en: 'Offline' })}
                </span>
                <span className="spec-chip" style={{ fontSize: 11 }}>
                  {activeServer.software.toUpperCase()} {activeServer.version} · {activeServer.ramMb} MB
                </span>
              </div>
              <div className="panel-meta mono" style={{ fontSize: 12 }}>
                {tr(lang, { ru: 'Локальный IP (для вас)', uk: 'Локальний IP (для вас)', en: 'Local IP' })}:{' '}
                <strong style={{ color: 'var(--ink-primary)' }}>127.0.0.1:{activeServer.port}</strong>
                {hostAddress && (
                  <>
                    {' '}· LAN/VPN:{' '}
                    <strong style={{ color: 'var(--ink-secondary)' }}>{hostAddress}</strong>
                  </>
                )}
              </div>
              {isThisServerRunning && tunnelRunning && tunnelDirectIp && (
                <div
                  style={{
                    marginTop: 6,
                    padding: '6px 10px',
                    borderRadius: 8,
                    background: 'var(--lime-muted)',
                    border: '1px solid var(--lime-border)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                    flexWrap: 'wrap'
                  }}
                >
                  <Wifi size={14} style={{ color: 'var(--lime)' }} />
                  <span style={{ fontSize: 12, fontWeight: 600 }}>
                    {tr(lang, { ru: 'Ree Connect IP (без VPN):', uk: 'Ree Connect IP (без VPN):', en: 'Ree Connect IP:' })}
                  </span>
                  <button
                    type="button"
                    className="btn btn-ghost mono"
                    style={{ height: 24, padding: '0 8px', fontSize: 12, color: 'var(--lime)', fontWeight: 700 }}
                    onClick={() => {
                      navigator.clipboard?.writeText(tunnelDirectIp);
                      toast.success(`Публичный IP скопирован: ${tunnelDirectIp}`);
                    }}
                  >
                    <span>{tunnelDirectIp}</span>
                    <Copy size={12} />
                  </button>
                  {tunnelDomain && tunnelDomain !== tunnelDirectIp && (
                    <span className="panel-meta mono" style={{ fontSize: 11 }}>({tunnelDomain})</span>
                  )}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <select
                className="select"
                style={{ width: 215, height: 34, fontSize: 12 }}
                disabled={tunnelRunning || tunnelBusy}
                value={tunnelMode}
                onChange={(e) => setTunnelMode(e.target.value as 'pinggy' | 'playit')}
                aria-label="Ree Connect mode"
              >
                <option value="pinggy">{tr(lang, { ru: 'Быстрый IP (автопереподкл.)', uk: 'Швидкий IP (автоперепідкл.)', en: 'Instant IP (Auto-Reconnect)' })}</option>
                <option value="playit">{tr(lang, { ru: 'Playit.gg (без лимита 30 мин)', uk: 'Playit.gg (без ліміту 30 хв)', en: 'Playit.gg (No 30-min limit)' })}</option>
              </select>

              <button
                type="button"
                className={`btn ${tunnelRunning ? 'btn-danger-outline' : 'btn-primary'}`}
                disabled={tunnelBusy || (!tunnelRunning && (!isThisServerRunning || !hostReady))}
                title={
                  !tunnelRunning && !isThisServerRunning
                    ? tr(lang, {
                        ru: 'Сначала запустите сервер',
                        uk: 'Спочатку запустіть сервер',
                        en: 'Start the server first'
                      })
                    : !tunnelRunning && !hostReady
                      ? tr(lang, {
                          ru: 'Дождитесь полной загрузки сервера',
                          uk: 'Дочекайтеся повного запуску сервера',
                          en: 'Wait for the server to finish starting'
                        })
                      : undefined
                }
                onClick={handleToggleTunnel}
              >
                <Wifi size={13} />
                <span>
                  {tunnelBusy
                    ? tr(lang, { ru: 'Подключение…', uk: 'Підключення…', en: 'Connecting…' })
                    : tunnelRunning
                      ? tr(lang, { ru: 'Выкл. Ree Connect', uk: 'Вимк. Ree Connect', en: 'Stop Ree Connect' })
                      : isThisServerRunning && !hostReady
                        ? tr(lang, { ru: 'Ожидание запуска сервера…', uk: 'Очікування запуску сервера…', en: 'Waiting for server…' })
                        : tr(lang, { ru: 'Ree Connect · Сделать публичный IP', uk: 'Ree Connect · Зробити публічний IP', en: 'Ree Connect · Make Public IP' })}
                </span>
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const addr = tunnelDirectIp || hostAddress || `127.0.0.1:${activeServer.port}`;
                  navigator.clipboard?.writeText(addr);
                  toast.success(`IP скопирован: ${addr}`);
                }}
              >
                <Copy size={13} />
                <span>{tr(lang, { ru: 'Копировать IP', uk: 'Копіювати IP', en: 'Copy IP' })}</span>
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                disabled={syncingClientPack || !onCreateInstance}
                onClick={() => void handleSyncClientModpack()}
                title={tr(lang, {
                  ru: 'Создать или обновить профиль Minecraft с такими же версией, загрузчиком и модами сервера',
                  uk: 'Створити або оновити профіль Minecraft із модами сервера',
                  en: 'Create or sync a client Minecraft profile matching this server'
                })}
              >
                <Package size={13} style={{ color: 'var(--lime)' }} />
                <span>
                  {syncingClientPack
                    ? tr(lang, { ru: 'Синхронизация…', uk: 'Синхронізація…', en: 'Syncing…' })
                    : linkedClientInstance
                      ? tr(lang, { ru: 'Обновить сборку для игры', uk: 'Оновити збірку для гри', en: 'Sync Game Profile' })
                      : tr(lang, { ru: 'Сборка для игры', uk: 'Збірка для гри', en: 'Create Game Profile' })}
                </span>
              </button>

              <button
                type="button"
                className="btn btn-lime-soft"
                disabled={!isThisServerRunning || (!linkedClientInstance && !activeInstance)}
                onClick={() => onJoinServer(`127.0.0.1:${activeServer.port}`, linkedClientInstance?.id || activeInstance?.id)}
              >
                <Play size={13} fill="currentColor" />
                <span>{tr(lang, { ru: 'Зайти в игру', uk: 'Зайти в гру', en: 'Join Game' })}</span>
              </button>

              {serverDir && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => window.obsidianAPI?.system.openPath(serverDir)}
                >
                  <FolderOpen size={13} />
                  <span>{tr(lang, { ru: 'Папка', uk: 'Тека', en: 'Folder' })}</span>
                </button>
              )}

              <HoldToDeleteButton
                idleLabel={tr(lang, { ru: 'Удалить', uk: 'Видалити', en: 'Delete' })}
                holdLabel={tr(lang, { ru: 'Удерживайте…', uk: 'Утримуйте…', en: 'Hold…' })}
                onConfirm={handleDeleteActiveServer}
              />
            </div>
          </section>

          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">{tr(lang, { ru: 'Консоль сервера', uk: 'Консоль сервера', en: 'Live Console' })}</h2>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {['list', 'plugins', 'save-all', `op ${activeAccount?.username || 'Player'}`, 'gamemode creative @a'].map((qc) => (
                  <button
                    key={qc}
                    type="button"
                    className="btn btn-ghost"
                    style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                    disabled={!isThisServerRunning}
                    onClick={() => handleSendCommand(qc)}
                  >
                    /{qc}
                  </button>
                ))}
              </div>
            </div>

            <pre
              className="console-logs"
              style={{
                minHeight: 220,
                maxHeight: 320,
                background: 'var(--bg-void)',
                padding: 10,
                borderRadius: 8,
                overflowY: 'auto',
                fontSize: 12
              }}
            >
              {serverLogs.length > 0
                ? serverLogs.join('\n')
                : tr(lang, {
                    ru: 'Нажмите «Запустить сервер» — ядро скачается автоматически, примет EULA и откроет консоль.',
                    uk: 'Натисніть «Запустити сервер» — ядро завантажиться автоматично, прийме EULA і відкриє консоль.',
                    en: 'Click "Start Server" to download the server engine, accept EULA, and stream logs.'
                  })}
            </pre>

            <form
              className="field-row"
              onSubmit={(e) => {
                e.preventDefault();
                handleSendCommand();
              }}
            >
              <input
                className="input mono"
                value={consoleCmd}
                onChange={(e) => setConsoleCmd(e.target.value)}
                placeholder={tr(lang, { ru: 'Введите команду консоли (напр.: op Nick, say Привет, whitelist add Nick)…', uk: 'Введіть команду консолі (напр.: op Nick, say Привіт)…', en: 'Type server command…' })}
              />
              <button type="submit" className="btn btn-primary" disabled={!isThisServerRunning}>
                <Send size={13} />
                <span>{tr(lang, { ru: 'Отправить', uk: 'Надіслати', en: 'Send' })}</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {/* TAB 2: PLUGINS & MODS */}
      {studioTab === 'addons' && activeServer && (
        <div className="home-grid">
          <div className="home-col">
            <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <h2 className="panel-title">
                  {activeServer.software === 'paper' || activeServer.software === 'purpur'
                    ? tr(lang, { ru: `Установленные плагины (${addons.length})`, uk: `Встановлені плагіни (${addons.length})`, en: `Installed Plugins (${addons.length})` })
                    : tr(lang, { ru: `Установленные моды (${addons.length})`, uk: `Встановлені моди (${addons.length})`, en: `Installed Mods (${addons.length})` })}
                </h2>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="btn btn-secondary" style={{ height: 30, fontSize: 12 }} onClick={handleUploadLocalJars}>
                    <Upload size={13} />
                    <span>{tr(lang, { ru: 'Добавить .jar с ПК', uk: 'Додати .jar з ПК', en: 'Upload .jar' })}</span>
                  </button>
                  <button type="button" className="btn btn-ghost" style={{ height: 30, padding: '0 8px' }} onClick={refreshInspection}>
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>

              {activeServer.software === 'vanilla' ? (
                <div className="panel-meta">
                  {tr(lang, {
                    ru: 'На ядре Vanilla плагины и моды не работают. Переключите ядро на Paper/Purpur (плагины) или Fabric/Forge/NeoForge (моды) во вкладке «Ядро и Настройки».',
                    uk: 'На ядрі Vanilla плагіни й моди не працюють. Змініть ядро на Paper/Purpur (плагіни) або Fabric/Forge/NeoForge (моди).',
                    en: 'Vanilla does not support plugins or mods. Switch to Paper/Purpur or Fabric/Forge/NeoForge in Settings.'
                  })}
                </div>
              ) : addons.length === 0 ? (
                <div className="panel-meta">
                  {tr(lang, {
                    ru: `Папка ${addonsSubDir}/ пока пуста — установите из каталога Modrinth справа или загрузите .jar с компьютера.`,
                    uk: `Тека ${addonsSubDir}/ поки порожня — встановіть з каталогу праворуч або завантажте .jar з ПК.`,
                    en: `No .jar files in ${addonsSubDir}/ yet.`
                  })}
                </div>
              ) : (
                <div className="row-list">
                  {addons.map((ad) => {
                    const metaParts = [
                      ad.modVersion ? `v${ad.modVersion}` : '',
                      ad.mcVersion ? `MC ${ad.mcVersion}` : '',
                      ad.loader || activeServer.software,
                      `${(ad.sizeBytes / 1024).toFixed(0)} KB`
                    ].filter(Boolean);
                    return (
                    <div key={ad.fileName} className="instance-row" style={{ cursor: 'default' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        {ad.iconUrl ? (
                          <img
                            src={ad.iconUrl}
                            alt=""
                            style={{ width: 34, height: 34, borderRadius: 7, objectFit: 'cover', flexShrink: 0, background: 'var(--bg-elevated)', opacity: ad.enabled ? 1 : 0.45 }}
                          />
                        ) : (
                          <span className="instance-mark" style={{ width: 34, height: 34, flexShrink: 0 }}>
                            <Package size={15} />
                          </span>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div className="instance-title" style={{ opacity: ad.enabled ? 1 : 0.55, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {ad.title || ad.displayName}
                          </div>
                          <div className="instance-sub mono" style={{ fontSize: 11 }}>
                            {metaParts.join(' · ')}
                          </div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                        <button
                          type="button"
                          className={`btn ${ad.enabled ? 'btn-lime-soft' : 'btn-secondary'}`}
                          style={{ height: 28, fontSize: 11 }}
                          onClick={async () => {
                            await window.obsidianAPI?.server?.toggleAddon({
                              serverId: activeServer.id,
                              software: activeServer.software,
                              gameDir,
                              fileName: ad.fileName
                            });
                            refreshInspection();
                          }}
                        >
                          {ad.enabled ? tr(lang, { ru: 'Вкл', uk: 'Увімк', en: 'On' }) : tr(lang, { ru: 'Выкл', uk: 'Вимк', en: 'Off' })}
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger-outline"
                          style={{ height: 28, padding: '0 8px' }}
                          onClick={async () => {
                            await window.obsidianAPI?.server?.deleteAddon({
                              serverId: activeServer.id,
                              software: activeServer.software,
                              gameDir,
                              fileName: ad.fileName
                            });
                            refreshInspection();
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <div className="home-col">
            <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <h2 className="panel-title">
                  {activeServer.software === 'paper' || activeServer.software === 'purpur'
                    ? tr(lang, { ru: 'Рекомендуемые плагины', uk: 'Рекомендовані плагіни', en: 'Recommended Plugins' })
                    : tr(lang, { ru: 'Рекомендуемые моды', uk: 'Рекомендовані моди', en: 'Recommended Mods' })}
                </h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <div className="segmented" style={{ padding: 2 }}>
                    <button
                      type="button"
                      className={`seg-btn ${addonSource === 'modrinth' ? 'active' : ''}`}
                      style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
                      onClick={() => {
                        setAddonSource('modrinth');
                        setAddonResults([]);
                      }}
                    >
                      Modrinth
                    </button>
                    {activeServer.software !== 'paper' && activeServer.software !== 'purpur' && (
                      <button
                        type="button"
                        className={`seg-btn ${addonSource === 'curseforge' ? 'active' : ''}`}
                        style={{ height: 26, fontSize: 11.5, padding: '0 10px' }}
                        onClick={() => {
                          setAddonSource('curseforge');
                          setAddonResults([]);
                        }}
                      >
                        CurseForge
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 30, padding: '0 8px' }}
                    title={tr(lang, { ru: 'Открыть на весь экран', uk: 'Відкрити на весь екран', en: 'Open fullscreen catalog' })}
                    disabled={activeServer.software === 'vanilla'}
                    onClick={() => setAddonFullscreenOpen(true)}
                  >
                    <Maximize2 size={13} />
                  </button>
                </div>
              </div>

              <div className="row-list" style={{ gap: 6 }}>
                {(activeServer.software === 'paper' || activeServer.software === 'purpur' ? QUICK_PLUGINS : QUICK_MODS).map((qp) => {
                  const qpInstalled = isCatalogHitInstalled({ project_id: qp.id, slug: qp.id, title: qp.title }, installedAddonKeys);
                  return (
                  <div key={qp.id} className="instance-row" style={{ padding: '8px 10px', cursor: 'default' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      {qp.iconUrl ? (
                        <img
                          src={qp.iconUrl}
                          alt={qp.title}
                          style={{ width: 32, height: 32, borderRadius: 7, objectFit: 'cover', flexShrink: 0, background: 'var(--bg-elevated)' }}
                        />
                      ) : (
                        <span className="instance-mark" style={{ width: 32, height: 32, flexShrink: 0 }}>
                          <Package size={14} />
                        </span>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div className="instance-title">{qp.title}</div>
                        <div className="instance-sub">{qp.desc}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-lime-soft"
                      style={{ height: 28, fontSize: 12, flexShrink: 0 }}
                      disabled={qpInstalled || installingAddonId === qp.id || activeServer.software === 'vanilla'}
                      onClick={() => handleInstallModrinthAddon(qp.id, qp.title, qp.iconUrl)}
                    >
                      {qpInstalled ? <Check size={12} /> : <Download size={12} />}
                      <span>
                        {installingAddonId === qp.id
                          ? '…'
                          : qpInstalled
                            ? tr(lang, { ru: 'Установлено', uk: 'Встановлено', en: 'Installed' })
                            : tr(lang, { ru: 'Ставить', uk: 'Ставити', en: 'Install' })}
                      </span>
                    </button>
                  </div>
                  );
                })}
              </div>

              <form className="field-row" onSubmit={(e) => void handleSearchAddons(e)}>
                <input
                  className="input"
                  value={addonQuery}
                  onChange={(e) => setAddonQuery(e.target.value)}
                  placeholder={
                    addonSource === 'curseforge'
                      ? tr(lang, { ru: 'Поиск на CurseForge…', uk: 'Пошук на CurseForge…', en: 'Search CurseForge…' })
                      : tr(lang, { ru: 'Поиск на Modrinth…', uk: 'Пошук на Modrinth…', en: 'Search Modrinth…' })
                  }
                />
                <button type="submit" className="btn btn-primary" disabled={searchingAddons}>
                  <Search size={13} />
                  <span>{searchingAddons ? '…' : tr(lang, { ru: 'Найти', uk: 'Знайти', en: 'Search' })}</span>
                </button>
              </form>

              {addonResults.length > 0 && (
                <div
                  className="row-list"
                  style={{ maxHeight: 280, overflowY: 'auto' }}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    if (
                      addonsHasMore &&
                      !searchingAddons &&
                      !loadingMoreAddons &&
                      el.scrollHeight - el.scrollTop - el.clientHeight < 90
                    ) {
                      void handleSearchAddons(undefined, addonSource, true);
                    }
                  }}
                >
                  {addonResults.map((hit) => {
                    const isInst = isCatalogHitInstalled(hit, installedAddonKeys);
                    const descText = translatedAddonDescs[hit.project_id] || hit.description;
                    return (
                    <div key={hit.project_id} className="instance-row" style={{ padding: '8px 10px', cursor: 'default' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                        {hit.icon_url ? (
                          <img
                            src={hit.icon_url}
                            alt=""
                            style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', flexShrink: 0, background: 'var(--bg-elevated)' }}
                          />
                        ) : (
                          <span className="instance-mark" style={{ width: 32, height: 32, flexShrink: 0 }}>
                            <Package size={14} />
                          </span>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div className="instance-title">{hit.title}</div>
                          <div className="instance-sub" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 230 }}>
                            {descText}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        className={`btn ${isInst ? 'btn-lime-soft' : 'btn-secondary'}`}
                        style={{ height: 28, fontSize: 12, color: isInst ? undefined : 'var(--lime)', flexShrink: 0 }}
                        disabled={isInst || installingAddonId === hit.project_id}
                        onClick={() => handleInstallAddonHit(hit)}
                      >
                        {isInst ? <Check size={12} /> : <Download size={12} />}
                        <span>
                          {installingAddonId === hit.project_id
                            ? '…'
                            : isInst
                              ? tr(lang, { ru: 'Установлено', uk: 'Встановлено', en: 'Installed' })
                              : tr(lang, { ru: 'Установить', uk: 'Встановити', en: 'Install' })}
                        </span>
                      </button>
                    </div>
                    );
                  })}
                  {loadingMoreAddons && (
                    <div className="panel-meta" style={{ textAlign: 'center', padding: 8, fontSize: 12 }}>
                      {tr(lang, { ru: 'Загрузка ещё…', uk: 'Завантаження ще…', en: 'Loading more…' })}
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 3: WORLDS */}
      {studioTab === 'worlds' && activeServer && (
        <div className="home-grid">
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">{tr(lang, { ru: 'Текущий мир сервера', uk: 'Поточний світ сервера', en: 'Server Worlds' })}</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-secondary" style={{ height: 30, fontSize: 12 }} onClick={handleBackupWorld}>
                  <Archive size={13} />
                  <span>{tr(lang, { ru: 'Бэкап .zip', uk: 'Бекап .zip', en: 'Backup .zip' })}</span>
                </button>
                <button type="button" className="btn btn-danger-outline" style={{ height: 30, fontSize: 12 }} onClick={handleResetWorld}>
                  <Trash2 size={13} />
                  <span>{tr(lang, { ru: 'Новый мир', uk: 'Новий світ', en: 'Reset World' })}</span>
                </button>
              </div>
            </div>

            {worlds.length === 0 ? (
              <div className="panel-meta">
                {tr(lang, { ru: 'Мир пока не создан — запустите сервер или загрузите сохранённый мир справа.', uk: 'Світ поки не створено — запустіть сервер або завантажте збережений світ.', en: 'No world folder yet.' })}
              </div>
            ) : (
              <div className="row-list">
                {worlds.map((w) => (
                  <div key={w.name} className="instance-row" style={{ cursor: 'default' }}>
                    <div>
                      <div className="instance-title">{w.name}</div>
                      <div className="instance-sub mono">{(w.sizeBytes / (1024 * 1024)).toFixed(2)} MB</div>
                    </div>
                    <span className="spec-chip lime">level.dat OK</span>
                  </div>
                ))}
              </div>
            )}

            <div className="field-row" style={{ marginTop: 4 }}>
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={handleImportWorldZip}>
                <Upload size={14} />
                <span>{tr(lang, { ru: 'Загрузить мир (.zip)', uk: 'Завантажити світ (.zip)', en: 'Upload World (.zip)' })}</span>
              </button>
              <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => handleImportWorldFolder()}>
                <FolderOpen size={14} />
                <span>{tr(lang, { ru: 'Выбрать папку мира', uk: 'Обрати теку світу', en: 'Pick World Folder' })}</span>
              </button>
            </div>
          </section>

          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">
                {tr(lang, { ru: 'Перенести мир из одиночной игры', uk: 'Перенести світ з одиночної гри', en: 'Import Singleplayer World' })}
              </h2>
            </div>
            {soloWorlds.length === 0 ? (
              <div className="panel-meta">
                {tr(lang, { ru: 'В ваших сборках Reit Launcher пока нет сохранённых одиночных миров.', uk: 'У ваших збірках поки немає збережених одиночних світів.', en: 'No solo worlds found in instances.' })}
              </div>
            ) : (
              <div className="row-list" style={{ maxHeight: 300, overflowY: 'auto' }}>
                {soloWorlds.map((sw) => (
                  <div key={sw.path} className="instance-row" style={{ cursor: 'default' }}>
                    <div>
                      <div className="instance-title">{sw.name}</div>
                      <div className="instance-sub">{sw.instanceId}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-lime-soft"
                      style={{ height: 30, fontSize: 12 }}
                      onClick={() => handleImportWorldFolder(sw.path)}
                    >
                      <Upload size={13} />
                      <span>{tr(lang, { ru: 'Загрузить на сервер', uk: 'Завантажити на сервер', en: 'Use World' })}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="panel" style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">
                {tr(lang, { ru: 'Скачать карты и режимы (OneBlock / SkyBlock / Parkour)', uk: 'Завантажити карти і режими (OneBlock / SkyBlock)', en: 'Download Game Modes & Maps' })}
              </h2>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ height: 30, fontSize: 12, padding: '0 10px' }}
                onClick={() => setMapFullscreenOpen(true)}
              >
                <Maximize2 size={13} />
                <span>{tr(lang, { ru: 'На весь экран', uk: 'На весь екран', en: 'Fullscreen' })}</span>
              </button>
            </div>

            <div className="row-list" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 8 }}>
              {CURATED_SERVER_MAPS.map((mp) => (
                <div key={mp.id} className="instance-row" style={{ padding: '10px 12px', cursor: 'default' }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="instance-title">{mp.title}</div>
                    <div className="instance-sub">{mp.desc}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-lime-soft"
                    style={{ height: 28, fontSize: 12, flexShrink: 0 }}
                    disabled={installingMapId === mp.id}
                    onClick={async () => {
                      if (!activeServer || !window.obsidianAPI?.server?.installWorldUrl) return;
                      if (mp.mode === 'plugin' && activeServer.software !== 'paper' && activeServer.software !== 'purpur') {
                        toast.warning(tr(lang, { ru: 'Этот режим требует Paper или Purpur', uk: 'Цей режим потребує Paper або Purpur', en: 'Requires Paper or Purpur' }));
                        return;
                      }
                      setInstallingMapId(mp.id);
                      try {
                        const file = await resolveModrinthFile(mp.id, activeServer.version);
                        if (!file) {
                          toast.error(tr(lang, { ru: `Нет файла карты для ${activeServer.version}`, uk: `Немає файлу карти для ${activeServer.version}`, en: 'No compatible release found' }));
                          return;
                        }
                        await window.obsidianAPI.server.installWorldUrl({
                          serverId: activeServer.id,
                          gameDir,
                          url: file.url,
                          fileName: file.fileName,
                          mode: mp.mode
                        });
                        await refreshInspection();
                        toast.success(tr(lang, { ru: `Режим «${mp.title}» установлен!`, uk: `Режим «${mp.title}» встановлено!`, en: `Installed "${mp.title}"!` }));
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Map install failed');
                      } finally {
                        setInstallingMapId(null);
                      }
                    }}
                  >
                    <Download size={12} />
                    <span>{installingMapId === mp.id ? '…' : tr(lang, { ru: 'Ставить', uk: 'Ставити', en: 'Install' })}</span>
                  </button>
                </div>
              ))}
            </div>

            <form
              className="field-row"
              onSubmit={(e) => {
                e.preventDefault();
                void handleSearchMaps(false);
              }}
            >
              <input
                className="input"
                value={mapQuery}
                onChange={(e) => setMapQuery(e.target.value)}
                placeholder={tr(lang, { ru: 'Поиск карт и режимов (skyblock, oneblock, parkour, bedwars)…', uk: 'Пошук карт і режимів (skyblock, oneblock, parkour)…', en: 'Search maps & datapacks…' })}
              />
              <button type="submit" className="btn btn-primary" disabled={searchingMaps}>
                <Search size={13} />
                <span>{searchingMaps ? '…' : tr(lang, { ru: 'Найти карту', uk: 'Знайти карту', en: 'Find Map' })}</span>
              </button>
            </form>

            {mapResults.length > 0 && (
              <div
                className="row-list"
                style={{ maxHeight: 280, overflowY: 'auto' }}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  if (mapsHasMore && !searchingMaps && !loadingMoreMaps && el.scrollHeight - el.scrollTop - el.clientHeight < 90) {
                    void handleSearchMaps(true);
                  }
                }}
              >
                {mapResults.map((hit) => (
                  <div key={hit.project_id} className="instance-row" style={{ padding: '8px 10px', cursor: 'default' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      {hit.icon_url ? (
                        <img src={hit.icon_url} alt="" style={{ width: 32, height: 32, borderRadius: 6, objectFit: 'cover', flexShrink: 0 }} />
                      ) : (
                        <span className="instance-mark" style={{ width: 32, height: 32, flexShrink: 0 }}><Globe size={14} /></span>
                      )}
                      <div style={{ minWidth: 0 }}>
                        <div className="instance-title">{hit.title}</div>
                        <div className="instance-sub">{hit.description}</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 28, fontSize: 12, color: 'var(--lime)', flexShrink: 0 }}
                      disabled={installingMapId === hit.project_id}
                      onClick={async () => {
                        if (!activeServer || !window.obsidianAPI?.server?.installWorldUrl) return;
                        setInstallingMapId(hit.project_id);
                        try {
                          const file = await resolveModrinthFile(hit.project_id, activeServer.version);
                          if (!file) {
                            toast.error('Файл карты не найден');
                            return;
                          }
                          await window.obsidianAPI.server.installWorldUrl({
                            serverId: activeServer.id,
                            gameDir,
                            url: file.url,
                            fileName: file.fileName,
                            mode: 'datapack'
                          });
                          await refreshInspection();
                          toast.success(`Карта/режим «${hit.title}» установлен!`);
                        } catch (err) {
                          toast.error(err instanceof Error ? err.message : 'Install failed');
                        } finally {
                          setInstallingMapId(null);
                        }
                      }}
                    >
                      <Download size={12} />
                      <span>{installingMapId === hit.project_id ? '…' : tr(lang, { ru: 'Установить', uk: 'Встановити', en: 'Install' })}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: SETTINGS & ENGINE */}
      {studioTab === 'settings' && activeServer && (
        <form className="panel" onSubmit={handleSaveProperties} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <h2 className="panel-title">server.properties & {tr(lang, { ru: 'Ядро', uk: 'Ядро', en: 'Engine' })}</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <HoldToDeleteButton
                idleLabel={tr(lang, { ru: 'Удалить сервер', uk: 'Видалити сервер', en: 'Delete Server' })}
                holdLabel={tr(lang, { ru: 'Удерживайте…', uk: 'Утримуйте…', en: 'Hold…' })}
                onConfirm={handleDeleteActiveServer}
              />
              <button type="submit" className="btn btn-primary">
                <Check size={14} />
                <span>{tr(lang, { ru: 'Сохранить настройки', uk: 'Зберегти налаштування', en: 'Save Properties' })}</span>
              </button>
            </div>
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">{tr(lang, { ru: 'Ядро сервера', uk: 'Ядро сервера', en: 'Software' })}</label>
              <select
                className="select"
                value={activeServer.software}
                onChange={(e) => onUpdateHostedServer(activeServer.id, { software: e.target.value as ServerSoftware })}
              >
                {ENGINES.map((eng) => (
                  <option key={eng.id} value={eng.id}>{eng.name}</option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">{tr(lang, { ru: 'Версия Minecraft', uk: 'Версія Minecraft', en: 'Version' })}</label>
              <select
                className="select"
                value={activeServer.version}
                onChange={(e) => onUpdateHostedServer(activeServer.id, { version: e.target.value })}
              >
                {releaseVersions.map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>
            <div className="field" style={{ width: 130 }}>
              <label className="field-label">RAM (MB)</label>
              <input
                type="number"
                className="input mono"
                step={512}
                min={1024}
                max={systemRamGb * 1024}
                value={activeServer.ramMb}
                onChange={(e) => onUpdateHostedServer(activeServer.id, { ramMb: Number(e.target.value) || 2048 })}
              />
            </div>
            <div className="field" style={{ width: 110 }}>
              <label className="field-label">{tr(lang, { ru: 'Порт', uk: 'Порт', en: 'Port' })}</label>
              <input
                type="number"
                className="input mono"
                value={propsMap['server-port'] || String(activeServer.port)}
                onChange={(e) => setPropsMap((p) => ({ ...p, 'server-port': e.target.value }))}
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: 2 }}>
              <label className="field-label">MOTD ({tr(lang, { ru: 'Описание в списке', uk: 'Опис у списку', en: 'Server Description' })})</label>
              <input
                className="input"
                value={propsMap.motd ?? ''}
                onChange={(e) => setPropsMap((p) => ({ ...p, motd: e.target.value }))}
              />
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">{tr(lang, { ru: 'Сид мира', uk: 'Сід світу', en: 'World Seed' })}</label>
              <input
                className="input mono"
                value={propsMap['level-seed'] ?? ''}
                onChange={(e) => setPropsMap((p) => ({ ...p, 'level-seed': e.target.value }))}
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">{tr(lang, { ru: 'Режим игры', uk: 'Режим гри', en: 'Gamemode' })}</label>
              <select className="select" value={propsMap.gamemode || 'survival'} onChange={(e) => setPropsMap((p) => ({ ...p, gamemode: e.target.value }))}>
                <option value="survival">Survival</option>
                <option value="creative">Creative</option>
                <option value="adventure">Adventure</option>
                <option value="spectator">Spectator</option>
              </select>
            </div>
            <div className="field" style={{ flex: 1 }}>
              <label className="field-label">{tr(lang, { ru: 'Сложность', uk: 'Складність', en: 'Difficulty' })}</label>
              <select className="select" value={propsMap.difficulty || 'normal'} onChange={(e) => setPropsMap((p) => ({ ...p, difficulty: e.target.value }))}>
                <option value="peaceful">Peaceful</option>
                <option value="easy">Easy</option>
                <option value="normal">Normal</option>
                <option value="hard">Hard</option>
              </select>
            </div>
            <div className="field" style={{ width: 120 }}>
              <label className="field-label">{tr(lang, { ru: 'Слоты', uk: 'Слоти', en: 'Max Players' })}</label>
              <input className="input mono" type="number" value={propsMap['max-players'] || '20'} onChange={(e) => setPropsMap((p) => ({ ...p, 'max-players': e.target.value }))} />
            </div>
            <div className="field" style={{ width: 120 }}>
              <label className="field-label">{tr(lang, { ru: 'Прорисовка', uk: 'Дальність', en: 'View Dist' })}</label>
              <input className="input mono" type="number" min={2} max={32} value={propsMap['view-distance'] || '10'} onChange={(e) => setPropsMap((p) => ({ ...p, 'view-distance': e.target.value }))} />
            </div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, paddingTop: 4 }}>
            {[
              { key: 'online-mode', label: tr(lang, { ru: 'Только лицензия (online-mode)', uk: 'Тільки ліцензія (online-mode)', en: 'Online Mode (Cracked off)' }) },
              { key: 'pvp', label: 'PvP' },
              { key: 'allow-flight', label: tr(lang, { ru: 'Полёты (allow-flight)', uk: 'Польоти (allow-flight)', en: 'Allow Flight' }) },
              { key: 'white-list', label: 'Whitelist' },
              { key: 'enable-command-block', label: tr(lang, { ru: 'Командные блоки', uk: 'Командні блоки', en: 'Command Blocks' }) }
            ].map((tog) => (
              <label key={tog.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={propsMap[tog.key] === 'true'}
                  onChange={(e) => setPropsMap((p) => ({ ...p, [tog.key]: e.target.checked ? 'true' : 'false' }))}
                />
                <span>{tog.label}</span>
              </label>
            ))}
          </div>
        </form>
      )}

      {/* TAB 5: PLAYERS / OP / WHITELIST */}
      {studioTab === 'players' && activeServer && (
        <div className="home-grid">
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">{tr(lang, { ru: 'Управление игроками (вживую)', uk: 'Керування гравцями (наживо)', en: 'Player Actions' })}</h2>
            </div>

            {!isThisServerRunning && (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: 10,
                  background: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  color: '#fbbf24',
                  fontSize: 12.5,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8
                }}
              >
                <Shield size={14} style={{ flexShrink: 0 }} />
                <span>
                  {tr(lang, {
                    ru: 'Сначала запустите сервер, чтобы выдавать OP, Whitelist, Kick и Ban.',
                    uk: 'Спочатку запустіть сервер, щоб видавати OP, Whitelist, Kick і Ban.',
                    en: 'Start the server first to manage OP, Whitelist, Kick, and Ban.'
                  })}
                </span>
              </div>
            )}

            <div className="field">
              <label className="field-label">{tr(lang, { ru: 'Никнейм игрока', uk: 'Нікнейм гравця', en: 'Player Username' })}</label>
              <input className="input mono" value={playerInput} onChange={(e) => setPlayerInput(e.target.value)} placeholder="Seniiree" />
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-lime-soft" disabled={!isThisServerRunning || !playerInput.trim()} onClick={() => playerInput.trim() && handleSendCommand(`op ${playerInput.trim()}`)}>
                <Shield size={13} />
                <span>OP</span>
              </button>
              <button type="button" className="btn btn-secondary" disabled={!isThisServerRunning || !playerInput.trim()} onClick={() => playerInput.trim() && handleSendCommand(`deop ${playerInput.trim()}`)}>
                <span>De-OP</span>
              </button>
              <button type="button" className="btn btn-secondary" disabled={!isThisServerRunning || !playerInput.trim()} onClick={() => playerInput.trim() && handleSendCommand(`whitelist add ${playerInput.trim()}`)}>
                <span>Whitelist +</span>
              </button>
              <button type="button" className="btn btn-secondary" disabled={!isThisServerRunning || !playerInput.trim()} onClick={() => playerInput.trim() && handleSendCommand(`whitelist remove ${playerInput.trim()}`)}>
                <span>Whitelist -</span>
              </button>
              <button type="button" className="btn btn-danger-outline" disabled={!isThisServerRunning || !playerInput.trim()} onClick={() => playerInput.trim() && handleSendCommand(`kick ${playerInput.trim()}`)}>
                <span>Kick</span>
              </button>
              <button type="button" className="btn btn-danger-outline" disabled={!isThisServerRunning || !playerInput.trim()} onClick={() => playerInput.trim() && handleSendCommand(`ban ${playerInput.trim()}`)}>
                <span>Ban</span>
              </button>
            </div>
          </section>

          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">OP ({opsList.length}) & Whitelist ({whitelist.length})</h2>
            </div>
            <div className="panel-meta">
              {opsList.length === 0
                ? tr(lang, { ru: 'Операторов пока нет — нажмите кнопку OP после запуска сервера.', uk: 'Операторів поки немає — натисніть OP після запуску сервера.', en: 'No OPs yet.' })
                : opsList.map((o) => o.name).join(', ')}
            </div>
            {whitelist.length > 0 && (
              <div className="panel-meta">Whitelist: {whitelist.map((w) => w.name).join(', ')}</div>
            )}
          </section>
        </div>
      )}

      {/* TAB 6: SAVED SERVERS & e4mc */}
      {studioTab === 'multiplayer' && (
        <div className="home-grid">
          <div className="home-col">
            <form className="panel" onSubmit={handleAddBookmark} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="panel-header" style={{ marginBottom: 0 }}>
                <h2 className="panel-title">{tr(lang, { ru: 'Добавить внешний сервер', uk: 'Додати зовнішній сервер', en: 'Add Server Bookmark' })}</h2>
              </div>
              <div className="field-row">
                <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={tr(lang, { ru: 'Название', uk: 'Назва', en: 'Name' })} />
                <input className="input mono" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="ip:port" required />
              </div>
              <div className="field-row">
                <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={tr(lang, { ru: 'Заметка', uk: 'Нотатка', en: 'Note' })} />
                <button type="submit" className="btn btn-primary">
                  <Plus size={14} />
                  <span>{tr(lang, { ru: 'Добавить', uk: 'Додати', en: 'Add' })}</span>
                </button>
              </div>
            </form>

            <section className="panel">
              <div className="panel-header">
                <h2 className="panel-title">{tr(lang, { ru: 'Закладки серверов', uk: 'Закладки серверів', en: 'Bookmarks' })} ({servers.length})</h2>
              </div>
              {servers.length === 0 ? (
                <div className="panel-meta">{tr(lang, { ru: 'Серверы ещё не добавлены.', uk: 'Сервери ще не додані.', en: 'No bookmarks yet.' })}</div>
              ) : (
                <div className="row-list">
                  {servers.map((srv) => (
                    <div key={srv.id} className="instance-row" style={{ cursor: 'default' }}>
                      <div className="instance-row-left">
                        <span className="instance-mark">{srv.name.slice(0, 2).toUpperCase()}</span>
                        <div>
                          <div className="instance-title">{srv.name}</div>
                          <div className="instance-sub mono">{srv.address}{srv.note ? ` · ${srv.note}` : ''}</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn btn-primary" style={{ height: 30, fontSize: 12 }} onClick={() => onJoinServer(srv.address)}>
                          <Play size={12} fill="currentColor" />
                          <span>{tr(lang, { ru: 'Войти', uk: 'Увійти', en: 'Join' })}</span>
                        </button>
                        <button type="button" className="btn btn-danger-outline" style={{ height: 30, padding: '0 8px' }} onClick={() => onDeleteServer(srv.id)}>
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">{tr(lang, { ru: 'Игра с друзьями без портов (e4mc)', uk: 'Гра з друзями без портів (e4mc)', en: 'Share World via e4mc' })}</h2>
              <Wifi size={16} color="var(--accent-hover)" />
            </div>
            <p className="panel-meta" style={{ margin: 0 }}>
              {tr(lang, {
                ru: 'Установите мод e4mc в сборку — кнопка «Открыть для сети» выдаст публичный адрес для друзей без VPN.',
                uk: 'Встановіть мод e4mc у збірку — кнопка «Відкрити для мережі» видасть публічну адресу для друзів без VPN.',
                en: 'Install e4mc into your profile to turn Open to LAN into a public link.'
              })}
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="spec-chip">{activeInstance ? `${activeInstance.name} (${activeInstance.loader})` : '—'}</span>
              <button type="button" className="btn btn-primary" disabled={installingE4mc || !activeInstance} onClick={handleInstallE4mc}>
                <Download size={14} />
                <span>{installingE4mc ? '…' : tr(lang, { ru: 'Установить e4mc', uk: 'Встановити e4mc', en: 'Install e4mc' })}</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {activeServer && (
        <FullscreenCatalogModal
          open={addonFullscreenOpen}
          title={
            activeServer.software === 'paper' || activeServer.software === 'purpur'
              ? tr(lang, { ru: `Плагины для «${activeServer.name}»`, uk: `Плагіни для «${activeServer.name}»`, en: `Plugins for ${activeServer.name}` })
              : tr(lang, { ru: `Моды для «${activeServer.name}»`, uk: `Моди для «${activeServer.name}»`, en: `Mods for ${activeServer.name}` })
          }
          subtitle={`${activeServer.software.toUpperCase()} ${activeServer.version}`}
          lang={lang}
          sources={
            activeServer.software === 'paper' || activeServer.software === 'purpur'
              ? [{ id: 'modrinth', label: 'Modrinth' }]
              : [
                  { id: 'modrinth', label: 'Modrinth' },
                  { id: 'curseforge', label: 'CurseForge' }
                ]
          }
          activeSource={addonSource}
          onChangeSource={(src) => {
            if (src === 'modrinth' || src === 'curseforge') {
              setAddonSource(src);
              setAddonResults([]);
            }
          }}
          query={addonQuery}
          onChangeQuery={setAddonQuery}
          onSubmitSearch={() => void handleSearchAddons(undefined, addonSource, false)}
          items={addonResults}
          loading={searchingAddons}
          loadingMore={loadingMoreAddons}
          hasMore={addonsHasMore}
          onLoadMore={() => void handleSearchAddons(undefined, addonSource, true)}
          installingId={installingAddonId}
          isInstalled={(hit) => isCatalogHitInstalled(hit, installedAddonKeys)}
          onInstall={(hit) => void handleInstallAddonHit(hit)}
          onClose={() => setAddonFullscreenOpen(false)}
        />
      )}

      {activeServer && (
        <FullscreenCatalogModal
          open={mapFullscreenOpen}
          title={tr(lang, { ru: `Карты и датапаки для «${activeServer.name}»`, uk: `Карти та датапаки для «${activeServer.name}»`, en: `Maps & Datapacks for ${activeServer.name}` })}
          subtitle={`MC ${activeServer.version}`}
          lang={lang}
          sources={[{ id: 'modrinth', label: 'Modrinth' }]}
          activeSource="modrinth"
          onChangeSource={() => {}}
          query={mapQuery}
          onChangeQuery={setMapQuery}
          onSubmitSearch={() => void handleSearchMaps(false)}
          items={mapResults}
          loading={searchingMaps}
          loadingMore={loadingMoreMaps}
          hasMore={mapsHasMore}
          onLoadMore={() => void handleSearchMaps(true)}
          installingId={installingMapId}
          onInstall={(hit) => void handleInstallMapHit(hit)}
          onClose={() => setMapFullscreenOpen(false)}
        />
      )}
    </div>
  );
};
