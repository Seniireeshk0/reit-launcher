const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const { pathToFileURL, fileURLToPath } = require('url');

const APP_ROOT_DIR = path.resolve(__dirname, '..');
const ALLOWED_DEV_ORIGIN = 'http://localhost:5173';
const ALLOWED_FILE_URLS = new Set([
  pathToFileURL(path.join(APP_ROOT_DIR, 'dist', 'index.html')).href.toLowerCase(),
  pathToFileURL(path.join(APP_ROOT_DIR, 'electron', 'tray-popup.html')).href.toLowerCase(),
  pathToFileURL(path.join(APP_ROOT_DIR, 'electron', 'dm-overlay.html')).href.toLowerCase(),
  pathToFileURL(path.join(APP_ROOT_DIR, 'electron', 'call-overlay.html')).href.toLowerCase()
]);
const OWNER_ONLY_BADGE_SET = new Set([
  'owner-creator',
  'owner-dev',
  'owner-founder',
  'owner-staff'
]);

const BLOCKED_EXECUTABLE_EXT_RE = /\.(exe|msi|msix|msixbundle|appx|msp|bat|cmd|ps1|psm1|psd1|vbs|vbe|wsf|wsh|scr|scf|msc|chm|iso|img|vhdx?|pif|com|hta|cpl|reg|lnk|library-ms|search-ms|dll|sys|drv|sh|bash|zsh|desktop|command|appimage|run|py|so|dylib)$/i;

const TRUSTED_MOD_CDN_HOSTS = new Set([
  'cdn.modrinth.com',
  'api.modrinth.com',
  'edge.forgecdn.net',
  'mediafilez.forgecdn.net',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'raw.githubusercontent.com',
  'api.papermc.io',
  'fill-data.papermc.io',
  'api.purpurmc.org',
  'meta.fabricmc.net',
  'maven.fabricmc.net',
  'maven.minecraftforge.net',
  'files.minecraftforge.net',
  'maven.neoforged.net',
  'launcher.mojang.com',
  'piston-meta.mojang.com',
  'piston-data.mojang.com',
  'libraries.minecraft.net'
]);

const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

function isBlockedExecutableName(filePath) {
  const name = path.basename(String(filePath || '')).replace(/[\s.]+$/g, '');
  return BLOCKED_EXECUTABLE_EXT_RE.test(name);
}

function assertTrustedModCdnUrl(rawUrl) {
  const u = assertSafeHttpUrl(rawUrl);
  const host = u.hostname.toLowerCase();
  if (
    TRUSTED_MOD_CDN_HOSTS.has(host) ||
    host.endsWith('.modrinth.com') ||
    host.endsWith('.forgecdn.net') ||
    host.endsWith('.githubusercontent.com') ||
    host.endsWith('.mojang.com') ||
    host.endsWith('.minecraft.net')
  ) {
    return u;
  }
  throw new Error(`Untrusted download host blocked: ${host}`);
}

