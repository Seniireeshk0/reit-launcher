import { InstalledMod, ModrinthHit } from '../types/launcher';

export function normalizeCatalogKey(raw?: string | null): string {
  if (!raw) return '';
  return String(raw)
    .toLowerCase()
    .replace(/\.(jar|zip|hmod|hnmod|wasm)(\.disabled)?$/i, '')
    .replace(/['’`´]s\b/g, '')
    .replace(/[^a-z0-9а-яёіїєґ]+/gi, '');
}

export function extractStemKey(fileName?: string | null): string {
  if (!fileName) return '';
  const stripped = String(fileName)
    .replace(/\.(jar|zip|hmod|hnmod|wasm)(\.disabled)?$/i, '')
    .replace(/[-_+]+v?\d+(?:\.\d+)*(?:[-+._a-z0-9]*)?$/i, '')
    .replace(/[-_+](?:fabric|forge|neoforge|quilt|paper|spigot|bukkit|universal|all|mc\d[\d.]*)$/i, '');
  return normalizeCatalogKey(stripped);
}

export function buildInstalledKeySet(items?: Array<Partial<InstalledMod> & { fileName?: string; displayName?: string }>): Set<string> {
  const keys = new Set<string>();
  if (!Array.isArray(items)) return keys;
  for (const item of items) {
    if (item.projectId) {
      const pid = String(item.projectId).toLowerCase().trim();
      keys.add(`id:${pid}`);
      if (pid.startsWith('cf-')) keys.add(`id:${pid.slice(3)}`);
    }
    const tKey = normalizeCatalogKey(item.title);
    if (tKey.length >= 3) keys.add(`nm:${tKey}`);
    const dKey = normalizeCatalogKey(item.displayName);
    if (dKey.length >= 3) keys.add(`nm:${dKey}`);
    const sKey = extractStemKey(item.fileName);
    if (sKey.length >= 3) keys.add(`st:${sKey}`);
  }
  return keys;
}

export function isCatalogHitInstalled(hit: Pick<ModrinthHit, 'project_id' | 'slug' | 'title' | 'directFileName'>, keys: Set<string>): boolean {
  if (!keys || keys.size === 0) return false;
  const pid = String(hit.project_id || '').toLowerCase().trim();
  if (pid && (keys.has(`id:${pid}`) || (pid.startsWith('cf-') && keys.has(`id:${pid.slice(3)}`)))) {
    return true;
  }
  const titleKey = normalizeCatalogKey(hit.title);
  if (titleKey.length >= 3 && (keys.has(`nm:${titleKey}`) || keys.has(`st:${titleKey}`))) {
    return true;
  }
  const slugKey = normalizeCatalogKey(hit.slug);
  if (slugKey.length >= 3 && (keys.has(`nm:${slugKey}`) || keys.has(`st:${slugKey}`))) {
    return true;
  }
  if (hit.directFileName) {
    const dfStem = extractStemKey(hit.directFileName);
    if (dfStem.length >= 3 && keys.has(`st:${dfStem}`)) {
      return true;
    }
  }
  // Safe trailing-'s' / possessive check (avoid mangling words ending in "cs" / "ss" like "physics" or "glass")
  const stripPoss = (s: string) =>
    s
      .replace(/(?<=[a-z]{3})(?<![cs])s$/g, '')
      .replace(/(?<=[a-z]{3})s(?=(minimap|worldmap|library|lib|api|mod|pack|core|utils|tweaks|plus|forge|fabric))/g, '');
  const altSlug = stripPoss(slugKey);
  if (titleKey.length >= 6) {
    const noPoss = stripPoss(titleKey);
    for (const k of keys) {
      if (!k.startsWith('st:')) continue;
      const stem = k.slice(3);
      if (stem.length >= 6 && (stem === noPoss || (altSlug.length >= 6 && stem === altSlug) || stripPoss(stem) === noPoss)) {
        return true;
      }
    }
  }
  return false;
}
