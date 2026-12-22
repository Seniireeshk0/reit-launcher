const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const security = require('./security.cjs');

let cachedKeyPair = null;
const proxyProfileCache = new Map();

function httpsGetBuffer(url, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = security.assertSafeHttpUrl(url, { allowMcTexturesHttp: true });
    } catch (err) {
      reject(err);
      return;
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(
      parsed.toString(),
      { headers: { 'User-Agent': 'ReitLauncher/1.2.0' }, timeout: 5500 },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirectsLeft <= 0) {
            reject(new Error('Too many redirects'));
            return;
          }
          try {
            const next = new URL(res.headers.location, parsed).toString();
            httpsGetBuffer(next, redirectsLeft - 1).then(resolve, reject);
          } catch (e) {
            reject(e);
          }
          return;
        }
        const chunks = [];
        let total = 0;
        const MAX_BODY_BYTES = 2 * 1024 * 1024;
        res.on('data', (c) => {
          total += c.length;
          if (total > MAX_BODY_BYTES) {
            res.destroy(new Error('Response exceeds 2 MB cap'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks) });
        });
        res.on('error', reject);
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Timeout'));
    });
    req.on('error', reject);
  });
}

async function httpsGetJsonSafe(url) {
  try {
    const r = await httpsGetBuffer(url);
    if (r.status >= 400 || r.status === 204 || !r.body.length) return null;
    return JSON.parse(r.body.toString('utf8'));
  } catch {
    return null;
  }
}

async function fetchElyBySkinPng(username) {
  const clean = String(username || '').trim();
  if (!clean) return null;
  try {
    const r = await httpsGetBuffer(`https://skinsystem.ely.by/skins/${encodeURIComponent(clean)}.png`);
    if (r.status === 200 && r.body.length > 64 && r.body[0] === 0x89 && r.body[1] === 0x50) {
      return r.body;
    }
  } catch {
    // ignore
  }
  return null;
}

async function fetchPlayerSkinPngByName(username) {
  const clean = String(username || '').trim();
  if (!clean) return null;
  try {
    const remote = await resolveExternalPlayerTextures({ username: clean });
    const skinUrl = remote?.textures?.SKIN?.url;
    if (skinUrl) {
      const r = await httpsGetBuffer(skinUrl);
      if (r.status === 200 && r.body.length > 64 && r.body[0] === 0x89 && r.body[1] === 0x50) {
        return r.body;
      }
    }
  } catch {
    // ignore
  }
  return fetchElyBySkinPng(clean);
}

async function resolveExternalPlayerTextures({ uuid = '', username = '' }) {
  const cleanUuid = String(uuid || '').replace(/-/g, '').toLowerCase();
  const cleanName = String(username || '').trim();
  const cacheKey = `${cleanUuid}:${cleanName.toLowerCase()}`;
  const cached = proxyProfileCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 600000) return cached.data;

  let resolvedUuid = cleanUuid;
  let resolvedName = cleanName;
  let textures = null;

  // 1. Try Mojang official sessionserver / profile API
  try {
    if (!resolvedUuid && resolvedName) {
      const mojangUser = await httpsGetJsonSafe(
        `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(resolvedName)}`
      );
      if (mojangUser?.id) {
        resolvedUuid = String(mojangUser.id).replace(/-/g, '').toLowerCase();
        resolvedName = mojangUser.name || resolvedName;
      }
    }
    if (resolvedUuid && resolvedUuid.charAt(12) !== '3') {
      const prof = await httpsGetJsonSafe(
        `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(resolvedUuid)}?unsigned=false`
      );
      const texProp = Array.isArray(prof?.properties) ? prof.properties.find((p) => p?.name === 'textures') : null;
      if (texProp?.value) {
        const decoded = JSON.parse(Buffer.from(texProp.value, 'base64').toString('utf8'));
        if (decoded?.textures && (decoded.textures.SKIN || decoded.textures.CAPE)) {
          resolvedName = prof.name || resolvedName || decoded.profileName;
          textures = decoded.textures;
        }
      }
    }
  } catch {
    // continue to Ely.by
  }

  // 2. Fallback to Ely.by public skin system by username
  if (!textures && resolvedName) {
    try {
      const ely = await httpsGetJsonSafe(`https://skinsystem.ely.by/textures/${encodeURIComponent(resolvedName)}`);
      if (ely && (ely.SKIN || ely.CAPE)) {
        textures = {};
        if (ely.SKIN?.url) {
          textures.SKIN = {
            url: ely.SKIN.url,
            ...(ely.SKIN?.metadata?.model === 'slim' ? { metadata: { model: 'slim' } } : {})
          };
        }
        if (ely.CAPE?.url) {
          textures.CAPE = { url: ely.CAPE.url };
        }
      }
    } catch {
      // ignore
    }
  }

  const out = textures
    ? { id: resolvedUuid || cleanUuid, name: resolvedName || cleanName, textures }
    : resolvedUuid && resolvedName
      ? { id: resolvedUuid, name: resolvedName, textures: {} }
      : null;

  if (out) {
    if (proxyProfileCache.size >= 100) {
      const oldest = proxyProfileCache.keys().next().value;
      if (oldest !== undefined) proxyProfileCache.delete(oldest);
    }
    proxyProfileCache.set(cacheKey, { at: Date.now(), data: out });
  }
  return out;
}

