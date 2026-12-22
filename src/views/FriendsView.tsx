import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowLeftRight,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  Gamepad2,
  Gift,
  Image as ImageIcon,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Package,
  Phone,
  PhoneOff,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
  Video,
  VideoOff,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import { toast } from 'sonner';
import {
  FriendMessage,
  FriendRecord,
  GiftCatalogItem,
  HostedServerProfile,
  LanguageCode,
  LimitedSupplyClaim,
  MinecraftInstance,
  ModpackShareItem,
  ModpackSharePayload,
  ReceivedGift,
  ReeIdProfile,
  SavedServer
} from '../types/launcher';
import { tr } from '../lib/i18n';
import { playCallSound, startIncomingRingtone, stopIncomingRingtone, startOutgoingRingback, stopOutgoingRingback } from '../lib/callSounds';
import { GIFT_CATALOG, formatReeCoins, getGiftById, getGiftDesc, getGiftTitle, resolveGiftsList, sortGiftsForDisplay } from '../lib/reeCoins';
import {
  getInstanceDir,
  installAssetToInstance,
  installModToInstance,
  listInstanceMods,
  resolveModrinthFile,
  searchModrinth
} from '../lib/bridge';
import {
  E2eeKeyBundle,
  E2eePairContext,
  PublicReeProfileSnapshot,
  buildSignedKeyHello,
  computeSafetyNumber,
  derivePrivatePairContext,
  downscaleImageDataUrl,
  encryptSignedDmPacket,
  ensureMyE2eeIdentity,
  fetchPublicReeProfile,
  getInboxTopic,
  isAllowedModAssetUrl,
  isSafeRasterDataUrl,
  parseInviteKeyToken,
  sendEncryptedChatMessage,
  sendRelayPacket,
  setRelayActivityMode,
  verifySignedKeyHello
} from '../lib/friendsRelay';
import { CollectiblePatternBg, CollectibleSymbolIcon } from '../components/CollectiblePatternBg';
import { BadgeIconBar } from '../components/BadgeIconBar';

interface FriendsViewProps {
  reeId: ReeIdProfile | null;
  friends: FriendRecord[];
  friendMessages: Record<string, FriendMessage[]>;
  selectedPeer?: string;
  onSelectPeer?: (username: string) => void;
  unreadByPeer?: Record<string, number>;
  onRegisterRtcSignalHandler?: (
    handler: ((ev: { sender: string; payload: Record<string, unknown> }) => void) | null
  ) => void;
  pendingAcceptCall?: {
    from: string;
    displayName?: string;
    avatarUrl?: string;
    sdp: RTCSessionDescriptionInit;
    video: boolean;
    callId: string;
    pairCtx: E2eePairContext;
    queuedIce: RTCIceCandidateInit[];
  } | null;
  onConsumePendingAcceptCall?: () => void;
  isViewVisible?: boolean;
  onCallActiveChange?: (active: boolean) => void;
  onReturnToFriendsTab?: () => void;
  instances: MinecraftInstance[];
  activeInstance: MinecraftInstance | undefined;
  servers: SavedServer[];
  hostedServers: HostedServerProfile[];
  tunnelDirectAddress?: string;
  gameDir: string;
  reeCoinsBalance?: number;
  receivedGifts?: ReceivedGift[];
  limitedClaims?: Record<string, LimitedSupplyClaim[]>;
  effectiveCatalog?: GiftCatalogItem[];
  lang: LanguageCode;
  onUpdateReeIdKeys?: (keys: NonNullable<ReeIdProfile['e2eeKeys']>) => void;
  onSpendCoinsForGift?: (gift: GiftCatalogItem) => { ok: boolean; serial?: number };
  onSendGiftToFriend?: (peerUsername: string, gift: GiftCatalogItem, note: string) => Promise<boolean>;
  onOpenCoins?: () => void;
  onAddFriend: (friend: FriendRecord, opts?: { forceKeyUpdate?: boolean }) => void;
  onRemoveFriend: (username: string) => void;
  blockedUsers?: string[];
  onBlockUser?: (username: string) => void;
  onUnblockUser?: (username: string) => void;
  onAppendMessage: (peerUsername: string, msg: FriendMessage) => void;
  onCreateInstance: (
    inst: Omit<MinecraftInstance, 'id' | 'modsCount' | 'lastPlayed' | 'playTimeMinutes'>,
    explicitId?: string
  ) => void;
  onPlayInstance: (instanceId: string, serverAddress?: string) => void;
  onAddServer?: (srv: { name: string; address: string; note?: string }) => void;
  onModsChanged?: (instanceId: string, modsCount: number) => void;
  onOpenReeId: () => void;
}

function formatMsgTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function isSafeFileName(name?: string): boolean {
  if (!name || typeof name !== 'string') return false;
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes('\0')) return false;
  return /\.(jar|zip|litemod)$/i.test(name);
}

function isValidServerAddress(addr?: string): boolean {
  if (!addr || typeof addr !== 'string') return false;
  return /^[a-zA-Z0-9.-]{1,120}(:\d{1,5})?$/.test(addr.trim());
}

const RTC_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

function isRenderableAvatar(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  return (
    isSafeRasterDataUrl(url) ||
    url.startsWith('https://') ||
    url.startsWith('./') ||
    url.startsWith('reit-media://')
  );
}

const CHAT_LINK_RE =
  /(https?:\/\/[^\s<>"']+|(?<![@\w./-])(?:www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>"']*)?|(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:com|net|org|ru|ua|uk|io|gg|me|tv|be|co|dev|app|xyz|info|pro|site|online|store|shop|club|fun|su|by|kz|de|fr|pl|eu|gov|edu)(?::\d{2,5})?(?:\/[^\s<>"']*)?))/gi;

function openChatExternalLink(href: string): void {
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
    const safeUrl = parsed.toString();
    if (window.obsidianAPI?.system?.openExternal) {
      void window.obsidianAPI.system.openExternal(safeUrl);
    } else {
      window.open(safeUrl, '_blank', 'noopener,noreferrer');
    }
  } catch {
    // ignore malformed URL
  }
}

function splitTrailingLinkPunctuation(raw: string): { core: string; trail: string } {
  let core = raw;
  let trail = '';
  while (core.length > 0) {
    const ch = core[core.length - 1];
    if (ch === '.' || ch === ',' || ch === ';' || ch === ':' || ch === '!' || ch === '?' || ch === '»') {
      trail = ch + trail;
      core = core.slice(0, -1);
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      const opener = ch === ')' ? '(' : ch === ']' ? '[' : '{';
      const opens = core.split(opener).length - 1;
      const closes = core.split(ch).length - 1;
      if (closes > opens) {
        trail = ch + trail;
        core = core.slice(0, -1);
        continue;
      }
    }
    break;
  }
  return { core, trail };
}

function renderChatTextWithLinks(text: string, isMine: boolean): React.ReactNode {
  if (!text) return null;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  CHAT_LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CHAT_LINK_RE.exec(text)) !== null) {
    const start = match.index;
    const raw = match[0];
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }
    const { core, trail } = splitTrailingLinkPunctuation(raw);
    const candidateHref = /^https?:\/\//i.test(core) ? core : `https://${core}`;
    let safeHref = '';
    try {
      const parsed = new URL(candidateHref);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        safeHref = parsed.toString();
      }
    } catch {
      safeHref = '';
    }
    if (safeHref && core) {
      nodes.push(
        <a
          key={`lnk-${start}`}
          href={safeHref}
          title={safeHref}
          rel="noopener noreferrer"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            openChatExternalLink(safeHref);
          }}
          style={{
            color: isMine ? '#c7ff4d' : 'var(--lime)',
            textDecoration: 'underline',
            textUnderlineOffset: '2px',
            cursor: 'pointer',
            overflowWrap: 'anywhere',
            wordBreak: 'break-word'
          }}
        >
          {core}
        </a>
      );
      if (trail) nodes.push(trail);
    } else {
      nodes.push(raw);
    }
    lastIndex = start + raw.length;
  }
  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes.length > 0 ? nodes : text;
}

const PeerAvatar: React.FC<{
  username: string;
  displayName?: string;
  avatarUrl?: string;
  size?: number;
}> = ({ username, displayName, avatarUrl, size = 30 }) => {
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    setBroken(false);
  }, [avatarUrl]);
  const valid = !broken && isRenderableAvatar(avatarUrl);
  if (valid) {
    return (
      <img
        src={avatarUrl}
        alt={displayName || username}
        onError={() => setBroken(true)}
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          objectFit: 'cover',
          flexShrink: 0,
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-elevated)'
        }}
      />
    );
  }
  return (
    <span
      className="instance-mark"
      style={{
        width: size,
        height: size,
        fontSize: Math.max(10, Math.round(size * 0.38)),
        flexShrink: 0,
        borderRadius: '50%'
      }}
    >
      {(username || '?').slice(0, 2).toUpperCase()}
    </span>
  );
};

function formatCallDuration(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

const CallVideoStream: React.FC<{
  stream: MediaStream | null;
  streamKey?: number | string;
  fit?: 'contain' | 'cover';
  mirror?: boolean;
  style?: React.CSSProperties;
}> = ({ stream, streamKey, fit = 'cover', mirror = false, style }) => {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    if (stream) {
      void el.play().catch(() => {});
    }
  }, [stream, streamKey]);

  return (
    <video
      ref={ref}
      autoPlay
      muted
      playsInline
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        objectFit: fit,
        background: '#050508',
        ...(mirror ? { transform: 'scaleX(-1)' } : {}),
        ...style
      }}
    />
  );
};

