import { LauncherAccount, ReeIdProfile } from '../types/launcher';

export const OWNER_MS_HANDLE = 'seniiree';

export const OWNER_ONLY_BADGE_IDS = [
  'owner-creator',
  'owner-dev',
  'owner-founder',
  'owner-staff'
] as const;

export interface OwnerBadgeMeta {
  id: (typeof OWNER_ONLY_BADGE_IDS)[number];
  labelRu: string;
  labelUk: string;
  labelEn: string;
  tone: string;
}

export const OWNER_BADGES: OwnerBadgeMeta[] = [
  { id: 'owner-creator', labelRu: 'Создатель', labelUk: 'Творець', labelEn: 'Creator', tone: 'owner-gold' },
  { id: 'owner-dev', labelRu: 'Разработчик', labelUk: 'Розробник', labelEn: 'Developer', tone: 'owner-lime' },
  { id: 'owner-founder', labelRu: 'Основатель', labelUk: 'Засновник', labelEn: 'Founder', tone: 'owner-amethyst' },
  { id: 'owner-staff', labelRu: 'Reit Staff', labelUk: 'Reit Staff', labelEn: 'Reit Staff', tone: 'owner-cyan' }
];

export function isOwnerBadgeId(id: string): boolean {
  return (OWNER_ONLY_BADGE_IDS as readonly string[]).includes(id);
}

/**
 * Returns true ONLY when the user is signed into Ree ID AND Electron main process
 * cryptographically verified a live Microsoft session belonging to `@Seniiree`.
 * Unverified local JSON edits or offline/OAuth strings never unlock owner admin.
 */
export function isOwnerAdmin(
  reeId: ReeIdProfile | null | undefined,
  accounts: LauncherAccount[],
  mainProcessOwnerVerified?: boolean
): boolean {
  if (!reeId || !reeId.connected) return false;

  const linkedMs = reeId.linkedProviders?.microsoft?.username?.trim().toLowerCase();
  const reeUser = reeId.username.trim().toLowerCase();
  const isOwnerProfile =
    linkedMs === OWNER_MS_HANDLE ||
    (reeId.provider === 'microsoft' && reeUser === OWNER_MS_HANDLE) ||
    reeUser === OWNER_MS_HANDLE;
  if (!isOwnerProfile) return false;

  if (!mainProcessOwnerVerified) return false;

  return accounts.some((a) => {
    if (a.type !== 'microsoft' || a.username.trim().toLowerCase() !== OWNER_MS_HANDLE) return false;
    const tok = (a.mclcAuth as { access_token?: unknown } | undefined)?.access_token;
    return typeof tok === 'string' && tok.length > 20;
  });
}

export function getReeIdVaultKeys(profile: Partial<ReeIdProfile>): string[] {
  const keys = new Set<string>();
  const user = profile.username?.trim().toLowerCase();

  const msUser = profile.linkedProviders?.microsoft?.username?.trim().toLowerCase();
  if (msUser) keys.add(`ms:${msUser}`);

  const googleEmail = profile.linkedProviders?.google?.email?.trim().toLowerCase();
  if (googleEmail) keys.add(`google:${googleEmail}`);

  const elyUser = profile.linkedProviders?.elyby?.username?.trim().toLowerCase();
  if (elyUser) keys.add(`elyby:${elyUser}`);

  if (profile.provider === 'microsoft' && user) keys.add(`ms:${user}`);
  if (profile.provider === 'google' && profile.email) keys.add(`google:${profile.email.trim().toLowerCase()}`);
  if (profile.provider === 'elyby' && user) keys.add(`elyby:${user}`);

  if (keys.size === 0 && user) keys.add(`user:${user}`);

  return Array.from(keys);
}

export function findSavedReeIdInVault(
  vault: Record<string, ReeIdProfile> | undefined,
  provider: string,
  username: string,
  email?: string
): ReeIdProfile | null {
  if (!vault) return null;
  const u = username.trim().toLowerCase();
  const e = email?.trim().toLowerCase();

  // Strict provider-scoped lookup so distinct Gmails NEVER cross-match by handle
  if (provider === 'google') {
    if (e && vault[`google:${e}`]) return vault[`google:${e}`];
    for (const entry of Object.values(vault)) {
      if (!entry) continue;
      if (e && entry.linkedProviders?.google?.email?.trim().toLowerCase() === e) return entry;
      if (e && entry.provider === 'google' && entry.email?.trim().toLowerCase() === e) return entry;
    }
    return null;
  }

  if (provider === 'microsoft') {
    if (u && vault[`ms:${u}`]) return vault[`ms:${u}`];
    for (const entry of Object.values(vault)) {
      if (!entry) continue;
      if (u && entry.linkedProviders?.microsoft?.username?.trim().toLowerCase() === u) return entry;
    }
    return null;
  }

  if (provider === 'elyby') {
    if (u && vault[`elyby:${u}`]) return vault[`elyby:${u}`];
    for (const entry of Object.values(vault)) {
      if (!entry) continue;
      if (u && entry.linkedProviders?.elyby?.username?.trim().toLowerCase() === u) return entry;
    }
    return null;
  }

  if (u && vault[`user:${u}`]) return vault[`user:${u}`];
  return null;
}