async function publishSkinViaMineSkin({ skinPngBuf, variant = 'classic' }) {
  if (!skinPngBuf || !skinPngBuf.length) {
    return { ok: false, error: 'Skin PNG is empty' };
  }
  const cleanVariant = variant === 'slim' ? 'slim' : 'classic';
  const boundary = `----ReitSkinBoundary${crypto.randomBytes(12).toString('hex')}`;
  const parts = [
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="variant"\r\n\r\n${cleanVariant}\r\n` +
        `--${boundary}\r\nContent-Disposition: form-data; name="visibility"\r\n\r\n1\r\n` +
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="reit-skin.png"\r\nContent-Type: image/png\r\n\r\n`,
      'utf8'
    ),
    skinPngBuf,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8')
  ];
  const bodyBuf = Buffer.concat(parts);

  const { statusCode, text } = await new Promise((resolve, reject) => {
    const req = https.request(
      'https://api.mineskin.org/generate/upload',
      {
        method: 'POST',
        headers: {
          'User-Agent': 'ReitLauncher/1.2.0',
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': bodyBuf.length
        }
      },
      (res) => {
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total <= 1024 * 1024) chunks.push(c);
        });
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            text: Buffer.concat(chunks).toString('utf8')
          });
        });
        res.on('error', reject);
      }
    );
    req.setTimeout(15000, () => req.destroy(new Error('MineSkin request timed out')));
    req.on('error', reject);
    req.write(bodyBuf);
    req.end();
  });

  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  if (statusCode < 200 || statusCode >= 300 || !json?.data?.texture?.url) {
    return {
      ok: false,
      error: json?.error || `MineSkin HTTP ${statusCode}`
    };
  }
  const textureUrl = String(json.data.texture.url).replace(/^http:\/\//i, 'https://');
  return {
    ok: true,
    textureUrl,
    uuid: json.data.uuid || json.uuid || '',
    textureValue: json.data.texture.value || '',
    textureSignature: json.data.texture.signature || '',
    skinCommand: `/skin url ${textureUrl}`
  };
}

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ -1) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0
  ];
}

const PRESET_CAPE_COLORS = {
  'reit-lime': ['#8ACE00', '#15121E'],
  amethyst: ['#892CDC', '#3B0764'],
  obsidian: ['#1E1B2E', '#8ACE00'],
  migrator: ['#DC2626', '#FACC15']
};

