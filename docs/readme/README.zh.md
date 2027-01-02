<div align="center">
  <p>🌐 <a href="../../README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pl.md">Polski</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.pt.md">Português</a> · <strong>中文</strong></p>

  <img src="../../docs/screenshots/reit-icon.png" width="88" height="88" alt="Reit Launcher logo" />
  <h1>Reit Launcher</h1>
  <p><strong>支持 Java Edition、Horizon Rust 和 Bedrock Edition 的桌面 Minecraft 启动器。</strong><br />Classic、Material 3 Expressive 与 Apple Liquid Glass 界面风格，自动解析 Mod 依赖，支持 Ree Connect 的本地服务器，3D 皮肤工作室以及端到端加密聊天。</p>

  <p>
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><img src="https://img.shields.io/badge/release-1.3.5%20Beta-8ace00?style=flat-square&labelColor=0b0b0f" alt="Release 1.3.5 Beta" /></a>
    <a href="https://reitbyree.pages.dev/"><img src="https://img.shields.io/badge/website-live-7732eb?style=flat-square&labelColor=0b0b0f" alt="Website" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%207--11%20%7C%20Linux%20x86__64-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-35%20%2F%2022%20Lite-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Electron" />
    <img src="https://img.shields.io/badge/TypeScript-React-1b1b22?style=flat-square&labelColor=0b0b0f" alt="TypeScript and React" />
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1b22?style=flat-square&labelColor=0b0b0f" alt="MIT License" /></a>
  </p>

  <p>
    <a href="https://reitbyree.pages.dev/"><strong>官网</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><strong>下载 1.3.5 Beta</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/issues"><strong>反馈问题</strong></a>
  </p>
</div>

<br />

<p align="center">
  <img src="../../docs/screenshots/shot-home.png" alt="Reit Launcher home screen (English)" width="100%" />
</p>

## 下载 (1.3.5 Beta)

从 [**最新版本**](https://github.com/Seniireeshk0/reit-launcher/releases/latest) 选择适合您系统的安装包：

| 平台 | 格式 | 说明 | 大小 | 文件 |
| :--- | :--- | :--- | ---: | :--- |
| **Windows 10 / 11** | Setup `.exe` | x64，自定义 WPF 安装程序（推荐） | 127.9 MB | [`ReitLauncher-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-Setup.exe) |
| **Windows 7–11 Lite** | Setup `.exe` | x64，轻量版 Electron 22 构建 | 106.9 MB | [`ReitLite-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLite-Setup.exe) |
| **Linux Flatpak** | `.flatpak` | x86_64，沙盒打包（Linux 推荐） | 84.0 MB | [`ReitLauncher-1.3.5-linux-x86_64.flatpak`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.flatpak) |
| **Linux AppImage** | `.AppImage` | x86_64，便携版（运行前执行 `chmod +x`） | 116.3 MB | [`ReitLauncher-1.3.5-linux-x86_64.AppImage`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.AppImage) |
| **Debian / Ubuntu** | `.deb` | amd64，Debian / Ubuntu 原生包 | 92.6 MB | [`ReitLauncher-1.3.5-linux-amd64.deb`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-amd64.deb) |
| **Linux Archive** | `.tar.gz` | x64，手动解压 | 117.3 MB | [`ReitLauncher-1.3.5-linux-x64.tar.gz`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x64.tar.gz) |

`SHA-256` 校验值可在 [官网](https://reitbyree.pages.dev/#download) 和发布说明中查看。

## 核心功能

- **三合一游戏引擎** — Java Edition（支持 1.0 至最新快照，自动安装 Adoptium Java 8 / 17 / 21 / 25 并存放在所选安装盘）、原生 **Horizon Rust** 客户端及 Windows 版 **Bedrock Edition** 启动。
- **三种界面风格** — 随时在 **Classic**、**Material 3 Expressive** 和 **Apple Liquid Glass**（全 GPU 60–144 FPS）之间切换，支持 AMOLED、Graphite、Gray、White 主题与自定义强调色。
- **Mod 与自动依赖** — 整合 Modrinth + CurseForge 搜索并自动翻译简介，自动补全依赖，内置 **Boost FPS** 优化方案与启动前修复。
- **本地服务器与 Ree Connect** — 本地一键运行 Paper、Purpur、Fabric、Forge、NeoForge 或 Vanilla，自动安装更新 SkinsRestorer，通过 **Ree Connect**（Playit.gg）免端口映射公网联机。
- **3D 皮肤与披风工作室** — 本地皮肤披风库、3D 实时预览，支持 Microsoft、Ely.by 与离线账号无缝切换。
- **Ree ID、端到端加密聊天与通话** — ECDH P-256 + AES-256-GCM + ECDSA 加密聊天，支持图片/GIF 全屏灯箱、内置与自定义贴纸、带进度条与预计时间的视频/音频/文件传输，以及低内存 Rust 后台守护进程（`reit-bg-host`）。
- **10 种语言** — 完整支持中文、英语、俄语、乌克兰语、德语、波兰语、西班牙语、法语、土耳其语与葡萄牙语。

<table>
  <tr>
    <td width="50%"><img src="../../docs/screenshots/shot-instances.png" alt="Profiles and mods" /></td>
    <td width="50%"><img src="../../docs/screenshots/shot-servers.png" alt="Local servers and Ree Connect" /></td>
  </tr>
  <tr>
    <td width="50%"><img src="../../docs/screenshots/shot-skins.png" alt="3D skin studio" /></td>
    <td width="50%"><img src="../../docs/screenshots/shot-reeid.png" alt="Friends and encrypted chat" /></td>
  </tr>
</table>

## 开发指南

### 环境要求
- Node.js 20+ (22 recommended)
- npm

### 本地运行

```bash
npm install
npm run electron
```

仅启动 Web 界面预览：

```bash
npm run dev
```

### 打包构建

```bash
# Windows (installer)
npm run build:win

# Linux (.AppImage, .deb, .tar.gz)
npm run build:linux
```

## 安全与后端分离

本仓库**仅包含桌面客户端源代码**：

- OAuth 密钥（例如 Google `client_secret`）**绝不会**存储在本仓库或发布安装包中。
- 负责 OAuth、Ree Coins、礼物与兑换码的后端服务维护在**独立的私有仓库**中。
- 如需连接自定义后端，请设置 `REIT_ECONOMY_ORIGIN` 或将 `electron/workerEndpoint.example.json` 复制为 `electron/workerEndpoint.local.json`。无后端时所有本地与离线功能仍可正常使用。

安全漏洞反馈请参阅 [SECURITY.md](../../SECURITY.md)。

## 开源协议

基于 [MIT License](../../LICENSE) 发布。
