const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const releaseDir = path.join(root, 'release');
const unpackedDir = path.join(releaseDir, 'win-unpacked');
const csFile = path.join(root, 'build', 'installer', 'ReitSetup.cs');
const iconFile = path.join(root, 'build', 'icon.ico');
const stubExe = path.join(releaseDir, 'ReitSetupStub.exe');
const buildMetaCs = path.join(releaseDir, 'ReitBuildMeta.cs');
const fontResFile = path.join(releaseDir, 'ReitSetupStub.g.resources');
const fontsDir = path.join(root, 'build', 'installer', 'fonts');
const payloadZip = path.join(releaseDir, 'ReitPayload.zip');
const finalSetupExe = path.join(releaseDir, 'ReitLauncher-Setup.exe');

if (!fs.existsSync(unpackedDir)) {
  throw new Error(`Missing unpacked app folder: ${unpackedDir}. Run electron-builder --win dir first.`);
}

// Keep unpacked runtime footprint under 300 MB by pruning unused Chromium notices and non-launcher locales
for (const docName of ['LICENSES.chromium.html', 'LICENSE.electron.txt']) {
  const docPath = path.join(unpackedDir, docName);
  if (fs.existsSync(docPath)) {
    try { fs.unlinkSync(docPath); } catch {}
  }
}
const localesDir = path.join(unpackedDir, 'locales');
if (fs.existsSync(localesDir)) {
  const keepLocales = new Set(['en-US.pak', 'ru.pak', 'uk.pak', 'de.pak', 'pl.pak', 'es.pak', 'fr.pak', 'tr.pak', 'pt-PT.pak', 'zh-CN.pak']);
  for (const file of fs.readdirSync(localesDir)) {
    if (!keepLocales.has(file)) {
      try { fs.unlinkSync(path.join(localesDir, file)); } catch {}
    }
  }
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const appVersion = String(pkg.version || '1.0.0').replace(/[^0-9A-Za-z._-]/g, '');
const asarPath = path.join(unpackedDir, 'resources', 'app.asar');
const exePath = path.join(unpackedDir, 'Reit Launcher.exe');
const hasher = crypto.createHash('sha256');
hasher.update(appVersion);
if (fs.existsSync(asarPath)) hasher.update(fs.readFileSync(asarPath));
else if (fs.existsSync(exePath)) hasher.update(fs.readFileSync(exePath));
const buildId = hasher.digest('hex').slice(0, 12);
const buildStamp = Math.floor(Date.now() / 1000);

fs.writeFileSync(
  buildMetaCs,
  `namespace ReitInstaller {\n  public static class BuildMeta {\n    public const string Version = "${appVersion}";\n    public const string BuildId = "${buildId}";\n    public const long BuildStamp = ${buildStamp}L;\n  }\n}\n`,
  'utf8'
);

const fwDir = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319';
const cscExe = path.join(fwDir, 'csc.exe');
const wpfDir = path.join(fwDir, 'WPF');
if (!fs.existsSync(cscExe)) {
  throw new Error('.NET Framework csc.exe not found at ' + cscExe);
}

console.log('[Setup] Packing embedded Inter fonts (.g.resources)…');
if (fs.existsSync(fontResFile)) fs.rmSync(fontResFile, { force: true });
const packFontsPs = `
Add-Type -AssemblyName System.Windows.Forms
$rw = New-Object System.Resources.ResourceWriter('${fontResFile.replace(/'/g, "''")}')
$streams = @()
foreach ($name in @('Inter-Regular.otf','Inter-Medium.otf','Inter-SemiBold.otf','Inter-Bold.otf','InterDisplay-SemiBold.otf','InterDisplay-Bold.otf','Inter-Regular.ttf','Inter-Medium.ttf','Inter-SemiBold.ttf','Inter-Bold.ttf')) {
  $p = Join-Path '${fontsDir.replace(/'/g, "''")}' $name
  if (Test-Path $p) {
    $bytes = [System.IO.File]::ReadAllBytes($p)
    $ms = New-Object System.IO.MemoryStream(,$bytes)
    $streams += $ms
    $rw.AddResource('fonts/' + $name.ToLowerInvariant(), $ms)
  }
}
$rw.Generate()
$rw.Close()
foreach ($s in $streams) { $s.Dispose() }
`;
execFileSync('powershell.exe', ['-NoProfile', '-Command', packFontsPs], { stdio: 'inherit' });

console.log('[Setup] Compiling native WPF ReitSetupStub.exe…');
execFileSync(
  cscExe,
  [
    '/nologo',
    '/optimize+',
    '/target:winexe',
    '/platform:x64',
    `/win32icon:${iconFile}`,
    `/resource:${fontResFile}`,
    `/out:${stubExe}`,
    `/r:${path.join(wpfDir, 'PresentationCore.dll')}`,
    `/r:${path.join(wpfDir, 'PresentationFramework.dll')}`,
    `/r:${path.join(wpfDir, 'WindowsBase.dll')}`,
    `/r:${path.join(fwDir, 'System.Xaml.dll')}`,
    `/r:${path.join(fwDir, 'System.dll')}`,
    `/r:${path.join(fwDir, 'System.Core.dll')}`,
    `/r:${path.join(fwDir, 'System.IO.Compression.dll')}`,
    `/r:${path.join(fwDir, 'System.IO.Compression.FileSystem.dll')}`,
    `/r:${path.join(fwDir, 'System.Windows.Forms.dll')}`,
    csFile,
    buildMetaCs
  ],
  { stdio: 'inherit' }
);
if (fs.existsSync(buildMetaCs)) fs.rmSync(buildMetaCs, { force: true });
if (fs.existsSync(fontResFile)) fs.rmSync(fontResFile, { force: true });

console.log('[Setup] Packing release/win-unpacked into zip payload…');
if (fs.existsSync(payloadZip)) fs.rmSync(payloadZip, { force: true });
execFileSync(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${unpackedDir.replace(/'/g, "''")}', '${payloadZip.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Fastest, $false)`
  ],
  { stdio: 'inherit' }
);

console.log('[Setup] Assembling single-file ReitLauncher-Setup.exe…');
if (fs.existsSync(finalSetupExe)) fs.rmSync(finalSetupExe, { force: true });

const stubBuf = fs.readFileSync(stubExe);
const payloadOffset = BigInt(stubBuf.length);
const footer = Buffer.alloc(16);
footer.writeBigInt64LE(payloadOffset, 0);
Buffer.from('REITPKG1', 'ascii').copy(footer, 8);

const outFd = fs.openSync(finalSetupExe, 'w');
try {
  fs.writeSync(outFd, stubBuf);
  const inFd = fs.openSync(payloadZip, 'r');
  try {
    const chunk = Buffer.alloc(4 * 1024 * 1024);
    let read = 0;
    while ((read = fs.readSync(inFd, chunk, 0, chunk.length, null)) > 0) {
      fs.writeSync(outFd, chunk, 0, read);
    }
  } finally {
    fs.closeSync(inFd);
  }
  fs.writeSync(outFd, footer);
} finally {
  fs.closeSync(outFd);
}

fs.rmSync(stubExe, { force: true });
fs.rmSync(payloadZip, { force: true });

const st = fs.statSync(finalSetupExe);
console.log(`[Setup] Ready: ${finalSetupExe} (${(st.size / (1024 * 1024)).toFixed(1)} MB)`);