function verifyFileHashes(filePath, expectedHashes) {
  if (!expectedHashes || typeof expectedHashes !== 'object') {
    throw new Error(`Missing expected checksum for ${path.basename(filePath)}`);
  }
  const algos = ['sha512', 'sha256', 'sha1'];
  for (const alg of algos) {
    const exp = typeof expectedHashes[alg] === 'string' ? expectedHashes[alg].trim().toLowerCase() : '';
    if (!exp) continue;
    const h = crypto.createHash(alg);
    const chunk = Buffer.allocUnsafe(65536);
    const fd = fs.openSync(filePath, 'r');
    try {
      let bytesRead = 0;
      while ((bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
        h.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
      }
    } finally {
      try { fs.closeSync(fd); } catch {}
    }
    const actual = h.digest('hex').toLowerCase();
    if (actual !== exp) {
      try { fs.unlinkSync(filePath); } catch {}
      throw new Error(`Checksum mismatch (${alg}) for ${path.basename(filePath)}`);
    }
    return true;
  }
  throw new Error(`No supported checksum provided for ${path.basename(filePath)}`);
}

function safeResolveInside(baseDir, untrustedRel, { allowBase = true } = {}) {
  const base = path.resolve(String(baseDir || ''));
  const rel = String(untrustedRel || '').replace(/^[/\\]+/, '');
  if (!base || !rel || rel.includes('\0')) {
    throw new Error('Unsafe file path');
  }
  const resolved = path.resolve(base, rel);
  const baseWithSep = base.endsWith(path.sep) ? base : base + path.sep;
  const cmpResolved = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  const cmpBase = process.platform === 'win32' ? base.toLowerCase() : base;
  const cmpBaseWithSep = process.platform === 'win32' ? baseWithSep.toLowerCase() : baseWithSep;
  if (cmpResolved === cmpBase) {
    if (allowBase) return resolved;
    throw new Error(`Unsafe base directory path: ${untrustedRel}`);
  }
  if (!cmpResolved.startsWith(cmpBaseWithSep)) {
    throw new Error(`Path traversal blocked: ${untrustedRel}`);
  }
  return resolved;
}

function isSystemSkinModName(fileName) {
  const base = path.basename(String(fileName || '')).replace(/\.disabled$/i, '').trim();
  return /^skins?restorer/i.test(base) || /skins?restorer/i.test(base);
}

function isSystemSkinPackName(fileName) {
  const base = path.basename(String(fileName || '')).replace(/\.disabled$/i, '').trim();
  return /^(reit-skin-cape-pack|reit-horizon-clean)(\.zip)?$/i.test(base);
}

function sanitizeSingleSegment(name, fallback = 'item') {
  const clean = String(name || '')
    .replace(/[\r\n\0]/g, '')
    .replace(/[<>:"/\\|?*]/g, '_')
    .replace(/\.{2,}/g, '_')
    .trim()
    .replace(/[\s.]+$/g, '');
  if (!clean || clean === '.' || WINDOWS_RESERVED_RE.test(clean)) return fallback;
  return clean;
}

function isPrivateOrLocalHostname(hostname) {
  let h = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h === '::1' || h === '::' || h === '0.0.0.0' || h.endsWith('.local') || h.endsWith('.internal')) {
    return true;
  }
  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  const v4Map = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (v4Map) {
    const hi = parseInt(v4Map[1], 16);
    const lo = parseInt(v4Map[2], 16);
    h = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  } else if (h.startsWith('::ffff:')) {
    h = h.slice(7);
  }
  if (/^fe[89ab][0-9a-f]:/i.test(h) || /^f[cd][0-9a-f]{2}:/i.test(h)) {
    return true;
  }
  const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 127 || a === 10 || a === 0 || a >= 224) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

function assertSafeHttpUrl(rawUrl, { allowHttpLoopback = false, allowMcTexturesHttp = false, allowPublicHttp = false } = {}) {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('Invalid URL');
  }
  if (u.protocol === 'https:') {
    if (isPrivateOrLocalHostname(u.hostname)) {
      throw new Error(`Blocked local/private network URL: ${u.hostname}`);
    }
    return u;
  }
  if (
    u.protocol === 'http:' &&
    ((allowHttpLoopback && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) ||
      (allowMcTexturesHttp && u.hostname === 'textures.minecraft.net') ||
      (allowPublicHttp && !isPrivateOrLocalHostname(u.hostname)))
  ) {
    return u;
  }
  throw new Error(`Blocked unsafe URL protocol: ${u.protocol}`);
}

let cachedSafeStorage = null;
function getSafeStorage() {
  if (cachedSafeStorage !== null) return cachedSafeStorage;
  try {
    const { safeStorage } = require('electron');
    cachedSafeStorage = safeStorage || false;
  } catch {
    cachedSafeStorage = false;
  }
  return cachedSafeStorage;
}

function sealSecret(plainText) {
  const str = typeof plainText === 'string' ? plainText : '';
  if (!str || str.startsWith('enc:v1:')) return str;
  const ss = getSafeStorage();
  try {
    if (ss && typeof ss.isEncryptionAvailable === 'function' && ss.isEncryptionAvailable()) {
      return `enc:v1:${ss.encryptString(str).toString('base64')}`;
    }
  } catch {
    // fallback if safeStorage unavailable in non-Electron CLI
  }
  return str;
}

function unsealSecret(value) {
  const str = typeof value === 'string' ? value : '';
  if (!str.startsWith('enc:v1:')) return str;
  const ss = getSafeStorage();
  try {
    if (ss && typeof ss.isEncryptionAvailable === 'function' && ss.isEncryptionAvailable()) {
      const buf = Buffer.from(str.slice('enc:v1:'.length), 'base64');
      return ss.decryptString(buf);
    }
  } catch {
    return '';
  }
  return '';
}

function transformStateSecrets(rawState, fn) {
  if (!rawState || typeof rawState !== 'object') return rawState;
  const clone = { ...rawState };
  const scrubAccounts = (list) =>
    list.map((acc) => {
      if (!acc || typeof acc !== 'object') return acc;
      const a = { ...acc };
      if (a.accessToken) a.accessToken = fn(a.accessToken);
      if (a.refreshToken) a.refreshToken = fn(a.refreshToken);
      if (a.mclcAuth && typeof a.mclcAuth === 'object') {
        a.mclcAuth = { ...a.mclcAuth };
        if (a.mclcAuth.access_token) a.mclcAuth.access_token = fn(a.mclcAuth.access_token);
        if (a.mclcAuth.client_token) a.mclcAuth.client_token = fn(a.mclcAuth.client_token);
      }
      return a;
    });
  if (Array.isArray(rawState.accounts)) {
    clone.accounts = scrubAccounts(rawState.accounts);
  }
  if (rawState.reeWorkspaces && typeof rawState.reeWorkspaces === 'object') {
    const nw = {};
    for (const [k, ws] of Object.entries(rawState.reeWorkspaces)) {
      if (!ws || typeof ws !== 'object') {
        nw[k] = ws;
        continue;
      }
      nw[k] = {
        ...ws,
        ...(Array.isArray(ws.accounts) ? { accounts: scrubAccounts(ws.accounts) } : {})
      };
    }
    clone.reeWorkspaces = nw;
  }
  const scrubRee = (prof) => {
    if (!prof || typeof prof !== 'object') return prof;
    const p = { ...prof };
    if (p.cloudSync && typeof p.cloudSync === 'object') {
      p.cloudSync = { ...p.cloudSync };
      if (p.cloudSync.accessToken) p.cloudSync.accessToken = fn(p.cloudSync.accessToken);
      if (p.cloudSync.refreshToken) p.cloudSync.refreshToken = fn(p.cloudSync.refreshToken);
    }
    if (p.cloudMirrors && typeof p.cloudMirrors === 'object') {
      p.cloudMirrors = { ...p.cloudMirrors };
      for (const k of Object.keys(p.cloudMirrors)) {
        const mirror = p.cloudMirrors[k];
        if (!mirror || typeof mirror !== 'object') continue;
        p.cloudMirrors[k] = {
          ...mirror,
          ...(mirror.accessToken ? { accessToken: fn(mirror.accessToken) } : {}),
          ...(mirror.refreshToken ? { refreshToken: fn(mirror.refreshToken) } : {})
        };
      }
    }
    if (p.e2eeKeys && typeof p.e2eeKeys === 'object') {
      p.e2eeKeys = { ...p.e2eeKeys };
      if (p.e2eeKeys.ecdhPrivJwk) p.e2eeKeys.ecdhPrivJwk = fn(p.e2eeKeys.ecdhPrivJwk);
      if (p.e2eeKeys.ecdsaPrivJwk) p.e2eeKeys.ecdsaPrivJwk = fn(p.e2eeKeys.ecdsaPrivJwk);
    }
    return p;
  };
  if (rawState.reeId) clone.reeId = scrubRee(rawState.reeId);
  if (Array.isArray(rawState.reeAccounts)) {
    clone.reeAccounts = rawState.reeAccounts.map((acc) =>
      acc && acc.profile ? { ...acc, profile: scrubRee(acc.profile) } : acc
    );
  }
  if (rawState.reeIdVault && typeof rawState.reeIdVault === 'object') {
    const nv = {};
    for (const [k, prof] of Object.entries(rawState.reeIdVault)) {
      nv[k] = scrubRee(prof);
    }
    clone.reeIdVault = nv;
  }
  return clone;
}

// Public ECDSA P-256 verification key ONLY (verify-only; signing key never ships inside app.asar!)
const OWNER_LIVE_PUBLIC_JWK = {
  kty: 'EC',
  crv: 'P-256',
  x: 'EnPWYO--00AGy7xKQp4Hzrd3YFVNNE-acGs7o3rdhvA',
  y: 'x5El8NPDfs3H76uBUyPSO_uZPKaZKCDBA8TvcXL2dPw',
  ext: true
};

function assertTrustedIpcEvent(event) {
  const frameUrl = String(event?.senderFrame?.url || event?.sender?.getURL?.() || '');
  try {
    const u = new URL(frameUrl);
    if (u.origin === ALLOWED_DEV_ORIGIN && process.env.ELECTRON_DEV === '1') {
      return true;
    }
    if (u.protocol === 'file:') {
      const cleanHref = `${u.protocol}//${u.pathname}`.toLowerCase();
      if (ALLOWED_FILE_URLS.has(cleanHref)) {
        return true;
      }
      // Also handle Windows drive-letter normalized fileURLs
      const fileHref = pathToFileURL(fileURLToPath(u)).href.toLowerCase();
      if (ALLOWED_FILE_URLS.has(fileHref)) {
        return true;
      }
    }
  } catch {
    // invalid URL
  }
  throw new Error('Untrusted IPC origin blocked');
}

function getOwnerSigningFilePath(userDataPath) {
  return path.join(String(userDataPath || ''), 'owner-live-signing.json');
}

function loadOwnerPrivateJwk(userDataPath) {
  const fPath = getOwnerSigningFilePath(userDataPath);
  if (!userDataPath || !fs.existsSync(fPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(fPath, 'utf8'));
    if (!parsed) return null;
    if (typeof parsed.sealedPrivJwk === 'string') {
      const dec = unsealSecret(parsed.sealedPrivJwk);
      if (!dec) return null;
      return JSON.parse(dec);
    }
    if (parsed.privJwk && typeof parsed.privJwk === 'object') {
      // Automatically upgrade plaintext key to DPAPI-sealed on first access
      const sealed = sealSecret(JSON.stringify(parsed.privJwk));
      if (sealed && sealed.startsWith('enc:v1:')) {
        try {
          fs.writeFileSync(fPath, JSON.stringify({ v: 2, sealedPrivJwk: sealed }, null, 2), 'utf8');
        } catch {}
      }
      return parsed.privJwk;
    }
  } catch {
    return null;
  }
  return null;
}

function hasOwnerSigningKey(userDataPath) {
  return Boolean(loadOwnerPrivateJwk(userDataPath));
}

function signAdminPayload(userDataPath, canonicalString) {
  const privJwk = loadOwnerPrivateJwk(userDataPath);
  if (!privJwk) {
    throw new Error('Owner signing key missing on this PC (import your backup key in Admin Panel)');
  }
  const keyObj = crypto.createPrivateKey({ key: privJwk, format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(String(canonicalString), 'utf8'), {
    key: keyObj,
    dsaEncoding: 'ieee-p1363'
  });
  return sig.toString('base64url');
}

function verifyOwnerPayloadSignature(canonicalString, sigB64Url) {
  try {
    const pubKey = crypto.createPublicKey({ key: OWNER_LIVE_PUBLIC_JWK, format: 'jwk' });
    const sigBuf = Buffer.from(String(sigB64Url || ''), 'base64url');
    if (sigBuf.length !== 64) return false;
    return crypto.verify(
      'sha256',
      Buffer.from(String(canonicalString || ''), 'utf8'),
      { key: pubKey, dsaEncoding: 'ieee-p1363' },
      sigBuf
    );
  } catch {
    return false;
  }
}

function exportEncryptedOwnerSigningKey(userDataPath, passphrase) {
  const pass = String(passphrase || '').trim();
  if (pass.length < 12) throw new Error('Passphrase must be at least 12 characters');
  const privJwk = loadOwnerPrivateJwk(userDataPath);
  if (!privJwk) throw new Error('Owner signing key not found on this PC');
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(pass, salt, 600000, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  const ct = Buffer.concat([cipher.update(JSON.stringify(privJwk), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `REITKEY_ADMIN2.${salt.toString('base64url')}.${iv.toString('base64url')}.${ct.toString('base64url')}.${tag.toString('base64url')}`;
}

function importEncryptedOwnerSigningKey(userDataPath, bundle, passphrase) {
  const pass = String(passphrase || '').trim();
  const parts = String(bundle || '').trim().split('.');
  if (parts.length !== 5 || (parts[0] !== 'REITKEY_ADMIN1' && parts[0] !== 'REITKEY_ADMIN2')) {
    throw new Error('Invalid encrypted admin key format');
  }
  const salt = Buffer.from(parts[1], 'base64url');
  const iv = Buffer.from(parts[2], 'base64url');
  const ct = Buffer.from(parts[3], 'base64url');
  const tag = Buffer.from(parts[4], 'base64url');
  if (salt.length < 16 || iv.length !== 12 || tag.length !== 16) {
    throw new Error('Invalid encrypted admin key parameters');
  }
  const iters = parts[0] === 'REITKEY_ADMIN2' ? 600000 : 120000;
  const key = crypto.pbkdf2Sync(pass, salt, iters, 32, 'sha256');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  const privJwk = JSON.parse(plain);
  if (
    !privJwk ||
    privJwk.kty !== 'EC' ||
    privJwk.crv !== 'P-256' ||
    typeof privJwk.d !== 'string' ||
    !privJwk.d ||
    privJwk.x !== OWNER_LIVE_PUBLIC_JWK.x ||
    privJwk.y !== OWNER_LIVE_PUBLIC_JWK.y
  ) {
    throw new Error('Key does not match Reit Owner public key');
  }
  crypto.createPrivateKey({ key: privJwk, format: 'jwk' });
  const fPath = getOwnerSigningFilePath(userDataPath);
  fs.mkdirSync(path.dirname(fPath), { recursive: true });
  const sealed = sealSecret(JSON.stringify(privJwk));
  if (!sealed || !sealed.startsWith('enc:v1:')) {
    throw new Error('OS secure storage is unavailable; refusing to store owner key in plaintext');
  }
  const payload = { v: 2, sealedPrivJwk: sealed };
  fs.writeFileSync(fPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  return true;
}

function getOrCreateMachineReceiptSecret(userDataPath) {
  const sPath = path.join(String(userDataPath || ''), 'owner-receipt-secret.dpapi');
  try {
    if (fs.existsSync(sPath)) {
      const dec = unsealSecret(fs.readFileSync(sPath, 'utf8').trim());
      if (dec && dec.length >= 32) return Buffer.from(dec, 'hex');
    }
    const rnd = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(sPath), { recursive: true });
    fs.writeFileSync(sPath, sealSecret(rnd), { encoding: 'utf8', mode: 0o600 });
    return Buffer.from(rnd, 'hex');
  } catch {
    return crypto.randomBytes(32);
  }
}

function createSignedGrantCode({ targetUsername, customTag, badges, userDataPath }) {
  const safeBadges = Array.from(
    new Set((Array.isArray(badges) ? badges : []).map(String).filter((b) => b && !OWNER_ONLY_BADGE_SET.has(b)))
  );
  const payload = {
    v: 3,
    ...(targetUsername && String(targetUsername).trim()
      ? { targetUsername: String(targetUsername).trim().replace(/^@/, '').slice(0, 32) }
      : {}),
    ...(customTag && String(customTag).trim() ? { customTag: String(customTag).trim().slice(0, 32) } : {}),
    badges: safeBadges,
    issuedBy: 'Seniiree',
    issuedAt: new Date().toISOString()
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = signAdminPayload(userDataPath, encoded);
  return `REIT3.${encoded}.${sig}`;
}

function verifySignedGrantCode(rawCode, currentUsername) {
  const clean = String(rawCode || '').trim();
  const parts = clean.split('.');
  if (parts.length !== 3 || parts[0] !== 'REIT3') {
    return {
      ok: false,
      errorRu: 'Неверный или устаревший формат кода (ожидается REIT3....)',
      errorUk: 'Невірний або застарілий формат коду (очікується REIT3....)',
      errorEn: 'Invalid grant code format (expected REIT3....)'
    };
  }
  const [, encoded, sig] = parts;
  if (!verifyOwnerPayloadSignature(encoded, sig)) {
    return {
      ok: false,
      errorRu: 'Цифровая подпись кода не прошла проверку',
      errorUk: 'Цифровий підпис коду не пройшов перевірку',
      errorEn: 'Grant code ECDSA signature mismatch'
    };
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || parsed.v !== 3 || !Array.isArray(parsed.badges)) {
      throw new Error('bad payload');
    }
    if (
      parsed.targetUsername &&
      String(parsed.targetUsername).toLowerCase() !== String(currentUsername || '').trim().toLowerCase()
    ) {
      return {
        ok: false,
        errorRu: `Этот код выдан специально для @${parsed.targetUsername}`,
        errorUk: `Цей код видано спеціально для @${parsed.targetUsername}`,
        errorEn: `This code is bound to @${parsed.targetUsername}`
      };
    }
    parsed.badges = parsed.badges.filter((b) => typeof b === 'string' && !OWNER_ONLY_BADGE_SET.has(b));
    return { ok: true, payload: parsed };
  } catch {
    return {
      ok: false,
      errorRu: 'Не удалось расшифровать код награды',
      errorUk: 'Не вдалося розшифрувати код нагороди',
      errorEn: 'Could not decode grant code'
    };
  }
}

function sealOwnerSessionReceipt(uuid, userDataPath) {
  const cleanUuid = String(uuid || '').trim().toLowerCase().replace(/-/g, '');
  if (!cleanUuid) return '';
  const mac = crypto
    .createHmac('sha256', getOrCreateMachineReceiptSecret(userDataPath))
    .update(`owner:${cleanUuid}:${String(userDataPath || '').toLowerCase()}`)
    .digest('hex');
  return sealSecret(`rcpt:v2:${cleanUuid}:${mac}`);
}

function verifyOwnerSessionReceipt(receipt, uuid, userDataPath) {
  try {
    if (typeof receipt !== 'string') return false;
    const ss = getSafeStorage();
    if (ss && typeof ss.isEncryptionAvailable === 'function' && ss.isEncryptionAvailable() && !receipt.startsWith('enc:v1:')) {
      return false;
    }
    const raw = unsealSecret(receipt);
    const parts = String(raw || '').split(':');
    if (parts.length !== 4 || parts[0] !== 'rcpt' || parts[1] !== 'v2') return false;
    const cleanUuid = String(uuid || '').trim().toLowerCase().replace(/-/g, '');
    if (!cleanUuid || parts[2] !== cleanUuid) return false;
    const expected = crypto
      .createHmac('sha256', getOrCreateMachineReceiptSecret(userDataPath))
      .update(`owner:${cleanUuid}:${String(userDataPath || '').toLowerCase()}`)
      .digest('hex');
    const a = Buffer.from(parts[3], 'utf8');
    const b = Buffer.from(expected, 'utf8');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function normalizeEconomyGifts(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((g) => g && typeof g === 'object')
    .map((g) => ({
      id: String(g.id || ''),
      giftId: String(g.giftId || ''),
      serial: typeof g.serial === 'number' ? Math.floor(g.serial) : null,
      upgraded: Boolean(g.upgraded),
      price: typeof g.price === 'number' ? Math.floor(g.price) : null,
      upgradeCost: typeof g.upgradeCost === 'number' ? Math.floor(g.upgradeCost) : null,
      fromUsername: String(g.fromUsername || ''),
      toUsername: String(g.toUsername || ''),
      receivedAt: String(g.receivedAt || '')
    }));
}

function normalizeEconomyCoins(c) {
  const src = c && typeof c === 'object' ? c : {};
  return {
    balance: Math.max(0, Math.floor(Number(src.balance) || 0)),
    totalEarned: Math.max(0, Math.floor(Number(src.totalEarned) || 0)),
    totalClicks: Math.max(0, Math.floor(Number(src.totalClicks) || 0)),
    claimedDailyQuests: Array.isArray(src.claimedDailyQuests) ? [...src.claimedDailyQuests].map(String).sort() : [],
    claimedWeeklyQuests: Array.isArray(src.claimedWeeklyQuests) ? [...src.claimedWeeklyQuests].map(String).sort() : [],
    claimedQuests: Array.isArray(src.claimedQuests) ? [...src.claimedQuests].map(String).sort() : [],
    redeemedPromos: Array.isArray(src.redeemedPromos) ? [...src.redeemedPromos].map(String).sort() : []
  };
}

function buildCanonicalEconomySnapshot(stateObj) {
  const s = stateObj && typeof stateObj === 'object' ? stateObj : {};
  const wsOut = {};
  if (s.reeWorkspaces && typeof s.reeWorkspaces === 'object' && !Array.isArray(s.reeWorkspaces)) {
    for (const key of Object.keys(s.reeWorkspaces).sort()) {
      const ws = s.reeWorkspaces[key];
      if (!ws || typeof ws !== 'object') continue;
      wsOut[key] = {
        reeCoins: normalizeEconomyCoins(ws.reeCoins),
        receivedGifts: normalizeEconomyGifts(ws.receivedGifts)
      };
    }
  }
  const claimsOut = {};
  if (s.limitedSupplyClaims && typeof s.limitedSupplyClaims === 'object' && !Array.isArray(s.limitedSupplyClaims)) {
    for (const giftId of Object.keys(s.limitedSupplyClaims).sort()) {
      const arr = Array.isArray(s.limitedSupplyClaims[giftId]) ? s.limitedSupplyClaims[giftId] : [];
      claimsOut[giftId] = arr
        .filter((c) => c && c.claimId)
        .map((c) => ({
          claimId: String(c.claimId),
          giftId: String(c.giftId || giftId),
          serial: Math.max(1, Math.floor(Number(c.serial) || 1)),
          buyer: String(c.buyer || '')
        }))
        .sort((a, b) => a.claimId.localeCompare(b.claimId));
    }
  }
  const ree = s.reeId && typeof s.reeId === 'object' ? s.reeId : null;
  return {
    reeCoins: normalizeEconomyCoins(s.reeCoins),
    receivedGifts: normalizeEconomyGifts(s.receivedGifts),
    reeId: ree
      ? {
          username: String(ree.username || ''),
          accountKey: String(ree.accountKey || ''),
          gifts: normalizeEconomyGifts(ree.gifts),
          badges: Array.isArray(ree.badges) ? [...ree.badges].map(String).sort() : [],
          grantedBadges: Array.isArray(ree.grantedBadges) ? [...ree.grantedBadges].map(String).sort() : [],
          grantedTag: String(ree.grantedTag || '')
        }
      : null,
    reeWorkspaces: wsOut,
    limitedSupplyClaims: claimsOut
  };
}

function getEconomyCheckpointPath(userDataPath) {
  return path.join(String(userDataPath || ''), 'economy-checkpoint.dpapi');
}

function computeEconomyHmac(snapshotObj, userDataPath) {
  return crypto
    .createHmac('sha256', getOrCreateMachineReceiptSecret(userDataPath))
    .update(`eco:v1:${JSON.stringify(snapshotObj)}`)
    .digest('hex');
}

function sealEconomyIntegrity(stateObj, userDataPath) {
  try {
    if (!userDataPath || !stateObj || typeof stateObj !== 'object') return stateObj;
    const canonical = buildCanonicalEconomySnapshot(stateObj);
    const mac = computeEconomyHmac(canonical, userDataPath);
    const cpPath = getEconomyCheckpointPath(userDataPath);
    try {
      const checkpointPayload = JSON.stringify({
        v: 1,
        mac,
        reeCoins: stateObj.reeCoins || null,
        receivedGifts: Array.isArray(stateObj.receivedGifts) ? stateObj.receivedGifts : [],
        reeIdEconomy: stateObj.reeId
          ? {
              gifts: Array.isArray(stateObj.reeId.gifts) ? stateObj.reeId.gifts : [],
              badges: Array.isArray(stateObj.reeId.badges) ? stateObj.reeId.badges : [],
              grantedBadges: Array.isArray(stateObj.reeId.grantedBadges) ? stateObj.reeId.grantedBadges : [],
              grantedTag: stateObj.reeId.grantedTag
            }
          : null,
        reeWorkspacesEconomy: Object.fromEntries(
          Object.entries(stateObj.reeWorkspaces && typeof stateObj.reeWorkspaces === 'object' ? stateObj.reeWorkspaces : {}).map(
            ([k, ws]) => [
              k,
              ws && typeof ws === 'object'
                ? {
                    reeCoins: ws.reeCoins || null,
                    receivedGifts: Array.isArray(ws.receivedGifts) ? ws.receivedGifts : []
                  }
                : null
            ]
          )
        ),
        limitedSupplyClaims: stateObj.limitedSupplyClaims || {}
      });
      fs.mkdirSync(path.dirname(cpPath), { recursive: true });
      const tmpCp = `${cpPath}.tmp`;
      fs.writeFileSync(tmpCp, sealSecret(checkpointPayload), 'utf8');
      fs.renameSync(tmpCp, cpPath);
    } catch {
      // ignore checkpoint write error cleanly
    }
    return {
      ...stateObj,
      economyIntegritySig: sealSecret(`eco:v1:${mac}`)
    };
  } catch {
    return stateObj;
  }
}

function verifyAndGuardEconomyIntegrity(stateObj, userDataPath) {
  if (!userDataPath || !stateObj || typeof stateObj !== 'object') {
    return { state: stateObj, tampered: false, upgraded: false };
  }
  const cpPath = getEconomyCheckpointPath(userDataPath);
  const hasCheckpoint = fs.existsSync(cpPath);
  const sigRaw = typeof stateObj.economyIntegritySig === 'string' ? unsealSecret(stateObj.economyIntegritySig) : '';
  const canonical = buildCanonicalEconomySnapshot(stateObj);
  const expectedMac = computeEconomyHmac(canonical, userDataPath);

  if (sigRaw && sigRaw.startsWith('eco:v1:')) {
    const actualMac = sigRaw.slice('eco:v1:'.length);
    const a = Buffer.from(actualMac, 'utf8');
    const b = Buffer.from(expectedMac, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      if (!hasCheckpoint) {
        const stamped = sealEconomyIntegrity(stateObj, userDataPath);
        return { state: stamped, tampered: false, upgraded: true };
      }
      return { state: stateObj, tampered: false, upgraded: false };
    }
  } else if (!hasCheckpoint) {
    // First upgrade or fresh test seed before integrity checkpoint exists
    const stamped = sealEconomyIntegrity(stateObj, userDataPath);
    return { state: stamped, tampered: false, upgraded: true };
  }

  // Signature mismatch or stripped signature while checkpoint exists -> restore signed checkpoint
  if (hasCheckpoint) {
    try {
      const cpPlain = unsealSecret(fs.readFileSync(cpPath, 'utf8').trim());
      const cp = JSON.parse(cpPlain);
      if (cp && cp.v === 1) {
        const restored = { ...stateObj };
        if (cp.reeCoins) restored.reeCoins = cp.reeCoins;
        if (Array.isArray(cp.receivedGifts)) restored.receivedGifts = cp.receivedGifts;
        if (restored.reeId && cp.reeIdEconomy) {
          restored.reeId = {
            ...restored.reeId,
            gifts: Array.isArray(cp.reeIdEconomy.gifts) ? cp.reeIdEconomy.gifts : restored.reeId.gifts,
            badges: Array.isArray(cp.reeIdEconomy.badges) ? cp.reeIdEconomy.badges : restored.reeId.badges,
            grantedBadges: Array.isArray(cp.reeIdEconomy.grantedBadges)
              ? cp.reeIdEconomy.grantedBadges
              : restored.reeId.grantedBadges,
            ...(cp.reeIdEconomy.grantedTag !== undefined ? { grantedTag: cp.reeIdEconomy.grantedTag } : {})
          };
        }
        if (cp.reeWorkspacesEconomy && restored.reeWorkspaces && typeof restored.reeWorkspaces === 'object') {
          const nextWs = { ...restored.reeWorkspaces };
          for (const [k, wEco] of Object.entries(cp.reeWorkspacesEconomy)) {
            if (wEco && nextWs[k] && typeof nextWs[k] === 'object') {
              nextWs[k] = {
                ...nextWs[k],
                ...(wEco.reeCoins ? { reeCoins: wEco.reeCoins } : {}),
                ...(Array.isArray(wEco.receivedGifts) ? { receivedGifts: wEco.receivedGifts } : {})
              };
            }
          }
          restored.reeWorkspaces = nextWs;
        }
        if (cp.limitedSupplyClaims && typeof cp.limitedSupplyClaims === 'object') {
          restored.limitedSupplyClaims = cp.limitedSupplyClaims;
        }
        const reSealed = sealEconomyIntegrity(restored, userDataPath);
        reSealed._economyTamperBlocked = true;
        return { state: reSealed, tampered: true, upgraded: true };
      }
    } catch {
      // fall through if checkpoint corrupted
    }
  }
  const reStamped = sealEconomyIntegrity(stateObj, userDataPath);
  return { state: reStamped, tampered: true, upgraded: true };
}

module.exports = {
  OWNER_ONLY_BADGE_SET,
  OWNER_LIVE_PUBLIC_JWK,
  assertTrustedIpcEvent,
  hasOwnerSigningKey,
  signAdminPayload,
  verifyOwnerPayloadSignature,
  exportEncryptedOwnerSigningKey,
  importEncryptedOwnerSigningKey,
  isBlockedExecutableName,
  isSystemSkinModName,
  isSystemSkinPackName,
  assertTrustedModCdnUrl,
  verifyFileHashes,
  safeResolveInside,
  sanitizeSingleSegment,
  isPrivateOrLocalHostname,
  assertSafeHttpUrl,
  sealSecret,
  unsealSecret,
  transformStateSecrets,
  createSignedGrantCode,
  verifySignedGrantCode,
  sealOwnerSessionReceipt,
  verifyOwnerSessionReceipt,
  sealEconomyIntegrity,
  verifyAndGuardEconomyIntegrity
};
