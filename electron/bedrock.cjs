const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { shell } = require('electron');
const security = require('./security.cjs');

const FALLBACK_BEDROCK_VERSIONS = [
  { id: '1.26.7003.0', uuid: '', type: 'release' },
  { id: '1.21.114.1', uuid: '3738c248-0603-4560-abf4-fdd66e7cd852', type: 'release' },
  { id: '1.21.111.1', uuid: '85aed8c1-14a5-4f3f-8a66-66e86c29e588', type: 'release' },
  { id: '1.21.120.20', uuid: 'c1872dc3-ddf8-4a91-844b-8dca1b681324', type: 'preview' },
  { id: '1.20.81.1', uuid: '', type: 'release' },
  { id: '1.19.83.1', uuid: '', type: 'release' },
  { id: '1.18.31.4', uuid: '', type: 'release' },
  { id: '1.16.221.1', uuid: '', type: 'release' },
  { id: '1.14.60.5', uuid: '', type: 'release' },
  { id: '1.12.1.1', uuid: '', type: 'release' },
  { id: '1.8.0.24', uuid: '', type: 'release' },
  { id: '1.5.3.0', uuid: '', type: 'release' },
  { id: '1.2.13.6', uuid: '', type: 'release' },
  { id: '1.0.0.16', uuid: '', type: 'release' },
  { id: '0.13.0.0', uuid: '985D1EE4-0E9D-49DE-9A99-E208ADC08D0C', type: 'release' }
];

let cachedBedrockVersions = null;

function fetchBedrockVersions() {
  if (Array.isArray(cachedBedrockVersions) && cachedBedrockVersions.length > 20) {
    return Promise.resolve(cachedBedrockVersions);
  }
  return new Promise((resolve) => {
    https
      .get(
        'https://raw.githubusercontent.com/ddf8196/mc-w10-versiondb/master/versions.json.min',
        { headers: { 'User-Agent': 'ReitLauncher/1.2.0' }, timeout: 9000 },
        (res) => {
          if (res.statusCode !== 200) {
            resolve(FALLBACK_BEDROCK_VERSIONS);
            return;
          }
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            try {
              const arr = JSON.parse(raw);
              if (!Array.isArray(arr) || arr.length === 0) {
                resolve(FALLBACK_BEDROCK_VERSIONS);
                return;
              }
              const parsed = arr
                .filter((row) => Array.isArray(row) && typeof row[0] === 'string')
                .map(([ver, uuid, code]) => ({
                  id: String(ver),
                  uuid: String(uuid || ''),
                  type: Number(code) === 2 ? 'preview' : Number(code) === 1 ? 'beta' : 'release'
                }))
                .reverse();
              cachedBedrockVersions = parsed;
              resolve(parsed);
            } catch {
              resolve(FALLBACK_BEDROCK_VERSIONS);
            }
          });
        }
      )
      .on('timeout', function () {
        this.destroy();
        resolve(FALLBACK_BEDROCK_VERSIONS);
      })
      .on('error', () => resolve(FALLBACK_BEDROCK_VERSIONS));
  });
}

/**
 * Inspect installed legitimate Windows Store / Xbox Games Bedrock packages without altering DRM/licensing.
 */
function getBedrockStatus() {
  return new Promise((resolve) => {
    const localAppData = process.env.LOCALAPPDATA || '';
    const comMojangPath = path.join(
      localAppData,
      'Packages',
      'Microsoft.MinecraftUWP_8wekyb3d8bbwe',
      'LocalState',
      'games',
      'com.mojang'
    );
    const xboxExe = 'C:\\XboxGames\\Minecraft for Windows\\Content\\Minecraft.Windows.exe';
    const hasXboxGdk = fs.existsSync(xboxExe);

    if (process.platform !== 'win32') {
      resolve({
        installed: false,
        version: '',
        previewInstalled: false,
        previewVersion: '',
        xboxExePath: '',
        comMojangPath,
        note: 'Bedrock Edition on Windows requires Windows 10/11'
      });
      return;
    }

    const psCmd =
      "Get-AppxPackage '*Minecraft*' | Select-Object Name,Version | ConvertTo-Json -Compress";
    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
      { timeout: 6000, windowsHide: true },
      (err, stdout) => {
        if (err) {
          resolve({
            installed: hasXboxGdk,
            version: hasXboxGdk ? 'Xbox GDK' : '',
            previewInstalled: false,
            previewVersion: '',
            xboxExePath: hasXboxGdk ? xboxExe : '',
            comMojangPath
          });
          return;
        }
        try {
          const raw = String(stdout || '').trim();
          const parsed = raw ? JSON.parse(raw) : [];
          const list = Array.isArray(parsed) ? parsed : [parsed];
          const rel = list.find((x) => x && (x.Name === 'Microsoft.MinecraftUWP' || x.Name === 'Microsoft.MinecraftforWindows'));
          const prev = list.find((x) => x && x.Name === 'Microsoft.MinecraftWindowsBeta');
          resolve({
            installed: Boolean(rel) || hasXboxGdk,
            version: rel?.Version || (hasXboxGdk ? 'Xbox GDK' : ''),
            previewInstalled: Boolean(prev),
            previewVersion: prev?.Version || '',
            xboxExePath: hasXboxGdk ? xboxExe : '',
            comMojangPath,
            comMojangExists: fs.existsSync(comMojangPath)
          });
        } catch {
          resolve({
            installed: hasXboxGdk,
            version: hasXboxGdk ? 'Xbox GDK' : '',
            previewInstalled: false,
            previewVersion: '',
            xboxExePath: hasXboxGdk ? xboxExe : '',
            comMojangPath
          });
        }
      }
    );
  });
}