function renderPresetCapePngBuffer(capeId) {
  const pair = PRESET_CAPE_COLORS[capeId];
  if (!pair) return null;
  const [r1, g1, b1] = hexToRgb(pair[0]);
  const [r2, g2, b2] = hexToRgb(pair[1]);

  const width = 64;
  const height = 32;
  const raw = Buffer.alloc(height * (1 + width * 4), 0);

  for (let y = 0; y < 17; y++) {
    const rowOff = y * (1 + width * 4);
    const t = y / 16;
    const r = Math.round(r1 + (r2 - r1) * t);
    const g = Math.round(g1 + (g2 - g1) * t);
    const b = Math.round(b1 + (b2 - b1) * t);
    for (let x = 0; x < 22; x++) {
      const pxOff = rowOff + 1 + x * 4;
      const isTrim = (y >= 1 && y <= 2 && x >= 1 && x <= 10) || (y === 15 && x >= 1 && x <= 10);
      raw[pxOff] = isTrim ? r1 : r;
      raw[pxOff + 1] = isTrim ? g1 : g;
      raw[pxOff + 2] = isTrim ? b1 : b;
      raw[pxOff + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function getRsaKeyPair() {
  if (!cachedKeyPair) {
    cachedKeyPair = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
  }
  return cachedKeyPair;
}

function signTexturesProfile({ uuid, username, textures }) {
  const cleanUuid = String(uuid || '').replace(/-/g, '') || '00000000000030008000000000000000';
  const texturesObj = {
    timestamp: Date.now(),
    profileId: cleanUuid,
    profileName: username || 'Player',
    signatureRequired: true,
    textures: textures || {}
  };
  const valueB64 = Buffer.from(JSON.stringify(texturesObj), 'utf8').toString('base64');
  const { privateKey } = getRsaKeyPair();
  const signer = crypto.createSign('RSA-SHA1');
  signer.update(valueB64);
  const signature = signer.sign(privateKey, 'base64');

  return {
    id: cleanUuid,
    name: username || 'Player',
    properties: [
      {
        name: 'textures',
        value: valueB64,
        signature
      }
    ]
  };
}

function buildSignedProfileJson({ uuid, username, baseUrl, hasSkin, skinModel, hasCape }) {
  const textures = {};
  if (hasSkin) {
    textures.SKIN = {
      url: `${baseUrl}/textures/skin.png`,
      ...(skinModel === 'slim' ? { metadata: { model: 'slim' } } : {})
    };
  }
  if (hasCape) {
    textures.CAPE = {
      url: `${baseUrl}/textures/cape.png`
    };
  }
  return signTexturesProfile({ uuid, username, textures });
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      if (raw.length < 65536) raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '[]'));
      } catch {
        resolve([]);
      }
    });
    req.on('error', () => resolve([]));
  });
}