export const FriendsView: React.FC<FriendsViewProps> = ({
  reeId,
  friends,
  friendMessages,
  selectedPeer: controlledSelectedPeer,
  onSelectPeer,
  unreadByPeer = {},
  onRegisterRtcSignalHandler,
  pendingAcceptCall,
  onConsumePendingAcceptCall,
  isViewVisible = true,
  onCallActiveChange,
  onReturnToFriendsTab,
  instances,
  activeInstance,
  servers,
  hostedServers,
  tunnelDirectAddress,
  gameDir,
  reeCoinsBalance = 0,
  receivedGifts = [],
  limitedClaims = {},
  effectiveCatalog,
  lang,
  onUpdateReeIdKeys,
  onSpendCoinsForGift,
  onSendGiftToFriend,
  onOpenCoins,
  onAddFriend,
  onRemoveFriend,
  blockedUsers = [],
  onBlockUser,
  onUnblockUser,
  onAppendMessage,
  onCreateInstance,
  onPlayInstance,
  onAddServer,
  onModsChanged,
  onOpenReeId
}) => {
  const myUsername = (reeId?.connected ? reeId.username : '') || '';
  const blockedSet = useMemo(
    () => new Set(blockedUsers.map((u) => u.trim().toLowerCase()).filter(Boolean)),
    [blockedUsers]
  );
  const visibleFriends = useMemo(
    () =>
      friends.filter((f) => {
        if (!f?.username) return false;
        const low = f.username.trim().toLowerCase();
        if (myUsername && low === myUsername.toLowerCase()) return false;
        if (blockedSet.has(low)) return false;
        return true;
      }),
    [friends, myUsername, blockedSet]
  );
  const [confirmAction, setConfirmAction] = useState<{ type: 'remove' | 'block'; username: string; displayName?: string } | null>(null);
  const [showBlockedList, setShowBlockedList] = useState(false);
  const [myKeys, setMyKeys] = useState<E2eeKeyBundle | null>(reeId?.e2eeKeys || null);
  const [myInviteToken, setMyInviteToken] = useState('');
  const [friendInput, setFriendInput] = useState('');
  const addingFriendRef = useRef(false);
  const [addingFriend, setAddingFriend] = useState(false);
  const [localSelectedPeer, setLocalSelectedPeer] = useState<string>(visibleFriends[0]?.username || '');
  const selectedPeer = controlledSelectedPeer !== undefined ? controlledSelectedPeer : localSelectedPeer;
  const setSelectedPeer = (nextPeer: string) => {
    setLocalSelectedPeer(nextPeer);
    onSelectPeer?.(nextPeer);
  };
  const [pairCtx, setPairCtx] = useState<E2eePairContext | null>(null);
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [installingMsgId, setInstallingMsgId] = useState<string | null>(null);
  const installingModpackRef = useRef(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [giftModalOpen, setGiftModalOpen] = useState(false);
  const [selectedGiftItem, setSelectedGiftItem] = useState<GiftCatalogItem>(GIFT_CATALOG[0]);
  const [chatGiftNote, setChatGiftNote] = useState('');
  const [shareInstanceId, setShareInstanceId] = useState(activeInstance?.id || instances[0]?.id || '');
  const [shareHostedServerId, setShareHostedServerId] = useState<string>(hostedServers[0]?.id || '');
  const [inviteIp, setInviteIp] = useState(
    tunnelDirectAddress || servers[0]?.address || (hostedServers[0] ? `127.0.0.1:${hostedServers[0].port}` : '')
  );

  useEffect(() => {
    if (!shareHostedServerId) return;
    const srv = hostedServers.find((s) => s.id === shareHostedServerId);
    if (!srv) return;
    const targetLoader =
      srv.software === 'fabric' || srv.software === 'forge' || srv.software === 'neoforge'
        ? srv.software
        : 'vanilla';
    const match =
      instances.find((i) => i.notes?.includes(`hostedServerId:${srv.id}`)) ||
      instances.find((i) => i.version === srv.version && i.loader === targetLoader) ||
      instances.find((i) => i.version === srv.version);
    if (match) setShareInstanceId(match.id);
    if (tunnelDirectAddress) setInviteIp(tunnelDirectAddress);
  }, [shareHostedServerId, hostedServers, instances, tunnelDirectAddress]);
  const [profileSearchInput, setProfileSearchInput] = useState('');
  const [searchingProfile, setSearchingProfile] = useState(false);
  const [inspectingUsername, setInspectingUsername] = useState<string | null>(null);
  const [inspectedProfile, setInspectedProfile] = useState<PublicReeProfileSnapshot | null>(null);
  const [inspectedGift, setInspectedGift] = useState<ReceivedGift | null>(null);
  const inspectSeqRef = useRef(0);

  // Encrypted WebRTC audio/video call state
  const [callState, setCallState] = useState<'idle' | 'calling' | 'ringing' | 'connected'>('idle');
  const [micMuted, setMicMuted] = useState(false);
  const [camEnabled, setCamEnabled] = useState(false);
  const [remoteHasVideo, setRemoteHasVideo] = useState(false);
  const [remoteCamEnabled, setRemoteCamEnabled] = useState<boolean | null>(null);
  const [remoteMicMuted, setRemoteMicMuted] = useState(false);
  const [remoteMediaTick, setRemoteMediaTick] = useState(0);
  const [localMediaTick, setLocalMediaTick] = useState(0);
  const [callDurationSec, setCallDurationSec] = useState(0);
  const [callExpanded, setCallExpanded] = useState(false);
  const [focusedStream, setFocusedStream] = useState<'remote' | 'local'>('remote');
  const [videoFillMode, setVideoFillMode] = useState<'contain' | 'cover'>('contain');
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [incomingOffer, setIncomingOffer] = useState<{
    from: string;
    sdp: RTCSessionDescriptionInit;
    video: boolean;
    callId?: string;
  } | null>(null);
  const [localStreamState, setLocalStreamState] = useState<MediaStream | null>(null);
  const [remoteStreamState, setRemoteStreamState] = useState<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const pendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const activeCallIdRef = useRef<string>('');
  const callAcceptSoundPlayedRef = useRef(false);
  const handledCallIdsRef = useRef<Set<string>>(new Set());
  const callPeerRef = useRef<{ username: string; displayName?: string; avatarUrl?: string } | null>(null);
  const callPairCtxRef = useRef<E2eePairContext | null>(null);
  const callStateRef = useRef<'idle' | 'calling' | 'ringing' | 'connected'>('idle');
  callStateRef.current = callState;
  const camEnabledRef = useRef(false);
  camEnabledRef.current = camEnabled;
  const micMutedRef = useRef(false);
  micMutedRef.current = micMuted;
  const fullscreenStageRef = useRef<HTMLDivElement | null>(null);
  const onCallActiveChangeRef = useRef(onCallActiveChange);
  onCallActiveChangeRef.current = onCallActiveChange;
  const friendsRef = useRef(visibleFriends);
  friendsRef.current = visibleFriends;
  const syncedProfilesAtRef = useRef<Record<string, number>>({});
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const disconnectTimerRef = useRef<number | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const prevPeerRef = useRef<string>('');
  const prevLastMsgIdRef = useRef<string>('');
  const isPinnedToBottomRef = useRef<boolean>(true);
  const myUsernameRef = useRef<string>(myUsername);
  myUsernameRef.current = myUsername;
  const myKeysRef = useRef<E2eeKeyBundle | null>(null);
  const [scrolledUp, setScrolledUp] = useState(false);
  const [lightboxMsgId, setLightboxMsgId] = useState<string | null>(null);
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const outgoingIceQueueRef = useRef<RTCIceCandidateInit[]>([]);
  const outgoingIceTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!myUsername) {
      setMyKeys(null);
      setMyInviteToken('');
      return;
    }
    let alive = true;
    (async () => {
      const identity = await ensureMyE2eeIdentity(reeId?.e2eeKeys);
      if (!alive) return;
      setMyKeys(identity);
      if (!reeId?.e2eeKeys || reeId.e2eeKeys.ecdhPrivJwk !== identity.ecdhPrivJwk) {
        onUpdateReeIdKeys?.(identity);
      }
      const { inviteToken } = await buildSignedKeyHello(myUsername, identity);
      if (alive) setMyInviteToken(inviteToken);
    })();
    return () => {
      alive = false;
    };
  }, [myUsername, reeId?.e2eeKeys]);

  useEffect(() => {
    const selLow = selectedPeer.trim().toLowerCase();
    const myLow = myUsername.trim().toLowerCase();
    if ((!selLow || (myLow && selLow === myLow) || !visibleFriends.some((f) => f.username.toLowerCase() === selLow)) && visibleFriends[0]?.username) {
      setSelectedPeer(visibleFriends[0].username);
    } else if (myLow && selLow === myLow) {
      setSelectedPeer('');
    }
  }, [visibleFriends, selectedPeer, myUsername]);

  useEffect(() => {
    if (tunnelDirectAddress && !inviteIp) {
      setInviteIp(tunnelDirectAddress);
    }
  }, [tunnelDirectAddress]);

  const prevCallOwnerRef = useRef<string>(myUsername);
  useEffect(() => {
    const prev = prevCallOwnerRef.current;
    prevCallOwnerRef.current = myUsername;
    if (prev && prev !== myUsername) {
      hangupCall();
    }
  }, [myUsername]);

  const activePeerObj = useMemo(
    () => visibleFriends.find((f) => f.username.toLowerCase() === selectedPeer.toLowerCase()) || null,
    [visibleFriends, selectedPeer]
  );

  const catalogById = useMemo(() => {
    const map = new Map<string, GiftCatalogItem>();
    for (const item of GIFT_CATALOG) map.set(item.id, item);
    if (effectiveCatalog) {
      for (const item of effectiveCatalog) map.set(item.id, item);
    }
    return map;
  }, [effectiveCatalog]);

  const myReceivedList = useMemo(
    () => resolveGiftsList(reeId?.gifts, receivedGifts),
    [reeId?.gifts, receivedGifts]
  );

  const myReceivedById = useMemo(() => {
    const map = new Map<string, ReceivedGift>();
    for (const rg of myReceivedList) {
      if (rg?.id) map.set(rg.id, rg);
    }
    return map;
  }, [myReceivedList]);

  const currentThread = useMemo(() => {
    if (!selectedPeer) return [];
    const raw = friendMessages[selectedPeer.toLowerCase()] || [];
    return [...raw].sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
  }, [friendMessages, selectedPeer]);

  const threadImages = useMemo(
    () => currentThread.filter((m) => m.kind === 'image' && isSafeRasterDataUrl(m.imageDataUrl)),
    [currentThread]
  );

  const activeLightboxIdx = useMemo(
    () => (lightboxMsgId ? threadImages.findIndex((m) => m.id === lightboxMsgId) : -1),
    [lightboxMsgId, threadImages]
  );

  useEffect(() => {
    if (activeLightboxIdx < 0) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxMsgId(null);
        setLightboxZoom(1);
      } else if (e.key === 'ArrowLeft' && threadImages.length > 1) {
        const nextIdx = (activeLightboxIdx - 1 + threadImages.length) % threadImages.length;
        setLightboxMsgId(threadImages[nextIdx].id);
        setLightboxZoom(1);
      } else if (e.key === 'ArrowRight' && threadImages.length > 1) {
        const nextIdx = (activeLightboxIdx + 1) % threadImages.length;
        setLightboxMsgId(threadImages[nextIdx].id);
        setLightboxZoom(1);
      } else if (e.key === '+' || e.key === '=') {
        setLightboxZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100));
      } else if (e.key === '-') {
        setLightboxZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeLightboxIdx, threadImages]);

  const handleCopyLightboxImage = async (dataUrl: string) => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('load failed'));
        img.src = dataUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no ctx');
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('no blob');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast.success(tr(lang, { ru: 'Картинка скопирована', uk: 'Картинку скопійовано', en: 'Image copied' }));
    } catch {
      toast.error(tr(lang, { ru: 'Не удалось скопировать картинку', uk: 'Не вдалося скопіювати картинку', en: 'Failed to copy image' }));
    }
  };

  const handleDownloadLightboxImage = (dataUrl: string, msgId: string) => {
    try {
      const ext = dataUrl.startsWith('data:image/jpeg') ? 'jpg' : dataUrl.startsWith('data:image/webp') ? 'webp' : dataUrl.startsWith('data:image/gif') ? 'gif' : 'png';
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `reit-image-${msgId}.${ext}`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch {
      toast.error(tr(lang, { ru: 'Не удалось сохранить картинку', uk: 'Не вдалося зберегти картинку', en: 'Failed to save image' }));
    }
  };

  useEffect(() => {
    myKeysRef.current = myKeys;
  }, [myKeys]);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    const peerChanged = prevPeerRef.current !== selectedPeer;
    const lastMsg = currentThread[currentThread.length - 1];
    const lastMsgId = lastMsg?.id || '';
    const hasNewLast = Boolean(lastMsgId && lastMsgId !== prevLastMsgIdRef.current);
    prevPeerRef.current = selectedPeer;
    prevLastMsgIdRef.current = lastMsgId;

    if (peerChanged) {
      isPinnedToBottomRef.current = true;
      el.scrollTop = el.scrollHeight;
      setScrolledUp(false);
      const raf = window.requestAnimationFrame(() => {
        if (chatScrollRef.current) {
          chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
        }
      });
      return () => window.cancelAnimationFrame(raf);
    }

    if (hasNewLast) {
      const isOwn = Boolean(lastMsg && myUsername && lastMsg.from.toLowerCase() === myUsername.toLowerCase());
      if (isOwn || isPinnedToBottomRef.current) {
        isPinnedToBottomRef.current = true;
        el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
        setScrolledUp(false);
      }
    }
  }, [currentThread, selectedPeer, myUsername]);

  const playAcceptedOnce = () => {
    if (callAcceptSoundPlayedRef.current) return;
    callAcceptSoundPlayedRef.current = true;
    playCallSound('accepted');
  };

  const cleanupCall = (opts?: { playEndSound?: boolean }) => {
    const wasInCall = callStateRef.current !== 'idle' || Boolean(activeCallIdRef.current);
    callAcceptSoundPlayedRef.current = false;
    if (disconnectTimerRef.current !== null) {
      window.clearTimeout(disconnectTimerRef.current);
      disconnectTimerRef.current = null;
    }
    const pc = pcRef.current;
    if (pc) {
      pc.onconnectionstatechange = null;
      pc.ontrack = null;
      pc.onicecandidate = null;
      try {
        pc.close();
      } catch {}
    }
    pcRef.current = null;
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) track.stop();
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      for (const track of remoteStreamRef.current.getTracks()) track.stop();
      remoteStreamRef.current = null;
    }
    if (outgoingIceTimerRef.current !== null) {
      window.clearTimeout(outgoingIceTimerRef.current);
      outgoingIceTimerRef.current = null;
    }
    outgoingIceQueueRef.current = [];
    pendingRemoteIceRef.current = [];
    activeCallIdRef.current = '';
    callPeerRef.current = null;
    callPairCtxRef.current = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;
    if (document.fullscreenElement && fullscreenStageRef.current && document.fullscreenElement === fullscreenStageRef.current) {
      void document.exitFullscreen().catch(() => {});
    }
    setLocalStreamState(null);
    setRemoteStreamState(null);
    setMicMuted(false);
    setCamEnabled(false);
    setRemoteHasVideo(false);
    setRemoteCamEnabled(null);
    setRemoteMicMuted(false);
    setCallDurationSec(0);
    setCallExpanded(false);
    setFocusedStream('remote');
    setCallState('idle');
    setIncomingOffer(null);
    if (opts?.playEndSound && wasInCall) {
      playCallSound('ended');
    }
  };

  useEffect(() => {
    onCallActiveChangeRef.current?.(callState !== 'idle');
  }, [callState]);

  useEffect(() => {
    if (callState === 'calling' || Boolean(incomingOffer)) {
      setRelayActivityMode('call_handshake');
    } else {
      setRelayActivityMode(isViewVisible ? 'chat_active' : 'idle');
    }
  }, [callState, Boolean(incomingOffer), isViewVisible]);

  useEffect(() => {
    if (callState === 'calling' && !incomingOffer) {
      startOutgoingRingback();
    } else {
      stopOutgoingRingback();
    }
    return () => {
      stopOutgoingRingback();
    };
  }, [callState, Boolean(incomingOffer)]);

  useEffect(() => {
    if (incomingOffer) {
      startIncomingRingtone();
    } else {
      stopIncomingRingtone();
    }
    return () => {
      stopIncomingRingtone();
    };
  }, [Boolean(incomingOffer)]);

  useEffect(() => {
    if (callState !== 'connected') {
      setCallDurationSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      setCallDurationSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callState]);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(fullscreenStageRef.current && document.fullscreenElement === fullscreenStageRef.current));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!callExpanded) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement && fullscreenStageRef.current && document.fullscreenElement === fullscreenStageRef.current) {
          void document.exitFullscreen().catch(() => {});
        }
        setCallExpanded(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [callExpanded]);

  useEffect(() => {
    return () => {
      onCallActiveChangeRef.current?.(false);
      const activeCid = activeCallIdRef.current;
      const targetCtx = callPairCtxRef.current;
      const u = myUsernameRef.current;
      const k = myKeysRef.current;
      if (activeCid && targetCtx && u && k) {
        void encryptSignedDmPacket({
          pairCtx: targetCtx,
          myUsername: u,
          myKeys: k,
          payload: { kind: 'reit_rtc_bye', callId: activeCid, sentAt: Date.now() }
        })
          .then((pkt) => sendRelayPacket(targetCtx.privateTopic, pkt))
          .catch(() => false);
      }
      cleanupCall();
    };
  }, []);

  // Bind audio sink persistently across tabs and view changes
  useEffect(() => {
    if (remoteAudioRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamState) {
        remoteAudioRef.current.srcObject = remoteStreamState;
      }
      if (remoteStreamState) void remoteAudioRef.current.play().catch(() => {});
    }
  }, [remoteStreamState, remoteMediaTick, callState]);

  const flushPendingRemoteIce = async (pc: RTCPeerConnection) => {
    if (!pc.remoteDescription || pendingRemoteIceRef.current.length === 0) return;
    const queued = [...pendingRemoteIceRef.current];
    pendingRemoteIceRef.current = [];
    for (const c of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // ignore stale/incompatible candidate
      }
    }
  };

  // Derive private ECDH + HKDF pair context when peer public key is available
  useEffect(() => {
    let alive = true;
    if (!myKeys || !myUsername || !activePeerObj?.ecdhPubJwk) {
      setPairCtx(null);
      return;
    }
    derivePrivatePairContext({
      myKeys,
      peerEcdhPubJwk: activePeerObj.ecdhPubJwk,
      myUsername,
      peerUsername: activePeerObj.username
    })
      .then((ctx) => {
        if (alive) setPairCtx(ctx);
      })
      .catch(() => {
        if (alive) setPairCtx(null);
      });
    return () => {
      alive = false;
    };
  }, [myKeys, myUsername, activePeerObj?.username, activePeerObj?.ecdhPubJwk]);

  const syncFriendPublicProfile = async (peerUsername: string, forceRefresh = false) => {
    const lower = peerUsername.trim().toLowerCase();
    if (!lower || (myUsername && lower === myUsername.toLowerCase())) return;
    const now = Date.now();
    if (!forceRefresh && syncedProfilesAtRef.current[lower] && now - syncedProfilesAtRef.current[lower] < 90_000) {
      return;
    }
    syncedProfilesAtRef.current[lower] = now;
    const snap = await fetchPublicReeProfile(lower);
    if (!snap) return;
    const cur = friendsRef.current.find((f) => f.username.toLowerCase() === lower);
    const snapEcdh = snap.ecdhPubJwk as { x?: string; y?: string } | undefined;
    const safety =
      snapEcdh && myKeys?.ecdhPubJwk
        ? await computeSafetyNumber(myKeys.ecdhPubJwk, snap.ecdhPubJwk!)
        : cur?.e2eeFingerprint;
    onAddFriend(
      {
        username: snap.username,
        displayName: snap.displayName || cur?.displayName || snap.username,
        avatarUrl: snap.avatarUrl || cur?.avatarUrl,
        ...(forceRefresh || !cur?.ecdhPubJwk ? (snap.ecdhPubJwk ? { ecdhPubJwk: snap.ecdhPubJwk } : {}) : {}),
        ...(forceRefresh || !cur?.ecdsaPubJwk ? (snap.ownerPubJwk ? { ecdsaPubJwk: snap.ownerPubJwk } : {}) : {}),
        ...(forceRefresh || !cur?.e2eeFingerprint ? (safety ? { e2eeFingerprint: safety } : {}) : {}),
        addedAt: cur?.addedAt || new Date().toISOString(),
        lastSeenAt: snap.updatedAt
      },
      { forceKeyUpdate: forceRefresh || !cur?.ecdhPubJwk }
    );
  };

  // Auto-sync avatars & public E2EE keys for friends in sidebar and active peer
  useEffect(() => {
    if (!myUsername || visibleFriends.length === 0) return;
    let alive = true;
    (async () => {
      const queue: string[] = [];
      if (selectedPeer && selectedPeer.toLowerCase() !== myUsername.toLowerCase()) queue.push(selectedPeer);
      for (const f of visibleFriends.slice(0, 12)) {
        if ((!f.avatarUrl || !f.ecdhPubJwk) && !queue.includes(f.username)) {
          queue.push(f.username);
        }
      }
      const workers = Array.from({ length: Math.min(4, queue.length) }, async () => {
        while (alive && queue.length > 0) {
          const nextUser = queue.shift();
          if (nextUser) await syncFriendPublicProfile(nextUser);
        }
      });
      await Promise.all(workers);
    })();
    return () => {
      alive = false;
    };
  }, [myUsername, selectedPeer, visibleFriends.length, myKeys?.ecdhPubJwk]);

  // Announce our public key to active peer's inbox if we don't have mutual keys yet
  const pingPeerPublicKey = async (peerUsername: string) => {
    if (!myUsername || !myKeys || !peerUsername || peerUsername.trim().toLowerCase() === myUsername.toLowerCase()) return;
    const { packet } = await buildSignedKeyHello(myUsername, myKeys);
    const inboxTopic = await getInboxTopic(peerUsername);
    await sendRelayPacket(inboxTopic, packet).catch(() => false);
  };

  useEffect(() => {
    if (activePeerObj && !activePeerObj.ecdhPubJwk) {
      void syncFriendPublicProfile(activePeerObj.username, true);
      void pingPeerPublicKey(activePeerObj.username);
    }
  }, [activePeerObj?.username, activePeerObj?.ecdhPubJwk, myKeys]);

  // Receive WebRTC call answer / ICE / bye signals from App's unified background SSE manager
  useEffect(() => {
    if (!onRegisterRtcSignalHandler) return;
    const handler = async ({ sender, payload }: { sender: string; payload: Record<string, unknown> }) => {
      const senderLow = String(sender || '').trim().toLowerCase();
      if (senderLow && blockedSet.has(senderLow)) return;
      const activePeerLow = callPeerRef.current?.username?.trim().toLowerCase() || '';
      if (activePeerLow && senderLow && senderLow !== activePeerLow && payload.kind !== 'reit_rtc_offer') {
        return;
      }
      const sigCallId = typeof payload.callId === 'string' ? payload.callId : '';
      if (activeCallIdRef.current && payload.kind !== 'reit_rtc_offer' && sigCallId !== activeCallIdRef.current) {
        return;
      }
      if (payload.kind === 'reit_rtc_answer' && payload.sdp) {
        if (pcRef.current) {
          try {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit));
            await flushPendingRemoteIce(pcRef.current);
            setCallState('connected');
            playAcceptedOnce();
          } catch {
            // ignore mismatched answer
          }
        }
      } else if (payload.kind === 'reit_rtc_reoffer' && payload.sdp) {
        if (pcRef.current) {
          try {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit));
            await flushPendingRemoteIce(pcRef.current);
            const answer = await pcRef.current.createAnswer();
            await pcRef.current.setLocalDescription(answer);
            await sendEncryptedSignal(
              { kind: 'reit_rtc_reanswer', callId: activeCallIdRef.current, sdp: pcRef.current.localDescription || answer },
              callPairCtxRef.current
            );
          } catch {
            // ignore mismatched reoffer
          }
        }
      } else if (payload.kind === 'reit_rtc_reanswer' && payload.sdp) {
        if (pcRef.current) {
          try {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit));
            await flushPendingRemoteIce(pcRef.current);
          } catch {
            // ignore mismatched reanswer
          }
        }
      } else if (payload.kind === 'reit_rtc_media') {
        if (typeof payload.camEnabled === 'boolean') {
          setRemoteCamEnabled(payload.camEnabled);
        }
        if (typeof payload.micMuted === 'boolean') {
          setRemoteMicMuted(payload.micMuted);
        }
      } else if (payload.kind === 'reit_rtc_ice' && (payload.candidate || Array.isArray(payload.candidates))) {
        const list: RTCIceCandidateInit[] = Array.isArray(payload.candidates)
          ? (payload.candidates as RTCIceCandidateInit[])
          : [payload.candidate as RTCIceCandidateInit];
        for (const cand of list) {
          if (!cand) continue;
          if (pcRef.current && pcRef.current.remoteDescription) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            pendingRemoteIceRef.current.push(cand);
          }
        }
      } else if (payload.kind === 'reit_rtc_bye') {
        if (sigCallId) {
          if (handledCallIdsRef.current.size > 120) handledCallIdsRef.current.clear();
          handledCallIdsRef.current.add(sigCallId);
        }
        cleanupCall({ playEndSound: true });
      }
    };
    onRegisterRtcSignalHandler(handler);
    return () => onRegisterRtcSignalHandler(null);
  }, [onRegisterRtcSignalHandler, blockedSet]);

  const closeInspectModal = () => {
    inspectSeqRef.current += 1;
    setInspectingUsername(null);
    setInspectedProfile(null);
    setInspectedGift(null);
    setSearchingProfile(false);
  };

  const handleInspectProfile = async (rawUsername: string) => {
    const clean = rawUsername.trim().replace(/^@/, '');
    if (!clean) return;
    const seq = ++inspectSeqRef.current;
    setInspectedGift(null);
    if (clean.toLowerCase() === myUsername.toLowerCase() && reeId) {
      setInspectingUsername(null);
      setInspectedProfile({
        type: 'reit_public_profile_v1',
        username: reeId.username,
        displayName: reeId.displayName || reeId.username,
        bio: reeId.bio || '',
        statusText: reeId.statusText || '',
        statusEmoji: reeId.statusEmoji || '',
        pronouns: reeId.pronouns,
        accentColor: reeId.themeAccent || '#8ACE00',
        bannerColor: reeId.bannerImage || reeId.bannerColor || '#161b26',
        avatarUrl: reeId.avatarUrl,
        cardEffect: reeId.profileEffect,
        grantedTag: reeId.grantedTag,
        badges: reeId.badges || [],
        ...(Array.isArray(reeId.badgeOrder) && reeId.badgeOrder.length > 0 ? { badgeOrder: reeId.badgeOrder } : {}),
        ...(Array.isArray(reeId.pinnedBadges) && reeId.pinnedBadges.length > 0 ? { pinnedBadges: reeId.pinnedBadges } : {}),
        gifts: sortGiftsForDisplay(resolveGiftsList(reeId.gifts, receivedGifts)).filter((g) => !g.hidden),
        memberSince: reeId.connectedAt,
        updatedAt: new Date().toISOString()
      });
      return;
    }
    setInspectedProfile(null);
    setInspectingUsername(clean);
    setSearchingProfile(true);
    try {
      const snap = await fetchPublicReeProfile(clean);
      if (inspectSeqRef.current !== seq) return;
      if (snap) {
        const cur = friends.find((f) => f.username.toLowerCase() === clean.toLowerCase());
        const safety =
          snap.ecdhPubJwk && myKeys?.ecdhPubJwk
            ? await computeSafetyNumber(myKeys.ecdhPubJwk, snap.ecdhPubJwk)
            : cur?.e2eeFingerprint;
        if (inspectSeqRef.current !== seq) return;
        if (cur) {
          onAddFriend({
            username: snap.username,
            displayName: snap.displayName || cur.displayName || snap.username,
            avatarUrl: snap.avatarUrl || cur.avatarUrl,
            ...(snap.ecdhPubJwk && !cur.ecdhPubJwk ? { ecdhPubJwk: snap.ecdhPubJwk } : {}),
            ...(snap.ownerPubJwk && !cur.ecdsaPubJwk ? { ecdsaPubJwk: snap.ownerPubJwk } : {}),
            ...(safety ? { e2eeFingerprint: safety } : {}),
            addedAt: cur.addedAt,
            lastSeenAt: snap.updatedAt
          });
        }
        setInspectingUsername(null);
        setInspectedProfile(snap);
      } else {
        const localFriend = friends.find((f) => f.username.toLowerCase() === clean.toLowerCase());
        if (localFriend) {
          setInspectingUsername(null);
          setInspectedProfile({
            type: 'reit_public_profile_v1',
            username: localFriend.username,
            displayName: localFriend.displayName || localFriend.username,
            bio: '',
            statusText: tr(lang, { ru: 'Профиль в оффлайне (кэш друга)', uk: 'Профіль офлайн (кеш друга)', en: 'Profile offline (friend cache)' }),
            statusEmoji: '🌙',
            accentColor: '#8ACE00',
            bannerColor: '#161b26',
            gifts: [],
            updatedAt: localFriend.lastSeenAt || localFriend.addedAt
          });
        } else {
          setInspectingUsername(null);
          toast.info(
            tr(lang, {
              ru: `Профиль @${clean} пока не опубликован в сети — попросите игрока открыть лаунчер или войти в Ree ID.`,
              uk: `Профіль @${clean} ще не опублікований у мережі.`,
              en: `Profile @${clean} has not been published online yet.`
            })
          );
        }
      }
    } finally {
      if (inspectSeqRef.current === seq) {
        setSearchingProfile(false);
      }
    }
  };

  const handleAddFriendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (addingFriendRef.current) return;
    const raw = friendInput.trim();
    if (!raw) return;

    // Support pasting signed REITKEY1 token directly for instant E2EE verification
    if (raw.startsWith('REITKEY1.')) {
      addingFriendRef.current = true;
      setAddingFriend(true);
      try {
        const parsed = parseInviteKeyToken(raw);
        const verified = parsed ? await verifySignedKeyHello(parsed, myKeys?.ecdhPubJwk) : null;
        if (!verified) {
          toast.error(tr(lang, { ru: 'Недействительная или повреждённая подпись ключа друга', uk: 'Недійсний підпис ключа друга', en: 'Invalid friend E2EE key token' }));
          return;
        }
        if (verified.from === myUsername.toLowerCase()) {
          toast.warning(tr(lang, { ru: 'Это ваш собственный ключ', uk: 'Це ваш власний ключ', en: 'That is your own key' }));
          return;
        }
        onAddFriend({
          username: verified.from,
          displayName: verified.from,
          ecdhPubJwk: verified.ecdhPubJwk,
          ecdsaPubJwk: verified.ecdsaPubJwk,
          e2eeFingerprint: verified.safetyNumber,
          addedAt: new Date().toISOString()
        });
        await pingPeerPublicKey(verified.from);
        setSelectedPeer(verified.from);
        setFriendInput('');
        toast.success(tr(lang, { ru: `E2EE-канал с @${verified.from} подтверждён!`, uk: `E2EE-канал з @${verified.from} підтверджено!`, en: `Verified E2EE channel with @${verified.from}!` }));
      } finally {
        addingFriendRef.current = false;
        setAddingFriend(false);
      }
      return;
    }

    const clean = raw.replace(/^@+/, '');
    if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(clean)) {
      toast.warning(tr(lang, { ru: 'Некорректный формат @username', uk: 'Некоректний формат @username', en: 'Invalid @username format' }));
      return;
    }
    if (clean.toLowerCase() === myUsername.toLowerCase()) {
      toast.warning(tr(lang, { ru: 'Нельзя добавить свой собственный @юз', uk: 'Не можна додати свій власний @юз', en: 'Cannot add yourself' }));
      return;
    }
    const originUser = myUsernameRef.current;
    addingFriendRef.current = true;
    setAddingFriend(true);
    try {
      const snap = await fetchPublicReeProfile(clean);
      if (myUsernameRef.current !== originUser) return;
      const safety =
        snap?.ecdhPubJwk && myKeys?.ecdhPubJwk
          ? await computeSafetyNumber(myKeys.ecdhPubJwk, snap.ecdhPubJwk)
          : undefined;
      if (myUsernameRef.current !== originUser) return;
      onAddFriend(
        {
          username: snap?.username || clean,
          displayName: snap?.displayName || clean,
          avatarUrl: snap?.avatarUrl,
          ...(snap?.ecdhPubJwk ? { ecdhPubJwk: snap.ecdhPubJwk } : {}),
          ...(snap?.ownerPubJwk ? { ecdsaPubJwk: snap.ownerPubJwk } : {}),
          ...(safety ? { e2eeFingerprint: safety } : {}),
          addedAt: new Date().toISOString()
        },
        { forceKeyUpdate: true }
      );
      await pingPeerPublicKey(clean);
      setSelectedPeer(snap?.username || clean);
      setFriendInput('');
      toast.success(
        snap?.ecdhPubJwk
          ? tr(lang, { ru: `Друг @${clean} добавлен и E2EE-канал сразу готов!`, uk: `Друга @${clean} додано — чат готовий!`, en: `Added @${clean} — E2EE chat ready!` })
          : tr(lang, { ru: `Запрос E2EE отправлен @${clean}!`, uk: `Запит E2EE надіслано @${clean}!`, en: `E2EE handshake sent to @${clean}!` })
      );
    } finally {
      addingFriendRef.current = false;
      setAddingFriend(false);
    }
  };

  const dispatchMessage = async (draft: Omit<FriendMessage, 'id' | 'from' | 'to' | 'createdAt'>): Promise<boolean> => {
    if (!myUsername || !selectedPeer || !pairCtx || !myKeys) {
      toast.warning(
        tr(lang, {
          ru: 'Дождитесь обмена E2EE-ключами (другу нужно открыть вкладку «Друзья» или прислать свой ключ)',
          uk: 'Зачекайте обміну E2EE-ключами з другом',
          en: 'Waiting for E2EE handshake before sending messages'
        })
      );
      return false;
    }
    const msg: FriendMessage = {
      ...draft,
      id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      from: myUsername,
      to: selectedPeer,
      createdAt: new Date().toISOString()
    };
    const ok = await sendEncryptedChatMessage({ msg, pairCtx, myKeys });
    if (!ok) {
      toast.warning(tr(lang, { ru: 'Не удалось доставить зашифрованное сообщение', uk: 'Не вдалося доставити повідомлення', en: 'Relay send failed' }));
      return false;
    }
    onAppendMessage(selectedPeer.toLowerCase(), msg);
    return true;
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = draftText.trim();
    if (!txt || sending) return;
    setSending(true);
    setDraftText('');
    try {
      const sent = await dispatchMessage({ kind: 'text', text: txt });
      if (!sent) setDraftText(txt);
    } finally {
      setSending(false);
    }
  };

  const handleSendImage = async (rawDataUrl?: string) => {
    let source = rawDataUrl || '';
    if (!source && window.obsidianAPI?.system?.pickImage) {
      const picked = await window.obsidianAPI.system.pickImage();
      source = picked?.dataUrl || '';
    }
    if (!source) return;
    const compact = await downscaleImageDataUrl(source, 640);
    if (!isSafeRasterDataUrl(compact)) {
      toast.error('Unsupported image format');
      return;
    }
    await dispatchMessage({ kind: 'image', imageDataUrl: compact });
  };

  const buildModpackFromInstance = async (inst: MinecraftInstance): Promise<ModpackSharePayload> => {
    const installed = (await listInstanceMods(gameDir, inst)).filter((m) => m.enabled).slice(0, 28);
    const items: ModpackShareItem[] = new Array(installed.length);
    const concurrency = 5;
    let cursor = 0;
    const worker = async () => {
      while (cursor < installed.length) {
        const idx = cursor++;
        const m = installed[idx];
        const cleanName = m.displayName
          .replace(/[-_+]v?\d[\d.a-zA-Z_-]*$/g, '')
          .replace(/[-_]+/g, ' ')
          .trim();
        let found: ModpackShareItem = { title: m.displayName, fileName: m.fileName, subDir: 'mods' };
        try {
          const hits = await searchModrinth({
            query: cleanName || m.displayName,
            projectType: 'mod',
            loader: inst.loader === 'vanilla' || inst.loader === 'horizon' || inst.loader === 'bedrock' ? undefined : inst.loader,
            mcVersion: inst.version
          });
          if (hits[0]) {
            found = { projectId: hits[0].project_id, title: hits[0].title, fileName: m.fileName, subDir: 'mods' };
          }
        } catch {
          // fallback by title
        }
        items[idx] = found;
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, Math.max(1, installed.length)) }, worker));
    return {
      name: inst.name,
      mcVersion: inst.version,
      loader: inst.loader,
      loaderVersion: inst.loaderVersion,
      ramMb: inst.ramMb,
      mods: items.filter(Boolean)
    };
  };

  const handleSendModpackOrInvite = async (kind: 'modpack' | 'invite') => {
    const selectedSrv = hostedServers.find((s) => s.id === shareHostedServerId) || null;
    let inst = instances.find((i) => i.id === shareInstanceId) || activeInstance || instances[0];
    let cleanAddr = inviteIp.trim();

    setSending(true);
    try {
      if (kind === 'invite' && selectedSrv) {
        const srvPort = selectedSrv.port || 25565;
        const targetLoader =
          selectedSrv.software === 'fabric' || selectedSrv.software === 'forge' || selectedSrv.software === 'neoforge'
            ? selectedSrv.software
            : 'vanilla';
        const linked =
          instances.find((i) => i.notes?.includes(`hostedServerId:${selectedSrv.id}`)) ||
          instances.find((i) => i.id === `srv-pack-${selectedSrv.id}`);
        if (linked) inst = linked;
        else if (window.obsidianAPI?.server?.syncClientModpack) {
          const explicitPackId = `srv-pack-${selectedSrv.id}`;
          onCreateInstance(
            {
              name: selectedSrv.name,
              version: selectedSrv.version,
              versionType: 'release',
              loader: targetLoader,
              ramMb: Math.max(2048, selectedSrv.ramMb || 4096),
              width: 1280,
              height: 720,
              jvmArgs: '',
              notes: `hostedServerId:${selectedSrv.id}`
            },
            explicitPackId
          );
          await window.obsidianAPI.server.syncClientModpack({
            serverId: selectedSrv.id,
            software: selectedSrv.software,
            gameDir,
            instanceId: explicitPackId
          }).catch(() => {});
          inst = {
            id: explicitPackId,
            name: selectedSrv.name,
            version: selectedSrv.version,
            versionType: 'release',
            loader: targetLoader,
            ramMb: Math.max(2048, selectedSrv.ramMb || 4096),
            width: 1280,
            height: 720,
            jvmArgs: '',
            modsCount: 0,
            lastPlayed: null,
            playTimeMinutes: 0
          };
        }

        if (window.obsidianAPI?.server) {
          const st = await window.obsidianAPI.server.status().catch(() => null);
          let serverReady = Boolean(st?.running && st?.ready && (!st.serverId || st.serverId === selectedSrv.id));
          if (!st?.running || st.serverId !== selectedSrv.id) {
            toast.info(
              tr(lang, {
                ru: `Запускаем сервер «${selectedSrv.name}» и ждём полной загрузки…`,
                uk: `Запускаємо сервер «${selectedSrv.name}» і чекаємо повного запуску…`,
                en: `Starting "${selectedSrv.name}" and waiting until ready…`
              })
            );
            const started = await window.obsidianAPI.server.start({
              serverId: selectedSrv.id,
              software: selectedSrv.software,
              version: selectedSrv.version,
              port: srvPort,
              ramMb: selectedSrv.ramMb || 2048,
              onlineMode: selectedSrv.onlineMode,
              motd: selectedSrv.motd,
              gameDir
            });
            if (started?.error) {
              toast.error(started.error);
              return;
            }
            serverReady = false;
          }
          if (!serverReady && window.obsidianAPI.server.waitReady) {
            toast.info(
              tr(lang, {
                ru: 'Сервер загружается — Ree Connect включится автоматически после запуска…',
                uk: 'Сервер завантажується — Ree Connect увімкнеться автоматично після запуску…',
                en: 'Server is booting — Ree Connect will start once ready…'
              })
            );
            const waitRes = await window.obsidianAPI.server.waitReady({ timeoutMs: 180000, serverId: selectedSrv.id }).catch(() => null);
            if (!waitRes?.ok) {
              toast.error(
                waitRes?.error ||
                  tr(lang, {
                    ru: 'Сервер не смог запуститься. Проверьте консоль сервера.',
                    uk: 'Сервер не зміг запуститися. Перевірте консоль сервера.',
                    en: 'Server failed to start. Check server console.'
                  })
              );
              return;
            }
            serverReady = true;
          }
          if (serverReady) {
            let ts = await window.obsidianAPI.server.tunnelStatus().catch(() => null);
            if (!ts?.running || !ts.directAddress) {
              toast.info(tr(lang, { ru: 'Включаем Ree Connect для друга…', uk: 'Вмикаємо Ree Connect для друга…', en: 'Starting Ree Connect tunnel…' }));
              const tun = await window.obsidianAPI.server.startTunnel({
                port: srvPort,
                mode: 'pinggy',
                gameDir
              });
              if (tun?.ok && tun.directAddress) {
                cleanAddr = tun.directAddress;
                setInviteIp(tun.directAddress);
              } else {
                toast.error(
                  tun?.error
                    ? `Ree Connect: ${tun.error}`
                    : tr(lang, {
                        ru: 'Не удалось запустить Ree Connect — приглашение отменено.',
                        uk: 'Не вдалося запустити Ree Connect — запрошення скасовано.',
                        en: 'Failed to start Ree Connect — invite cancelled.'
                      })
                );
                return;
              }
            } else if (ts.directAddress) {
              cleanAddr = ts.directAddress;
              setInviteIp(ts.directAddress);
            }
          }
        }
      }

      if (!inst) return;
      if (kind === 'invite' && !isValidServerAddress(cleanAddr)) {
        toast.warning(tr(lang, { ru: 'Выберите свой сервер или укажите корректный IP:порт', uk: 'Оберіть свій сервер або введіть IP:порт', en: 'Pick a server or enter a valid IP:port' }));
        return;
      }

      const modpack = await buildModpackFromInstance(inst);
      const sentOk = await dispatchMessage({
        kind,
        modpack,
        ...(kind === 'invite' && cleanAddr ? { serverAddress: cleanAddr } : {})
      });
      if (!sentOk) return;
      setShareModalOpen(false);
      toast.success(
        kind === 'invite'
          ? tr(lang, {
              ru: selectedSrv && cleanAddr ? `Приглашение отправлено · Ree Connect: ${cleanAddr}` : 'Приглашение и сборка отправлены!',
              uk: selectedSrv && cleanAddr ? `Запрошення надіслано · Ree Connect: ${cleanAddr}` : 'Запрошення та збірку надіслано!',
              en: selectedSrv && cleanAddr ? `Invite sent · Ree Connect: ${cleanAddr}` : 'Game invite sent!'
            })
          : tr(lang, { ru: `Сборка «${inst.name}» отправлена!`, uk: `Збірку «${inst.name}» надіслано!`, en: `Modpack "${inst.name}" sent!` })
      );
    } finally {
      setSending(false);
    }
  };

  const installSharedModpack = async (msgId: string, pack: ModpackSharePayload, autoLaunchServer?: string) => {
    if (installingModpackRef.current) return;
    installingModpackRef.current = true;
    const safeAddr = isValidServerAddress(autoLaunchServer) ? autoLaunchServer!.trim() : undefined;
    if (safeAddr && onAddServer) {
      onAddServer({
        name: String(pack.name || 'Invited Server').slice(0, 48),
        address: safeAddr,
        note: 'Ree Connect'
      });
    }

    const existing = instances.find(
      (i) => i.name.toLowerCase() === String(pack.name || '').toLowerCase() && i.version === pack.mcVersion && i.loader === pack.loader
    );

    setInstallingMsgId(msgId);
    try {
      const targetId = existing ? existing.id : `shared-${Date.now().toString(36)}`;
      const targetInst: MinecraftInstance = existing
        ? existing
        : {
            id: targetId,
            name: String(pack.name || 'Shared Pack').slice(0, 64),
            version: pack.mcVersion || '1.21.4',
            versionType: 'release',
            loader: pack.loader || 'fabric',
            loaderVersion: pack.loaderVersion,
            ramMb: Math.min(32768, Math.max(1024, Number(pack.ramMb) || 4096)),
            width: 1280,
            height: 720,
            jvmArgs: '',
            modsCount: 0,
            lastPlayed: null,
            playTimeMinutes: 0
          };
      if (!existing) {
        onCreateInstance(
          {
            name: targetInst.name,
            version: targetInst.version,
            versionType: 'release',
            loader: targetInst.loader,
            loaderVersion: targetInst.loaderVersion,
            ramMb: targetInst.ramMb,
            width: 1280,
            height: 720,
            jvmArgs: ''
          },
          targetId
        );
      }

      const targetDir = getInstanceDir(gameDir, targetInst);
      const modItems = pack.mods || [];

      // If updating an existing managed/shared/server pack with a non-empty list, remove mods deleted by the host BEFORE checking/downloading
      const isManagedPack = Boolean(
        existing &&
          (existing.id.startsWith('shared-') ||
            existing.id.startsWith('srv-pack-') ||
            existing.notes?.includes('hostedServerId:'))
      );
      const hasDesiredMods = Array.isArray(pack.mods) && pack.mods.some((m) => (m.subDir || 'mods') === 'mods');
      let removedCount = 0;
      if (isManagedPack && hasDesiredMods && window.obsidianAPI?.tools?.reconcileInstanceMods) {
        const desiredFileNames = modItems
          .filter((m) => (m.subDir || 'mods') === 'mods' && m.fileName)
          .map((m) => String(m.fileName));
        const desiredProjectIds = modItems
          .filter((m) => (m.subDir || 'mods') === 'mods' && m.projectId)
          .map((m) => String(m.projectId));
        const rec = await window.obsidianAPI.tools
          .reconcileInstanceMods({
            instanceDir: targetDir,
            desiredFileNames,
            desiredProjectIds
          })
          .catch(() => null);
        removedCount = rec?.removedCount || 0;
      }

      // Verify which mods/packs are ALREADY installed on disk so re-joining only downloads missing files
      const existingModsList = await listInstanceMods(gameDir, targetInst).catch(() => []);
      const existingFileSet = new Set(existingModsList.map((m) => m.fileName.replace(/\.disabled$/i, '').toLowerCase()));
      const existingProjectSet = new Set(
        existingModsList.map((m) => String(m.projectId || '').toLowerCase()).filter(Boolean)
      );
      let existingInsp: { resourcepacks?: { fileName: string }[]; shaderpacks?: { fileName: string }[] } = {};
      if (window.obsidianAPI?.tools?.inspectInstance) {
        existingInsp = await window.obsidianAPI.tools.inspectInstance(targetDir).catch(() => ({}));
      }
      const existingResSet = new Set((existingInsp.resourcepacks || []).map((x) => x.fileName.replace(/\.disabled$/i, '').toLowerCase()));
      const existingShdSet = new Set((existingInsp.shaderpacks || []).map((x) => x.fileName.replace(/\.disabled$/i, '').toLowerCase()));

      let installedCount = 0;
      let skippedCount = 0;
      let modCursor = 0;
      const installWorker = async () => {
        while (modCursor < modItems.length) {
          const item = modItems[modCursor++];
          const sub = item.subDir || 'mods';
          const cleanName = item.fileName ? item.fileName.replace(/\.disabled$/i, '').toLowerCase() : '';
          const cleanPid = item.projectId ? String(item.projectId).toLowerCase() : '';
          const alreadyHas =
            (sub === 'mods' && ((cleanPid && existingProjectSet.has(cleanPid)) || (cleanName && existingFileSet.has(cleanName)))) ||
            (sub === 'resourcepacks' && cleanName && existingResSet.has(cleanName)) ||
            (sub === 'shaderpacks' && cleanName && existingShdSet.has(cleanName));
          if (alreadyHas) {
            skippedCount += 1;
            continue;
          }
          // Reserve synchronously before awaiting so parallel workers never install duplicates
          if (sub === 'mods') {
            if (cleanName) existingFileSet.add(cleanName);
            if (cleanPid) existingProjectSet.add(cleanPid);
          } else if (sub === 'resourcepacks' && cleanName) {
            existingResSet.add(cleanName);
          } else if (sub === 'shaderpacks' && cleanName) {
            existingShdSet.add(cleanName);
          }
          try {
            if (item.url && isAllowedModAssetUrl(item.url) && isSafeFileName(item.fileName)) {
              await installAssetToInstance(gameDir, targetInst, sub, {
                url: item.url,
                fileName: item.fileName!,
                projectId: item.projectId,
                title: item.title,
                mcVersion: targetInst.version,
                loader: targetInst.loader
              });
              installedCount += 1;
              continue;
            }
            let pid = item.projectId;
            if (!pid && item.title) {
              const hits = await searchModrinth({
                query: item.title,
                projectType: sub === 'shaderpacks' ? 'shader' : sub === 'resourcepacks' ? 'resourcepack' : 'mod',
                loader: targetInst.loader === 'vanilla' || targetInst.loader === 'horizon' || targetInst.loader === 'bedrock' ? undefined : targetInst.loader,
                mcVersion: targetInst.version
              });
              pid = hits[0]?.project_id;
            }
            if (pid) {
              const pidLow = String(pid).toLowerCase();
              if (sub === 'mods' && !cleanPid && existingProjectSet.has(pidLow)) {
                skippedCount += 1;
                continue;
              }
              if (sub === 'mods') existingProjectSet.add(pidLow);
              const file = await resolveModrinthFile(
                pid,
                targetInst.version,
                sub === 'mods' ? targetInst.loader : undefined
              );
              if (file) {
                const fLow = file.fileName.toLowerCase();
                if (sub === 'mods' && fLow !== cleanName && existingFileSet.has(fLow)) {
                  skippedCount += 1;
                  continue;
                }
                if (sub === 'mods') {
                  existingFileSet.add(fLow);
                  await installModToInstance(gameDir, targetInst, {
                    ...file,
                    projectId: pid,
                    title: item.title,
                    mcVersion: targetInst.version,
                    loader: targetInst.loader
                  });
                } else {
                  await installAssetToInstance(gameDir, targetInst, sub, file);
                }
                installedCount += 1;
              }
            }
          } catch {
            // Release reservation on error so another retry can install it
            if (sub === 'mods') {
              if (cleanName) existingFileSet.delete(cleanName);
              if (cleanPid) existingProjectSet.delete(cleanPid);
            } else if (sub === 'resourcepacks' && cleanName) {
              existingResSet.delete(cleanName);
            } else if (sub === 'shaderpacks' && cleanName) {
              existingShdSet.delete(cleanName);
            }
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(5, Math.max(1, modItems.length)) }, installWorker));

      // Always verify & auto-install missing dependencies for the invited modpack
      let depCount = 0;
      if (['fabric', 'quilt', 'forge', 'neoforge'].includes(targetInst.loader) && window.obsidianAPI?.tools?.ensureDependencies) {
        const depRes = await window.obsidianAPI.tools
          .ensureDependencies({
            instanceDir: targetDir,
            mcVersion: targetInst.version,
            loader: targetInst.loader
          })
          .catch(() => null);
        depCount = depRes?.installedDeps?.length || 0;
      }

      // Sync shared game settings (controls/FOV/audio/lang) and write server directly into servers.dat
      if (window.obsidianAPI?.tools?.syncGameOptions) {
        await window.obsidianAPI.tools.syncGameOptions({ gameDir, targetInstanceDir: targetDir }).catch(() => {});
      }
      if (safeAddr && window.obsidianAPI?.tools?.upsertInstanceServer) {
        await window.obsidianAPI.tools
          .upsertInstanceServer({
            instanceDir: targetDir,
            name: String(pack.name || safeAddr).slice(0, 48),
            ip: safeAddr
          })
          .catch(() => {});
      }

      const finalMods = await listInstanceMods(gameDir, targetInst).catch(() => []);
      onModsChanged?.(targetId, finalMods.length);

      const remSuffix = removedCount > 0 ? ` · удалено ${removedCount}` : '';
      toast.success(
        tr(lang, {
          ru:
            installedCount + depCount + removedCount > 0
              ? `Сборка «${targetInst.name}» проверена: докачано ${installedCount} мод(ов)${depCount ? ` + ${depCount} зав.` : ''}${remSuffix}${safeAddr ? ' · сервер добавлен' : ''}!`
              : `Сборка «${targetInst.name}» уже полностью скачана (${skippedCount})${safeAddr ? ' · сервер добавлен' : ''}!`,
          uk:
            installedCount + depCount + removedCount > 0
              ? `Збірку «${targetInst.name}» перевірено: довантажено ${installedCount} мод(ів)${depCount ? ` + ${depCount} зал.` : ''}${removedCount > 0 ? ` · видалено ${removedCount}` : ''}${safeAddr ? ' · сервер додано' : ''}!`
              : `Збірку «${targetInst.name}» уже повністю завантажено (${skippedCount})${safeAddr ? ' · сервер додано' : ''}!`,
          en:
            installedCount + depCount + removedCount > 0
              ? `Pack "${targetInst.name}" synced: +${installedCount} mod(s)${depCount ? ` + ${depCount} deps` : ''}${removedCount > 0 ? ` · -${removedCount} old` : ''}!`
              : `Pack "${targetInst.name}" is complete (${skippedCount} mods)!`
        })
      );
      if (safeAddr) {
        onPlayInstance(targetId, safeAddr);
      }
    } finally {
      installingModpackRef.current = false;
      setInstallingMsgId(null);
    }
  };

  const sendEncryptedSignal = async (
    payload: Record<string, unknown>,
    explicitPairCtx?: E2eePairContext | null
  ) => {
    const targetCtx = explicitPairCtx || callPairCtxRef.current || pairCtx;
    if (!myUsername || !targetCtx || !myKeys) return;
    const pkt = await encryptSignedDmPacket({
      pairCtx: targetCtx,
      myUsername,
      myKeys,
      payload: {
        ...payload,
        callId: payload.callId || activeCallIdRef.current || undefined,
        sentAt: Date.now()
      }
    });
    await sendRelayPacket(targetCtx.privateTopic, pkt).catch(() => false);
  };

  const acquireCallMedia = async (wantVideo: boolean): Promise<{ stream: MediaStream | null; actualVideo: boolean }> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      return { stream: null, actualVideo: false };
    }
    if (wantVideo) {
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
        });
        return { stream: s, actualVideo: s.getVideoTracks().length > 0 };
      } catch {
        try {
          const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
          return { stream: s, actualVideo: s.getVideoTracks().length > 0 };
        } catch {
          // Fallback cleanly to audio-only if camera is absent or busy
          try {
            const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            toast.info(tr(lang, { ru: 'Камера не найдена — переключено на голосовой звонок', uk: 'Камеру не знайдено — голосовий дзвінок', en: 'Camera unavailable — switched to voice call' }));
            return { stream: s, actualVideo: false };
          } catch {
            return { stream: null, actualVideo: false };
          }
        }
      }
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      return { stream: s, actualVideo: false };
    } catch {
      return { stream: null, actualVideo: false };
    }
  };

  const refreshRemoteVideoPresence = (stream: MediaStream | null) => {
    const alive = Boolean(stream && stream.getVideoTracks().some((t) => t.readyState === 'live' && !t.muted));
    setRemoteHasVideo(alive);
  };

  const attachPeerHandlers = (pc: RTCPeerConnection, callId: string, targetCtx?: E2eePairContext | null) => {
    pc.ontrack = (ev) => {
      const prevTracks = remoteStreamRef.current ? remoteStreamRef.current.getTracks() : [];
      const incomingTracks = ev.streams[0] ? ev.streams[0].getTracks() : [ev.track];
      const byId = new Map<string, MediaStreamTrack>();
      for (const t of [...prevTracks, ...incomingTracks]) {
        if (t && t.readyState !== 'ended') byId.set(t.id, t);
      }
      if (ev.track && ev.track.readyState !== 'ended') byId.set(ev.track.id, ev.track);
      const nextStream = new MediaStream(Array.from(byId.values()));
      remoteStreamRef.current = nextStream;
      setRemoteStreamState(nextStream);
      setRemoteMediaTick((v) => v + 1);
      refreshRemoteVideoPresence(nextStream);
      const track = ev.track;
      if (track && track.kind === 'video') {
        track.onunmute = () => {
          if (remoteStreamRef.current) {
            setRemoteMediaTick((v) => v + 1);
            refreshRemoteVideoPresence(remoteStreamRef.current);
          }
        };
        track.onmute = () => {
          if (remoteStreamRef.current) refreshRemoteVideoPresence(remoteStreamRef.current);
        };
        track.onended = () => {
          if (remoteStreamRef.current) refreshRemoteVideoPresence(remoteStreamRef.current);
        };
      }
    };
    const flushOutgoingIce = () => {
      if (outgoingIceTimerRef.current !== null) {
        window.clearTimeout(outgoingIceTimerRef.current);
        outgoingIceTimerRef.current = null;
      }
      if (outgoingIceQueueRef.current.length === 0) return;
      const batch = outgoingIceQueueRef.current.splice(0, outgoingIceQueueRef.current.length);
      void sendEncryptedSignal(
        {
          kind: 'reit_rtc_ice',
          callId,
          candidates: batch
        },
        callPairCtxRef.current || targetCtx
      );
    };
    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        const jsonCand = typeof ev.candidate.toJSON === 'function' ? ev.candidate.toJSON() : ev.candidate;
        outgoingIceQueueRef.current.push(jsonCand);
        if (outgoingIceTimerRef.current === null) {
          outgoingIceTimerRef.current = window.setTimeout(flushOutgoingIce, 250);
        }
      } else {
        flushOutgoingIce();
      }
    };
    pc.onconnectionstatechange = () => {
      if (pcRef.current !== pc || activeCallIdRef.current !== callId) return;
      if (pc.connectionState === 'connected') {
        if (disconnectTimerRef.current !== null) {
          window.clearTimeout(disconnectTimerRef.current);
          disconnectTimerRef.current = null;
        }
        setCallState('connected');
        playAcceptedOnce();
        void sendEncryptedSignal(
          {
            kind: 'reit_rtc_media',
            callId,
            camEnabled: camEnabledRef.current,
            micMuted: micMutedRef.current
          },
          callPairCtxRef.current || targetCtx
        );
      } else if (pc.connectionState === 'disconnected') {
        if (disconnectTimerRef.current !== null) window.clearTimeout(disconnectTimerRef.current);
        disconnectTimerRef.current = window.setTimeout(() => {
          disconnectTimerRef.current = null;
          if (pcRef.current === pc && activeCallIdRef.current === callId && pc.connectionState === 'disconnected') {
            toast.warning(tr(lang, { ru: 'Связь звонка потеряна (таймаут)', uk: 'Звʼязок дзвінка втрачено', en: 'Call connection timed out' }));
            cleanupCall({ playEndSound: true });
          }
        }, 8000);
      } else if (pc.connectionState === 'failed') {
        toast.warning(tr(lang, { ru: 'Соединение звонка разорвано (P2P NAT/сеть)', uk: 'Зʼєднання дзвінка розірвано', en: 'Call connection failed' }));
        cleanupCall({ playEndSound: true });
      } else if (pc.connectionState === 'closed') {
        cleanupCall();
      }
    };
  };

  const toggleCallMute = () => {
    const stream = localStreamRef.current;
    const nextMuted = !micMuted;
    if (stream) {
      for (const t of stream.getAudioTracks()) t.enabled = !nextMuted;
    }
    setMicMuted(nextMuted);
    if (activeCallIdRef.current && callPairCtxRef.current) {
      void sendEncryptedSignal(
        { kind: 'reit_rtc_media', callId: activeCallIdRef.current, camEnabled: camEnabledRef.current, micMuted: nextMuted },
        callPairCtxRef.current
      );
    }
  };

  const toggleCallCamera = async () => {
    const pc = pcRef.current;
    const callId = activeCallIdRef.current;
    const targetCtx = callPairCtxRef.current;
    if (!pc || !callId) return;

    const curStream = localStreamRef.current;
    const liveVideoTracks = curStream ? curStream.getVideoTracks().filter((t) => t.readyState === 'live') : [];
    if (liveVideoTracks.length > 0) {
      const nextCam = !camEnabled;
      for (const t of liveVideoTracks) t.enabled = nextCam;
      setCamEnabled(nextCam);
      setLocalMediaTick((v) => v + 1);
      if (targetCtx) {
        void sendEncryptedSignal(
          { kind: 'reit_rtc_media', callId, camEnabled: nextCam, micMuted: micMutedRef.current },
          targetCtx
        );
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      toast.warning(tr(lang, { ru: 'Камера недоступна в этом окне', uk: 'Камера недоступна', en: 'Camera unavailable' }));
      return;
    }
    try {
      let camStream: MediaStream;
      try {
        camStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
        });
      } catch {
        camStream = await navigator.mediaDevices.getUserMedia({ video: true });
      }
      const videoTrack = camStream.getVideoTracks()[0];
      if (!videoTrack || activeCallIdRef.current !== callId || pcRef.current !== pc) {
        for (const t of camStream.getTracks()) t.stop();
        return;
      }
      const existingTracks = curStream ? curStream.getTracks().filter((t) => t.readyState !== 'ended' && t.kind !== 'video') : [];
      const nextLocal = new MediaStream([...existingTracks, videoTrack]);
      localStreamRef.current = nextLocal;
      setLocalStreamState(nextLocal);
      setLocalMediaTick((v) => v + 1);

      const videoTransceiver = pc.getTransceivers().find((tr) => tr.receiver.track?.kind === 'video' || tr.sender.track?.kind === 'video');
      if (videoTransceiver) {
        await videoTransceiver.sender.replaceTrack(videoTrack);
        if (videoTransceiver.direction === 'recvonly' || videoTransceiver.direction === 'inactive') {
          videoTransceiver.direction = 'sendrecv';
        }
      } else {
        pc.addTrack(videoTrack, nextLocal);
      }
      const reoffer = await pc.createOffer();
      await pc.setLocalDescription(reoffer);
      setCamEnabled(true);
      if (targetCtx) {
        await sendEncryptedSignal({ kind: 'reit_rtc_reoffer', callId, sdp: pc.localDescription || reoffer }, targetCtx);
        void sendEncryptedSignal({ kind: 'reit_rtc_media', callId, camEnabled: true, micMuted: micMutedRef.current }, targetCtx);
      }
    } catch {
      toast.error(tr(lang, { ru: 'Не удалось включить камеру', uk: 'Не вдалося увімкнути камеру', en: 'Failed to enable camera' }));
    }
  };

  const toggleNativeFullscreen = () => {
    const el = fullscreenStageRef.current;
    if (!el) return;
    if (document.fullscreenElement === el) {
      void document.exitFullscreen().catch(() => {});
    } else if (typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => {});
    }
  };

  const startWebRtcCall = async (withVideo: boolean) => {
    if (!myUsername || !selectedPeer || !pairCtx || !myKeys) {
      toast.warning(tr(lang, { ru: 'Для звонка требуется завершённое E2EE-рукопожатие', uk: 'Потрібне E2EE-рукопожаття', en: 'E2EE handshake required for calls' }));
      return;
    }
    cleanupCall();
    onCallActiveChangeRef.current?.(true);
    const callId = `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    activeCallIdRef.current = callId;
    const targetCtx = pairCtx;
    callPairCtxRef.current = targetCtx;
    callPeerRef.current = activePeerObj
      ? { username: activePeerObj.username, displayName: activePeerObj.displayName, avatarUrl: activePeerObj.avatarUrl }
      : { username: selectedPeer };
    try {
      const { stream, actualVideo } = await acquireCallMedia(withVideo);
      if (activeCallIdRef.current !== callId) {
        if (stream) for (const track of stream.getTracks()) track.stop();
        return;
      }
      if (!stream) {
        toast.warning(tr(lang, { ru: 'Микрофон не найден — режим прослушивания звонка', uk: 'Мікрофон не знайдено — режим слухання', en: 'No microphone found — listen-only call' }));
      }
      localStreamRef.current = stream;
      setLocalStreamState(stream);
      setLocalMediaTick((v) => v + 1);
      const pc = new RTCPeerConnection({ iceServers: RTC_ICE_SERVERS });
      pcRef.current = pc;
      attachPeerHandlers(pc, callId, targetCtx);
      const hasAudioTrack = Boolean(stream && stream.getAudioTracks().length > 0);
      const hasVideoTrack = Boolean(stream && stream.getVideoTracks().length > 0);
      if (stream) {
        for (const track of stream.getTracks()) pc.addTrack(track, stream);
      }
      if (!hasAudioTrack) {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }
      if (withVideo && !hasVideoTrack) {
        pc.addTransceiver('video', { direction: 'recvonly' });
      }
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      setCamEnabled(actualVideo);
      setFocusedStream('remote');
      setCallState('calling');
      await sendEncryptedSignal({ kind: 'reit_rtc_offer', callId, sdp: pc.localDescription || offer, video: withVideo || actualVideo }, targetCtx);
    } catch {
      toast.error(tr(lang, { ru: 'Не удалось запустить WebRTC-звонок', uk: 'Не вдалося запустити дзвінок', en: 'Failed to start WebRTC call' }));
      cleanupCall();
    }
  };

  const acceptIncomingCall = async (explicitOffer?: NonNullable<FriendsViewProps['pendingAcceptCall']>) => {
    const offerSnap = explicitOffer || incomingOffer;
    if (!offerSnap || !myUsername || (!explicitOffer?.pairCtx && !callPairCtxRef.current && !pairCtx) || !myKeys) return;
    const callId = offerSnap.callId || activeCallIdRef.current || `call-${Date.now().toString(36)}`;
    const targetCtx = explicitOffer?.pairCtx || callPairCtxRef.current || pairCtx;
    const targetPeer = explicitOffer
      ? { username: explicitOffer.from, displayName: explicitOffer.displayName, avatarUrl: explicitOffer.avatarUrl }
      : (callPeerRef.current || (activePeerObj ? { username: activePeerObj.username, displayName: activePeerObj.displayName, avatarUrl: activePeerObj.avatarUrl } : { username: offerSnap.from }));
    const preBufferedIce = explicitOffer?.queuedIce?.length
      ? [...explicitOffer.queuedIce, ...pendingRemoteIceRef.current]
      : [...pendingRemoteIceRef.current];
    cleanupCall();
    onCallActiveChangeRef.current?.(true);
    pendingRemoteIceRef.current = preBufferedIce;
    activeCallIdRef.current = callId;
    callPairCtxRef.current = targetCtx;
    callPeerRef.current = targetPeer;
    try {
      const { stream, actualVideo } = await acquireCallMedia(offerSnap.video);
      if (activeCallIdRef.current !== callId) {
        if (stream) for (const track of stream.getTracks()) track.stop();
        return;
      }
      if (!stream) {
        toast.warning(tr(lang, { ru: 'Микрофон не найден — звук друга будет слышен', uk: 'Мікрофон не знайдено — чути лише друга', en: 'No microphone — listen-only mode' }));
      }
      localStreamRef.current = stream;
      setLocalStreamState(stream);
      setLocalMediaTick((v) => v + 1);
      const pc = new RTCPeerConnection({ iceServers: RTC_ICE_SERVERS });
      pcRef.current = pc;
      attachPeerHandlers(pc, callId, targetCtx);
      if (stream) {
        for (const track of stream.getTracks()) pc.addTrack(track, stream);
      } else {
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }
      await pc.setRemoteDescription(new RTCSessionDescription(offerSnap.sdp));
      await flushPendingRemoteIce(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      setCamEnabled(actualVideo);
      setFocusedStream('remote');
      setIncomingOffer(null);
      setCallState((prev) => (prev === 'connected' ? prev : 'calling'));
      await sendEncryptedSignal({ kind: 'reit_rtc_answer', callId, sdp: pc.localDescription || answer }, targetCtx);
      playAcceptedOnce();
      void sendEncryptedSignal({ kind: 'reit_rtc_media', callId, camEnabled: actualVideo, micMuted: false }, targetCtx);
    } catch {
      toast.error(tr(lang, { ru: 'Ошибка при принятии звонка', uk: 'Помилка під час прийняття дзвінка', en: 'Failed to answer call' }));
      cleanupCall();
    }
  };

  useEffect(() => {
    if (!pendingAcceptCall || !myKeys || !myUsername) return;
    const snap = pendingAcceptCall;
    onConsumePendingAcceptCall?.();
    void acceptIncomingCall(snap);
  }, [pendingAcceptCall, myKeys, myUsername]);

  const hangupCall = () => {
    const targetCtx = callPairCtxRef.current || pairCtx;
    const activeCid = activeCallIdRef.current;
    cleanupCall({ playEndSound: true });
    if (targetCtx && activeCid) {
      void sendEncryptedSignal({ kind: 'reit_rtc_bye', callId: activeCid }, targetCtx);
    }
  };

  if (!myUsername) {
    return (
      <div className="view-container">
        <header className="page-header">
          <div className="page-title-group">
            <h1 className="page-title">{tr(lang, { ru: 'Друзья и Чаты', uk: 'Друзі та Чати', en: 'Friends & Chat' })}</h1>
            <p className="page-subtitle">
              {tr(lang, {
                ru: 'Личное общение по @username в Ree ID, сборки в 1 клик, инвайты и звонки',
                uk: 'Особисте спілкування за @username у Ree ID, збірки в 1 клік, інвайти та дзвінки',
                en: 'Private chat by Ree ID @username, 1-click modpack sharing & calls'
              })}
            </p>
          </div>
        </header>
        <section className="panel" style={{ maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 className="panel-title">
            {tr(lang, { ru: 'Войдите в Ree ID чтобы открыть чаты и список друзей', uk: 'Увійдіть у Ree ID щоб відкрити чати', en: 'Sign in to Ree ID to unlock Friends & Chat' })}
          </h2>
          <p className="panel-meta">
            {tr(lang, {
              ru: 'После входа в Ree ID по вашему @username откроются личные переписки, обмен фото, подарками, сборками и звонки.',
              uk: 'Після входу у Ree ID за вашим @username відкриються особисті переписки, обмін фото, подарунками, збірками та дзвінки.',
              en: 'Sign in to Ree ID to unlock private chats, photo & gift sharing, modpack invites, and calls.'
            })}
          </p>
          <button type="button" className="btn btn-primary" style={{ alignSelf: 'flex-start' }} onClick={onOpenReeId}>
            <Users size={14} />
            <span>{tr(lang, { ru: 'Открыть Ree ID', uk: 'Відкрити Ree ID', en: 'Open Ree ID' })}</span>
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="view-container reit-friends-view">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const r = new FileReader();
          r.onload = () => typeof r.result === 'string' && void handleSendImage(r.result);
          r.readAsDataURL(f);
        }}
      />

      <header className="page-header" style={{ marginBottom: 0, flexShrink: 0, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div className="page-title-group">
          <h1 className="page-title">{tr(lang, { ru: 'Друзья и Чаты', uk: 'Друзі та Чати', en: 'Friends & Chat' })}</h1>
          <p className="page-subtitle">
            {tr(lang, { ru: 'Ваш Ree ID:', uk: 'Ваш Ree ID:', en: 'Your Ree ID:' })}{' '}
            <strong className="mono" style={{ color: 'var(--lime)' }}>@{myUsername}</strong> ·{' '}
            <Lock size={11} style={{ verticalAlign: 'middle', color: 'var(--lime)' }} />{' '}
            {tr(lang, { ru: 'Приватный защищённый чат', uk: 'Приватний захищений чат', en: 'Private encrypted chat' })}
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleInspectProfile(profileSearchInput);
            }}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <input
              className="input mono"
              value={profileSearchInput}
              onChange={(e) => setProfileSearchInput(e.target.value)}
              placeholder={tr(lang, { ru: '@username профиля…', uk: '@username профілю…', en: '@username profile…' })}
              style={{ height: 32, width: 210, fontSize: 12 }}
            />
            <button type="submit" className="btn btn-secondary" style={{ height: 32, fontSize: 12, padding: '0 10px' }} disabled={searchingProfile}>
              <Search size={13} style={{ color: 'var(--lime)' }} />
              <span>{searchingProfile ? '…' : tr(lang, { ru: 'Профиль', uk: 'Профіль', en: 'Profile' })}</span>
            </button>
          </form>
        </div>
      </header>

      <div className="reit-friends-grid">
        {/* Left Friends Column */}
        <aside className="panel reit-friends-sidebar-panel">
          <form onSubmit={handleAddFriendSubmit} style={{ display: 'flex', gap: 6, width: '100%', flexShrink: 0 }}>
            <input
              className="input mono"
              value={friendInput}
              onChange={(e) => setFriendInput(e.target.value)}
              placeholder="@username или REITKEY1…"
              style={{ fontSize: 12, height: 34, flex: 1, minWidth: 0 }}
            />
            <button type="submit" className="btn btn-primary" disabled={addingFriend} style={{ height: 34, padding: '0 10px', flexShrink: 0 }} title={tr(lang, { ru: 'Добавить друга', uk: 'Додати друга', en: 'Add friend' })}>
              <UserPlus size={14} />
            </button>
          </form>

          <div className="row-list reit-friends-list-scroll">
            {visibleFriends.length === 0 ? (
              <div className="panel-meta" style={{ fontSize: 12, padding: 8 }}>
                {tr(lang, { ru: 'Введите @юз друга или его REITKEY1-ключ сверху.', uk: 'Введіть @юз друга або його REITKEY1-ключ зверху.', en: 'Enter a friend @username or REITKEY1 above.' })}
              </div>
            ) : (
              visibleFriends.map((f) => {
                const active = f.username.toLowerCase() === selectedPeer.toLowerCase();
                const unread = unreadByPeer[f.username.toLowerCase()] || 0;
                return (
                  <div
                    key={f.username}
                    onClick={() => setSelectedPeer(f.username)}
                    className={`instance-row ${active ? 'selected' : ''}`}
                    style={{
                      padding: '8px 10px',
                      background: active ? 'var(--lime-muted)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--lime-border)' : 'var(--border-subtle)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <PeerAvatar username={f.username} displayName={f.displayName} avatarUrl={f.avatarUrl} size={32} />
                      <div style={{ minWidth: 0 }}>
                        <div className="instance-title" style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 4 }}>
                          <span>{f.displayName}</span>
                          {f.ecdhPubJwk && <Lock size={10} style={{ color: 'var(--lime)' }} />}
                          {unread > 0 && !active && (
                            <span className="nav-unread-pill" style={{ fontSize: 10, padding: '0 6px' }}>
                              +{unread}
                            </span>
                          )}
                        </div>
                        <div className="instance-sub mono" style={{ fontSize: 11 }}>@{f.username}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 24, padding: '0 5px' }}
                        title={tr(lang, { ru: 'Открыть профиль Ree ID', uk: 'Відкрити профіль Ree ID', en: 'View Ree ID profile' })}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleInspectProfile(f.username);
                        }}
                      >
                        <Eye size={12} />
                      </button>
                      {onBlockUser && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ height: 24, padding: '0 5px', color: 'var(--negative)' }}
                          title={tr(lang, { ru: 'Заблокировать пользователя', uk: 'Заблокувати користувача', en: 'Block user' })}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmAction({ type: 'block', username: f.username, displayName: f.displayName });
                          }}
                        >
                          <Ban size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ height: 24, padding: '0 5px' }}
                        title={tr(lang, { ru: 'Удалить из друзей', uk: 'Видалити з друзів', en: 'Remove friend' })}
                        onClick={(e) => {
                          e.stopPropagation();
                          setConfirmAction({ type: 'remove', username: f.username, displayName: f.displayName });
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
            {blockedUsers.length > 0 && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ width: '100%', justifyContent: 'space-between', height: 28, fontSize: 11.5, padding: '0 8px' }}
                  onClick={() => setShowBlockedList((v) => !v)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--negative)' }}>
                    <Ban size={12} />
                    <span>{tr(lang, { ru: `Заблокированные (${blockedUsers.length})`, uk: `Заблоковані (${blockedUsers.length})`, en: `Blocked (${blockedUsers.length})` })}</span>
                  </span>
                  <span>{showBlockedList ? '▾' : '▸'}</span>
                </button>
                {showBlockedList && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
                    {blockedUsers.map((bu) => (
                      <div
                        key={bu}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '5px 8px',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-elevated)',
                          border: '1px solid var(--border-subtle)'
                        }}
                      >
                        <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>@{bu}</span>
                        {onUnblockUser && (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ height: 24, fontSize: 11, padding: '0 8px' }}
                            onClick={() => {
                              onUnblockUser(bu);
                              toast.success(tr(lang, { ru: `@${bu} разблокирован`, uk: `@${bu} розблоковано`, en: `@${bu} unblocked` }));
                            }}
                          >
                            {tr(lang, { ru: 'Разблокировать', uk: 'Розблокувати', en: 'Unblock' })}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Right Messenger Thread Canvas */}
        <section className="panel reit-friends-chat-panel">
          {!selectedPeer || !activePeerObj ? (
            <div style={{ margin: 'auto', textAlign: 'center', padding: 24, color: 'var(--ink-secondary)' }}>
              <Users size={28} style={{ color: 'var(--lime)', marginBottom: 8 }} />
              <div>{tr(lang, { ru: 'Выберите друга слева или добавьте по @username', uk: 'Оберіть друга ліворуч або додайте за @username', en: 'Select or add a friend by @username' })}</div>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div
                style={{
                  padding: '10px 16px',
                  borderBottom: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                  flexShrink: 0,
                  background: 'var(--bg-surface)'
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <PeerAvatar
                    username={activePeerObj.username}
                    displayName={activePeerObj.displayName}
                    avatarUrl={activePeerObj.avatarUrl}
                    size={34}
                  />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        onClick={() => void handleInspectProfile(activePeerObj.username)}
                        style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', fontWeight: 700, fontSize: 14, cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted' }}
                        title={tr(lang, { ru: 'Открыть реальный профиль Ree ID', uk: 'Відкрити профіль Ree ID', en: 'Inspect live Ree ID profile' })}
                      >
                        @{activePeerObj.username}
                      </button>
                      {!pairCtx && (
                        <span className="spec-chip" style={{ fontSize: 10.5, padding: '1px 7px', color: 'var(--warning)' }}>
                          <ShieldAlert size={10} style={{ marginRight: 3 }} />
                          {tr(lang, { ru: 'Ожидание подключения…', uk: 'Очікування підключення…', en: 'Awaiting connection…' })}
                        </span>
                      )}
                    </div>
                    <div className="panel-meta" style={{ fontSize: 11 }}>
                      {pairCtx
                        ? tr(lang, { ru: 'Приватный защищённый чат', uk: 'Приватний захищений чат', en: 'Private protected chat' })
                        : tr(lang, { ru: 'Ожидание подключения друга…', uk: 'Очікування підключення друга…', en: 'Waiting for friend connection…' })}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ height: 30, padding: '0 8px' }}
                    title={tr(lang, { ru: 'Синхронизировать профиль, аватар и ключи', uk: 'Оновити профіль і аватар', en: 'Refresh profile, avatar & keys' })}
                    onClick={async () => {
                      await syncFriendPublicProfile(activePeerObj.username, true);
                      await pingPeerPublicKey(activePeerObj.username);
                      toast.success(tr(lang, { ru: 'Профиль и ключи проверены', uk: 'Профіль і ключі перевірено', en: 'Profile & keys checked' }));
                    }}
                  >
                    <RefreshCw size={13} />
                  </button>
                  {!pairCtx && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 30, fontSize: 11.5 }}
                      onClick={() => {
                        void pingPeerPublicKey(activePeerObj.username);
                        if (myInviteToken) {
                          navigator.clipboard?.writeText(myInviteToken);
                          toast.info(tr(lang, { ru: 'Запрос отправлен, а ваш ключ приглашения скопирован в буфер.', uk: 'Запит надіслано, а ваш ключ скопійовано.', en: 'Request sent & invite key copied.' }));
                        }
                      }}
                    >
                      <Copy size={12} />
                      <span>{tr(lang, { ru: 'Обмен ключами', uk: 'Обмін ключами', en: 'Pair E2EE' })}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ height: 30, fontSize: 12, color: 'var(--lime)' }}
                    onClick={() => setShareModalOpen((v) => !v)}
                  >
                    <Gamepad2 size={13} />
                    <span>{tr(lang, { ru: 'Пригласить / Сборка', uk: 'Запросити / Збірка', en: 'Invite / Share Pack' })}</span>
                  </button>
                  {callState === 'idle' ? (
                    <>
                      <button type="button" className="btn btn-ghost" style={{ height: 30, padding: '0 8px' }} onClick={() => startWebRtcCall(false)} title="Зашифрованный голосовой звонок" disabled={!pairCtx}>
                        <Phone size={14} />
                      </button>
                      <button type="button" className="btn btn-ghost" style={{ height: 30, padding: '0 8px' }} onClick={() => startWebRtcCall(true)} title="Зашифрованный видеозвонок" disabled={!pairCtx}>
                        <Video size={14} />
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-danger-outline" style={{ height: 30, fontSize: 12 }} onClick={hangupCall}>
                      <PhoneOff size={13} />
                      <span>{callState === 'calling' ? 'Вызов…' : 'Завершить'}</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Active Call / Incoming Call Banner */}
              {(incomingOffer || callState === 'connected' || callState === 'calling') && (
                <div style={{ padding: '8px 16px', background: 'var(--amethyst-muted)', borderBottom: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                  {incomingOffer ? (
                    <>
                      {(() => {
                        const caller = visibleFriends.find((f) => f.username.toLowerCase() === incomingOffer.from.toLowerCase()) || activePeerObj;
                        return (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <PeerAvatar username={incomingOffer.from} displayName={caller.displayName} avatarUrl={caller.avatarUrl} size={28} />
                            <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                              Зашифрованный {incomingOffer.video ? 'видеозвонок' : 'звонок'} от @{incomingOffer.from}
                            </span>
                          </div>
                        );
                      })()}
                      <div style={{ display: 'flex', gap: 8 }}>
                        <button type="button" className="btn btn-primary" style={{ height: 28, fontSize: 12 }} onClick={() => void acceptIncomingCall()}>
                          <Phone size={12} />
                          <span>Ответить</span>
                        </button>
                        <button type="button" className="btn btn-danger-outline" style={{ height: 28, fontSize: 12 }} onClick={hangupCall}>
                          Отклонить
                        </button>
                      </div>
                    </>
                  ) : (
                    (() => {
                      const peerInfo = callPeerRef.current || activePeerObj;
                      const showRemoteVid = remoteHasVideo && remoteCamEnabled !== false && Boolean(remoteStreamState);
                      const showLocalVid = camEnabled && Boolean(localStreamState);
                      return (
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, width: '100%', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            <PeerAvatar
                              username={peerInfo.username}
                              displayName={peerInfo.displayName}
                              avatarUrl={peerInfo.avatarUrl}
                              size={28}
                            />
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <span style={{ fontSize: 12.5, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                <span>{peerInfo.displayName || peerInfo.username}</span>
                                <span className="spec-chip lime tabular" style={{ fontSize: 10.5, padding: '1px 7px' }}>
                                  {callState === 'connected' ? formatCallDuration(callDurationSec) : tr(lang, { ru: 'Вызов…', uk: 'Виклик…', en: 'Calling…' })}
                                </span>
                                {remoteMicMuted && (
                                  <span style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--negative)' }} title={tr(lang, { ru: 'Микрофон друга выключен', uk: 'Мікрофон друга вимкнено', en: 'Peer mic muted' })}>
                                    <MicOff size={12} />
                                  </span>
                                )}
                              </span>
                            </div>
                            {showRemoteVid && (
                              <button
                                type="button"
                                onClick={() => { setFocusedStream('remote'); setCallExpanded(true); }}
                                title={tr(lang, { ru: 'Открыть камеру на весь экран', uk: 'Відкрити камеру на весь екран', en: 'Open camera fullscreen' })}
                                style={{
                                  position: 'relative',
                                  width: 148,
                                  height: 84,
                                  padding: 0,
                                  border: '1px solid rgba(138, 206, 0, 0.45)',
                                  borderRadius: 10,
                                  overflow: 'hidden',
                                  background: '#050508',
                                  cursor: 'pointer'
                                }}
                              >
                                <CallVideoStream stream={remoteStreamState} streamKey={remoteMediaTick} fit="cover" />
                                <span style={{ position: 'absolute', bottom: 4, right: 4, padding: '2px 5px', borderRadius: 5, background: 'rgba(0,0,0,0.65)', color: '#fff', display: 'inline-flex', alignItems: 'center' }}>
                                  <Maximize2 size={10} />
                                </span>
                              </button>
                            )}
                            {showLocalVid && (
                              <button
                                type="button"
                                onClick={() => { setFocusedStream('local'); setCallExpanded(true); }}
                                title={tr(lang, { ru: 'Открыть свою камеру на весь экран', uk: 'Відкрити свою камеру на весь екран', en: 'Open your camera fullscreen' })}
                                style={{
                                  position: 'relative',
                                  width: 96,
                                  height: 54,
                                  padding: 0,
                                  border: '1px solid rgba(255, 255, 255, 0.18)',
                                  borderRadius: 8,
                                  overflow: 'hidden',
                                  background: '#050508',
                                  cursor: 'pointer'
                                }}
                              >
                                <CallVideoStream stream={localStreamState} streamKey={localMediaTick} fit="cover" mirror />
                              </button>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button type="button" className="btn btn-secondary" style={{ height: 28, fontSize: 12, padding: '0 10px' }} onClick={toggleCallMute}>
                              {micMuted ? <MicOff size={13} /> : <Mic size={13} />}
                              <span>{micMuted ? tr(lang, { ru: 'Вкл. микро', uk: 'Увімк. мікро', en: 'Unmute' }) : tr(lang, { ru: 'Микро', uk: 'Мікро', en: 'Mute' })}</span>
                            </button>
                            <button type="button" className="btn btn-secondary" style={{ height: 28, fontSize: 12, padding: '0 10px' }} onClick={() => void toggleCallCamera()}>
                              {camEnabled ? <Video size={13} style={{ color: 'var(--lime)' }} /> : <VideoOff size={13} />}
                              <span>{camEnabled ? tr(lang, { ru: 'Выкл. камеру', uk: 'Вимк. камеру', en: 'Cam off' }) : tr(lang, { ru: 'Камера', uk: 'Камера', en: 'Cam on' })}</span>
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ height: 28, fontSize: 12, padding: '0 10px' }}
                              onClick={() => {
                                setFocusedStream(showRemoteVid ? 'remote' : showLocalVid ? 'local' : 'remote');
                                setCallExpanded(true);
                              }}
                              title={tr(lang, { ru: 'На весь экран', uk: 'На весь екран', en: 'Fullscreen' })}
                            >
                              <Maximize2 size={13} />
                            </button>
                            <button type="button" className="btn btn-danger-outline" style={{ height: 28, fontSize: 12 }} onClick={hangupCall}>
                              <PhoneOff size={13} />
                              <span>{tr(lang, { ru: 'Завершить', uk: 'Завершити', en: 'Hang up' })}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  )}
                </div>
              )}

              {/* Share Modpack / Game Invite Bar */}
              {shareModalOpen && (
                <div style={{ padding: '10px 16px', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)', display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', flexShrink: 0 }}>
                  {hostedServers.length > 0 && (
                    <select
                      className="select"
                      style={{ width: 210, height: 32, fontSize: 12 }}
                      value={shareHostedServerId}
                      onChange={(e) => setShareHostedServerId(e.target.value)}
                      title={tr(lang, { ru: 'Выбор вашего сервера (сборка и Ree Connect подключатся автоматически)', uk: 'Оберіть ваш сервер (збірка і Ree Connect увімкнуться автоматично)', en: 'Select hosted server (auto-selects pack & Ree Connect)' })}
                    >
                      <option value="">{tr(lang, { ru: 'Свой IP вручную…', uk: 'Свій IP вручну…', en: 'Manual IP…' })}</option>
                      {hostedServers.map((s) => (
                        <option key={s.id} value={s.id}>
                          🖥 {s.name} ({s.software} {s.version})
                        </option>
                      ))}
                    </select>
                  )}
                  <select className="select" style={{ width: 190, height: 32, fontSize: 12 }} value={shareInstanceId} onChange={(e) => setShareInstanceId(e.target.value)}>
                    {instances.map((i) => (
                      <option key={i.id} value={i.id}>{i.name} ({i.loader} {i.version})</option>
                    ))}
                  </select>
                  {!shareHostedServerId && (
                    <input
                      className="input mono"
                      style={{ flex: 1, minWidth: 160, height: 32, fontSize: 12 }}
                      value={inviteIp}
                      onChange={(e) => setInviteIp(e.target.value)}
                      placeholder="IP сервера (из Ree Connect или LAN)"
                    />
                  )}
                  <button type="button" className="btn btn-secondary" style={{ height: 32, fontSize: 12 }} disabled={sending || !pairCtx} onClick={() => handleSendModpackOrInvite('modpack')}>
                    <Package size={13} />
                    <span>{tr(lang, { ru: 'Отправить сборку', uk: 'Надіслати збірку', en: 'Send Pack' })}</span>
                  </button>
                  <button type="button" className="btn btn-primary" style={{ height: 32, fontSize: 12 }} disabled={sending || !pairCtx || (!shareHostedServerId && !inviteIp.trim())} onClick={() => handleSendModpackOrInvite('invite')}>
                    <Play size={13} />
                    <span>
                      {shareHostedServerId
                        ? tr(lang, { ru: 'Пригласить (+ Ree Connect)', uk: 'Запросити (+ Ree Connect)', en: 'Invite (+ Ree Connect)' })
                        : tr(lang, { ru: 'Пригласить в игру', uk: 'Запросити у гру', en: 'Invite to Play' })}
                    </span>
                  </button>
                </div>
              )}

              {/* Messages Feed */}
              <div
                ref={chatScrollRef}
                className="reit-friends-messages-scroll"
                onScroll={() => {
                  const el = chatScrollRef.current;
                  if (!el) return;
                  const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
                  isPinnedToBottomRef.current = dist <= 120;
                  setScrolledUp(dist > 72);
                }}
              >
                {currentThread.length === 0 ? (
                  <div className="panel-meta" style={{ margin: 'auto', fontSize: 12.5, textAlign: 'center', maxWidth: 380 }}>
                    {pairCtx
                      ? tr(lang, { ru: 'Защищённый чат готов. Напишите сообщение, отправьте фото или поделитесь сборкой в 1 клик.', uk: 'Захищений чат готовий. Напишіть повідомлення або поділіться збіркою.', en: 'Private chat ready. Send a message, photo, or 1-click modpack!' })
                      : tr(lang, { ru: 'Для вашей безопасности сообщения отправляются только после подтверждения приватного канала с другом.', uk: 'Для безпеки повідомлення надсилаються лише після підтвердження приватного каналу.', en: 'Messages stay blocked until private channel keys are exchanged.' })}
                  </div>
                ) : (
                  currentThread.map((msg) => {
                    const isMine = msg.from.toLowerCase() === myUsername.toLowerCase();
                    const timeStr = formatMsgTime(msg.createdAt);

                    if (msg.kind === 'gift' && msg.gift) {
                      const gMeta = catalogById.get(msg.gift.giftId);
                      const gTitle = gMeta ? getGiftTitle(gMeta, lang) : msg.gift.customTitle || msg.gift.giftId;
                      const artSrc = gMeta?.imageUrl || msg.gift.customImageUrl;
                      const senderPeer = { username: activePeerObj.username, displayName: activePeerObj.displayName, avatarUrl: activePeerObj.avatarUrl };
                      const matchingReceived = !isMine
                        ? myReceivedById.get(msg.id) ||
                          myReceivedList.find(
                            (rg) =>
                              rg.giftId === msg.gift!.giftId &&
                              (!msg.gift!.serial || rg.serial === msg.gift!.serial) &&
                              rg.fromUsername?.toLowerCase() === msg.from.toLowerCase()
                          )
                        : undefined;
                      const giftCol = matchingReceived?.upgraded ? matchingReceived.collectible : undefined;
                      const cardAccent = gMeta?.accentColor || (giftCol ? '#8ACE00' : '#a855f7');
                      const cardSurfaceBg = giftCol?.backdropGradient || gMeta?.cardBg;
                      const patternGlyph = giftCol?.symbolGlyph || (gMeta?.patternGlyph && gMeta.patternGlyph !== 'none' ? gMeta.patternGlyph : undefined);
                      const rarityText =
                        gMeta?.rarity === 'legendary'
                          ? tr(lang, { ru: 'Легендарный', uk: 'Легендарний', en: 'Legendary' })
                          : gMeta?.rarity === 'epic'
                            ? tr(lang, { ru: 'Эпический', uk: 'Епічний', en: 'Epic' })
                            : gMeta?.rarity === 'rare'
                              ? tr(lang, { ru: 'Редкий', uk: 'Рідкісний', en: 'Rare' })
                              : '';
                      const openChatGift = () => {
                        setInspectedGift(
                          matchingReceived || {
                            id: `chat-${msg.id}`,
                            giftId: msg.gift!.giftId,
                            fromUsername: msg.from,
                            toUsername: msg.to,
                            note: msg.gift!.note,
                            price: msg.gift!.price,
                            serial: msg.gift!.serial,
                            receivedAt: msg.createdAt,
                            ...(msg.gift!.customTitle ? { customTitle: msg.gift!.customTitle } : {}),
                            ...(msg.gift!.customImageUrl ? { customImageUrl: msg.gift!.customImageUrl } : {})
                          }
                        );
                      };

                      return (
                        <article
                          key={msg.id}
                          onClick={openChatGift}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              openChatGift();
                            }
                          }}
                          className={`ree-tg-gift-card ${cardSurfaceBg ? 'has-backdrop' : ''} ${giftCol ? 'is-collectible' : ''}`}
                          style={{
                            ['--tg-gift-accent' as string]: cardAccent,
                            ...(cardSurfaceBg ? { background: cardSurfaceBg } : {})
                          }}
                        >
                          {patternGlyph && <CollectiblePatternBg glyph={patternGlyph} compact />}
                          <div className="ree-tg-gift-glow" aria-hidden="true" />

                          {(gMeta?.limitedSupply && msg.gift.serial) || rarityText || giftCol ? (
                            <div className="ree-tg-gift-badges">
                              {giftCol ? (
                                <span className="ree-tg-gift-pill is-lime">✦ #{giftCol.collectibleNumber}</span>
                              ) : rarityText ? (
                                <span className="ree-tg-gift-pill">{rarityText}</span>
                              ) : (
                                <span />
                              )}
                              {gMeta?.limitedSupply && msg.gift.serial && (
                                <span className="ree-tg-gift-pill tabular">
                                  #{msg.gift.serial}/{gMeta.limitedSupply}
                                </span>
                              )}
                            </div>
                          ) : null}

                          <div className="ree-tg-gift-art-wrap">
                            <div className="ree-tg-gift-orb" aria-hidden="true" />
                            {artSrc && isRenderableAvatar(artSrc) ? (
                              <img
                                src={artSrc}
                                alt={gTitle}
                                className="ree-tg-gift-art-img"
                                style={giftCol?.modelFilterCss ? { filter: giftCol.modelFilterCss } : undefined}
                              />
                            ) : (
                              <span style={{ fontSize: 54, position: 'relative', zIndex: 1 }}>{gMeta?.emoji || '🎁'}</span>
                            )}
                          </div>

                          <div className="ree-tg-gift-headline">
                            <span className="ree-tg-gift-direction">
                              {isMine
                                ? tr(lang, { ru: 'Подарок для', uk: 'Подарунок для', en: 'Gift for' })
                                : tr(lang, { ru: 'Подарок от', uk: 'Подарунок від', en: 'Gift from' })}
                            </span>
                            <span className="ree-tg-gift-peer-chip">
                              <PeerAvatar
                                username={senderPeer.username}
                                displayName={senderPeer.displayName}
                                avatarUrl={senderPeer.avatarUrl}
                                size={18}
                              />
                              <span>{senderPeer.displayName || senderPeer.username}</span>
                            </span>
                          </div>

                          <div className="ree-tg-gift-meta-row">
                            <span className="ree-tg-gift-title">{gTitle}</span>
                            <span className="ree-tg-gift-price tabular">
                              <img src="./coins/ree-coin-front.png" alt="" />
                              {formatReeCoins(msg.gift.price)}
                            </span>
                          </div>

                          {msg.gift.note && <div className="ree-tg-gift-note" style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>«{msg.gift.note}»</div>}

                          {timeStr && (
                            <div className="ree-tg-gift-time tabular">
                              <span>{timeStr}</span>
                              {isMine && <Check size={11} style={{ color: 'var(--lime)' }} />}
                            </div>
                          )}
                        </article>
                      );
                    }

                    return (
                      <div
                        key={msg.id}
                        style={{
                          alignSelf: isMine ? 'flex-end' : 'flex-start',
                          maxWidth: '80%',
                          minWidth: 0,
                          display: 'flex',
                          alignItems: 'flex-end',
                          gap: 8,
                          flexDirection: isMine ? 'row-reverse' : 'row'
                        }}
                      >
                        <PeerAvatar
                          username={isMine ? myUsername : activePeerObj.username}
                          displayName={isMine ? reeId?.displayName : activePeerObj.displayName}
                          avatarUrl={isMine ? reeId?.avatarUrl : activePeerObj.avatarUrl}
                          size={26}
                        />
                        <div
                          style={{
                            background: isMine ? 'var(--lime-muted)' : 'var(--bg-surface)',
                            border: isMine ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                            borderRadius: 12,
                            padding: '8px 12px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                            minWidth: 0,
                            maxWidth: '100%',
                            overflow: 'hidden'
                          }}
                        >
                        {msg.kind === 'text' && (
                          <div
                            style={{
                              fontSize: 13.5,
                              whiteSpace: 'pre-wrap',
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word'
                            }}
                          >
                            {renderChatTextWithLinks(msg.text || '', isMine)}
                          </div>
                        )}

                        {msg.kind === 'image' && isSafeRasterDataUrl(msg.imageDataUrl) && (
                          <button
                            type="button"
                            onClick={() => {
                              setLightboxZoom(1);
                              setLightboxMsgId(msg.id);
                            }}
                            title={tr(lang, { ru: 'Открыть картинку', uk: 'Відкрити картинку', en: 'Open image' })}
                            style={{
                              position: 'relative',
                              padding: 0,
                              border: '1px solid rgba(255,255,255,0.1)',
                              borderRadius: 10,
                              overflow: 'hidden',
                              background: '#050508',
                              cursor: 'zoom-in',
                              display: 'block',
                              maxWidth: 300
                            }}
                          >
                            <img
                              src={msg.imageDataUrl}
                              alt="Shared"
                              style={{ display: 'block', maxWidth: 300, maxHeight: 260, width: '100%', height: 'auto', objectFit: 'contain' }}
                            />
                            <span
                              style={{
                                position: 'absolute',
                                right: 6,
                                bottom: 6,
                                padding: '3px 6px',
                                borderRadius: 6,
                                background: 'rgba(0,0,0,0.62)',
                                color: '#fff',
                                display: 'inline-flex',
                                alignItems: 'center'
                              }}
                            >
                              <ZoomIn size={12} />
                            </span>
                          </button>
                        )}

                        {(msg.kind === 'modpack' || msg.kind === 'invite') && msg.modpack && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13 }}>
                              {msg.kind === 'invite' ? <Gamepad2 size={15} style={{ color: 'var(--lime)' }} /> : <Package size={15} style={{ color: 'var(--violet-soft)' }} />}
                              <span style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                                {msg.kind === 'invite'
                                  ? tr(lang, { ru: `Приглашение в игру: ${msg.modpack.name}`, uk: `Запрошення в гру: ${msg.modpack.name}`, en: `Game Invite: ${msg.modpack.name}` })
                                  : tr(lang, { ru: `Сборка: ${msg.modpack.name}`, uk: `Збірка: ${msg.modpack.name}`, en: `Modpack: ${msg.modpack.name}` })}
                              </span>
                            </div>
                            <div className="panel-meta mono" style={{ fontSize: 11.5, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                              MC {msg.modpack.mcVersion} · {msg.modpack.loader} · {msg.modpack.mods?.length || 0} мод(ов)
                              {msg.serverAddress && isValidServerAddress(msg.serverAddress) ? ` · IP: ${msg.serverAddress}` : ''}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="btn btn-primary"
                                style={{ height: 30, fontSize: 12 }}
                                disabled={installingMsgId === msg.id}
                                onClick={() => installSharedModpack(msg.id, msg.modpack!, msg.serverAddress)}
                              >
                                {msg.kind === 'invite' ? <Play size={12} /> : <Download size={12} />}
                                <span>
                                  {installingMsgId === msg.id
                                    ? tr(lang, { ru: 'Проверка и докачка…', uk: 'Перевірка і докачка…', en: 'Checking & Installing…' })
                                    : msg.kind === 'invite'
                                      ? tr(lang, { ru: 'Проверить и зайти', uk: 'Перевірити і зайти', en: 'Verify & Join' })
                                      : tr(lang, { ru: 'Установить сборку (1 клик)', uk: 'Встановити збірку (1 клік)', en: 'Install Pack (1 Click)' })}
                                </span>
                              </button>
                              {msg.serverAddress && isValidServerAddress(msg.serverAddress) && (
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ height: 30, fontSize: 12 }}
                                  onClick={() => {
                                    void navigator.clipboard?.writeText(msg.serverAddress!);
                                    toast.success(
                                      tr(lang, {
                                        ru: `Ree Connect IP скопирован: ${msg.serverAddress}`,
                                        uk: `Ree Connect IP скопійовано: ${msg.serverAddress}`,
                                        en: `Copied Ree Connect IP: ${msg.serverAddress}`
                                      })
                                    );
                                  }}
                                >
                                  <Copy size={12} />
                                  <span>{tr(lang, { ru: 'Копировать IP', uk: 'Копіювати IP', en: 'Copy IP' })}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {timeStr && (
                          <div className="panel-meta" style={{ fontSize: 10, alignSelf: 'flex-end' }}>
                            {timeStr}
                            {isMine && <Check size={10} style={{ marginLeft: 4, verticalAlign: 'middle', color: 'var(--lime)' }} />}
                          </div>
                        )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {scrolledUp && (
                <button
                  type="button"
                  className="reit-chat-scroll-bottom-btn"
                  onClick={() => {
                    const el = chatScrollRef.current;
                    if (!el) return;
                    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
                    setScrolledUp(false);
                  }}
                >
                  <ArrowDown size={13} />
                  <span>{tr(lang, { ru: 'Вниз', uk: 'Вниз', en: 'Latest' })}</span>
                </button>
              )}

              {/* Message Composer */}
              <form
                onSubmit={handleSendText}
                style={{
                  padding: '10px 12px',
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexShrink: 0,
                  background: 'var(--bg-surface)'
                }}
              >
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 34, padding: '0 8px' }}
                  disabled={!pairCtx}
                  onClick={() => {
                    if (window.obsidianAPI?.system?.pickImage) void handleSendImage();
                    else fileInputRef.current?.click();
                  }}
                  title={tr(lang, { ru: 'Отправить фото', uk: 'Надіслати фото', en: 'Send image' })}
                >
                  <ImageIcon size={16} />
                </button>

                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 34, padding: '0 8px' }}
                  disabled={!pairCtx}
                  onClick={() => {
                    setChatGiftNote('');
                    setGiftModalOpen(true);
                  }}
                  title={tr(lang, { ru: 'Подарить подарок за Ree Коины', uk: 'Подарувати подарунок за Ree Коїни', en: 'Send gift' })}
                >
                  <Gift size={16} style={{ color: 'var(--lime)' }} />
                </button>

                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 34, padding: '0 8px' }}
                  disabled={!pairCtx}
                  onClick={() => setShareModalOpen((v) => !v)}
                  title={tr(lang, { ru: 'Отправить сборку / инвайт', uk: 'Надіслати збірку / інвайт', en: 'Send modpack / invite' })}
                >
                  <Plus size={16} />
                </button>

                <input
                  className="input"
                  style={{ flex: 1, height: 34 }}
                  value={draftText}
                  onChange={(e) => setDraftText(e.target.value)}
                  disabled={!pairCtx}
                  placeholder={
                    pairCtx
                      ? tr(lang, { ru: `Зашифрованное сообщение @${activePeerObj.username}…`, uk: `Повідомлення @${activePeerObj.username}…`, en: `Encrypted message @${activePeerObj.username}…` })
                      : tr(lang, { ru: 'Ожидание обмена ключами E2EE…', uk: 'Очікування обміну ключами E2EE…', en: 'Waiting for E2EE handshake…' })
                  }
                />

                <button type="submit" className="btn btn-primary" style={{ height: 34, padding: '0 14px' }} disabled={sending || !pairCtx || !draftText.trim()}>
                  <Send size={14} />
                </button>
              </form>
            </>
          )}
        </section>
      </div>
      {giftModalOpen && activePeerObj && (
        <div className="modal-backdrop" onClick={() => setGiftModalOpen(false)}>
          <div className="modal-card" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Gift size={18} style={{ color: 'var(--lime)' }} />
                <h2 className="modal-title">
                  {tr(lang, {
                    ru: `Подарок для @${activePeerObj.username}`,
                    uk: `Подарунок для @${activePeerObj.username}`,
                    en: `Gift for @${activePeerObj.username}`
                  })}
                </h2>
              </div>
              <span className="spec-chip lime tabular" style={{ fontSize: 12 }}>
                {formatReeCoins(reeCoinsBalance)} {tr(lang, { ru: 'Ree Коинов', uk: 'Ree Коїнів', en: 'Ree Coins' })}
              </span>
            </div>

            {(() => {
              const catalogItems = effectiveCatalog && effectiveCatalog.length > 0 ? effectiveCatalog : GIFT_CATALOG;
              const activeSelectedGift = catalogItems.find((x) => x.id === selectedGiftItem.id) || catalogItems[0];
              if (!activeSelectedGift) return null;
              return (
                <>
                  <div className="ree-chat-gift-picker-grid">
                    {catalogItems.map((g) => {
                      const selected = activeSelectedGift.id === g.id;
                      const claimed = (limitedClaims[g.id] || []).length;
                      const remaining = g.limitedSupply ? Math.max(0, g.limitedSupply - claimed) : null;
                      const soldOut = remaining !== null && remaining <= 0;
                      const affordable = reeCoinsBalance >= g.price && !soldOut;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className={`ree-chat-gift-pick ${selected ? 'selected' : ''} ${!affordable ? 'locked' : ''}`}
                          onClick={() => setSelectedGiftItem(g)}
                        >
                          {g.imageUrl ? (
                            <img src={g.imageUrl} alt="" style={{ width: 34, height: 34, objectFit: 'contain' }} />
                          ) : (
                            <span style={{ fontSize: 24 }}>{g.emoji}</span>
                          )}
                          <div className="ree-chat-gift-pick-name">{getGiftTitle(g, lang)}</div>
                          <div className="ree-chat-gift-pick-price tabular">
                            {soldOut ? `0/${g.limitedSupply}` : g.limitedSupply ? `${formatReeCoins(g.price)} · ${remaining}/${g.limitedSupply}` : formatReeCoins(g.price)}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="field" style={{ marginTop: 12 }}>
                    <label className="field-label">
                      {tr(lang, { ru: 'Подпись на подарке (необязательно)', uk: 'Підпис на подарунку', en: 'Gift signature (optional)' })}
                    </label>
                    <input
                      type="text"
                      className="input"
                      maxLength={140}
                      value={chatGiftNote}
                      onChange={(e) => setChatGiftNote(e.target.value)}
                      placeholder={tr(lang, { ru: 'Тёплое пожелание для профиля друга…', uk: 'Побажання для профілю друга…', en: 'Message for their profile…' })}
                    />
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, gap: 8 }}>
                    {onOpenCoins ? (
                      <button type="button" className="btn btn-ghost" style={{ fontSize: 12 }} onClick={() => { setGiftModalOpen(false); onOpenCoins(); }}>
                        {tr(lang, { ru: 'Заработать Ree Коины →', uk: 'Заробити Ree Коїни →', en: 'Earn Ree Coins →' })}
                      </button>
                    ) : <span />}
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button type="button" className="btn btn-secondary" onClick={() => setGiftModalOpen(false)}>
                        {tr(lang, { ru: 'Отмена', uk: 'Скасувати', en: 'Cancel' })}
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={sending || reeCoinsBalance < activeSelectedGift.price || !pairCtx || (Boolean(activeSelectedGift.limitedSupply) && (limitedClaims[activeSelectedGift.id] || []).length >= (activeSelectedGift.limitedSupply || 0))}
                        onClick={async () => {
                          setSending(true);
                          try {
                            if (onSendGiftToFriend) {
                              const ok = await onSendGiftToFriend(activePeerObj.username, activeSelectedGift, chatGiftNote);
                              if (ok) {
                                setGiftModalOpen(false);
                                toast.success(tr(lang, { ru: `Подарок отправлен @${activePeerObj.username}!`, uk: `Подарунок надіслано @${activePeerObj.username}!`, en: 'Gift sent!' }));
                              }
                              return;
                            }
                            const spend = onSpendCoinsForGift?.(activeSelectedGift);
                            if (!spend?.ok) {
                              toast.error(tr(lang, { ru: 'Недостаточно Ree Коинов или лимит распродан', uk: 'Недостатньо Ree Коїнів', en: 'Cannot purchase gift' }));
                              return;
                            }
                            const ok = await dispatchMessage({
                              kind: 'gift',
                              gift: {
                                giftId: activeSelectedGift.id,
                                note: chatGiftNote.trim().slice(0, 140),
                                price: activeSelectedGift.price,
                                ...(activeSelectedGift.limitedSupply && spend.serial ? { serial: spend.serial } : {})
                              }
                            });
                            if (ok) {
                              setGiftModalOpen(false);
                              toast.success(tr(lang, { ru: `Подарок отправлен @${activePeerObj.username}!`, uk: `Подарунок надіслано @${activePeerObj.username}!`, en: 'Gift sent!' }));
                            }
                          } finally {
                            setSending(false);
                          }
                        }}
                      >
                        <Gift size={13} />
                        <span>{tr(lang, { ru: `Подарить (${formatReeCoins(activeSelectedGift.price)})`, uk: `Подарувати (${formatReeCoins(activeSelectedGift.price)})`, en: `Send (${formatReeCoins(activeSelectedGift.price)})` })}</span>
                      </button>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Live Public Ree ID Profile Viewer Modal */}
      {(inspectingUsername || inspectedProfile) && (
        <div
          className="modal-backdrop"
          style={{
            zIndex: 70,
            background: 'rgba(6, 7, 11, 0.78)',
            padding: 18
          }}
          onClick={closeInspectModal}
        >
          <div
            className="modal-card panel"
            style={{ width: '100%', maxWidth: 460, maxHeight: '88vh', overflowY: 'auto', padding: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            {!inspectedProfile ? (
              <div>
                <div className="ree-profile-skel-banner">
                  <div
                    style={{
                      position: 'absolute',
                      top: 10,
                      left: 12,
                      padding: '3px 9px',
                      borderRadius: 999,
                      background: 'rgba(10, 9, 16, 0.6)',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      fontSize: 11,
                      color: 'var(--ink-secondary)'
                    }}
                  >
                    {tr(lang, {
                      ru: `Загрузка @${inspectingUsername}…`,
                      uk: `Завантаження @${inspectingUsername}…`,
                      en: `Loading @${inspectingUsername}…`
                    })}
                  </div>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ position: 'absolute', top: 8, right: 8, height: 28, padding: '0 8px', background: 'rgba(0,0,0,0.55)', zIndex: 2 }}
                    onClick={closeInspectModal}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div style={{ padding: '0 18px 18px', marginTop: -34, position: 'relative' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
                    <div className="ree-profile-skel-avatar" />
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <div className="ree-profile-skel-pill" style={{ width: 84 }} />
                      <div className="ree-profile-skel-pill" style={{ width: 64 }} />
                      <div className="ree-profile-skel-pill" style={{ width: 76 }} />
                    </div>
                  </div>

                  <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div className="skel-line" style={{ width: '44%', height: 18 }} />
                    <div className="skel-line" style={{ width: '28%', height: 12 }} />
                  </div>

                  <div className="ree-card-section" style={{ marginTop: 12 }}>
                    <div className="skel-line" style={{ width: 68, height: 10, marginBottom: 8 }} />
                    <div className="skel-line" style={{ width: '88%', height: 12, marginBottom: 6 }} />
                    <div className="skel-line" style={{ width: '64%', height: 12 }} />
                  </div>

                  <div className="ree-card-section" style={{ marginTop: 10 }}>
                    <div className="skel-line" style={{ width: 86, height: 10, marginBottom: 8 }} />
                    <div className="ree-profile-gifts-grid" style={{ maxHeight: 150, overflow: 'hidden' }}>
                      {Array.from({ length: 8 }).map((_, idx) => (
                        <div key={idx} className="ree-profile-skel-gift" />
                      ))}
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                    <div className="skel-line" style={{ flex: 1, height: 34, borderRadius: 'var(--radius-md)' }} />
                    <div className="skel-line" style={{ width: 112, height: 34, borderRadius: 'var(--radius-md)' }} />
                  </div>
                </div>
              </div>
            ) : (
              <div key={inspectedProfile.username} className="ree-profile-loaded-content">
                {/* Banner */}
                <div
                  style={{
                    height: 108,
                    position: 'relative',
                    overflow: 'hidden',
                    background:
                      inspectedProfile.bannerColor &&
                      !/url\s*\(/i.test(inspectedProfile.bannerColor) &&
                      !/^(data:image\/|https:\/\/|reit-media:\/\/|\.\/)/i.test(inspectedProfile.bannerColor) &&
                      (/^(linear|radial)-gradient\([^;{}<>]{1,240}\)$/i.test(inspectedProfile.bannerColor.trim()) ||
                        /^#[0-9a-fA-F]{3,8}$/.test(inspectedProfile.bannerColor.trim()))
                        ? inspectedProfile.bannerColor
                        : 'linear-gradient(135deg, #27223d, #131b11)'
                  }}
                >
                  {inspectedProfile.bannerColor &&
                    (isSafeRasterDataUrl(inspectedProfile.bannerColor) ||
                      /^(https:\/\/|reit-media:\/\/|\.\/)/i.test(inspectedProfile.bannerColor)) && (
                      <img
                        src={inspectedProfile.bannerColor}
                        alt=""
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                    )}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    style={{ position: 'absolute', top: 8, right: 8, height: 28, padding: '0 8px', background: 'rgba(0,0,0,0.55)' }}
                    onClick={closeInspectModal}
                  >
                    <X size={14} />
                  </button>
                </div>

                <div style={{ padding: '0 18px 18px', marginTop: -34, position: 'relative' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12 }}>
                    <div
                      style={{
                        width: 68,
                        height: 68,
                        flexShrink: 0,
                        borderRadius: '50%',
                        border: '3px solid var(--bg-panel)',
                        background: 'var(--bg-elevated)',
                        overflow: 'hidden',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 22,
                        fontWeight: 700
                      }}
                    >
                      {inspectedProfile.avatarUrl && isRenderableAvatar(inspectedProfile.avatarUrl) ? (
                        <img
                          src={inspectedProfile.avatarUrl}
                          alt={inspectedProfile.displayName}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : (
                        <span>{inspectedProfile.username.slice(0, 2).toUpperCase()}</span>
                      )}
                    </div>

                    {(inspectedProfile.badges || []).length > 0 && (
                      <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 40, minWidth: 0, flex: 1 }}>
                        <BadgeIconBar
                          badgeIds={inspectedProfile.badges || []}
                          pinnedBadges={inspectedProfile.pinnedBadges}
                          badgeOrder={inspectedProfile.badgeOrder}
                          lang={lang}
                          maxVisible={4}
                        />
                      </div>
                    )}
                  </div>

              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 17, fontWeight: 700 }}>{inspectedProfile.displayName}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 12, color: 'var(--ink-secondary)' }}>
                  <span className="mono">@{inspectedProfile.username}</span>
                  {inspectedProfile.grantedTag && (
                    <span className="ree-badge-tag lime" style={{ fontSize: 10, padding: '1px 6px' }}>
                      {inspectedProfile.grantedTag}
                    </span>
                  )}
                  {inspectedProfile.pronouns && <span>· {inspectedProfile.pronouns}</span>}
                </div>
              </div>

              {(inspectedProfile.statusEmoji || inspectedProfile.statusText) && (
                <div className="ree-status-bubble" style={{ marginTop: 10 }}>
                  {inspectedProfile.statusEmoji && <span className="ree-status-glyph">{inspectedProfile.statusEmoji}</span>}
                  {inspectedProfile.statusText && <span>{inspectedProfile.statusText}</span>}
                </div>
              )}

              <div className="ree-card-section" style={{ marginTop: 10 }}>
                <div className="ree-card-section-title">{tr(lang, { ru: 'О себе', uk: 'Про себе', en: 'About' })}</div>
                <div className="ree-bio-text">{inspectedProfile.bio || '—'}</div>
              </div>

              <div className="ree-card-section" style={{ marginTop: 10 }}>
                <div className="ree-card-section-title">
                  {tr(lang, {
                    ru: `Подарки (${inspectedProfile.gifts.length})`,
                    uk: `Подарунки (${inspectedProfile.gifts.length})`,
                    en: `Gifts (${inspectedProfile.gifts.length})`
                  })}
                </div>
                {inspectedProfile.gifts.length === 0 ? (
                  <div className="panel-meta" style={{ fontSize: 11.5 }}>
                    {tr(lang, { ru: 'Открытых подарков пока нет.', uk: 'Відкритих подарунків поки немає.', en: 'No public gifts yet.' })}
                  </div>
                ) : (
                  <div className="ree-profile-gifts-grid">
                    {sortGiftsForDisplay(inspectedProfile.gifts)
                      .map((g) => {
                      const meta = catalogById.get(g.giftId);
                      const title = meta ? getGiftTitle(meta, lang) : g.customTitle || g.giftId;
                      const imgSrc = meta?.imageUrl || g.customImageUrl;
                      const col = g.upgraded ? g.collectible : undefined;
                      const isLimited = Boolean(meta?.limitedSupply);
                      return (
                        <button
                          key={g.id}
                          type="button"
                          className={`ree-profile-gift-tile ${g.pinned ? 'is-pinned' : ''} ${col ? 'ree-collectible-tile' : ''}`}
                          style={col ? { background: col.backdropGradient } : undefined}
                          onClick={() => setInspectedGift(g)}
                          title={`${title}${isLimited && (col || g.serial) ? ` #${col ? col.collectibleNumber : g.serial}` : ''}`}
                        >
                          {col && <CollectiblePatternBg glyph={col.symbolGlyph} compact />}
                          {imgSrc && isRenderableAvatar(imgSrc) ? (
                            <img
                              src={imgSrc}
                              alt={title}
                              className="ree-profile-gift-img"
                              style={{ position: 'relative', zIndex: 1, ...(col?.modelFilterCss ? { filter: col.modelFilterCss } : {}) }}
                            />
                          ) : (
                            <span className="ree-profile-gift-emoji" style={{ position: 'relative', zIndex: 1 }}>{meta?.emoji || '🎁'}</span>
                          )}
                          {isLimited && (col || g.serial) && (
                            <span className="ree-profile-gift-from tabular" style={{ color: '#fff', fontWeight: 700, position: 'relative', zIndex: 1 }}>
                              #{col ? col.collectibleNumber : g.serial}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                {inspectedProfile.username.toLowerCase() !== myUsername.toLowerCase() && (
                  <>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => {
                        const already = friends.some((f) => f.username.toLowerCase() === inspectedProfile.username.toLowerCase());
                        if (!already) {
                          onAddFriend({
                            username: inspectedProfile.username.toLowerCase(),
                            displayName: inspectedProfile.displayName,
                            avatarUrl: inspectedProfile.avatarUrl,
                            ...(inspectedProfile.ecdhPubJwk ? { ecdhPubJwk: inspectedProfile.ecdhPubJwk } : {}),
                            ...(inspectedProfile.ownerPubJwk ? { ecdsaPubJwk: inspectedProfile.ownerPubJwk } : {}),
                            addedAt: new Date().toISOString()
                          });
                        }
                        setSelectedPeer(inspectedProfile.username.toLowerCase());
                        setInspectedProfile(null);
                      }}
                    >
                      <UserPlus size={14} />
                      <span>
                        {friends.some((f) => f.username.toLowerCase() === inspectedProfile.username.toLowerCase())
                          ? tr(lang, { ru: 'Открыть чат', uk: 'Відкрити чат', en: 'Open Chat' })
                          : tr(lang, { ru: 'Добавить и написать', uk: 'Додати і написати', en: 'Add & Chat' })}
                      </span>
                    </button>
                    {friends.some((f) => f.username.toLowerCase() === inspectedProfile.username.toLowerCase()) && (
                      <button
                        type="button"
                        className="btn btn-lime-soft"
                        onClick={() => {
                          setSelectedPeer(inspectedProfile.username.toLowerCase());
                          setInspectedProfile(null);
                          setGiftModalOpen(true);
                        }}
                      >
                        <Gift size={14} />
                        <span>{tr(lang, { ru: 'Подарить', uk: 'Подарувати', en: 'Send Gift' })}</span>
                      </button>
                    )}
                    {onBlockUser && !blockedSet.has(inspectedProfile.username.toLowerCase()) && (
                      <button
                        type="button"
                        className="btn btn-danger-outline"
                        onClick={() => {
                          setConfirmAction({
                            type: 'block',
                            username: inspectedProfile.username.toLowerCase(),
                            displayName: inspectedProfile.displayName
                          });
                          setInspectedProfile(null);
                        }}
                      >
                        <Ban size={14} />
                        <span>{tr(lang, { ru: 'Заблокировать', uk: 'Заблокувати', en: 'Block' })}</span>
                      </button>
                    )}
                    {onUnblockUser && blockedSet.has(inspectedProfile.username.toLowerCase()) && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          onUnblockUser(inspectedProfile.username.toLowerCase());
                          toast.success(tr(lang, { ru: `@${inspectedProfile.username} разблокирован`, uk: `@${inspectedProfile.username} розблоковано`, en: `@${inspectedProfile.username} unblocked` }));
                        }}
                      >
                        <span>{tr(lang, { ru: 'Разблокировать', uk: 'Розблокувати', en: 'Unblock' })}</span>
                      </button>
                    )}
                  </>
                )}
                </div>
              </div>
            </div>
            )}
          </div>
        </div>
      )}

      {/* Detailed Collectible Gift Inspector Modal for Friend's Public Profile or Chat Gift */}
      {inspectedGift && (() => {
        const meta = (effectiveCatalog || []).find((x) => x.id === inspectedGift.giftId) || getGiftById(inspectedGift.giftId);
        const title = meta ? getGiftTitle(meta, lang) : inspectedGift.customTitle || inspectedGift.giftId;
        const imgSrc = meta?.imageUrl || inspectedGift.customImageUrl;
        const col = inspectedGift.upgraded ? inspectedGift.collectible : undefined;
        const hasDarkBackdrop = Boolean(col || meta?.cardBg);
        return (
          <div className="modal-backdrop" style={{ zIndex: 80 }} onClick={() => setInspectedGift(null)}>
            <div className="modal-card" style={{ maxWidth: 400 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Gift size={18} style={{ color: 'var(--lime)' }} />
                  <h2 className="modal-title">{title}</h2>
                </div>
                <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 8px' }} onClick={() => setInspectedGift(null)}>
                  <X size={15} />
                </button>
              </div>

              <div
                className={col ? 'ree-collectible-stage' : 'ree-gift-modal-preview'}
                style={
                  col
                    ? { background: col.backdropGradient, textAlign: 'center' }
                    : meta?.cardBg
                      ? { background: meta.cardBg, justifyContent: 'center', flexDirection: 'column', textAlign: 'center', gap: 10, position: 'relative', overflow: 'hidden', color: '#f4f4f6', textShadow: '0 1px 3px rgba(0,0,0,0.72)' }
                      : { justifyContent: 'center', flexDirection: 'column', textAlign: 'center', gap: 10, position: 'relative', overflow: 'hidden' }
                }
              >
                {col ? (
                  <CollectiblePatternBg glyph={col.symbolGlyph} />
                ) : meta?.patternGlyph && meta.patternGlyph !== 'none' ? (
                  <CollectiblePatternBg glyph={meta.patternGlyph} />
                ) : null}

                {imgSrc && isRenderableAvatar(imgSrc) ? (
                  <img
                    src={imgSrc}
                    alt={title}
                    style={{
                      width: 96,
                      height: 96,
                      objectFit: 'contain',
                      position: 'relative',
                      zIndex: 1,
                      ...(col?.modelFilterCss ? { filter: col.modelFilterCss } : {})
                    }}
                  />
                ) : (
                  <span style={{ fontSize: 56, position: 'relative', zIndex: 1 }}>{meta?.emoji || '🎁'}</span>
                )}

                <div
                  style={{
                    fontSize: 12.5,
                    position: 'relative',
                    zIndex: 1,
                    padding: hasDarkBackdrop ? '3px 10px' : undefined,
                    borderRadius: hasDarkBackdrop ? 8 : undefined,
                    background: hasDarkBackdrop ? 'rgba(10, 9, 16, 0.56)' : undefined,
                    color: hasDarkBackdrop ? '#f4f4f6' : 'var(--ink-secondary)'
                  }}
                >
                  {inspectedProfile && inspectedGift.fromUsername?.toLowerCase() === inspectedProfile.username.toLowerCase()
                    ? tr(lang, { ru: 'Личный подарок в коллекции', uk: 'Особистий подарунок', en: 'Collected personally' })
                    : inspectedGift.fromUsername?.toLowerCase() === myUsername.toLowerCase() && inspectedGift.toUsername && inspectedGift.toUsername.toLowerCase() !== myUsername.toLowerCase()
                      ? `${tr(lang, { ru: 'Для', uk: 'Для', en: 'For' })} @${inspectedGift.toUsername}`
                      : `${tr(lang, { ru: 'От', uk: 'Від', en: 'From' })} @${inspectedGift.fromUsername}`}
                  {' · '}
                  <strong className="tabular">
                    {formatReeCoins(inspectedGift.price || meta?.price || 0)}{' '}
                    {tr(lang, { ru: 'Ree Коинов', uk: 'Ree Коїнів', en: 'Ree Coins' })}
                  </strong>
                  {meta?.limitedSupply && (col || inspectedGift.serial) && (
                    <span className="spec-chip lime tabular" style={{ marginLeft: 6, fontSize: 11, padding: '1px 6px' }}>
                      #{col ? col.collectibleNumber : inspectedGift.serial} / {meta.limitedSupply}
                    </span>
                  )}
                </div>

                {meta && (
                  <div
                    style={{
                      fontSize: 12,
                      position: 'relative',
                      zIndex: 1,
                      maxWidth: 320,
                      color: hasDarkBackdrop ? 'rgba(244, 244, 246, 0.92)' : 'var(--ink-secondary)',
                      textShadow: hasDarkBackdrop ? '0 1px 3px rgba(0,0,0,0.75)' : undefined
                    }}
                  >
                    {getGiftDesc(meta, lang)}
                  </div>
                )}

                {inspectedGift.note && (
                  <div className="ree-gift-note-box" style={{ position: 'relative', zIndex: 1 }}>
                    «{inspectedGift.note}»
                  </div>
                )}

                {col && (
                  <div className="ree-collectible-traits-table" style={{ position: 'relative', zIndex: 1 }}>
                    <div className="ree-trait-row">
                      <span>{tr(lang, { ru: 'Модель', uk: 'Модель', en: 'Model' })}</span>
                      <strong>
                        {lang === 'uk' ? col.modelNameUk : lang === 'ru' ? col.modelNameRu : col.modelNameEn}{' '}
                        <span className="mono" style={{ color: 'var(--lime)' }}>{col.modelRarityPct}%</span>
                      </strong>
                    </div>
                    <div className="ree-trait-row">
                      <span>{tr(lang, { ru: 'Фон', uk: 'Фон', en: 'Backdrop' })}</span>
                      <strong>
                        {lang === 'uk' ? col.backdropNameUk : lang === 'ru' ? col.backdropNameRu : col.backdropNameEn}{' '}
                        <span className="mono" style={{ color: 'var(--lime)' }}>{col.backdropRarityPct}%</span>
                      </strong>
                    </div>
                    <div className="ree-trait-row" style={!meta?.limitedSupply ? { gridColumn: '1 / -1' } : undefined}>
                      <span>{tr(lang, { ru: 'Узор', uk: 'Візерунок', en: 'Symbol' })}</span>
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                        <CollectibleSymbolIcon glyph={col.symbolGlyph} size={13} style={{ color: '#ffffff' }} />
                        <span>{lang === 'uk' ? col.symbolNameUk : lang === 'ru' ? col.symbolNameRu : col.symbolNameEn}</span>
                        <span className="mono" style={{ color: 'var(--lime)' }}>{col.symbolRarityPct}%</span>
                      </strong>
                    </div>
                    {Boolean(meta?.limitedSupply) && (
                      <div className="ree-trait-row">
                        <span>{tr(lang, { ru: 'Номер', uk: 'Номер', en: 'Number' })}</span>
                        <strong className="mono tabular" style={{ color: 'var(--lime)' }}>#{col.collectibleNumber}</strong>
                      </div>
                    )}
                  </div>
                )}

                {inspectedGift.receivedAt && (() => {
                  const parsed = new Date(inspectedGift.receivedAt);
                  if (Number.isNaN(parsed.getTime())) return null;
                  return (
                    <div
                      className="tabular"
                      style={{
                        fontSize: 11,
                        position: 'relative',
                        zIndex: 1,
                        color: hasDarkBackdrop ? 'rgba(244, 244, 246, 0.85)' : 'var(--ink-muted)'
                      }}
                    >
                      {parsed.toLocaleString()}
                    </div>
                  );
                })()}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 14 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setInspectedGift(null)}>
                  {tr(lang, { ru: 'Закрыть', uk: 'Закрити', en: 'Close' })}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Persistent call audio sink & cross-tab overlays in body portal so switching tabs never interrupts audio/video */}
      {createPortal(
        <>
          <audio ref={remoteAudioRef} autoPlay playsInline style={{ display: 'none' }} />

          {/* Floating mini-call PiP when user leaves Friends tab (e.g. goes to Admin) */}
          {(callState === 'calling' || callState === 'connected') && !isViewVisible && !callExpanded && (() => {
            const peerInfo = callPeerRef.current || { username: selectedPeer || 'Ree ID' };
            const showRemoteVid = remoteHasVideo && remoteCamEnabled !== false && Boolean(remoteStreamState);
            const showLocalVid = camEnabled && Boolean(localStreamState);
            const hasAnyVid = showRemoteVid || showLocalVid;
            return (
              <div
                style={{
                  position: 'fixed',
                  right: 18,
                  bottom: 18,
                  width: 296,
                  zIndex: 940,
                  background: '#0c0c10',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: 14,
                  overflow: 'hidden',
                  boxShadow: '0 18px 46px rgba(0, 0, 0, 0.68)'
                }}
              >
                <div style={{ height: 3, background: 'linear-gradient(90deg, #8ace00, #892cdc)' }} />
                {hasAnyVid && (
                  <button
                    type="button"
                    onClick={() => {
                      setFocusedStream(showRemoteVid ? 'remote' : 'local');
                      setCallExpanded(true);
                    }}
                    title={tr(lang, { ru: 'Открыть на весь экран', uk: 'Відкрити на весь екран', en: 'Open fullscreen' })}
                    style={{
                      position: 'relative',
                      width: '100%',
                      aspectRatio: '16 / 9',
                      padding: 0,
                      border: 'none',
                      background: '#050508',
                      cursor: 'pointer',
                      display: 'block'
                    }}
                  >
                    {showRemoteVid ? (
                      <CallVideoStream stream={remoteStreamState} streamKey={remoteMediaTick} fit="cover" />
                    ) : (
                      <CallVideoStream stream={localStreamState} streamKey={localMediaTick} fit="cover" mirror />
                    )}
                    {showRemoteVid && showLocalVid && (
                      <div
                        style={{
                          position: 'absolute',
                          right: 8,
                          bottom: 8,
                          width: 78,
                          height: 44,
                          borderRadius: 6,
                          overflow: 'hidden',
                          border: '1px solid rgba(255,255,255,0.28)',
                          background: '#050508'
                        }}
                      >
                        <CallVideoStream stream={localStreamState} streamKey={localMediaTick} fit="cover" mirror />
                      </div>
                    )}
                    <span
                      style={{
                        position: 'absolute',
                        top: 8,
                        right: 8,
                        padding: '4px 6px',
                        borderRadius: 6,
                        background: 'rgba(0,0,0,0.62)',
                        color: '#fff',
                        display: 'inline-flex',
                        alignItems: 'center'
                      }}
                    >
                      <Maximize2 size={12} />
                    </span>
                  </button>
                )}
                <div style={{ padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <PeerAvatar username={peerInfo.username} displayName={peerInfo.displayName} avatarUrl={peerInfo.avatarUrl} size={30} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#f4f4f7', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {peerInfo.displayName || peerInfo.username}
                        </div>
                        <div className="tabular" style={{ fontSize: 11, color: '#8ace00' }}>
                          {callState === 'connected' ? formatCallDuration(callDurationSec) : tr(lang, { ru: 'Соединение…', uk: 'Зʼєднання…', en: 'Calling…' })}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        style={{ width: 28, height: 28, padding: 0 }}
                        onClick={() => {
                          setFocusedStream(showRemoteVid ? 'remote' : showLocalVid ? 'local' : 'remote');
                          setCallExpanded(true);
                        }}
                        title={tr(lang, { ru: 'На весь экран', uk: 'На весь екран', en: 'Fullscreen' })}
                      >
                        <Maximize2 size={13} />
                      </button>
                      {onReturnToFriendsTab && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ width: 28, height: 28, padding: 0 }}
                          onClick={onReturnToFriendsTab}
                          title={tr(lang, { ru: 'Вернуться в чат', uk: 'Повернутися в чат', en: 'Return to chat' })}
                        >
                          <MessageSquare size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: 1, height: 30, fontSize: 12, padding: 0 }}
                      onClick={toggleCallMute}
                      title={micMuted ? tr(lang, { ru: 'Включить микрофон', uk: 'Увімкнути мікрофон', en: 'Unmute' }) : tr(lang, { ru: 'Выключить микрофон', uk: 'Вимкнути мікрофон', en: 'Mute' })}
                    >
                      {micMuted ? <MicOff size={14} /> : <Mic size={14} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ flex: 1, height: 30, fontSize: 12, padding: 0 }}
                      onClick={() => void toggleCallCamera()}
                      title={camEnabled ? tr(lang, { ru: 'Выключить камеру', uk: 'Вимкнути камеру', en: 'Disable camera' }) : tr(lang, { ru: 'Включить камеру', uk: 'Увімкнути камеру', en: 'Enable camera' })}
                    >
                      {camEnabled ? <Video size={14} style={{ color: '#8ace00' }} /> : <VideoOff size={14} />}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-outline"
                      style={{ flex: 1.2, height: 30, fontSize: 12, padding: 0 }}
                      onClick={hangupCall}
                      title={tr(lang, { ru: 'Завершить звонок', uk: 'Завершити дзвінок', en: 'Hang up' })}
                    >
                      <PhoneOff size={14} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Telegram-style Fullscreen Video Call Stage */}
          {(callState === 'calling' || callState === 'connected') && callExpanded && (() => {
            const peerInfo = callPeerRef.current || { username: selectedPeer || 'Ree ID' };
            const showRemoteVid = remoteHasVideo && remoteCamEnabled !== false && Boolean(remoteStreamState);
            const showLocalVid = camEnabled && Boolean(localStreamState);
            const mainIsRemote = focusedStream === 'remote';
            const mainHasVid = mainIsRemote ? showRemoteVid : showLocalVid;
            const pipHasVid = mainIsRemote ? showLocalVid : showRemoteVid;
            const mainLabel = mainIsRemote ? (peerInfo.displayName || peerInfo.username) : tr(lang, { ru: 'Вы', uk: 'Ви', en: 'You' });
            const pipLabel = mainIsRemote ? tr(lang, { ru: 'Вы', uk: 'Ви', en: 'You' }) : (peerInfo.displayName || peerInfo.username);
            return (
              <div
                ref={fullscreenStageRef}
                style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: 980,
                  background: '#07070c',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden'
                }}
              >
                {/* Main Video / Avatar Canvas */}
                <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#07070c' }}>
                  {mainHasVid ? (
                    <CallVideoStream
                      stream={mainIsRemote ? remoteStreamState : localStreamState}
                      streamKey={mainIsRemote ? remoteMediaTick : localMediaTick}
                      fit={videoFillMode}
                      mirror={!mainIsRemote}
                    />
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, padding: 24 }}>
                      <PeerAvatar
                        username={mainIsRemote ? peerInfo.username : myUsername}
                        displayName={mainIsRemote ? peerInfo.displayName : (reeId?.displayName || myUsername)}
                        avatarUrl={mainIsRemote ? peerInfo.avatarUrl : reeId?.avatarUrl}
                        size={112}
                      />
                      <div style={{ fontSize: 22, fontWeight: 700, color: '#f4f4f7' }}>{mainLabel}</div>
                      <div className="tabular" style={{ fontSize: 13, color: 'rgba(244,244,247,0.68)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <span>
                          {callState === 'connected'
                            ? tr(lang, { ru: 'Камера выключена', uk: 'Камеру вимкнено', en: 'Camera off' })
                            : tr(lang, { ru: 'Ожидание ответа…', uk: 'Очікування відповіді…', en: 'Calling…' })}
                        </span>
                        {((mainIsRemote && remoteMicMuted) || (!mainIsRemote && micMuted)) && (
                          <MicOff size={14} style={{ color: '#ff5c77' }} />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Top Overlay Header */}
                  <div
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      right: 0,
                      padding: '16px 20px',
                      background: 'linear-gradient(180deg, rgba(7,7,12,0.82) 0%, rgba(7,7,12,0) 100%)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <PeerAvatar username={peerInfo.username} displayName={peerInfo.displayName} avatarUrl={peerInfo.avatarUrl} size={36} />
                      <div>
                        <div style={{ fontSize: 15, fontWeight: 700, color: '#ffffff' }}>
                          {peerInfo.displayName || peerInfo.username}
                        </div>
                        <div className="tabular" style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <Lock size={11} style={{ color: '#8ace00' }} />
                          <span>{callState === 'connected' ? formatCallDuration(callDurationSec) : tr(lang, { ru: 'Вызов…', uk: 'Виклик…', en: 'Calling…' })}</span>
                          <span>· {mainLabel}</span>
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {mainHasVid && (
                        <button
                          type="button"
                          onClick={() => setVideoFillMode((m) => (m === 'contain' ? 'cover' : 'contain'))}
                          style={{
                            height: 34,
                            padding: '0 12px',
                            borderRadius: 10,
                            border: '1px solid rgba(255,255,255,0.18)',
                            background: 'rgba(18,18,26,0.78)',
                            color: '#f4f4f7',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer'
                          }}
                        >
                          {videoFillMode === 'contain'
                            ? tr(lang, { ru: 'Заполнить', uk: 'Заповнити', en: 'Fill' })
                            : tr(lang, { ru: 'Вписать', uk: 'Вписати', en: 'Fit' })}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={toggleNativeFullscreen}
                        title={isNativeFullscreen ? tr(lang, { ru: 'Выйти из полного экрана', uk: 'Вийти з повного екрана', en: 'Exit fullscreen' }) : tr(lang, { ru: 'На весь монитор', uk: 'На весь монітор', en: 'Monitor fullscreen' })}
                        style={{
                          height: 34,
                          padding: '0 12px',
                          borderRadius: 10,
                          border: '1px solid rgba(255,255,255,0.18)',
                          background: 'rgba(18,18,26,0.78)',
                          color: '#f4f4f7',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        {isNativeFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (document.fullscreenElement === fullscreenStageRef.current) {
                            void document.exitFullscreen().catch(() => {});
                          }
                          setCallExpanded(false);
                        }}
                        style={{
                          height: 34,
                          padding: '0 12px',
                          borderRadius: 10,
                          border: '1px solid rgba(255,255,255,0.18)',
                          background: 'rgba(18,18,26,0.78)',
                          color: '#f4f4f7',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer'
                        }}
                      >
                        <Minimize2 size={14} />
                        <span>{tr(lang, { ru: 'Свернуть', uk: 'Згорнути', en: 'Minimize' })}</span>
                      </button>
                    </div>
                  </div>

                  {/* Clickable Corner PiP Tile to Swap Remote <-> Local */}
                  <button
                    type="button"
                    onClick={() => setFocusedStream((f) => (f === 'remote' ? 'local' : 'remote'))}
                    title={tr(lang, { ru: 'Нажмите, чтобы поменять камеры местами', uk: 'Натисніть, щоб поміняти камери місцями', en: 'Click to swap cameras' })}
                    style={{
                      position: 'absolute',
                      right: 22,
                      bottom: 98,
                      width: 220,
                      height: 124,
                      padding: 0,
                      borderRadius: 14,
                      overflow: 'hidden',
                      border: '1px solid rgba(255,255,255,0.22)',
                      background: '#12121a',
                      boxShadow: '0 12px 34px rgba(0,0,0,0.6)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                  >
                    {pipHasVid ? (
                      <CallVideoStream
                        stream={mainIsRemote ? localStreamState : remoteStreamState}
                        streamKey={mainIsRemote ? localMediaTick : remoteMediaTick}
                        fit="cover"
                        mirror={mainIsRemote}
                      />
                    ) : (
                      <PeerAvatar
                        username={mainIsRemote ? myUsername : peerInfo.username}
                        displayName={mainIsRemote ? (reeId?.displayName || myUsername) : peerInfo.displayName}
                        avatarUrl={mainIsRemote ? reeId?.avatarUrl : peerInfo.avatarUrl}
                        size={48}
                      />
                    )}
                    <span
                      style={{
                        position: 'absolute',
                        left: 8,
                        bottom: 6,
                        padding: '2px 7px',
                        borderRadius: 6,
                        background: 'rgba(0,0,0,0.66)',
                        color: '#fff',
                        fontSize: 11,
                        fontWeight: 600
                      }}
                    >
                      {pipLabel}
                    </span>
                  </button>

                  {/* Bottom Floating Telegram-Style Control Dock */}
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 22,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 16px',
                      borderRadius: 999,
                      background: 'rgba(18,18,26,0.88)',
                      border: '1px solid rgba(255,255,255,0.14)',
                      boxShadow: '0 14px 40px rgba(0,0,0,0.62)'
                    }}
                  >
                    <button
                      type="button"
                      onClick={toggleCallMute}
                      title={micMuted ? tr(lang, { ru: 'Включить микрофон', uk: 'Увімкнути мікрофон', en: 'Unmute' }) : tr(lang, { ru: 'Выключить микрофон', uk: 'Вимкнути мікрофон', en: 'Mute' })}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: '50%',
                        border: '1px solid rgba(255,255,255,0.16)',
                        background: micMuted ? 'rgba(255,77,109,0.22)' : 'rgba(255,255,255,0.1)',
                        color: micMuted ? '#ff6b84' : '#f4f4f7',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer'
                      }}
                    >
                      {micMuted ? <MicOff size={20} /> : <Mic size={20} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleCallCamera()}
                      title={camEnabled ? tr(lang, { ru: 'Выключить камеру', uk: 'Вимкнути камеру', en: 'Disable camera' }) : tr(lang, { ru: 'Включить камеру', uk: 'Увімкнути камеру', en: 'Enable camera' })}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: '50%',
                        border: '1px solid rgba(255,255,255,0.16)',
                        background: camEnabled ? 'rgba(138,206,0,0.2)' : 'rgba(255,255,255,0.1)',
                        color: camEnabled ? '#b7ff3c' : '#f4f4f7',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer'
                      }}
                    >
                      {camEnabled ? <Video size={20} /> : <VideoOff size={20} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => setFocusedStream((f) => (f === 'remote' ? 'local' : 'remote'))}
                      title={tr(lang, { ru: 'Поменять камеры местами', uk: 'Поміняти камери місцями', en: 'Swap cameras' })}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: '50%',
                        border: '1px solid rgba(255,255,255,0.16)',
                        background: 'rgba(255,255,255,0.1)',
                        color: '#f4f4f7',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer'
                      }}
                    >
                      <ArrowLeftRight size={19} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (document.fullscreenElement === fullscreenStageRef.current) {
                          void document.exitFullscreen().catch(() => {});
                        }
                        setCallExpanded(false);
                      }}
                      title={tr(lang, { ru: 'Свернуть', uk: 'Згорнути', en: 'Minimize' })}
                      style={{
                        width: 48,
                        height: 48,
                        borderRadius: '50%',
                        border: '1px solid rgba(255,255,255,0.16)',
                        background: 'rgba(255,255,255,0.1)',
                        color: '#f4f4f7',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer'
                      }}
                    >
                      <Minimize2 size={19} />
                    </button>
                    <button
                      type="button"
                      onClick={hangupCall}
                      title={tr(lang, { ru: 'Завершить звонок', uk: 'Завершити дзвінок', en: 'Hang up' })}
                      style={{
                        width: 56,
                        height: 48,
                        borderRadius: 999,
                        border: 'none',
                        background: '#e53955',
                        color: '#ffffff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer'
                      }}
                    >
                      <PhoneOff size={20} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
          {/* Telegram-style Fullscreen Image Lightbox */}
          {activeLightboxIdx >= 0 && threadImages[activeLightboxIdx] && (() => {
            const curImg = threadImages[activeLightboxIdx];
            const isImgMine = curImg.from.toLowerCase() === myUsername.toLowerCase();
            const senderDisplay = isImgMine ? (reeId?.displayName || myUsername) : (activePeerObj?.displayName || curImg.from);
            const senderAvatar = isImgMine ? reeId?.avatarUrl : activePeerObj?.avatarUrl;
            const imgTime = formatMsgTime(curImg.createdAt);
            const hasMany = threadImages.length > 1;
            return (
              <div
                onClick={() => {
                  setLightboxMsgId(null);
                  setLightboxZoom(1);
                }}
                style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: 970,
                  background: 'rgba(6, 7, 11, 0.92)',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden'
                }}
              >
                {/* Top Toolbar */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    padding: '12px 18px',
                    background: 'linear-gradient(180deg, rgba(6,7,11,0.92) 0%, rgba(6,7,11,0) 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                    flexShrink: 0
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <PeerAvatar username={curImg.from} displayName={senderDisplay} avatarUrl={senderAvatar} size={32} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: '#f4f4f7', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {senderDisplay}
                      </div>
                      <div className="tabular" style={{ fontSize: 11.5, color: 'rgba(244,244,247,0.68)' }}>
                        {imgTime}{hasMany ? ` · ${activeLightboxIdx + 1} / ${threadImages.length}` : ''}
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, padding: '0 9px' }}
                      onClick={() => setLightboxZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))}
                      disabled={lightboxZoom <= 1}
                      title={tr(lang, { ru: 'Уменьшить', uk: 'Зменшити', en: 'Zoom out' })}
                    >
                      <ZoomOut size={14} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary tabular"
                      style={{ height: 32, padding: '0 10px', fontSize: 12, minWidth: 58 }}
                      onClick={() => setLightboxZoom(1)}
                      title={tr(lang, { ru: 'Сбросить масштаб', uk: 'Скинути масштаб', en: 'Reset zoom' })}
                    >
                      {Math.round(lightboxZoom * 100)}%
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, padding: '0 9px' }}
                      onClick={() => setLightboxZoom((z) => Math.min(4, Math.round((z + 0.25) * 100) / 100))}
                      disabled={lightboxZoom >= 4}
                      title={tr(lang, { ru: 'Увеличить', uk: 'Збільшити', en: 'Zoom in' })}
                    >
                      <ZoomIn size={14} />
                    </button>
                    {lightboxZoom !== 1 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ height: 32, padding: '0 9px' }}
                        onClick={() => setLightboxZoom(1)}
                        title={tr(lang, { ru: '100%', uk: '100%', en: 'Reset' })}
                      >
                        <RotateCcw size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, padding: '0 11px', fontSize: 12 }}
                      onClick={() => void handleCopyLightboxImage(curImg.imageDataUrl!)}
                    >
                      <Copy size={13} />
                      <span>{tr(lang, { ru: 'Копировать', uk: 'Копіювати', en: 'Copy' })}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ height: 32, padding: '0 11px', fontSize: 12 }}
                      onClick={() => handleDownloadLightboxImage(curImg.imageDataUrl!, curImg.id)}
                    >
                      <Download size={13} />
                      <span>{tr(lang, { ru: 'Скачать', uk: 'Завантажити', en: 'Save' })}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      style={{ width: 32, height: 32, padding: 0, color: '#fff' }}
                      onClick={() => {
                        setLightboxMsgId(null);
                        setLightboxZoom(1);
                      }}
                      title={tr(lang, { ru: 'Закрыть (Esc)', uk: 'Закрити (Esc)', en: 'Close (Esc)' })}
                    >
                      <X size={18} />
                    </button>
                  </div>
                </div>

                {/* Image Stage */}
                <div
                  onWheel={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const delta = e.deltaY < 0 ? 0.25 : -0.25;
                    setLightboxZoom((z) => Math.max(1, Math.min(4, Math.round((z + delta) * 100) / 100)));
                  }}
                  style={{
                    position: 'relative',
                    flex: 1,
                    minHeight: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 20,
                    overflow: lightboxZoom > 1 ? 'auto' : 'hidden'
                  }}
                >
                  {hasMany && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextIdx = (activeLightboxIdx - 1 + threadImages.length) % threadImages.length;
                        setLightboxMsgId(threadImages[nextIdx].id);
                        setLightboxZoom(1);
                      }}
                      style={{
                        position: 'fixed',
                        left: 18,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        border: '1px solid rgba(255,255,255,0.2)',
                        background: 'rgba(18,18,26,0.78)',
                        color: '#fff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        zIndex: 975
                      }}
                      title={tr(lang, { ru: 'Предыдущее фото', uk: 'Попереднє фото', en: 'Previous image' })}
                    >
                      <ChevronLeft size={22} />
                    </button>
                  )}

                  <img
                    src={curImg.imageDataUrl}
                    alt="Full preview"
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      setLightboxZoom((z) => (z > 1 ? 1 : 2));
                    }}
                    style={{
                      maxWidth: lightboxZoom > 1 ? 'none' : '92vw',
                      maxHeight: lightboxZoom > 1 ? 'none' : '82vh',
                      width: lightboxZoom > 1 ? undefined : 'auto',
                      height: lightboxZoom > 1 ? undefined : 'auto',
                      borderRadius: 10,
                      objectFit: 'contain',
                      boxShadow: '0 22px 60px rgba(0,0,0,0.7)',
                      transform: `scale(${lightboxZoom})`,
                      transformOrigin: 'center center',
                      transition: 'transform 140ms ease',
                      cursor: lightboxZoom > 1 ? 'zoom-out' : 'zoom-in'
                    }}
                  />

                  {hasMany && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const nextIdx = (activeLightboxIdx + 1) % threadImages.length;
                        setLightboxMsgId(threadImages[nextIdx].id);
                        setLightboxZoom(1);
                      }}
                      style={{
                        position: 'fixed',
                        right: 18,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        width: 44,
                        height: 44,
                        borderRadius: '50%',
                        border: '1px solid rgba(255,255,255,0.2)',
                        background: 'rgba(18,18,26,0.78)',
                        color: '#fff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        zIndex: 975
                      }}
                      title={tr(lang, { ru: 'Следующее фото', uk: 'Наступне фото', en: 'Next image' })}
                    >
                      <ChevronRight size={22} />
                    </button>
                  )}
                </div>
              </div>
            );
          })()}
        </>,
        document.body
      )}

      {/* Confirm Remove / Block Friend Modal */}
      {confirmAction && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="modal-card"
            style={{ maxWidth: 400, padding: 20 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>
                {confirmAction.type === 'block'
                  ? tr(lang, { ru: 'Заблокировать пользователя?', uk: 'Заблокувати користувача?', en: 'Block user?' })
                  : tr(lang, { ru: 'Удалить из друзей?', uk: 'Видалити з друзів?', en: 'Remove friend?' })}
              </h3>
              <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 6px' }} onClick={() => setConfirmAction(null)}>
                <X size={14} />
              </button>
            </div>
            <p className="panel-meta" style={{ fontSize: 13, lineHeight: 1.45, marginBottom: 16 }}>
              {confirmAction.type === 'block'
                ? tr(lang, {
                    ru: `${confirmAction.displayName || confirmAction.username} (@${confirmAction.username}) будет удалён из друзей и не сможет писать, звонить или слать приглашения. Вы сможете разблокировать его в любой момент.`,
                    uk: `${confirmAction.displayName || confirmAction.username} (@${confirmAction.username}) буде видалено з друзів і заблоковано. Ви зможете розблокувати його будь-коли.`,
                    en: `${confirmAction.displayName || confirmAction.username} (@${confirmAction.username}) will be removed and blocked from messaging, calling, or inviting you.`
                  })
                : tr(lang, {
                    ru: `Удалить ${confirmAction.displayName || confirmAction.username} (@${confirmAction.username}) из списка друзей?`,
                    uk: `Видалити ${confirmAction.displayName || confirmAction.username} (@${confirmAction.username}) зі списку друзів?`,
                    en: `Remove ${confirmAction.displayName || confirmAction.username} (@${confirmAction.username}) from your friends list?`
                  })}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn btn-secondary" onClick={() => setConfirmAction(null)}>
                {tr(lang, { ru: 'Отмена', uk: 'Скасувати', en: 'Cancel' })}
              </button>
              <button
                type="button"
                className={confirmAction.type === 'block' ? 'btn btn-danger-outline' : 'btn btn-primary'}
                onClick={() => {
                  const target = confirmAction.username.toLowerCase();
                  if (callPeerRef.current?.username?.toLowerCase() === target) {
                    hangupCall();
                  }
                  if (confirmAction.type === 'block') {
                    onBlockUser?.(target);
                    toast.success(tr(lang, { ru: `@${target} заблокирован`, uk: `@${target} заблоковано`, en: `@${target} blocked` }));
                  } else {
                    onRemoveFriend(target);
                    toast.success(tr(lang, { ru: `@${target} удалён из друзей`, uk: `@${target} видалено з друзів`, en: `@${target} removed` }));
                  }
                  if (selectedPeer.toLowerCase() === target) setSelectedPeer('');
                  setConfirmAction(null);
                }}
              >
                {confirmAction.type === 'block'
                  ? tr(lang, { ru: 'Заблокировать', uk: 'Заблокувати', en: 'Block' })
                  : tr(lang, { ru: 'Удалить', uk: 'Видалити', en: 'Remove' })}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