function queryFe3StorePackageUrl(updateUuid) {
  return new Promise((resolve, reject) => {
    const cleanUuid = String(updateUuid || '').trim();
    if (!/^[a-f0-9-]{36}$/i.test(cleanUuid)) {
      reject(new Error('Некорректный UUID версии Microsoft Store'));
      return;
    }
    const created = new Date().toISOString();
    const expires = new Date(Date.now() + 300000).toISOString();
    const soap = `<?xml version="1.0" encoding="utf-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:u="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">
  <s:Header>
    <a:Action s:mustUnderstand="1">http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService/GetExtendedUpdateInfo2</a:Action>
    <a:MessageID>urn:uuid:${crypto.randomUUID()}</a:MessageID>
    <a:To s:mustUnderstand="1">https://fe3.delivery.mp.microsoft.com/ClientWebService/client.asmx/secured</a:To>
    <o:Security s:mustUnderstand="1" xmlns:o="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
      <u:Timestamp u:Id="_0"><u:Created>${created}</u:Created><u:Expires>${expires}</u:Expires></u:Timestamp>
      <wuws:WindowsUpdateTicketsToken wsu:id="ClientMSA" xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd" xmlns:wuws="http://schemas.microsoft.com/msus/2014/10/WindowsUpdateAuthorization">
        <TicketType Name="MSA" Version="1.0" Policy="MBI_SSL"><User></User></TicketType>
      </wuws:WindowsUpdateTicketsToken>
    </o:Security>
  </s:Header>
  <s:Body>
    <GetExtendedUpdateInfo2 xmlns="http://www.microsoft.com/SoftwareDistribution/Server/ClientWebService">
      <updateIDs><UpdateIdentity><UpdateID>${cleanUuid}</UpdateID><RevisionNumber>1</RevisionNumber></UpdateIdentity></updateIDs>
      <infoTypes><XmlUpdateFragmentType>FileUrl</XmlUpdateFragmentType></infoTypes>
      <deviceAttributes>E:BranchReadinessLevel=CBB&amp;DchuNvidiaGrfxExists=1&amp;ProcessorIdentifier=Intel64%20Family%206%20Model%2063%20Stepping%202&amp;CurrentBranch=rs4_release&amp;DataVer_RS5=1945&amp;FlightRing=Retail&amp;AttrDataVer=57&amp;InstallLanguage=en-US&amp;DchuAmdGrfxExists=1&amp;OSUILocale=en-US&amp;InstallationType=Client&amp;FlightingBranchName=&amp;OSSkuId=48&amp;App=WU&amp;InstallDate=1529700913&amp;ProcessorManufacturer=GenuineIntel&amp;AppVer=10.0.17134.471&amp;OSArchitecture=AMD64&amp;UpdateManagementGroup=2&amp;IsDeviceRetailDemo=0&amp;HidOverGattPresent=0&amp;IsFlightingEnabled=0&amp;DchuIntelGrfxExists=1&amp;TelemetryLevel=1&amp;DefaultUserRegion=244&amp;DeferFeatureUpdatePeriodInDays=365&amp;Bios=Unknown&amp;WuClientVer=10.0.17134.471&amp;PausedFeatureStatus=1&amp;Free=gt-64GB&amp;OSVersion=10.0.17134.472&amp;DeviceFamily=Windows.Desktop</deviceAttributes>
    </GetExtendedUpdateInfo2>
  </s:Body>
</s:Envelope>`;

    // Standard TLS verification (rejectUnauthorized: true) — never bypass certificate chain/expiry checks
    const req = https.request(
      'https://fe3.delivery.mp.microsoft.com/ClientWebService/client.asmx/secured',
      {
        method: 'POST',
        family: 4,
        rejectUnauthorized: true,
        headers: {
          'Content-Type': 'application/soap+xml; charset=utf-8',
          'Content-Length': Buffer.byteLength(soap)
        },
        timeout: 12000
      },
      (res) => {
        let body = '';
        res.on('data', (c) => {
          if (body.length < 4 * 1024 * 1024) body += c;
        });
        res.on('end', () => {
          const urls = [...body.matchAll(/<Url>(https?:\/\/[^<]+)<\/Url>/gi)]
            .map((m) => m[1].replace(/&amp;/g, '&'))
            .filter((u) => {
              try {
                const pu = new URL(u);
                const h = pu.hostname.toLowerCase();
                return (
                  h.endsWith('.dl.delivery.mp.microsoft.com') ||
                  h.endsWith('.delivery.mp.microsoft.com') ||
                  h.endsWith('.windowsupdate.com') ||
                  h.endsWith('.microsoft.com')
                );
              } catch {
                return false;
              }
            });
          const best = urls.find((u) => u.includes('tlu.dl.delivery.mp.microsoft.com')) || urls[0];
          if (!best) {
            reject(new Error('Microsoft Store не выдал доверенную ссылку для этой версии'));
            return;
          }
          resolve(best);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('FE3 request timeout')));
    req.on('error', reject);
    req.write(soap);
    req.end();
  });
}

function downloadAppxStream(url, destPath, sendProgress, redirects = 4) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      const candidate = new URL(String(url || '').trim());
      const host = candidate.hostname.toLowerCase();
      const isMsCdn =
        host.endsWith('.dl.delivery.mp.microsoft.com') ||
        host.endsWith('.delivery.mp.microsoft.com') ||
        host.endsWith('.windowsupdate.com');
      if (candidate.protocol === 'http:' && isMsCdn) {
        parsed = candidate;
      } else {
        parsed = security.assertSafeHttpUrl(url);
        if (!isMsCdn && !host.endsWith('.microsoft.com')) {
          throw new Error(`Untrusted Bedrock download host: ${host}`);
        }
      }
    } catch (err) {
      reject(err);
      return;
    }
    const partPath = `${destPath}.part-${process.pid}-${Date.now()}`;
    const cleanupPart = () => {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {}
    };
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    let file = null;
    let settled = false;
    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (file && !file.closed) {
        file.once('close', cleanupPart);
        try { file.destroy(); } catch { cleanupPart(); }
      } else {
        cleanupPart();
      }
      reject(err);
    };
    const reqClient = parsed.protocol === 'http:' ? http : https;
    const req = reqClient
      .get(parsed.toString(), { headers: { 'User-Agent': 'Microsoft-Delivery-Optimization/10.0' }, timeout: 30000 }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          if (redirects <= 0) {
            fail(new Error('Too many redirects downloading Bedrock package'));
            return;
          }
          let nextUrl;
          try {
            nextUrl = new URL(res.headers.location, parsed).toString();
          } catch (e) {
            fail(e);
            return;
          }
          settled = true;
          downloadAppxStream(nextUrl, destPath, sendProgress, redirects - 1).then(resolve, reject);
          return;
        }
        if (res.statusCode >= 400) {
          res.resume();
          fail(new Error(`HTTP ${res.statusCode} при загрузке пакета Bedrock`));
          return;
        }
        const total = parseInt(res.headers['content-length'] || '0', 10);
        let downloaded = 0;
        file = fs.createWriteStream(partPath);
        res.on('data', (chunk) => {
          downloaded += chunk.length;
          if (sendProgress && total > 0) {
            sendProgress({ task: downloaded, total, type: 'bedrock-appx' });
          }
        });
        res.on('aborted', () => fail(new Error('Загрузка пакета Bedrock прервана')));
        res.on('close', () => {
          if (!settled && !res.complete) {
            fail(new Error('Обрыв соединения при загрузке пакета Bedrock'));
          }
        });
        res.on('error', fail);
        res.pipe(file);
        file.on('finish', () => {
          if (settled) return;
          file.close(() => {
            if (settled) return;
            if (!res.complete || (total > 0 && downloaded !== total)) {
              settled = true;
              cleanupPart();
              reject(new Error('Неполная загрузка пакета Bedrock'));
              return;
            }
            try {
              settled = true;
              fs.renameSync(partPath, destPath);
              resolve(destPath);
            } catch (err) {
              cleanupPart();
              reject(err);
            }
          });
        });
        file.on('error', fail);
      });
    req.on('timeout', () => req.destroy(new Error('Таймаут загрузки пакета Bedrock')));
    req.on('error', fail);
  });
}