function startLocalSkinServer({ uuid, username, skinPngBuf, skinModel, capePngBuf }) {
  return new Promise((resolve, reject) => {
    const { publicKey } = getRsaKeyPair();
    const hasSkin = Boolean(skinPngBuf && skinPngBuf.length > 0);
    const hasCape = Boolean(capePngBuf && capePngBuf.length > 0);
    const selfUuidClean = String(uuid || '').replace(/-/g, '').toLowerCase() || '00000000000030008000000000000000';
    const selfName = String(username || 'Player');
    const selfNameLower = selfName.toLowerCase();
    let port = 0;

    const handleAsync = async (req, res) => {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      const p = reqUrl.pathname;
      const baseUrl = `http://127.0.0.1:${port}`;

      if (p === '/' || p === '') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(
          JSON.stringify({
            meta: {
              serverName: 'Reit',
              implementationName: 'reit-yggdrasil',
              implementationVersion: '1.2.0',
              'feature.non_email_login': true
            },
            skinDomains: [
              '127.0.0.1',
              'localhost',
              'textures.minecraft.net',
              '.minecraft.net',
              '.mojang.com',
              'ely.by',
              'skinsystem.ely.by',
              '.ely.by'
            ],
            signaturePublickey: publicKey
          })
        );
        return;
      }

      if (p === '/textures/skin.png' && hasSkin) {
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': skinPngBuf.length,
          'Cache-Control': 'no-cache'
        });
        res.end(skinPngBuf);
        return;
      }

      if (p === '/textures/cape.png' && hasCape) {
        res.writeHead(200, {
          'Content-Type': 'image/png',
          'Content-Length': capePngBuf.length,
          'Cache-Control': 'no-cache'
        });
        res.end(capePngBuf);
        return;
      }

      // Legacy Minecraft 1.0 - 1.7.5 HTTP skin & cloak endpoints (both direct and via -Dhttp.proxyHost)
      if (/^\/MinecraftSkins\/([^/]+)\.png$/i.test(p)) {
        const targetUser = decodeURIComponent(p.match(/^\/MinecraftSkins\/([^/]+)\.png$/i)[1] || '').trim();
        let outBuf = targetUser.toLowerCase() === selfNameLower && hasSkin ? skinPngBuf : null;
        if (!outBuf && targetUser) {
          outBuf = await fetchPlayerSkinPngByName(targetUser);
        }
        if (outBuf && outBuf.length > 0) {
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': outBuf.length,
            'Cache-Control': 'no-cache'
          });
          res.end(outBuf);
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      if (/^\/MinecraftCloaks\/([^/]+)\.png$/i.test(p)) {
        const targetUser = decodeURIComponent(p.match(/^\/MinecraftCloaks\/([^/]+)\.png$/i)[1] || '').trim();
        if (targetUser.toLowerCase() === selfNameLower && hasCape) {
          res.writeHead(200, {
            'Content-Type': 'image/png',
            'Content-Length': capePngBuf.length,
            'Cache-Control': 'no-cache'
          });
          res.end(capePngBuf);
          return;
        }
        const remote = targetUser ? await resolveExternalPlayerTextures({ username: targetUser }) : null;
        const capeUrl = remote?.textures?.CAPE?.url;
        if (capeUrl) {
          try {
            const cr = await httpsGetBuffer(capeUrl);
            if (cr.status === 200 && cr.body.length > 64) {
              res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': cr.body.length });
              res.end(cr.body);
              return;
            }
          } catch {}
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // If accessed via -Dhttp.proxyHost for non-skin plain HTTP requests on legacy MC, forward cleanly
      if (
        req.url &&
        /^http:\/\//i.test(req.url) &&
        !/^(127\.0\.0\.1|localhost)$/i.test(reqUrl.hostname) &&
        !security.isPrivateOrLocalHostname(reqUrl.hostname)
      ) {
        try {
          const proxied = await new Promise((resolveProxy, rejectProxy) => {
            const preq = http.request(
              req.url,
              { method: req.method, headers: { ...req.headers, host: reqUrl.host }, timeout: 6000 },
              (pres) => {
                const chunks = [];
                let total = 0;
                pres.on('data', (c) => {
                  total += c.length;
                  if (total > 2 * 1024 * 1024) {
                    preq.destroy(new Error('Proxy response too large'));
                    return;
                  }
                  chunks.push(c);
                });
                pres.on('end', () => resolveProxy({ status: pres.statusCode || 200, headers: pres.headers, body: Buffer.concat(chunks) }));
              }
            );
            preq.on('timeout', () => preq.destroy(new Error('Proxy timeout')));
            preq.on('error', rejectProxy);
            req.pipe(preq);
          });
          const outHeaders = { ...proxied.headers };
          delete outHeaders['transfer-encoding'];
          delete outHeaders['Transfer-Encoding'];
          outHeaders['content-length'] = String(proxied.body.length);
          res.writeHead(proxied.status, outHeaders);
          res.end(proxied.body);
          return;
        } catch {
          res.writeHead(502);
          res.end();
          return;
        }
      }

      if (p.startsWith('/sessionserver/session/minecraft/profile/')) {
        const rawTarget = decodeURIComponent(p.slice('/sessionserver/session/minecraft/profile/'.length)).split('/')[0];
        const targetUuid = rawTarget.replace(/-/g, '').toLowerCase();
        if (!targetUuid || targetUuid === selfUuidClean) {
          if (hasSkin || hasCape) {
            const prof = buildSignedProfileJson({
              uuid: selfUuidClean,
              username: selfName,
              baseUrl,
              hasSkin,
              skinModel,
              hasCape
            });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(prof));
            return;
          }
          const remoteSelf = await resolveExternalPlayerTextures({ uuid: targetUuid, username: selfName });
          const prof = signTexturesProfile({
            uuid: selfUuidClean,
            username: selfName,
            textures: remoteSelf?.textures || {}
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(prof));
          return;
        }
        const remote = await resolveExternalPlayerTextures({ uuid: targetUuid });
        if (remote) {
          const prof = signTexturesProfile({
            uuid: targetUuid,
            username: remote.name || 'Player',
            textures: remote.textures || {}
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(prof));
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (p === '/sessionserver/session/minecraft/hasJoined') {
        const qName = String(reqUrl.searchParams.get('username') || '').trim();
        if (!qName || qName.toLowerCase() === selfNameLower) {
          if (hasSkin || hasCape) {
            const prof = buildSignedProfileJson({
              uuid: selfUuidClean,
              username: qName || selfName,
              baseUrl,
              hasSkin,
              skinModel,
              hasCape
            });
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify(prof));
            return;
          }
        }
        const remote = await resolveExternalPlayerTextures({ username: qName });
        if (remote) {
          const prof = signTexturesProfile({
            uuid: remote.id || selfUuidClean,
            username: remote.name || qName,
            textures: remote.textures || {}
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(prof));
          return;
        }
        res.writeHead(204);
        res.end();
        return;
      }

      if (p.startsWith('/minecraftservices/minecraft/profile/lookup/name/')) {
        const qName = decodeURIComponent(p.slice('/minecraftservices/minecraft/profile/lookup/name/'.length)).split('/')[0];
        if (qName.toLowerCase() === selfNameLower) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ id: selfUuidClean, name: selfName }));
          return;
        }
        const remote = await resolveExternalPlayerTextures({ username: qName });
        if (remote?.id) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ id: remote.id, name: remote.name || qName }));
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      if (p === '/sessionserver/session/minecraft/join' && req.method === 'POST') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (
        (p === '/api/profiles/minecraft' || p === '/minecraftservices/minecraft/profile/lookup/bulk/byname') &&
        req.method === 'POST'
      ) {
        const names = await readJsonBody(req);
        const list = Array.isArray(names) ? names.map((x) => String(x || '').trim()).filter(Boolean) : [];
        if (list.length === 0) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify([{ id: selfUuidClean, name: selfName }]));
          return;
        }
        const results = [];
        for (const qName of list.slice(0, 10)) {
          if (qName.toLowerCase() === selfNameLower) {
            results.push({ id: selfUuidClean, name: selfName });
          } else {
            const remote = await resolveExternalPlayerTextures({ username: qName });
            if (remote?.id) results.push({ id: remote.id, name: remote.name || qName });
          }
        }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(results));
        return;
      }

      res.writeHead(404);
      res.end();
    };

    const net = require('net');
    const server = http.createServer((req, res) => {
      handleAsync(req, res).catch(() => {
        try {
          res.writeHead(500);
          res.end();
        } catch {
          // ignore
        }
      });
    });

    const connectSockets = new Set();
    server.on('connect', (req, clientSocket, head) => {
      const targetStr = String(req.url || '');
      const lastColon = targetStr.lastIndexOf(':');
      const host = (lastColon > 0 ? targetStr.slice(0, lastColon) : targetStr).replace(/^\[|\]$/g, '').trim();
      const targetPort = (lastColon > 0 ? Number(targetStr.slice(lastColon + 1)) : 443) || 443;
      if (!host || security.isPrivateOrLocalHostname(host) || targetPort < 1 || targetPort > 65535) {
        try {
          clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          clientSocket.destroy();
        } catch {}
        return;
      }
      connectSockets.add(clientSocket);
      const untrack = (s) => connectSockets.delete(s);
      clientSocket.once('close', () => untrack(clientSocket));
      const srvSocket = net.connect(targetPort, host, () => {
        connectSockets.add(srvSocket);
        srvSocket.once('close', () => untrack(srvSocket));
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head && head.length) srvSocket.write(head);
        srvSocket.pipe(clientSocket);
        clientSocket.pipe(srvSocket);
      });
      srvSocket.setTimeout(30000, () => {
        try { srvSocket.destroy(); } catch {}
        try { clientSocket.destroy(); } catch {}
      });
      clientSocket.setTimeout(30000, () => {
        try { clientSocket.destroy(); } catch {}
        try { srvSocket.destroy(); } catch {}
      });
      srvSocket.on('error', () => {
        try { clientSocket.destroy(); } catch {}
      });
      clientSocket.on('error', () => {
        try { srvSocket.destroy(); } catch {}
      });
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      port = server.address().port;
      resolve({
        port,
        url: `http://127.0.0.1:${port}`,
        close: () => {
          try {
            for (const s of connectSockets) {
              try { s.destroy(); } catch {}
            }
            connectSockets.clear();
            server.closeAllConnections?.();
            server.close();
          } catch {
            // ignore
          }
        }
      });
    });
  });
}

