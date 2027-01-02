<div align="center">
  <p>🌐 <a href="../../README.md">English</a> · <a href="README.ru.md">Русский</a> · <strong>Українська</strong> · <a href="README.de.md">Deutsch</a> · <a href="README.pl.md">Polski</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.tr.md">Türkçe</a> · <a href="README.pt.md">Português</a> · <a href="README.zh.md">中文</a></p>

  <img src="../../docs/screenshots/reit-icon.png" width="88" height="88" alt="Reit Launcher logo" />
  <h1>Reit Launcher</h1>
  <p><strong>Десктопний лаунчер Minecraft для Java Edition, Horizon Rust та Bedrock Edition.</strong><br />Стилі Classic, Material 3 Expressive та Apple Liquid Glass, автопідбір залежностей модів, локальні сервери з Ree Connect, 3D-студія скінів та E2EE-чати зі стікерами й медіа.</p>

  <p>
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><img src="https://img.shields.io/badge/release-1.3.5%20Beta-8ace00?style=flat-square&labelColor=0b0b0f" alt="Release 1.3.5 Beta" /></a>
    <a href="https://reitbyree.pages.dev/"><img src="https://img.shields.io/badge/website-live-7732eb?style=flat-square&labelColor=0b0b0f" alt="Website" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%207--11%20%7C%20Linux%20x86__64-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-35%20%2F%2022%20Lite-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Electron" />
    <img src="https://img.shields.io/badge/TypeScript-React-1b1b22?style=flat-square&labelColor=0b0b0f" alt="TypeScript and React" />
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1b22?style=flat-square&labelColor=0b0b0f" alt="MIT License" /></a>
  </p>

  <p>
    <a href="https://reitbyree.pages.dev/"><strong>Сайт</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><strong>Завантажити 1.3.5 Beta</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/issues"><strong>Повідомити про баг</strong></a>
  </p>
</div>

<br />

<p align="center">
  <img src="../../docs/screenshots/shot-home.png" alt="Reit Launcher home screen (English)" width="100%" />
</p>

## Завантажити (1.3.5 Beta)

Оберіть збірку для вашої ОС з [**Останнього релізу**](https://github.com/Seniireeshk0/reit-launcher/releases/latest):

| Платформа | Формат | Примітки | Розмір | Файл |
| :--- | :--- | :--- | ---: | :--- |
| **Windows 10 / 11** | Setup `.exe` | x64, фірмовий WPF-інсталятор (рекомендовано) | 127.9 MB | [`ReitLauncher-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-Setup.exe) |
| **Windows 7–11 Lite** | Setup `.exe` | x64, полегшена збірка Electron 22 | 106.9 MB | [`ReitLite-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLite-Setup.exe) |
| **Linux Flatpak** | `.flatpak` | x86_64, ізольований пакет (рекомендовано для Linux) | 84.0 MB | [`ReitLauncher-1.3.5-linux-x86_64.flatpak`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.flatpak) |
| **Linux AppImage** | `.AppImage` | x86_64, портативний (`chmod +x` перед запуском) | 116.3 MB | [`ReitLauncher-1.3.5-linux-x86_64.AppImage`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.AppImage) |
| **Debian / Ubuntu** | `.deb` | amd64, нативний пакет для Debian / Ubuntu | 92.6 MB | [`ReitLauncher-1.3.5-linux-amd64.deb`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-amd64.deb) |
| **Linux Archive** | `.tar.gz` | x64, ручне розпакування | 117.3 MB | [`ReitLauncher-1.3.5-linux-x64.tar.gz`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x64.tar.gz) |

Контрольні суми (`SHA-256`) доступні на [сайті](https://reitbyree.pages.dev/#download) та в описі релізу.

## Можливості

- **Три рушії в одному вікні** — Java Edition (від 1.0 до найновіших снапшотів з автовстановленням Adoptium Java 8 / 17 / 21 / 25 на обраний при встановленні диск), нативний клієнт **Horizon Rust** та запуск **Bedrock Edition** на Windows.
- **Три стилі інтерфейсу** — Перемикайтесь між **Classic**, **Material 3 Expressive** та **Apple Liquid Glass** (GPU 60–144 FPS) з темами AMOLED, Graphite, Gray, White та власними акцентними кольорами.
- **Моди та автозалежності** — Єдиний пошук по Modrinth + CurseForge з автоперекладом описів, підбором залежностей, пресетом **Boost FPS** та перевіркою профілю перед запуском.
- **Сервери та Ree Connect** — Локальний запуск Paper, Purpur, Fabric, Forge, NeoForge та Vanilla. Автовстановлення й оновлення SkinsRestorer, генерація клієнтської збірки в 1 клік і публічна адреса через **Ree Connect** (Playit.gg) без пробросу портів.
- **3D-студія скінів та плащів** — Локальна бібліотека скінів і плащів, 3D-перегляд та робота з Microsoft, Ely.by і офлайн-профілями через вбудований скін-проксі.
- **Ree ID, E2EE-чати та дзвінки** — Наскрізне шифрування (ECDH P-256 + AES-256-GCM + ECDSA), перегляд фото/GIF, вбудовані й власні стікери, передача відео/музики/файлів із прогрес-баром та ETA, спливаючі сповіщення під ваш стиль UI і легкий фоновий Rust-хост (`reit-bg-host`).
- **10 мов** — Повний інтерфейс українською, російською, англійською, німецькою, польською, іспанською, французькою, турецькою, португальською та китайською.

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

## Розробка

### Вимоги
- Node.js 20+ (22 recommended)
- npm

### Локальний запуск

```bash
npm install
npm run electron
```

Лише веб-перегляд інтерфейсу:

```bash
npm run dev
```

### Збірка пакетів

```bash
# Windows (installer)
npm run build:win

# Linux (.AppImage, .deb, .tar.gz)
npm run build:linux
```

## Безпека та розділення бекенду

Цей репозиторій містить **лише вихідний код десктопного клієнта**:

- Секрети OAuth (наприклад, Google `client_secret`) **ніколи** не зберігаються в цьому репозиторії чи релізних бінарниках.
- Серверна частина для OAuth, Ree Коїнів, подарунків і промокодів розміщена в **окремому приватному репозиторії**.
- Для власного форку вкажіть `REIT_ECONOMY_ORIGIN` або скопіюйте `electron/workerEndpoint.example.json` у `electron/workerEndpoint.local.json`. Без нього запуск ігор, моди, скіни й локальні сервери працюють автономно.

Повідомити про вразливість можна через [SECURITY.md](../../SECURITY.md).

## Ліцензія

Поширюється під ліцензією [MIT License](../../LICENSE).
