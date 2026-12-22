<div align="center">
  <img src="docs/screenshots/reit-icon.png" width="88" height="88" alt="Reit Launcher logo" />
  <h1>Reit Launcher</h1>
  <p><strong>Desktop Minecraft launcher for Java Edition, Horizon Rust, and Bedrock Edition.</strong><br />Auto-resolved modpacks, local servers with Ree Connect, a 3D skin studio, and end-to-end encrypted chats.</p>

  <p>
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><img src="https://img.shields.io/badge/release-Beta-8ace00?style=flat-square&labelColor=0b0b0f" alt="Release Beta" /></a>
    <a href="https://seniireeshk0.github.io/reit-launcher/"><img src="https://img.shields.io/badge/website-live-7732eb?style=flat-square&labelColor=0b0b0f" alt="Website" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%207--11%20%7C%20Linux%20x86__64-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-35%20%2F%2022%20Lite-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Electron" />
    <img src="https://img.shields.io/badge/TypeScript-React-1b1b22?style=flat-square&labelColor=0b0b0f" alt="TypeScript and React" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1b22?style=flat-square&labelColor=0b0b0f" alt="MIT License" /></a>
  </p>

  <p>
    <a href="https://seniireeshk0.github.io/reit-launcher/"><strong>Website</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><strong>Download Beta</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/issues"><strong>Report a Bug</strong></a>
  </p>
</div>

<br />

<p align="center">
  <img src="docs/screenshots/shot-home.png" alt="Reit Launcher home screen" width="100%" />
</p>

## Download (Beta)

Pick the package for your platform from the [**Latest Release**](https://github.com/Seniireeshk0/reit-launcher/releases/latest):

| Platform | Format | Notes | Size | File |
| :--- | :--- | :--- | ---: | :--- |
| **Windows 10 / 11** | Setup `.exe` | x64, custom WPF installer (recommended) | 123.7 MB | [`ReitLauncher-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-Setup.exe) |
| **Windows 7–11 Lite** | Setup `.exe` | x64, lightweight Electron 22 build | 102.8 MB | [`ReitLite-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLite-Setup.exe) |
| **Linux AppImage** | `.AppImage` | x86_64, portable (`chmod +x` before run) | 112.9 MB | [`ReitLauncher-2.2.0-linux-x86_64.AppImage`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-2.2.0-linux-x86_64.AppImage) |
| **Debian / Ubuntu** | `.deb` | amd64, native package | 89.5 MB | [`ReitLauncher-2.2.0-linux-amd64.deb`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-2.2.0-linux-amd64.deb) |
| **Linux Flatpak** | `.flatpak` | x86_64, sandboxed bundle | 80.9 MB | [`ReitLauncher-2.2.0-linux-x86_64.flatpak`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-2.2.0-linux-x86_64.flatpak) |
| **Linux Archive** | `.tar.gz` | x64, manual unpack | 113.9 MB | [`ReitLauncher-2.2.0-linux-x64.tar.gz`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-2.2.0-linux-x64.tar.gz) |

Checksums (`SHA-256`) are listed on the [website](https://seniireeshk0.github.io/reit-launcher/#download) and in the release notes.

## Features

- **Three engines in one window** — Java Edition (1.0 to latest snapshots with automatic Adoptium Java 8 / 17 / 21), native **Horizon Rust** client, and **Bedrock Edition** launching on Windows.
- **Mods & auto-dependencies** — Unified Modrinth + CurseForge search with automatic description translation, dependency resolution (including for JARs dropped in manually), **Boost FPS** optimization preset, and pre-launch profile repair.
- **Servers & Ree Connect** — Run Paper, Purpur, Fabric, Forge, NeoForge, or Vanilla locally. SkinsRestorer is auto-provisioned, client modpacks generate in one click, and **Ree Connect** opens a public address via Pinggy or Playit.gg without router port forwarding.
- **3D skin & cape studio** — Local library of skins and capes, 3D preview, and seamless switching across Microsoft, Ely.by, and offline profiles with a built-in skin proxy.
- **Ree ID, friends & privacy** — End-to-end encrypted direct messages using device keys, standalone pop-out message and call windows, OS-protected local credentials, and hidden Google Drive `appData` backups without access to your personal Drive files.
- **Languages** — Full interface in **Russian**, **Ukrainian**, and **English**.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/shot-instances.png" alt="Profiles and mods" /></td>
    <td width="50%"><img src="docs/screenshots/shot-servers.png" alt="Local servers and Ree Connect" /></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/shot-skins.png" alt="3D skin studio" /></td>
    <td width="50%"><img src="docs/screenshots/shot-reeid.png" alt="Friends and encrypted chat" /></td>
  </tr>
</table>

## Development

### Prerequisites
- Node.js 20+ (22 recommended)
- npm

### Run locally

```bash
npm install
npm run electron
```

To run the web UI preview only:

```bash
npm run dev
```

### Build packages

```bash
# Windows (installer)
npm run pack:exe

# Linux (.AppImage, .deb, .tar.gz)
npm run build:linux
```

## Security & Backend Separation

This repository contains the **desktop client source code only**:

- OAuth client secrets (e.g. Google `client_secret`) are **never** stored in this repository or in release binaries.
- The backend service powering OAuth token exchange, Ree Coins, gifts, and promo codes is maintained in a **separate private repository** so server logic and secrets remain protected.
- If you build your own fork and want to connect your own backend, set `REIT_ECONOMY_ORIGIN` or copy `electron/workerEndpoint.example.json` to `electron/workerEndpoint.local.json` (gitignored). Without it, all offline, Java/Rust/Bedrock launching, modpack, skin, and local server features still work normally.

See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## License

Released under the [MIT License](LICENSE).
