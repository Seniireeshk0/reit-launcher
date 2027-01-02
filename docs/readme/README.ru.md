<div align="center">
  <p>🌐 <a href="../../README.md">English</a> · <strong>Русский</strong> · <a href="README.uk.md">Українська</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pl.md">Polski</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.pt.md">Português</a> · <a href="README.zh.md">中文</a></p>

  <img src="../../docs/screenshots/reit-icon.png" width="88" height="88" alt="Reit Launcher logo" />
  <h1>Reit Launcher</h1>
  <p><strong>Десктопный лаунчер Minecraft для Java Edition, Horizon Rust и Bedrock Edition.</strong><br />Стили Classic, Material 3 Expressive и Apple Liquid Glass, автоподбор зависимостей модов, локальные серверы с Ree Connect, 3D-студия скинов и E2EE-чаты со стикерами и медиа.</p>

  <p>
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><img src="https://img.shields.io/badge/release-1.3.4%20Beta-8ace00?style=flat-square&labelColor=0b0b0f" alt="Release 1.3.4 Beta" /></a>
    <a href="https://reitbyree.pages.dev/"><img src="https://img.shields.io/badge/website-live-7732eb?style=flat-square&labelColor=0b0b0f" alt="Website" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%207--11%20%7C%20Linux%20x86__64-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-35%20%2F%2022%20Lite-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Electron" />
    <img src="https://img.shields.io/badge/TypeScript-React-1b1b22?style=flat-square&labelColor=0b0b0f" alt="TypeScript and React" />
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1b22?style=flat-square&labelColor=0b0b0f" alt="MIT License" /></a>
  </p>

  <p>
    <a href="https://reitbyree.pages.dev/"><strong>Сайт</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><strong>Скачать 1.3.4 Beta</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/issues"><strong>Сообщить о баге</strong></a>
  </p>
</div>

<br />

<p align="center">
  <img src="../../docs/screenshots/shot-home.png" alt="Reit Launcher home screen (English)" width="100%" />
</p>

## Скачать (1.3.4 Beta)

Выберите сборку для вашей ОС из [**Последнего релиза**](https://github.com/Seniireeshk0/reit-launcher/releases/latest):

| Платформа | Формат | Примечания | Размер | Файл |
| :--- | :--- | :--- | ---: | :--- |
| **Windows 10 / 11** | Setup `.exe` | x64, фирменный WPF-установщик (рекомендуется) | 127.9 MB | [`ReitLauncher-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-Setup.exe) |
| **Windows 7–11 Lite** | Setup `.exe` | x64, облегчённая сборка Electron 22 | 106.9 MB | [`ReitLite-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLite-Setup.exe) |
| **Linux Flatpak** | `.flatpak` | x86_64, изолированный пакет (рекомендуется для Linux) | 84.0 MB | [`ReitLauncher-1.3.4-linux-x86_64.flatpak`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.4-linux-x86_64.flatpak) |
| **Linux AppImage** | `.AppImage` | x86_64, портативный (`chmod +x` перед запуском) | 116.3 MB | [`ReitLauncher-1.3.4-linux-x86_64.AppImage`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.4-linux-x86_64.AppImage) |
| **Debian / Ubuntu** | `.deb` | amd64, нативный пакет для Debian / Ubuntu | 92.6 MB | [`ReitLauncher-1.3.4-linux-amd64.deb`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.4-linux-amd64.deb) |
| **Linux Archive** | `.tar.gz` | x64, ручная распаковка | 117.3 MB | [`ReitLauncher-1.3.4-linux-x64.tar.gz`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.4-linux-x64.tar.gz) |

Контрольные суммы (`SHA-256`) доступны на [сайте](https://reitbyree.pages.dev/#download) и в описании релиза.

## Возможности

- **Три движка в одном окне** — Java Edition (от 1.0 до новейших снапшотов с автоустановкой Adoptium Java 8 / 17 / 21 / 25 на выбранный при установке диск), нативный клиент **Horizon Rust** и запуск **Bedrock Edition** на Windows.
- **Три стиля интерфейса** — Переключайтесь между **Classic**, **Material 3 Expressive** и **Apple Liquid Glass** (GPU 60–144 FPS) с темами AMOLED, Graphite, Gray, White и любыми акцентными цветами.
- **Моды и автозависимости** — Единый поиск по Modrinth + CurseForge с автопереводом описаний, автоподбором зависимостей (даже для вручную добавленных JAR), пресетом **Boost FPS** и проверкой сборки перед запуском.
- **Серверы и Ree Connect** — Локальный запуск Paper, Purpur, Fabric, Forge, NeoForge и Vanilla. Автоустановка и обновление SkinsRestorer, генерация клиентской сборки в 1 клик и публичный адрес через **Ree Connect** (Playit.gg) без проброса портов.
- **3D-студия скинов и плащей** — Локальная библиотека скинов и плащей, 3D-предпросмотр и работа с Microsoft, Ely.by и оффлайн-профилями через встроенный скин-прокси.
- **Ree ID, E2EE-чаты и звонки** — Сквозное шифрование (ECDH P-256 + AES-256-GCM + ECDSA), просмотр картинок/GIF, встроенные и свои стикеры, отправка видео/музыки/файлов с прогресс-баром и ETA, всплывающие уведомления и звонки под ваш стиль UI, плюс лёгкий фоновый Rust-хост (`reit-bg-host`).
- **10 языков** — Полный перевод интерфейса на русский, украинский, английский, немецкий, польский, испанский, французский, турецкий, португальский и китайский.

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

## Разработка

### Требования
- Node.js 20+ (22 recommended)
- npm

### Локальный запуск

```bash
npm install
npm run electron
```

Только веб-превью интерфейса:

```bash
npm run dev
```

### Сборка пакетов

```bash
# Windows (installer)
npm run build:win

# Linux (.AppImage, .deb, .tar.gz)
npm run build:linux
```

## Безопасность и разделение бэкенда

Этот репозиторий содержит **только исходный код десктопного клиента**:

- Секреты OAuth (например, Google `client_secret`) **никогда** не хранятся в этом репозитории и в релизных бинарниках.
- Серверная часть для OAuth, Ree Коинов, подарков и промокодов вынесена в **отдельный приватный репозиторий**.
- Для собственного форка укажите `REIT_ECONOMY_ORIGIN` или скопируйте `electron/workerEndpoint.example.json` в `electron/workerEndpoint.local.json`. Без него запуск Minecraft, моды, скины и локальные серверы работают полностью автономно.

Подробнее о сообщении об уязвимостях — в [SECURITY.md](../../SECURITY.md).

## Лицензия

Распространяется под лицензией [MIT License](../../LICENSE).