function writeSkinCapeResourcePack({ instanceRoot, skinPngBuf, capePngBuf }) {
  if ((!skinPngBuf || skinPngBuf.length === 0) && (!capePngBuf || capePngBuf.length === 0)) {
    return false;
  }

  const packName = 'reit-skin-cape-pack';
  const packDir = path.join(instanceRoot, 'resourcepacks', packName);
  fs.mkdirSync(packDir, { recursive: true });

  fs.writeFileSync(
    path.join(packDir, 'pack.mcmeta'),
    JSON.stringify(
      {
        pack: {
          pack_format: 34,
          supported_formats: [1, 99],
          min_format: 1,
          max_format: 99,
          description: 'Reit Launcher Custom Skin & Cape'
        }
      },
      null,
      2
    ),
    'utf8'
  );

  const texEntityRoot = path.join(packDir, 'assets', 'minecraft', 'textures', 'entity');
  fs.mkdirSync(texEntityRoot, { recursive: true });

  const playerNames = ['steve', 'alex', 'ari', 'efe', 'kai', 'makena', 'noor', 'sunny', 'zuri'];
  const skinTargets = [
    path.join(texEntityRoot, 'steve.png'),
    path.join(texEntityRoot, 'alex.png'),
    ...['wide', 'slim'].flatMap((modelDir) =>
      playerNames.map((pname) => path.join(texEntityRoot, 'player', modelDir, `${pname}.png`))
    )
  ];

  if (skinPngBuf && skinPngBuf.length > 0) {
    fs.writeFileSync(path.join(texEntityRoot, 'steve.png'), skinPngBuf);
    fs.writeFileSync(path.join(texEntityRoot, 'alex.png'), skinPngBuf);
    for (const modelDir of ['wide', 'slim']) {
      const targetDir = path.join(texEntityRoot, 'player', modelDir);
      fs.mkdirSync(targetDir, { recursive: true });
      for (const pname of playerNames) {
        fs.writeFileSync(path.join(targetDir, `${pname}.png`), skinPngBuf);
      }
    }
  } else {
    for (const p of skinTargets) {
      try { if (fs.existsSync(p)) fs.rmSync(p, { force: true }); } catch {}
    }
  }

  const elytraTargets = [
    path.join(texEntityRoot, 'elytra.png'),
    path.join(texEntityRoot, 'equipment', 'wings', 'elytra.png')
  ];
  // Never replace player elytras with cape PNGs (cape UV 0..21x0..16 leaves elytra wing UV 22..46x0..22 transparent!)
  for (const ep of elytraTargets) {
    try { if (fs.existsSync(ep)) fs.rmSync(ep, { force: true }); } catch {}
  }

  // Ensure pack is enabled in options.txt
  const optionsPath = path.join(instanceRoot, 'options.txt');
  const entryToken = `"file/${packName}"`;
  let lines = [];
  if (fs.existsSync(optionsPath)) {
    lines = fs.readFileSync(optionsPath, 'utf8').split(/\r?\n/);
  }

  let updated = false;
  lines = lines.map((line) => {
    if (line.startsWith('resourcePacks:')) {
      updated = true;
      const rawArr = line.slice('resourcePacks:'.length).trim();
      try {
        const parsed = JSON.parse(rawArr);
        if (Array.isArray(parsed)) {
          const filtered = parsed.filter((x) => x !== `file/${packName}`);
          filtered.push(`file/${packName}`);
          return `resourcePacks:${JSON.stringify(filtered)}`;
        }
      } catch {
        // fallback below
      }
      if (line.includes(entryToken)) return line;
      if (rawArr.endsWith(']')) {
        const inner = rawArr.slice(0, -1).trim();
        return `resourcePacks:${inner === '[' ? `[${entryToken}]` : `${inner},${entryToken}]`}`;
      }
      return `resourcePacks:["vanilla",${entryToken}]`;
    }
    return line;
  });

  if (!updated) {
    lines.push(`resourcePacks:["vanilla",${entryToken}]`);
  }

  fs.writeFileSync(optionsPath, lines.filter((l, idx) => idx < lines.length - 1 || l !== '').join('\n') + '\n', 'utf8');
  return true;
}