async function installOfficialBedrockVersion({ versionId, uuid, gameDir, sendLog, sendProgress }) {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Установка Bedrock доступна только на Windows 10/11' };
  }
  const safeVer = String(versionId || 'latest').replace(/[^0-9a-zA-Z._-]/g, '_');
  const pkgDir = path.join(gameDir || process.env.APPDATA || '.', 'bedrock-packages');
  const appxPath = path.join(pkgDir, `Minecraft-Bedrock-${safeVer}.appx`);

  if (!fs.existsSync(appxPath)) {
    if (!uuid) {
      return { ok: false, error: 'У выбранной версии нет UpdateID Microsoft Store' };
    }
    sendLog?.('INFO', `[Bedrock] Запрос официального пакета ${safeVer} у Microsoft Store…`);
    const dlUrl = await queryFe3StorePackageUrl(uuid);
    sendLog?.('INFO', `[Bedrock] Скачивание официального .appx (${safeVer})…`);
    await downloadAppxStream(dlUrl, appxPath, sendProgress);
  }

  sendLog?.('INFO', `[Bedrock] Регистрация официального пакета ${safeVer} в Windows (Add-AppxPackage)…`);
  return new Promise((resolve) => {
    const escaped = appxPath.replace(/'/g, "''");
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Add-AppxPackage -Path '${escaped}' -ForceApplicationShutdown`
      ],
      { timeout: 120000, windowsHide: true },
      (err, _stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            error: `Add-AppxPackage не удалось: ${String(stderr || err.message).trim().slice(0, 260)}`
          });
          return;
        }
        sendLog?.('INFO', `[Bedrock] Версия ${safeVer} успешно установлена из Microsoft Store!`);
        resolve({ ok: true, version: safeVer, appxPath });
      }
    );
  });
}

async function launchBedrock({ channel = 'release', mode = 'official', customExePath = '', serverAddress = '' } = {}) {
  if (process.platform !== 'win32') {
    return { ok: false, error: 'Minecraft Bedrock for Windows requires Windows 10/11' };
  }

  if (mode === 'custom') {
    const cleanExe = String(customExePath || '').trim();
    if (!cleanExe || /^(\\\\|\/\/)/.test(cleanExe) || !/\.exe$/i.test(cleanExe) || !fs.existsSync(cleanExe)) {
      return {
        ok: false,
        error: 'Укажите существующий .exe файл вашего локального клиента или лаунчера Bedrock в настройках профиля.'
      };
    }
    const ch = spawn(cleanExe, [], {
      cwd: path.dirname(cleanExe),
      windowsHide: false,
      detached: true,
      stdio: 'ignore'
    });
    ch.on('error', () => {});
    ch.unref();
    return { ok: true, mode: 'custom', exePath: cleanExe, detachedHandoff: true };
  }

  if (serverAddress && /^[^/\s:@]+(:\d+)?$/.test(serverAddress)) {
    const [host, port = '19132'] = serverAddress.split(':');
    const scheme = channel === 'preview' ? 'minecraft-preview' : 'minecraft';
    const uri = `${scheme}://?addExternalServer=${encodeURIComponent('Reit Server')}|${encodeURIComponent(host)}:${encodeURIComponent(port)}`;
    await shell.openExternal(uri);
    return { ok: true, launchedUri: uri, detachedHandoff: true };
  }

  const xboxExe = 'C:\\XboxGames\\Minecraft for Windows\\Content\\Minecraft.Windows.exe';
  if (channel === 'release' && fs.existsSync(xboxExe)) {
    const child = spawn(xboxExe, [], {
      cwd: path.dirname(xboxExe),
      windowsHide: false,
      detached: true,
      stdio: 'ignore'
    });
    child.on('error', () => {});
    child.unref();
    return { ok: true, channel, exePath: xboxExe, detachedHandoff: true };
  }

  const aumid =
    channel === 'preview'
      ? 'shell:AppsFolder\\Microsoft.MinecraftWindowsBeta_8wekyb3d8bbwe!App'
      : 'shell:AppsFolder\\Microsoft.MinecraftUWP_8wekyb3d8bbwe!App';
  const child = spawn('explorer.exe', [aumid], { windowsHide: true, detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
  return { ok: true, channel, aumid, detachedHandoff: true };
}

module.exports = {
  fetchBedrockVersions,
  getBedrockStatus,
  installOfficialBedrockVersion,
  launchBedrock
};
