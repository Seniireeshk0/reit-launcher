<div align="center">
  <p>🌐 <a href="../../README.md">English</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.de.md">Deutsch</a> · <a href="README.pl.md">Polski</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <strong>Türkçe</strong> · <a href="README.pt.md">Português</a> · <a href="README.zh.md">中文</a></p>

  <img src="../../docs/screenshots/reit-icon.png" width="88" height="88" alt="Reit Launcher logo" />
  <h1>Reit Launcher</h1>
  <p><strong>Java Edition, Horizon Rust ve Bedrock Edition için masaüstü Minecraft başlatıcısı.</strong><br />Classic, Material 3 Expressive ve Apple Liquid Glass arayüzü, otomatik mod bağımlılıkları, Ree Connect ile yerel sunucular, 3D skin stüdyosu ve uçtan uca şifreli sohbetler.</p>

  <p>
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><img src="https://img.shields.io/badge/release-1.3.5%20Beta-8ace00?style=flat-square&labelColor=0b0b0f" alt="Release 1.3.5 Beta" /></a>
    <a href="https://reitbyree.pages.dev/"><img src="https://img.shields.io/badge/website-live-7732eb?style=flat-square&labelColor=0b0b0f" alt="Website" /></a>
    <img src="https://img.shields.io/badge/platform-Windows%207--11%20%7C%20Linux%20x86__64-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Platforms" />
    <img src="https://img.shields.io/badge/Electron-35%20%2F%2022%20Lite-1b1b22?style=flat-square&labelColor=0b0b0f" alt="Electron" />
    <img src="https://img.shields.io/badge/TypeScript-React-1b1b22?style=flat-square&labelColor=0b0b0f" alt="TypeScript and React" />
    <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-1b1b22?style=flat-square&labelColor=0b0b0f" alt="MIT License" /></a>
  </p>

  <p>
    <a href="https://reitbyree.pages.dev/"><strong>Web Sitesi</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/releases/latest"><strong>1.3.5 Beta İndir</strong></a>
    ·
    <a href="https://github.com/Seniireeshk0/reit-launcher/issues"><strong>Hata Bildir</strong></a>
  </p>
</div>

<br />

<p align="center">
  <img src="../../docs/screenshots/shot-home.png" alt="Reit Launcher home screen (English)" width="100%" />
</p>

## İndir (1.3.5 Beta)

[**Son Sürümden**](https://github.com/Seniireeshk0/reit-launcher/releases/latest) sisteminize uygun paketi seçin:

| Platform | Biçim | Notlar | Boyut | Dosya |
| :--- | :--- | :--- | ---: | :--- |
| **Windows 10 / 11** | Setup `.exe` | x64, özel WPF kurulumu (önerilen) | 127.9 MB | [`ReitLauncher-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-Setup.exe) |
| **Windows 7–11 Lite** | Setup `.exe` | x64, hafif Electron 22 sürümü | 106.9 MB | [`ReitLite-Setup.exe`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLite-Setup.exe) |
| **Linux Flatpak** | `.flatpak` | x86_64, izole paket (Linux için önerilen) | 84.0 MB | [`ReitLauncher-1.3.5-linux-x86_64.flatpak`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.flatpak) |
| **Linux AppImage** | `.AppImage` | x86_64, taşınabilir (çalıştırmadan önce `chmod +x`) | 116.3 MB | [`ReitLauncher-1.3.5-linux-x86_64.AppImage`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x86_64.AppImage) |
| **Debian / Ubuntu** | `.deb` | amd64, yerel Debian / Ubuntu paketi | 92.6 MB | [`ReitLauncher-1.3.5-linux-amd64.deb`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-amd64.deb) |
| **Linux Archive** | `.tar.gz` | x64, manuel çıkarma | 117.3 MB | [`ReitLauncher-1.3.5-linux-x64.tar.gz`](https://github.com/Seniireeshk0/reit-launcher/releases/latest/download/ReitLauncher-1.3.5-linux-x64.tar.gz) |

`SHA-256` doğrulama kodları [web sitesinde](https://reitbyree.pages.dev/#download) ve sürüm notlarında yer alır.

## Özellikler

- **Tek pencerede üç motor** — Java Edition (1.0’dan en yeni snapshotlara kadar seçilen diskte otomatik Adoptium Java 8 / 17 / 21 / 25), yerel **Horizon Rust** istemcisi ve Windows’ta **Bedrock Edition**.
- **Üç arayüz stili** — AMOLED, Graphite, Gray, White temaları ve özel vurgu renkleriyle **Classic**, **Material 3 Expressive** ve **Apple Liquid Glass** (GPU 60–144 FPS).
- **Modlar ve otomatik bağımlılıklar** — Otomatik çevirili Modrinth + CurseForge araması, bağımlılık çözümü, **Boost FPS** ön ayarı ve başlatma öncesi profil onarımı.
- **Sunucular ve Ree Connect** — Paper, Purpur, Fabric, Forge, NeoForge veya Vanilla yerel sunucuları; otomatik SkinsRestorer ve port açmadan **Ree Connect** (Playit.gg) genel adresi.
- **3D skin ve pelerin stüdyosu** — Yerel kütüphane, 3D önizleme ve Microsoft, Ely.by, çevrimdışı profiller arasında kolay geçiş.
- **Ree ID, E2EE sohbet ve aramalar** — Uçtan uca şifreli mesajlaşma (ECDH P-256 + AES-256-GCM + ECDSA), tam ekran görsel/GIF görüntüleyici, dahili ve özel çıkartmalar, ilerleme çubuklu video/ses/dosya gönderimi ve düşük RAM’li Rust arka plan servisi (`reit-bg-host`).
- **10 Dil** — Türkçe, İngilizce, Rusça, Ukraynaca, Almanca, Lehçe, İspanyolca, Fransızca, Portekizce ve Çince tam destek.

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

## Geliştirme

### Gereksinimler
- Node.js 20+ (22 recommended)
- npm

### Yerel çalıştırma

```bash
npm install
npm run electron
```

Yalnızca web önizlemesi:

```bash
npm run dev
```

### Paketleri derleme

```bash
# Windows (installer)
npm run build:win

# Linux (.AppImage, .deb, .tar.gz)
npm run build:linux
```

## Güvenlik ve Backend Ayrımı

Bu depo **yalnızca masaüstü istemci kaynak kodunu** içerir:

- OAuth gizli anahtarları (ör. Google `client_secret`) bu depoda veya derlenmiş dosyalarda **asla** saklanmaz.
- OAuth, Ree Coins, hediyeler ve promosyon kodları için sunucu tarafı **ayrı bir özel depoda** tutulur.
- Kendi fork’unuz için `REIT_ECONOMY_ORIGIN` ayarlayabilir veya `electron/workerEndpoint.example.json` dosyasını `electron/workerEndpoint.local.json` olarak kopyalayabilirsiniz.

Güvenlik açıklarını bildirmek için [SECURITY.md](../../SECURITY.md) dosyasına bakın.

## Lisans

[MIT Lisansı](../../LICENSE) altında yayınlanmıştır.