function clearSkinCapeResourcePack({ instanceRoot }) {
  const packName = 'reit-skin-cape-pack';
  const packDir = path.join(instanceRoot, 'resourcepacks', packName);
  if (fs.existsSync(packDir)) {
    fs.rmSync(packDir, { recursive: true, force: true });
  }
  const optionsPath = path.join(instanceRoot, 'options.txt');
  if (!fs.existsSync(optionsPath)) return;
  let lines = fs.readFileSync(optionsPath, 'utf8').split(/\r?\n/);
  lines = lines.map((line) => {
    if (line.startsWith('resourcePacks:')) {
      try {
        const parsed = JSON.parse(line.slice('resourcePacks:'.length).trim());
        if (Array.isArray(parsed)) {
          return `resourcePacks:${JSON.stringify(parsed.filter((x) => x !== `file/${packName}`))}`;
        }
      } catch {
        // ignore parse failure
      }
    }
    return line;
  });
  fs.writeFileSync(optionsPath, lines.filter((l, idx) => idx < lines.length - 1 || l !== '').join('\n') + '\n', 'utf8');
}

module.exports = {
  startLocalSkinServer,
  writeSkinCapeResourcePack,
  clearSkinCapeResourcePack,
  renderPresetCapePngBuffer,
  publishSkinViaMineSkin,
  fetchElyBySkinPng,
  fetchPlayerSkinPngByName
};
