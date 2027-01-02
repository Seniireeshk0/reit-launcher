<div align="center">
  <p>🌐 <strong>English</strong> · <a href="docs/readme/README.ru.md">Русский</a> · <a href="docs/readme/README.uk.md">Українська</a> · <a href="docs/readme/README.de.md">Deutsch</a> · <a href="docs/readme/README.pl.md">Polski</a> · <a href="docs/readme/README.es.md">Español</a> · <a href="docs/readme/README.fr.md">Français</a> · <a href="docs/readme/README.tr.md">Türkçe</a> · <a href="docs/readme/README.pt.md">Português</a> · <a href="docs/readme/README.zh.md">中文</a></p>

  <img src="docs/screenshots/reit-icon.png" width="88" height="88" alt="Reit Launcher logo" />
  <h1>Reit Launcher</h1>
  <p><strong>Desktop Minecraft launcher for Java Edition, Horizon Rust, and Bedrock Edition.</strong><br />Classic, Material 3 Expressive & Apple Liquid Glass UI, auto-resolved modpacks, local servers with Ree Connect, a 3D skin studio, and end-to-end encrypted chats with stickers & media.</p>

  <p>
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><img src="https://img.shields.io/badge/release-1.3.5%20Beta-8ace00?style=flat-square&labelColor=0b0b0f" alt="Release 1.3.5 Beta" /></a>
    <a href="https://reitbyree.pages.dev/"><img src="https://img.shields.io/badge/website-live-7732eb?style=flat-square&labelColor=0b0b0f" alt="Website" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%207--11%20%7C%20Linux%20x86__64-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-35%20%2F%2022%20Lite-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Electron" />
    <img src="https://img.shields.io/badge/TypeScript-React-1b1b22?style=flat-square&labelColor=0b0b0f" alt="TypeScript and React" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1b22?style=flat-square&labelColor=0b0b0f" alt="MIT License" /></a>
  </p>

  <p>
    <a href="https://reitbyree.pages.dev/"><strong>Website</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><strong>Download 1.3.5 Beta</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/issues"><strong>Report a Bug</strong></a>
  </p>
</div>

<br />

<p align="center">
  <img src="docs/screenshots/shot-home.png" alt="Reit Launcher home screen (English)" width="100%" />
</p>

## Download (1.3.5 Beta)

Pick the package for your platform from the [**Latest Release**](https://github.com/Seniireeshk0/reit-launcher/releases/latest):

| Platform | Format | Notes | Size | File |
| :--- | :--- | :--- | ---: | :--- |
| **Windows 10 / 11** | Setup `.exe` | x64, custom WPF installer (recommended) | 127.9 MB | [`ReitLauncher-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-Setup.exe) |
| **Windows 7–11 Lite** | Setup `.exe` | x64, lightweight Electron 22 build | 106.9 MB | [`ReitLite-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLite-Setup.exe) |
| **Linux Flatpak** | `.flatpak` | x86_64, sandboxed bundle (recommended for Linux) | 84.0 MB | [`ReitLauncher-1.3.5-linux-x86_64.flatpak`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.flatpak) |
| **Linux AppImage** | `.AppImage` | x86_64, portable (`chmod +x` before run) | 116.3 MB | [`ReitLauncher-1.3.5-linux-x86_64.AppImage`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.AppImage) |
| **Debian / Ubuntu** | `.deb` | amd64, native Debian / Ubuntu package | 92.6 MB | [`ReitLauncher-1.3.5-linux-amd64.deb`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-amd64.deb) |
| **Linux Archive** | `.tar.gz` | x64, manual unpack | 117.3 MB | [`ReitLauncher-1.3.5-linux-x64.tar.gz`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x64.tar.gz) |

Checksums (`SHA-256`) are listed on the [website](https://reitbyree.pages.dev/#download) and in the release notes.

## Features

- **Three engines in one window** — Java Edition (1.0 to latest snapshots with automatic Adoptium Java 8 / 17 / 21 / 25 stored on your chosen install drive), native **Horizon Rust** client, and **Bedrock Edition** launching on Windows.
- **Three handcrafted UI styles** — Switch anytime between **Classic**, **Material 3 Expressive**, and **Apple Liquid Glass** (full GPU 60–144 FPS) with AMOLED, Graphite, Gray, and White themes plus custom accent colors.
- **Mods & auto-dependencies** — Unified Modrinth + CurseForge search with automatic description translation, dependency resolution (including manually dropped JARs), **Boost FPS** preset, and pre-launch profile repair.
- **Servers & Ree Connect** — Run Paper, Purpur, Fabric, Forge, NeoForge, or Vanilla locally. SkinsRestorer is auto-provisioned and upgraded, client modpacks generate in one click, and **Ree Connect** (Playit.gg) opens a public address without router port forwarding.
- **3D skin & cape studio** — Local library of skins and capes, 3D preview, and seamless switching across Microsoft, Ely.by, and offline profiles with a built-in skin proxy.
- **Ree ID, E2EE chats & calls** — End-to-end encrypted direct messages (ECDH P-256 + AES-256-GCM + ECDSA) with fullscreen image/GIF lightbox, custom & built-in stickers, video/audio/file transfer with live progress & ETA, standalone style-matched call/DM overlays, and low-RAM Rust background host (`reit-bg-host`).
- **10 Languages** — Full interface in English, Russian, Ukrainian, German, Polish, Spanish, French, Turkish, Portuguese, and Chinese.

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
npm run build:win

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
