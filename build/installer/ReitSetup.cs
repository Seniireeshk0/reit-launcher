using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;
using System.Windows.Threading;

[assembly: AssemblyTitle("Reit Launcher Setup")]
[assembly: AssemblyProduct("Reit Launcher")]
[assembly: AssemblyCompany("Sen1ireeshk0")]
[assembly: AssemblyCopyright("Copyright © Sen1ireeshk0")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

namespace ReitInstaller
{
    public enum InstallStatusKind
    {
        NotInstalled,
        UpdateAvailable,
        UpToDate,
        NewerInstalled
    }

    public class ExistingInstallInfo
    {
        public InstallStatusKind Status { get; set; }
        public string InstalledVersion { get; set; }
        public string InstalledBuildId { get; set; }
        public long InstalledBuildStamp { get; set; }
        public string InstallDir { get; set; }
        public string ExePath { get; set; }
    }

    public class DriveOption
    {
        public string Root { get; set; }
        public string Label { get; set; }
        public double FreeGb { get; set; }
        public double TotalGb { get; set; }
        public double UsedRatio { get; set; }
        public bool Recommended { get; set; }
        public string DefaultPath { get; set; }
    }

    public class App : Application
    {
        [STAThread]
        public static void Main(string[] args)
        {
            bool isUninstall = args != null && args.Any(a => string.Equals(a, "--uninstall", StringComparison.OrdinalIgnoreCase));
            string uninstDir = "";
            string shotDir = "";
            if (args != null)
            {
                foreach (var a in args)
                {
                    if (a == null) continue;
                    if (a.StartsWith("--dir=", StringComparison.OrdinalIgnoreCase))
                        uninstDir = a.Substring(6).Trim('"');
                    else if (a.StartsWith("--shot=", StringComparison.OrdinalIgnoreCase))
                        shotDir = a.Substring(7).Trim('"');
                }
            }
            var app = new App();
            SetupWindow.InitEmbeddedFonts();
            var win = new SetupWindow(isUninstall, uninstDir, shotDir);
            app.Run(win);
        }
    }

    public class SetupWindow : Window
    {
        // Exclusive AMOLED Palette (Zero selection, clean tone-step separation)
        private static Color C(string hex) { return (Color)ColorConverter.ConvertFromString(hex); }
        private readonly Color BgAmoledSidebar = C("#000000");
        private readonly Color BgAmoledCanvas = C("#060608");
        private readonly Color BgSurface = C("#0F0F14");
        private readonly Color BgSurfaceHover = C("#16161E");
        private readonly Color BgSurfaceActive = C("#191922");
        private readonly Color ShellEdge = C("#1A1A22");
        private readonly Color Lime = C("#8ACE00");
        private readonly Color LimeHover = C("#9DE30F");
        private readonly Color LimeInk = C("#050507");
        private readonly Color LimeTint = C("#101A06");
        private readonly Color LimeEdge = C("#4E7809");
        private readonly Color Amethyst = C("#892CDC");
        private readonly Color AmethystSoft = C("#C084FC");
        private readonly Color AmethystTint = C("#150E22");
        private readonly Color InkPrimary = C("#F5F5F7");
        private readonly Color InkSecondary = C("#B2B2C2");
        private readonly Color InkMuted = C("#7E7E8E");
        private readonly Color TrackBg = C("#16161D");

        private static FontFamily EmbeddedUiFont = new FontFamily("Segoe UI");
        private static FontFamily EmbeddedDisplayFont = EmbeddedUiFont;

        public static void InitEmbeddedFonts()
        {
            var ui = ResolvePackFont("./fonts/#Inter", "Inter");
            var disp = ResolvePackFont("./fonts/#Inter Display", "Inter Display");
            EmbeddedUiFont = ui;
            EmbeddedDisplayFont = disp ?? ui;
            try
            {
                TextElement.FontFamilyProperty.OverrideMetadata(
                    typeof(TextElement),
                    new FrameworkPropertyMetadata(ui)
                );
                TextElement.FontWeightProperty.OverrideMetadata(
                    typeof(TextElement),
                    new FrameworkPropertyMetadata(FontWeights.Medium)
                );
            }
            catch { }
            try
            {
                TextOptions.TextRenderingModeProperty.OverrideMetadata(
                    typeof(DependencyObject),
                    new FrameworkPropertyMetadata(TextRenderingMode.Grayscale)
                );
                TextOptions.TextFormattingModeProperty.OverrideMetadata(
                    typeof(DependencyObject),
                    new FrameworkPropertyMetadata(TextFormattingMode.Ideal)
                );
            }
            catch { }
        }

        private static FontFamily ResolvePackFont(string familyRef, string preferredSuffix)
        {
            try
            {
                var fams = Fonts.GetFontFamilies(new Uri("pack://application:,,,/fonts/"));
                foreach (var ff in fams)
                {
                    if (ff.Source.EndsWith("#" + preferredSuffix, StringComparison.OrdinalIgnoreCase))
                        return ff;
                }
                var first = fams.FirstOrDefault();
                if (first != null) return first;
                return new FontFamily(new Uri("pack://application:,,,/"), familyRef);
            }
            catch
            {
                return new FontFamily("Segoe UI");
            }
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool MoveFileEx(string lpExistingFileName, string lpNewFileName, int dwFlags);

        private int currentStep = -1;
        private string uiLang = DetectSystemLang();
        private readonly bool uninstallMode;
        private readonly string uninstallTargetDir;
        private readonly string screenshotOutDir;

        private Border windowCardOuter;
        private CheckBox chkRemoveGameData;
        private Grid pageHostGrid;
        private TextBlock sidebarTaglineText;
        private TextBlock sidebarVerText;
        private List<DriveOption> drives = new List<DriveOption>();
        private string selectedRoot = "";
        private ExistingInstallInfo existingInstall = new ExistingInstallInfo { Status = InstallStatusKind.NotInstalled };

        private TextBox pathBox;
        private Border pathPillBorder;
        private CheckBox chkDesktop;
        private CheckBox chkStartMenu;
        private Button btnInstall;
        private Button btnReinstallAlt;
        private TextBlock step1TitleText;
        private TextBlock step1SubtitleText;
        private TextBlock step2TitleText;
        private TextBlock step2SubtitleText;
        private TextBlock step3TitleText;
        private Border installStatusBanner;

        private Border step0Page;
        private Border step1Page;
        private Border step2Page;
        private Border step3Page;
        private Border featureCardBorder;
        private Border step3CheckCircle;
        private Border slideIconHost;

        private List<Border> stepDots = new List<Border>();
        private List<TextBlock> stepLabels = new List<TextBlock>();
        private List<Border> stepConnectors = new List<Border>();
        private List<Border> driveTileBorders = new List<Border>();
        private List<Border> driveBarFills = new List<Border>();
        private List<Ellipse> driveRadioDots = new List<Ellipse>();

        private ColumnDefinition progFillCol;
        private ColumnDefinition progRemCol;
        private TextBlock progressPctText;
        private TextBlock progressSpeedText;
        private TextBlock progressFilesText;
        private TextBlock progressLogText;
        private TextBlock slideTagText;
        private TextBlock slideTitleText;
        private TextBlock slideBodyText;
        private TextBlock finishedPathText;
        private string installedExePath = "";

        private DispatcherTimer slideTimer;
        private int slideIdx = 0;

        private static readonly string[][] Slides = new[]
        {
            new[] { "Серверы и сеть", "Paper, Fabric, Forge и Ree Connect", "Поднимайте серверы у себя на ПК с плагинами, модами и мирами и делитесь адресом с друзьями в один клик", "server" },
            new[] { "Скины и плащи", "3D-студия и облако Ree ID", "Рисуйте скины 64×64 и плащи 64×32 в реальном времени, импортируйте коллекцию Microsoft и храните в библиотеке", "studio" },
            new[] { "Движок Horizon", "Запуск 26.3 на высоких FPS", "Быстрый нативный клиент с автоматической подготовкой ресурсов и передачей выбранного скина", "bolt" },
            new[] { "Диагностика", "Песочница и кнопка «Починить»", "Тестируйте сборки в плоском мире за 5 секунд и автоматически находите конфликтующие моды", "shield" }
        };

        private static readonly byte[] MagicFooter = Encoding.ASCII.GetBytes("REITPKG1");

        private static string DetectSystemLang()
        {
            try
            {
                string iso = (CultureInfo.CurrentUICulture.TwoLetterISOLanguageName ?? "en").ToLowerInvariant();
                if (iso == "uk") return "uk";
                if (iso == "ru" || iso == "be" || iso == "kk") return "ru";
                if (iso == "de") return "de";
                if (iso == "pl") return "pl";
                if (iso == "es") return "es";
                if (iso == "fr") return "fr";
                if (iso == "tr") return "tr";
                return "en";
            }
            catch { return "en"; }
        }

        private string L(string key)
        {
            var dict = new Dictionary<string, string[]>
            {
                { "tagline", new[] { "Клиент Minecraft, серверы\nи 3D-студия скинов", "Клієнт Minecraft, сервери\nі 3D-студія скінів", "Minecraft client, servers\n& 3D skin studio", "Minecraft-Client, Server\n& 3D-Skin-Studio", "Klient Minecraft, serwery\ni studio skinów 3D", "Cliente Minecraft, servidores\ny estudio de skins 3D", "Client Minecraft, serveurs\net studio de skins 3D", "Minecraft istemcisi, sunucular\nve 3D skin stüdyosu" } },
                { "tagline_uninst", new[] { "Удаление программы\nс вашего компьютера", "Видалення програми\nз вашого компʼютера", "Uninstall Reit Launcher\nfrom this PC", "Reit Launcher von diesem\nPC entfernen", "Odinstaluj Reit Launcher\nz tego komputera", "Desinstalar Reit Launcher\nde este equipo", "Désinstaller Reit Launcher\nde cet ordinateur", "Reit Launcherʼı bu\nbilgisayardan kaldır" } },
                { "step0", new[] { "Язык", "Мова", "Language", "Sprache", "Język", "Idioma", "Langue", "Dil" } },
                { "step1", new[] { "Папка установки", "Тека встановлення", "Install Folder", "Installationsordner", "Folder instalacji", "Carpeta", "Dossier", "Kurulum Klasörü" } },
                { "step2", new[] { "Копирование", "Копіювання", "Installing", "Installation", "Instalacja", "Instalación", "Installation", "Yükleniyor" } },
                { "step3", new[] { "Готово", "Готово", "Ready", "Fertig", "Gotowe", "Listo", "Prêt", "Hazır" } },
                { "ustep1", new[] { "Подтверждение", "Підтвердження", "Confirm", "Bestätigen", "Potwierdzenie", "Confirmar", "Confirmer", "Onay" } },
                { "ustep2", new[] { "Удаление", "Видалення", "Removing", "Entfernen", "Usuwanie", "Eliminando", "Suppression", "Kaldırılıyor" } },
                { "ustep3", new[] { "Завершено", "Завершено", "Removed", "Entfernt", "Usunięto", "Desinstalado", "Supprimé", "Tamamlandı" } },
                { "lang_t", new[] { "Добро пожаловать в Reit", "Ласкаво просимо до Reit", "Welcome to Reit", "Willkommen bei Reit", "Witaj w Reit", "Bienvenido a Reit", "Bienvenue dans Reit", "Reit'e Hoş Geldiniz" } },
                { "lang_s", new[] { "Выберите язык мастера установки", "Оберіть мову майстра встановлення", "Choose your setup language", "Wählen Sie die Installationssprache", "Wybierz język instalatora", "Elige el idioma del instalador", "Choisissez la langue d'installation", "Kurulum dilini seçin" } },
                { "next_btn", new[] { "Продолжить", "Продовжити", "Continue", "Weiter", "Dalej", "Continuar", "Continuer", "Devam" } },
                { "back_btn", new[] { "Назад", "Назад", "Back", "Zurück", "Wstecz", "Atrás", "Retour", "Geri" } },
                { "up_to_date_t", new[] { "Установлена актуальная версия", "Встановлена актуальна версія", "Up to date", "Auf dem neuesten Stand", "Masz najnowszą wersję", "Actualizado", "À jour", "Güncel sürüm kurulu" } },
                { "update_t", new[] { "Обновление Reit Launcher", "Оновлення Reit Launcher", "Update Reit Launcher", "Reit Launcher aktualisieren", "Aktualizacja Reit Launcher", "Actualizar Reit Launcher", "Mettre à jour Reit Launcher", "Reit Launcherʼı Güncelle" } },
                { "newer_t", new[] { "На ПК установлена более новая версия", "На ПК встановлено новішу версію", "Newer version installed", "Neuere Version installiert", "Nowsza wersja zainstalowana", "Versión más reciente instalada", "Version plus récente installée", "Daha yeni sürüm kurulu" } },
                { "choose_folder_t", new[] { "Выберите папку установки", "Оберіть теку встановлення", "Choose installation folder", "Installationsordner wählen", "Wybierz folder instalacji", "Elige carpeta de instalación", "Choisir le dossier", "Kurulum klasörünü seçin" } },
                { "up_to_date_s", new[] { "Сборка v{0} уже установлена на вашем ПК", "Збірку v{0} вже встановлено на вашому ПК", "Build v{0} is already installed", "Build v{0} ist bereits installiert", "Wersja v{0} jest już zainstalowana", "La versión v{0} ya está instalada", "La version v{0} est déjà installée", "v{0} zaten kurulu" } },
                { "update_s", new[] { "Обновляем клиент до v{0} · миры, сборки и настройки сохранятся", "Оновлюємо клієнт до v{0} · світи й збірки збережуться", "Updating to v{0} · worlds, modpacks & settings stay intact", "Aktualisierung auf v{0} · Welten & Profile bleiben erhalten", "Aktualizacja do v{0} · światy i profile zostaną zachowane", "Actualizando a v{0} · mundos y perfiles se conservan", "Mise à jour vers v{0} · vos mondes restent intacts", "v{0} sürümüne güncelleniyor · dünyalar korunur" } },
                { "banner_up_to_date", new[] { "Найдена актуальная сборка v{0} · {1}", "Знайдено актуальну збірку v{0} · {1}", "Current build v{0} found · {1}", "Aktueller Build v{0} gefunden · {1}", "Znaleziono aktualną wersję v{0} · {1}", "Compilación actual v{0} encontrada · {1}", "Version actuelle v{0} trouvée · {1}", "Güncel sürüm v{0} bulundu · {1}" } },
                { "banner_update", new[] { "Обновляем найденную копию ({0}) до актуальной сборки v{1}", "Оновлюємо знайдену копію ({0}) до актуальної збірки v{1}", "Updating existing copy ({0}) to current build v{1}", "Vorhandene Kopie ({0}) wird auf v{1} aktualisiert", "Aktualizacja istniejącej kopii ({0}) do wersji v{1}", "Actualizando copia existente ({0}) a la versión v{1}", "Mise à jour de la copie existante ({0}) vers v{1}", "Mevcut kopya ({0}) v{1} sürümüne güncelleniyor" } },
                { "banner_newer", new[] { "Найдена более новая версия v{0} · в файле v{1}", "Знайдено новішу версію v{0} · у файлі v{1}", "Newer version v{0} found · installer has v{1}", "Neuere Version v{0} gefunden · Setup hat v{1}", "Znaleziono nowszą wersję v{0} · instalator ma v{1}", "Versión más reciente v{0} encontrada · este archivo tiene v{1}", "Version plus récente v{0} trouvée · l'installateur contient v{1}", "Daha yeni sürüm v{0} bulundu · kurucuda v{1} var" } },
                { "local_disk", new[] { "Локальный диск", "Локальний диск", "Local Disk", "Lokaler Datenträger", "Dysk lokalny", "Disco local", "Disque local", "Yerel Disk" } },
                { "browse_desc", new[] { "Выберите папку для установки {0}", "Оберіть теку для встановлення {0}", "Choose installation folder for {0}", "Installationsordner für {0} wählen", "Wybierz folder instalacji dla {0}", "Elige la carpeta de instalación de {0}", "Choisissez le dossier d'installation de {0}", "{0} için kurulum klasörünü seçin" } },
                { "prep_archive", new[] { "Подготовка архива", "Підготовка архіву", "Preparing archive", "Archiv wird vorbereitet", "Przygotowywanie archiwum", "Preparando archivo", "Préparation de l'archive", "Arşiv hazırlanıyor" } },
                { "speed_mbs", new[] { "{0:0.0} МБ/с", "{0:0.0} МБ/с", "{0:0.0} MB/s", "{0:0.0} MB/s", "{0:0.0} MB/s", "{0:0.0} MB/s", "{0:0.0} Mo/s", "{0:0.0} MB/s" } },
                { "err_bad_path", new[] { "Укажите отдельную папку установки (не корень диска и без спецсимволов)", "Вкажіть окрему теку встановлення (не корінь диска та без спецсимволів)", "Please specify a dedicated install folder (not a drive root or special characters)", "Bitte geben Sie einen eigenen Installationsordner an (nicht das Stammverzeichnis)", "Wskaż osobny folder instalacji (nie katalog główny dysku i bez znaków specjalnych)", "Indica una carpeta de instalación dedicada (no la raíz del disco ni caracteres especiales)", "Veuillez indiquer un dossier dédié (pas la racine du disque ni caractères spéciaux)", "Lütfen ayrı bir kurulum klasörü belirtin (sürücü kökü veya özel karakter olmadan)" } },
                { "done_updated", new[] { "Обновлено до v{0} в {1}", "Оновлено до v{0} у {1}", "Updated to v{0} in {1}", "Aktualisiert auf v{0} in {1}", "Zaktualizowano do v{0} w {1}", "Actualizado a v{0} en {1}", "Mis à jour vers v{0} dans {1}", "{1} konumunda v{0} sürümüne güncellendi" } },
                { "done_installed", new[] { "Установлено v{0} в {1}", "Встановлено v{0} у {1}", "Installed v{0} in {1}", "Installiert v{0} in {1}", "Zainstalowano v{0} w {1}", "Instalado v{0} en {1}", "Installé v{0} dans {1}", "{1} konumuna v{0} kuruldu" } },
                { "err_install", new[] { "Ошибка установки: {0}", "Помилка встановлення: {0}", "Installation error: {0}", "Installationsfehler: {0}", "Błąd instalacji: {0}", "Error de instalación: {0}", "Erreur d'installation : {0}", "Kurulum hatası: {0}" } },
                { "newer_s", new[] { "Найдена версия v{0}, установщик содержит v{1}", "Знайдено версію v{0}, встановлювач містить v{1}", "Found v{0} on PC; this setup holds v{1}", "Gefunden v{0}; Setup enthält v{1}", "Znaleziono v{0}; instalator zawiera v{1}", "Se encontró v{0}; el instalador contiene v{1}", "Trouvé v{0} ; l'installateur contient v{1}", "PC'de v{0} bulundu; kurucu v{1} içeriyor" } },
                { "fresh_s", new[] { "Укажите диск и папку назначения · требуется ~245 МБ", "Вкажіть диск і теку призначення · потрібно ~245 МБ", "Pick a drive & destination folder · ~245 MB", "Laufwerk & Zielordner wählen · ~245 MB", "Wybierz dysk i folder · ~245 MB", "Elige unidad y carpeta · ~245 MB", "Choisissez un disque · ~245 Mo", "Disk ve klasör seçin · ~245 MB" } },
                { "desktop_lnk", new[] { "Ярлык на Рабочий стол", "Ярлик на Робочий стіл", "Desktop shortcut", "Desktop-Verknüpfung", "Skrót na pulpicie", "Acceso directo en escritorio", "Raccourci Bureau", "Masaüstü kısayolu" } },
                { "start_lnk", new[] { "Меню «Пуск»", "Меню «Пуск»", "Start Menu", "Startmenü", "Menu Start", "Menú Inicio", "Menu Démarrer", "Başlat Menüsü" } },
                { "reinstall", new[] { "Переустановить", "Перевстановити", "Reinstall", "Neu installieren", "Zainstaluj ponownie", "Reinstalar", "Réinstaller", "Yeniden Kur" } },
                { "install_anyway", new[] { "Установить всё равно", "Встановити все одно", "Install anyway", "Trotzdem installieren", "Zainstaluj mimo to", "Instalar de todos modos", "Installer quand même", "Yine de Kur" } },
                { "open_launcher", new[] { "Открыть Reit Launcher", "Відкрити Reit Launcher", "Open Reit Launcher", "Reit Launcher öffnen", "Otwórz Reit Launcher", "Abrir Reit Launcher", "Ouvrir Reit Launcher", "Reit Launcherʼı Aç" } },
                { "update_btn", new[] { "Обновить", "Оновити", "Update", "Aktualisieren", "Aktualizuj", "Actualizar", "Mettre à jour", "Güncelle" } },
                { "install_btn", new[] { "Установить", "Встановити", "Install", "Installieren", "Zainstaluj", "Instalar", "Installer", "Kur" } },
                { "rec_badge", new[] { "Рекомендуем", "Рекомендуємо", "Recommended", "Empfohlen", "Zalecany", "Recomendado", "Recommandé", "Önerilen" } },
                { "free_gb", new[] { "Свободно {0:0.0} из {1:0.0} ГБ", "Вільно {0:0.0} з {1:0.0} ГБ", "{0:0.0} of {1:0.0} GB free", "{0:0.0} von {1:0.0} GB frei", "Wolne {0:0.0} z {1:0.0} GB", "{0:0.0} de {1:0.0} GB libres", "{0:0.0} sur {1:0.0} Go libres", "{1:0.0} GB içinde {0:0.0} GB boş" } },
                { "dest_path", new[] { "Путь назначения", "Шлях встановлення", "Destination folder", "Zielordner", "Ścieżka docelowa", "Ruta de destino", "Dossier de destination", "Hedef klasör" } },
                { "browse", new[] { "Изменить", "Змінити", "Browse", "Ändern", "Zmień", "Cambiar", "Parcourir", "Değiştir" } },
                { "close", new[] { "Закрыть", "Закрити", "Close", "Schließen", "Zamknij", "Cerrar", "Fermer", "Kapat" } },
                { "installing_t", new[] { "Установка Reit Launcher", "Встановлення Reit Launcher", "Installing Reit Launcher", "Reit Launcher wird installiert", "Instalacja Reit Launcher", "Instalando Reit Launcher", "Installation de Reit Launcher", "Reit Launcher Yükleniyor" } },
                { "updating_t", new[] { "Обновление Reit Launcher", "Оновлення Reit Launcher", "Updating Reit Launcher", "Reit Launcher wird aktualisiert", "Aktualizacja Reit Launcher", "Actualizando Reit Launcher", "Mise à jour de Reit Launcher", "Reit Launcher Güncelleniyor" } },
                { "installing_s", new[] { "Распаковка файлов клиента и настройка ярлыков", "Розпакування файлів клієнта та ярликів", "Extracting client files & configuring shortcuts", "Dateien entpacken & Verknüpfungen erstellen", "Rozpakowywanie plików i skrótów", "Extrayendo archivos y accesos", "Extraction et création des raccourcis", "Dosyalar çıkarılıyor" } },
                { "ready_t", new[] { "Reit Launcher готов к запуску", "Reit Launcher готовий до запуску", "Reit Launcher is ready", "Reit Launcher ist bereit", "Reit Launcher gotowy do startu", "Reit Launcher listo para jugar", "Reit Launcher est prêt", "Reit Launcher başlatmaya hazır" } },
                { "updated_t", new[] { "Reit Launcher обновлён", "Reit Launcher оновлено", "Reit Launcher updated", "Reit Launcher aktualisiert", "Reit Launcher zaktualizowany", "Reit Launcher actualizado", "Reit Launcher mis à jour", "Reit Launcher güncellendi" } },
                { "open_dir", new[] { "Открыть папку", "Відкрити теку", "Open Folder", "Ordner öffnen", "Otwórz folder", "Abrir carpeta", "Ouvrir dossier", "Klasörü Aç" } },
                { "uninst_title", new[] { "Удаление Reit Launcher", "Видалення Reit Launcher", "Uninstall Reit Launcher", "Reit Launcher deinstallieren", "Odinstaluj Reit Launcher", "Desinstalar Reit Launcher", "Désinstaller Reit Launcher", "Reit Launcherʼı Kaldır" } },
                { "uninst_sub", new[] { "Программа и ярлыки будут удалены из {0}", "Програму та ярлыки буде видалено з {0}", "Application files and shortcuts will be removed from {0}", "Programmdateien werden aus {0} entfernt", "Program i skróty zostaną usunięte z {0}", "El programa y los accesos se eliminarán de {0}", "L'application et les raccourcis seront supprimés de {0}", "Uygulama ve kısayollar {0} konumundan kaldırılacak" } },
                { "uninst_keep_data", new[] { "Также удалить миры, сборки и настройки (.reit-minecraft и userData)", "Також видалити світи, збірки та налаштування (.reit-minecraft і userData)", "Also delete Minecraft worlds, modpacks and launcher settings (.reit-minecraft)", "Auch Welten, Modpacks und Einstellungen löschen", "Usuń też światy, mody i ustawienia (.reit-minecraft)", "Eliminar también mundos, modpacks y ajustes", "Supprimer aussi les mondes et paramètres (.reit-minecraft)", "Dünyaları ve ayarları da sil (.reit-minecraft)" } },
                { "uninst_btn", new[] { "Удалить лаунчер", "Видалити лаунчер", "Uninstall", "Deinstallieren", "Odinstaluj", "Desinstalar", "Désinstaller", "Kaldır" } },
                { "uninst_cancel", new[] { "Отмена", "Скасувати", "Cancel", "Abbrechen", "Anuluj", "Cancelar", "Annuler", "İptal" } },
                { "uninst_done_t", new[] { "Reit Launcher удалён", "Reit Launcher видалено", "Reit Launcher uninstalled", "Reit Launcher deinstalliert", "Reit Launcher usunięty", "Reit Launcher desinstalado", "Reit Launcher désinstallé", "Reit Launcher kaldırıldı" } },
                { "uninst_done_s", new[] { "Все файлы программы и записи реестра чисто удалены.", "Усі файли програми та записи реєстру чисто видалено.", "Program files, shortcuts and registry keys removed cleanly.", "Alle Programmdateien und Einträge wurden sauber entfernt.", "Pliki programu i wpisy rejestru zostały usunięte.", "Todos los archivos y registros se han eliminado.", "Fichiers et entrées du registre supprimés proprement.", "Tüm program dosyaları ve kayıtları temizlendi." } }
            };
            int idx = uiLang == "ru" ? 0 : uiLang == "uk" ? 1 : uiLang == "en" ? 2 : uiLang == "de" ? 3 : uiLang == "pl" ? 4 : uiLang == "es" ? 5 : uiLang == "fr" ? 6 : 7;
            string[] arr;
            if (dict.TryGetValue(key, out arr) && idx < arr.Length) return arr[idx];
            return key;
        }

        public SetupWindow(bool isUninstall = false, string targetUninstDir = "", string shotOutDir = "")
        {
            uninstallMode = isUninstall;
            string rawUninst = !string.IsNullOrWhiteSpace(targetUninstDir)
                ? targetUninstDir
                : System.IO.Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location) ?? "";
            uninstallTargetDir = SanitizeUninstallDir(rawUninst);
            screenshotOutDir = (shotOutDir ?? "").Trim();

            Title = "Reit Launcher";
            Width = 880;
            Height = 604;
            WindowStartupLocation = WindowStartupLocation.CenterScreen;
            WindowStyle = WindowStyle.None;
            AllowsTransparency = false;
            Background = new SolidColorBrush(BgAmoledSidebar);
            ResizeMode = ResizeMode.NoResize;
            FontFamily = EmbeddedUiFont;
            FontWeight = FontWeights.Medium;
            UseLayoutRounding = false;
            SnapsToDevicePixels = true;
            TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
            TextOptions.SetTextRenderingMode(this, TextRenderingMode.Grayscale);
            TextOptions.SetTextHintingMode(this, TextHintingMode.Fixed);
            SourceInitialized += (s, e) =>
            {
                try
                {
                    var hwnd = new WindowInteropHelper(this).Handle;
                    int dark = 1;
                    DwmSetWindowAttribute(hwnd, 20, ref dark, sizeof(int));
                    int round = 2; // DWMWCP_ROUND on Windows 11
                    DwmSetWindowAttribute(hwnd, 33, ref round, sizeof(int));
                }
                catch { }
            };

            if (!uninstallMode)
            {
                LoadDrives();
                DetectExistingInstallation();
            }
            BuildUi();
            SwitchStep(0);

            if (!string.IsNullOrEmpty(screenshotOutDir))
            {
                Loaded += async (s, e) => await CapturePreviewShotsAsync();
            }
        }

        private async Task CapturePreviewShotsAsync()
        {
            try
            {
                Directory.CreateDirectory(screenshotOutDir);
                for (int step = 0; step <= 3; step++)
                {
                    if (step == 3 && string.IsNullOrEmpty(installedExePath))
                    {
                        installedExePath = @"D:\Reit Launcher\Reit Launcher.exe";
                        if (finishedPathText != null) finishedPathText.Text = @"Установлено в D:\Reit Launcher";
                    }
                    if (step == 2 && progressPctText != null)
                    {
                        progFillCol.Width = new GridLength(0.68, GridUnitType.Star);
                        progRemCol.Width = new GridLength(0.32, GridUnitType.Star);
                        progressPctText.Text = "68%";
                        progressSpeedText.Text = "184.2 МБ/с";
                        progressFilesText.Text = "92 / 136";
                        progressLogText.Text = @"resources\app.asar";
                    }
                    SwitchStep(step);
                    await Task.Delay(250);
                    RenderSelfToPng(System.IO.Path.Combine(screenshotOutDir, "step" + step + ".png"));
                }
            }
            catch { }
            Close();
        }

        private void RenderSelfToPng(string outPath)
        {
            var dv = new DrawingVisual();
            using (var dc = dv.RenderOpen())
            {
                dc.DrawRectangle(new VisualBrush(windowCardOuter), null, new Rect(0, 0, windowCardOuter.ActualWidth, windowCardOuter.ActualHeight));
            }
            int w = Math.Max(1, (int)Math.Ceiling(windowCardOuter.ActualWidth));
            int h = Math.Max(1, (int)Math.Ceiling(windowCardOuter.ActualHeight));
            var rtb = new RenderTargetBitmap(w, h, 96, 96, PixelFormats.Pbgra32);
            rtb.Render(dv);
            var enc = new PngBitmapEncoder();
            enc.Frames.Add(BitmapFrame.Create(rtb));
            using (var fs = File.Create(outPath)) enc.Save(fs);
        }

        private void LoadDrives()
        {
            var raw = new List<DriveOption>();
            foreach (var d in DriveInfo.GetDrives())
            {
                try
                {
                    if (!d.IsReady) continue;
                    if (d.DriveType != DriveType.Fixed && d.DriveType != DriveType.Removable) continue;
                    double freeGb = Math.Round(d.AvailableFreeSpace / (1024.0 * 1024.0 * 1024.0), 1);
                    double totalGb = Math.Max(0.1, Math.Round(d.TotalSize / (1024.0 * 1024.0 * 1024.0), 1));
                    string root = d.Name;
                    string defPath = root.StartsWith("C", StringComparison.OrdinalIgnoreCase)
                        ? System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Reit Launcher")
                        : System.IO.Path.Combine(root, "Reit Launcher");
                    raw.Add(new DriveOption
                    {
                        Root = root,
                        Label = string.IsNullOrWhiteSpace(d.VolumeLabel) ? "" : d.VolumeLabel,
                        FreeGb = freeGb,
                        TotalGb = totalGb,
                        UsedRatio = Math.Min(0.96, Math.Max(0.05, (totalGb - freeGb) / totalGb)),
                        DefaultPath = defPath
                    });
                }
                catch { }
            }

            if (raw.Count == 0)
            {
                raw.Add(new DriveOption
                {
                    Root = "C:\\",
                    Label = "System",
                    FreeGb = 20,
                    TotalGb = 100,
                    UsedRatio = 0.8,
                    DefaultPath = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Reit Launcher")
                });
            }

            var nonC = raw.Where(x => !x.Root.StartsWith("C", StringComparison.OrdinalIgnoreCase) && x.FreeGb >= 1.0)
                          .OrderByDescending(x => x.FreeGb)
                          .FirstOrDefault();
            var best = nonC ?? raw.OrderByDescending(x => x.FreeGb).First();
            best.Recommended = true;
            selectedRoot = best.Root;
            drives = raw;
        }

        private static int CompareSemVer(string a, string b)
        {
            Version va, vb;
            if (!Version.TryParse((a ?? "0.0.0").Split('-')[0], out va)) va = new Version(0, 0, 0);
            if (!Version.TryParse((b ?? "0.0.0").Split('-')[0], out vb)) vb = new Version(0, 0, 0);
            return va.CompareTo(vb);
        }

        private static string ReadIniValue(string[] lines, string key)
        {
            string prefix = key + "=";
            for (int i = 0; i < lines.Length; i++)
            {
                string line = (lines[i] ?? "").Trim();
                if (line.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
                    return line.Substring(prefix.Length).Trim();
            }
            return "";
        }

        private void DetectExistingInstallation()
        {
            var info = new ExistingInstallInfo { Status = InstallStatusKind.NotInstalled };
            string regDir = "", regVer = "", regBuildId = "";
            long regBuildStamp = 0;

            try
            {
                using (var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\ReitLauncher"))
                {
                    if (key != null)
                    {
                        regDir = (key.GetValue("InstallLocation") as string ?? "").Trim();
                        regVer = (key.GetValue("DisplayVersion") as string ?? "").Trim();
                        regBuildId = (key.GetValue("ReitBuildId") as string ?? "").Trim();
                        long.TryParse(key.GetValue("ReitBuildStamp") as string ?? "0", out regBuildStamp);
                    }
                }
            }
            catch { }

            var candidateDirs = new List<string>();
            if (!string.IsNullOrEmpty(regDir)) candidateDirs.Add(regDir);
            for (int i = 0; i < drives.Count; i++) candidateDirs.Add(drives[i].DefaultPath);

            string foundDir = "", foundExe = "";
            foreach (var dir in candidateDirs)
            {
                if (string.IsNullOrWhiteSpace(dir)) continue;
                try
                {
                    string exe = System.IO.Path.Combine(dir, "Reit Launcher.exe");
                    if (File.Exists(exe))
                    {
                        foundDir = dir.TrimEnd('\\', '/');
                        foundExe = exe;
                        break;
                    }
                }
                catch { }
            }

            if (string.IsNullOrEmpty(foundExe))
            {
                existingInstall = info;
                return;
            }

            string fileVer = "", fileBuildId = "";
            long fileStamp = 0;
            try
            {
                string metaFile = System.IO.Path.Combine(foundDir, ".reit-version");
                if (File.Exists(metaFile))
                {
                    var lines = File.ReadAllLines(metaFile, Encoding.UTF8);
                    fileVer = ReadIniValue(lines, "version");
                    fileBuildId = ReadIniValue(lines, "buildId");
                    long.TryParse(ReadIniValue(lines, "buildStamp"), out fileStamp);
                }
            }
            catch { }

            string installedVer = !string.IsNullOrEmpty(fileVer) ? fileVer : (!string.IsNullOrEmpty(regVer) ? regVer : "1.0.0");
            string installedBuildId = !string.IsNullOrEmpty(fileBuildId) ? fileBuildId : regBuildId;
            long installedStamp = fileStamp > 0 ? fileStamp : regBuildStamp;

            info.InstallDir = foundDir;
            info.ExePath = foundExe;
            info.InstalledVersion = installedVer;
            info.InstalledBuildId = installedBuildId;
            info.InstalledBuildStamp = installedStamp;

            int cmp = CompareSemVer(installedVer, BuildMeta.Version);
            if (cmp < 0) info.Status = InstallStatusKind.UpdateAvailable;
            else if (cmp > 0) info.Status = InstallStatusKind.NewerInstalled;
            else if (!string.IsNullOrEmpty(installedBuildId) && string.Equals(installedBuildId, BuildMeta.BuildId, StringComparison.OrdinalIgnoreCase))
                info.Status = InstallStatusKind.UpToDate;
            else if (installedStamp > BuildMeta.BuildStamp)
                info.Status = InstallStatusKind.NewerInstalled;
            else
                info.Status = InstallStatusKind.UpdateAvailable;

            existingInstall = info;
            installedExePath = foundExe;
            string root = (System.IO.Path.GetPathRoot(foundDir) ?? "").TrimEnd('\\') + "\\";
            var matchedDrive = drives.FirstOrDefault(x => string.Equals(x.Root, root, StringComparison.OrdinalIgnoreCase));
            if (matchedDrive != null) selectedRoot = matchedDrive.Root;
        }

        private void BuildUi()
        {
            stepDots.Clear();
            stepLabels.Clear();
            stepConnectors.Clear();

            var rootLift = new TranslateTransform(0, 0);
            windowCardOuter = new Border
            {
                Background = new SolidColorBrush(BgAmoledSidebar),
                BorderBrush = new SolidColorBrush(ShellEdge),
                BorderThickness = new Thickness(1),
                ClipToBounds = true,
                RenderTransform = rootLift
            };

            if (string.IsNullOrEmpty(screenshotOutDir))
            {
                windowCardOuter.Opacity = 0;
                rootLift.Y = 8;
                windowCardOuter.Loaded += (s, e) =>
                {
                    var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
                    windowCardOuter.BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(260)) { EasingFunction = ease });
                    rootLift.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(8, 0, TimeSpan.FromMilliseconds(280)) { EasingFunction = ease });
                };
            }

            var rootGrid = new Grid();
            rootGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(256) });
            rootGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            // LEFT AMOLED PANEL (#000000) — clean tone separation against #060608 workspace (no heavy borders)
            var leftHost = new Border
            {
                Background = new SolidColorBrush(BgAmoledSidebar),
                Padding = new Thickness(28, 28, 24, 28)
            };
            leftHost.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            var leftDock = new DockPanel { LastChildFill = true };

            var topIdentity = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Left,
                VerticalAlignment = VerticalAlignment.Top
            };
            var heroSquircle = new Border
            {
                Width = 54,
                Height = 54,
                CornerRadius = new CornerRadius(12),
                Background = new SolidColorBrush(BgSurface),
                HorizontalAlignment = HorizontalAlignment.Left,
                Margin = new Thickness(0, 0, 0, 18),
                Child = CreateAuthenticLogoMark(42)
            };
            topIdentity.Children.Add(heroSquircle);

            topIdentity.Children.Add(new TextBlock
            {
                Text = "Reit Launcher",
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 21,
                FontWeight = FontWeights.Bold
            });

            sidebarTaglineText = new TextBlock
            {
                Text = L(uninstallMode ? "tagline_uninst" : "tagline"),
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 13,
                FontWeight = FontWeights.Medium,
                LineHeight = 20,
                Margin = new Thickness(0, 6, 0, 0)
            };
            topIdentity.Children.Add(sidebarTaglineText);

            sidebarVerText = new TextBlock
            {
                Text = "Beta  ·  Windows x64",
                Foreground = new SolidColorBrush(InkMuted),
                FontSize = 12,
                FontWeight = FontWeights.Medium,
                Margin = new Thickness(0, 10, 0, 0)
            };
            Typography.SetNumeralAlignment(sidebarVerText, FontNumeralAlignment.Tabular);
            topIdentity.Children.Add(sidebarVerText);

            DockPanel.SetDock(topIdentity, Dock.Top);
            leftDock.Children.Add(topIdentity);

            // Clean un-numbered timeline steps (ordered by position & state dot, per taste-skill rules)
            var stepRail = new StackPanel { VerticalAlignment = VerticalAlignment.Bottom };
            string[] names = uninstallMode
                ? new[] { L("step0"), L("ustep1"), L("ustep2"), L("ustep3") }
                : new[] { L("step0"), L("step1"), L("step2"), L("step3") };

            for (int i = 0; i < names.Length; i++)
            {
                var stepRow = new StackPanel();
                var row = new Grid { Height = 26 };
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(28) });
                row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

                var dot = new Border
                {
                    Width = 18,
                    Height = 18,
                    CornerRadius = new CornerRadius(9),
                    Background = new SolidColorBrush(BgSurface),
                    HorizontalAlignment = HorizontalAlignment.Left,
                    VerticalAlignment = VerticalAlignment.Center
                };
                var lbl = new TextBlock
                {
                    Text = names[i],
                    Foreground = new SolidColorBrush(InkMuted),
                    FontSize = 13.5,
                    FontWeight = FontWeights.Medium,
                    VerticalAlignment = VerticalAlignment.Center
                };
                stepDots.Add(dot);
                stepLabels.Add(lbl);
                Grid.SetColumn(dot, 0);
                Grid.SetColumn(lbl, 1);
                row.Children.Add(dot);
                row.Children.Add(lbl);
                stepRow.Children.Add(row);

                if (i < names.Length - 1)
                {
                    var connector = new Border
                    {
                        Width = 1.5,
                        Height = 14,
                        Background = new SolidColorBrush(BgSurfaceHover),
                        HorizontalAlignment = HorizontalAlignment.Left,
                        Margin = new Thickness(8.25, 2, 0, 2)
                    };
                    stepConnectors.Add(connector);
                    stepRow.Children.Add(connector);
                }

                stepRail.Children.Add(stepRow);
            }
            DockPanel.SetDock(stepRail, Dock.Bottom);
            leftDock.Children.Add(stepRail);

            leftHost.Child = leftDock;
            Grid.SetColumn(leftHost, 0);
            rootGrid.Children.Add(leftHost);

            // RIGHT WORKSPACE (#060608 AMOLED depth step, NO theme switcher!)
            var rightShell = new Border { Background = new SolidColorBrush(BgAmoledCanvas) };
            var rightGrid = new Grid();
            rightGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(46) });
            rightGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

            var chromeBar = new Border { Background = Brushes.Transparent, Padding = new Thickness(36, 12, 18, 0) };
            chromeBar.MouseLeftButtonDown += (s, e) => { if (e.ButtonState == MouseButtonState.Pressed) DragMove(); };
            var chromeDock = new DockPanel { LastChildFill = false };

            var winBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };
            winBtns.Children.Add(CreateChromeVectorBtn("M 5,12 L 19,12", () => WindowState = WindowState.Minimized));
            var closeBtn = CreateChromeVectorBtn("M 6,6 L 18,18 M 18,6 L 6,18", () => { if (currentStep != 2) Close(); });
            closeBtn.Margin = new Thickness(4, 0, 0, 0);
            winBtns.Children.Add(closeBtn);
            DockPanel.SetDock(winBtns, Dock.Right);
            chromeDock.Children.Add(winBtns);
            chromeBar.Child = chromeDock;
            Grid.SetRow(chromeBar, 0);
            rightGrid.Children.Add(chromeBar);

            pageHostGrid = new Grid { Margin = new Thickness(36, 8, 36, 30) };
            Grid.SetRow(pageHostGrid, 1);
            BuildPagesIntoHost();
            rightGrid.Children.Add(pageHostGrid);

            rightShell.Child = rightGrid;
            Grid.SetColumn(rightShell, 1);
            rootGrid.Children.Add(rightShell);

            windowCardOuter.Child = rootGrid;
            Content = windowCardOuter;
        }

        private void BuildPagesIntoHost()
        {
            pageHostGrid.Children.Clear();
            driveTileBorders.Clear();
            driveBarFills.Clear();
            driveRadioDots.Clear();
            step0Page = BuildLanguageStep();
            step1Page = uninstallMode ? BuildUninstallStep1() : BuildStep1();
            step2Page = BuildStep2();
            step3Page = uninstallMode ? BuildUninstallStep3() : BuildStep3();
            pageHostGrid.Children.Add(step0Page);
            pageHostGrid.Children.Add(step1Page);
            pageHostGrid.Children.Add(step2Page);
            pageHostGrid.Children.Add(step3Page);
        }

        private void RefreshLocalizedPages()
        {
            if (sidebarTaglineText != null) sidebarTaglineText.Text = L(uninstallMode ? "tagline_uninst" : "tagline");
            if (sidebarVerText != null) sidebarVerText.Text = "Beta  ·  Windows x64";
            string[] names = uninstallMode
                ? new[] { L("step0"), L("ustep1"), L("ustep2"), L("ustep3") }
                : new[] { L("step0"), L("step1"), L("step2"), L("step3") };
            for (int i = 0; i < stepLabels.Count && i < names.Length; i++)
                stepLabels[i].Text = names[i];
            string prevPath = pathBox != null ? pathBox.Text : "";
            BuildPagesIntoHost();
            if (!uninstallMode && pathBox != null && !string.IsNullOrEmpty(prevPath)) pathBox.Text = prevPath;
            SwitchStep(currentStep < 0 ? 0 : currentStep);
        }

        private Border BuildLanguageStep()
        {
            var container = new Border();
            var dock = new DockPanel { LastChildFill = true };

            var header = new StackPanel { Margin = new Thickness(0, 8, 0, 24) };
            var langHeading = new TextBlock
            {
                Text = L("lang_t"),
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 28,
                FontWeight = FontWeights.Bold
            };
            TextOptions.SetTextFormattingMode(langHeading, TextFormattingMode.Ideal);
            header.Children.Add(langHeading);
            header.Children.Add(new TextBlock
            {
                Text = L("lang_s"),
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 14,
                LineHeight = 21,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 6, 0, 0)
            });
            DockPanel.SetDock(header, Dock.Top);
            dock.Children.Add(header);

            var footer = new DockPanel { LastChildFill = false, Margin = new Thickness(0, 18, 0, 0) };
            var btnNext = CreateLimeButton(L("next_btn"), true);
            btnNext.Click += (s, e) => SwitchStep(1);
            DockPanel.SetDock(btnNext, Dock.Right);
            footer.Children.Add(btnNext);
            DockPanel.SetDock(footer, Dock.Bottom);
            dock.Children.Add(footer);

            string[][] langOptions = new[]
            {
                new[] { "ru", "Русский", "Россия и СНГ" },
                new[] { "uk", "Українська", "Україна" },
                new[] { "en", "English", "Global English" },
                new[] { "de", "Deutsch", "Deutschland · Österreich" },
                new[] { "pl", "Polski", "Polska" },
                new[] { "es", "Español", "España · LATAM" },
                new[] { "fr", "Français", "France · Canada" },
                new[] { "tr", "Türkçe", "Türkiye" }
            };

            var grid = new Grid { VerticalAlignment = VerticalAlignment.Top };
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            int rows = 4;
            for (int r = 0; r < rows; r++) grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            for (int i = 0; i < langOptions.Length; i++)
            {
                string code = langOptions[i][0];
                string title = langOptions[i][1];
                string subtitle = langOptions[i][2];
                bool active = uiLang == code;
                int row = i / 2;
                int col = i % 2;

                // Tone-step flat surface: zero border lines at rest, crisp Lime ring + subtle tint when active
                var card = new Border
                {
                    Background = new SolidColorBrush(active ? LimeTint : BgSurface),
                    BorderBrush = new SolidColorBrush(active ? Lime : Colors.Transparent),
                    BorderThickness = new Thickness(1.5),
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(16, 13, 16, 13),
                    Margin = new Thickness(col == 0 ? 0 : 6, 0, col == 1 ? 0 : 6, row < rows - 1 ? 10 : 0),
                    Cursor = Cursors.Hand
                };
                card.MouseEnter += (s, e) => { if (uiLang != code) card.Background = new SolidColorBrush(BgSurfaceHover); };
                card.MouseLeave += (s, e) => { if (uiLang != code) card.Background = new SolidColorBrush(BgSurface); };

                var rowDock = new DockPanel { LastChildFill = true };

                var activeMark = active
                    ? (UIElement)CreateVectorIcon("M 5,13 L 9.5,17.5 L 19,7", 15, Lime, true, 2.2)
                    : new Border { Width = 15, Height = 15 };
                DockPanel.SetDock(activeMark, Dock.Right);
                rowDock.Children.Add(activeMark);

                var textCol = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
                textCol.Children.Add(new TextBlock
                {
                    Text = title,
                    Foreground = new SolidColorBrush(InkPrimary),
                    FontSize = 14.5,
                    FontWeight = active ? FontWeights.Bold : FontWeights.SemiBold
                });
                textCol.Children.Add(new TextBlock
                {
                    Text = subtitle,
                    Foreground = new SolidColorBrush(active ? Lime : InkMuted),
                    FontSize = 12,
                    Margin = new Thickness(0, 2, 0, 0)
                });
                rowDock.Children.Add(textCol);

                card.Child = rowDock;
                card.MouseLeftButtonUp += (s, e) =>
                {
                    if (uiLang == code) return;
                    uiLang = code;
                    RefreshLocalizedPages();
                };
                Grid.SetRow(card, row);
                Grid.SetColumn(card, col);
                grid.Children.Add(card);
            }

            dock.Children.Add(grid);
            container.Child = dock;
            return container;
        }

        private Border BuildUninstallStep1()
        {
            var container = new Border();
            var dock = new DockPanel { LastChildFill = true };

            var header = new StackPanel { Margin = new Thickness(0, 8, 0, 24) };
            var uninstHeading = new TextBlock
            {
                Text = L("uninst_title"),
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 28,
                FontWeight = FontWeights.Bold
            };
            TextOptions.SetTextFormattingMode(uninstHeading, TextFormattingMode.Ideal);
            header.Children.Add(uninstHeading);
            header.Children.Add(new TextBlock
            {
                Text = string.Format(L("uninst_sub"), uninstallTargetDir),
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 14,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 8, 0, 0)
            });
            DockPanel.SetDock(header, Dock.Top);
            dock.Children.Add(header);

            var footer = new DockPanel { LastChildFill = false, Margin = new Thickness(0, 16, 0, 0) };
            var backBtn = CreateSecondaryButton(L("back_btn"), () => SwitchStep(0));
            backBtn.Height = 40;
            backBtn.Padding = new Thickness(18, 8, 18, 8);
            DockPanel.SetDock(backBtn, Dock.Left);
            footer.Children.Add(backBtn);

            var btns = new StackPanel { Orientation = Orientation.Horizontal, HorizontalAlignment = HorizontalAlignment.Right };
            var cancelBtn = CreateSecondaryButton(L("uninst_cancel"), () => Close());
            cancelBtn.Height = 40;
            cancelBtn.Padding = new Thickness(18, 8, 18, 8);
            cancelBtn.Margin = new Thickness(0, 0, 10, 0);
            var removeBtn = MakeFlatButton(L("uninst_btn"), Color.FromRgb(220, 38, 38), Color.FromRgb(239, 68, 68), Colors.White, 8);
            removeBtn.Height = 40;
            removeBtn.Padding = new Thickness(20, 8, 20, 8);
            removeBtn.FontWeight = FontWeights.SemiBold;
            removeBtn.Click += (s, e) => BeginUninstall();
            btns.Children.Add(cancelBtn);
            btns.Children.Add(removeBtn);
            DockPanel.SetDock(btns, Dock.Right);
            footer.Children.Add(btns);
            DockPanel.SetDock(footer, Dock.Bottom);
            dock.Children.Add(footer);

            var midCard = new Border
            {
                Background = new SolidColorBrush(BgSurface),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(20),
                VerticalAlignment = VerticalAlignment.Top
            };
            var stack = new StackPanel();
            chkRemoveGameData = MakeCustomCheckBox(L("uninst_keep_data"), false);
            stack.Children.Add(chkRemoveGameData);
            midCard.Child = stack;
            dock.Children.Add(midCard);

            container.Child = dock;
            return container;
        }

        private Border BuildUninstallStep3()
        {
            var container = new Border();
            var stack = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            step3CheckCircle = new Border
            {
                Width = 52,
                Height = 52,
                CornerRadius = new CornerRadius(10),
                Background = new SolidColorBrush(LimeTint),
                HorizontalAlignment = HorizontalAlignment.Left,
                Margin = new Thickness(0, 0, 0, 20),
                RenderTransformOrigin = new Point(0.5, 0.5),
                RenderTransform = new ScaleTransform(1, 1),
                Child = CreateVectorIcon("M 4.5,12.5 L 9.5,17.5 L 19.5,6.5", 22, Lime, true, 2.5)
            };
            stack.Children.Add(step3CheckCircle);
            step3TitleText = new TextBlock
            {
                Text = L("uninst_done_t"),
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 28,
                FontWeight = FontWeights.Bold
            };
            TextOptions.SetTextFormattingMode(step3TitleText, TextFormattingMode.Ideal);
            stack.Children.Add(step3TitleText);
            finishedPathText = new TextBlock
            {
                Text = L("uninst_done_s"),
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 14,
                Margin = new Thickness(0, 8, 0, 24),
                TextWrapping = TextWrapping.Wrap
            };
            stack.Children.Add(finishedPathText);
            var btnExit = CreateLimeButton(L("close"), false);
            btnExit.Click += (s, e) => Close();
            stack.Children.Add(btnExit);
            container.Child = stack;
            return container;
        }

        private async void BeginUninstall()
        {
            bool wipeData = chkRemoveGameData != null && chkRemoveGameData.IsChecked == true;
            SwitchStep(2);
            await Task.Run(() =>
            {
                try
                {
                    StopLauncherProcesses(uninstallTargetDir);
                    string deskLnk = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Reit Launcher.lnk");
                    if (File.Exists(deskLnk)) try { File.Delete(deskLnk); } catch { }
                    string smDir = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Reit Launcher");
                    if (Directory.Exists(smDir)) try { Directory.Delete(smDir, true); } catch { }
                    try { Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\ReitLauncher", false); } catch { }

                    if (wipeData)
                    {
                        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
                        foreach (var dirName in new[] { ".reit-minecraft", "Reit Launcher", "reit-launcher", "Reit Lite" })
                        {
                            string target = System.IO.Path.Combine(appData, dirName);
                            if (Directory.Exists(target)) try { Directory.Delete(target, true); } catch { }
                        }
                    }

                    if (string.IsNullOrEmpty(uninstallTargetDir) || !IsValidatedUninstallDirectory(uninstallTargetDir))
                    {
                        return;
                    }

                    string selfExe = Assembly.GetExecutingAssembly().Location;
                    if (Directory.Exists(uninstallTargetDir))
                    {
                        var entries = Directory.GetFileSystemEntries(uninstallTargetDir);
                        int total = Math.Max(1, entries.Length);
                        for (int i = 0; i < entries.Length; i++)
                        {
                            string entry = entries[i];
                            if (string.Equals(System.IO.Path.GetFullPath(entry), System.IO.Path.GetFullPath(selfExe), StringComparison.OrdinalIgnoreCase)) continue;
                            try
                            {
                                if (Directory.Exists(entry)) Directory.Delete(entry, true);
                                else File.Delete(entry);
                            }
                            catch { }
                            int idx = i + 1;
                            Dispatcher.Invoke(() =>
                            {
                                double ratio = (double)idx / total;
                                progFillCol.Width = new GridLength(Math.Max(0.001, ratio), GridUnitType.Star);
                                progRemCol.Width = new GridLength(Math.Max(0.001, 1.0 - ratio), GridUnitType.Star);
                                progressPctText.Text = string.Format("{0}%", (int)Math.Round(ratio * 100));
                                progressFilesText.Text = string.Format("{0} / {1}", idx, total);
                                progressLogText.Text = System.IO.Path.GetFileName(entry);
                            });
                        }
                    }

                    string cleanTarget = uninstallTargetDir.TrimEnd('\\');
                    if (cleanTarget.IndexOfAny(new[] { '%', '"', '&', '|', '<', '>', '^', '\r', '\n' }) < 0)
                    {
                        var psi = new ProcessStartInfo("cmd.exe", "/c ping 127.0.0.1 -n 3 >nul & rmdir /S /Q \"%REIT_UNINSTALL_DIR%\"")
                        {
                            CreateNoWindow = true,
                            UseShellExecute = false,
                            WindowStyle = ProcessWindowStyle.Hidden
                        };
                        psi.EnvironmentVariables["REIT_UNINSTALL_DIR"] = cleanTarget;
                        Process.Start(psi);
                    }
                }
                catch { }
            });
            SwitchStep(3);
        }

        private Border BuildStep1()
        {
            var container = new Border();
            var dock = new DockPanel { LastChildFill = true };

            bool isUpdate = existingInstall.Status == InstallStatusKind.UpdateAvailable;
            bool isUpToDate = existingInstall.Status == InstallStatusKind.UpToDate;
            bool isNewer = existingInstall.Status == InstallStatusKind.NewerInstalled;

            var header = new StackPanel { Margin = new Thickness(0, 8, 0, existingInstall.Status == InstallStatusKind.NotInstalled ? 20 : 14) };
            step1TitleText = new TextBlock
            {
                Text = isUpToDate ? L("up_to_date_t") : isUpdate ? L("update_t") : isNewer ? L("newer_t") : L("choose_folder_t"),
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 27,
                FontWeight = FontWeights.Bold
            };
            TextOptions.SetTextFormattingMode(step1TitleText, TextFormattingMode.Ideal);
            step1SubtitleText = new TextBlock
            {
                Text = isUpToDate
                    ? string.Format(L("up_to_date_s"), "Beta").Replace("vBeta", "Beta")
                    : isUpdate
                        ? string.Format(L("update_s"), "Beta").Replace("vBeta", "Beta")
                        : isNewer
                            ? string.Format(L("newer_s"), existingInstall.InstalledVersion, "Beta").Replace("vBeta", "Beta")
                            : L("fresh_s"),
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 13.5,
                LineHeight = 20,
                TextWrapping = TextWrapping.Wrap,
                Margin = new Thickness(0, 6, 0, 0)
            };
            header.Children.Add(step1TitleText);
            header.Children.Add(step1SubtitleText);
            DockPanel.SetDock(header, Dock.Top);
            dock.Children.Add(header);

            var checks = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 0, 14) };
            chkDesktop = MakeCustomCheckBox(L("desktop_lnk"), true);
            chkStartMenu = MakeCustomCheckBox(L("start_lnk"), true);
            chkStartMenu.Margin = new Thickness(22, 0, 0, 0);
            checks.Children.Add(chkDesktop);
            checks.Children.Add(chkStartMenu);

            var actionDock = new DockPanel { LastChildFill = false };
            var btnBack = CreateSecondaryButton(L("back_btn"), () => SwitchStep(0));
            btnBack.Height = 40;
            btnBack.Padding = new Thickness(18, 8, 18, 8);
            DockPanel.SetDock(btnBack, Dock.Left);
            actionDock.Children.Add(btnBack);

            var rightBtns = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center, HorizontalAlignment = HorizontalAlignment.Right };
            if (isUpToDate || isNewer)
            {
                btnReinstallAlt = CreateSecondaryButton(isUpToDate ? L("reinstall") : L("install_anyway"), () => BeginInstall());
                btnReinstallAlt.Height = 40;
                btnReinstallAlt.Margin = new Thickness(0, 0, 10, 0);
                btnReinstallAlt.Padding = new Thickness(18, 8, 18, 8);
                rightBtns.Children.Add(btnReinstallAlt);

                btnInstall = CreateLimeButton(L("open_launcher"), false);
                btnInstall.Click += (s, e) => LaunchInstalledAndClose();
                rightBtns.Children.Add(btnInstall);
            }
            else
            {
                btnInstall = CreateLimeButton(isUpdate ? L("update_btn") : L("install_btn"), true);
                btnInstall.Click += (s, e) => BeginInstall();
                rightBtns.Children.Add(btnInstall);
            }
            DockPanel.SetDock(rightBtns, Dock.Right);
            actionDock.Children.Add(rightBtns);

            var footerStack = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
            footerStack.Children.Add(checks);
            footerStack.Children.Add(actionDock);
            DockPanel.SetDock(footerStack, Dock.Bottom);
            dock.Children.Add(footerStack);

            // Clean borderless AMOLED tonal path field (focus ring lights up in Lime)
            var pathBlock = new StackPanel { Margin = new Thickness(0, 12, 0, 0) };
            pathBlock.Children.Add(new TextBlock
            {
                Text = L("dest_path"),
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 12.5,
                FontWeight = FontWeights.Medium,
                Margin = new Thickness(0, 0, 0, 6)
            });

            pathPillBorder = new Border
            {
                Background = new SolidColorBrush(BgSurface),
                BorderBrush = new SolidColorBrush(Colors.Transparent),
                BorderThickness = new Thickness(1.5),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(14, 5, 5, 5)
            };
            var pathRow = new Grid { MinHeight = 36 };
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            pathRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

            var initialDrive = drives.FirstOrDefault(x => x.Root == selectedRoot) ?? drives[0];
            string initialPath = !string.IsNullOrEmpty(existingInstall.InstallDir)
                ? existingInstall.InstallDir
                : initialDrive.DefaultPath;
            pathBox = new TextBox
            {
                Text = initialPath,
                Background = Brushes.Transparent,
                Foreground = new SolidColorBrush(InkPrimary),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(0),
                Margin = new Thickness(0),
                FontSize = 13.5,
                FontWeight = FontWeights.Medium,
                CaretBrush = new SolidColorBrush(Lime),
                VerticalAlignment = VerticalAlignment.Center,
                VerticalContentAlignment = VerticalAlignment.Center
            };
            pathBox.GotKeyboardFocus += (s, e) => pathPillBorder.BorderBrush = new SolidColorBrush(Lime);
            pathBox.LostKeyboardFocus += (s, e) => pathPillBorder.BorderBrush = new SolidColorBrush(Colors.Transparent);
            Grid.SetColumn(pathBox, 0);
            pathRow.Children.Add(pathBox);

            var btnBrowse = CreateSecondaryButton(L("browse"), () =>
            {
                using (var dlg = new System.Windows.Forms.FolderBrowserDialog())
                {
                    dlg.Description = string.Format(L("browse_desc"), "Reit Launcher");
                    dlg.SelectedPath = pathBox.Text;
                    if (dlg.ShowDialog() == System.Windows.Forms.DialogResult.OK && !string.IsNullOrWhiteSpace(dlg.SelectedPath))
                    {
                        string p = dlg.SelectedPath.TrimEnd('\\');
                        if (!p.EndsWith("Reit Launcher", StringComparison.OrdinalIgnoreCase))
                            p = System.IO.Path.Combine(p, "Reit Launcher");
                        pathBox.Text = p;
                    }
                }
            });
            btnBrowse.Height = 32;
            btnBrowse.Padding = new Thickness(14, 0, 14, 0);
            btnBrowse.VerticalAlignment = VerticalAlignment.Center;
            btnBrowse.Margin = new Thickness(8, 0, 0, 0);
            Grid.SetColumn(btnBrowse, 1);
            pathRow.Children.Add(btnBrowse);

            pathPillBorder.Child = pathRow;
            pathBlock.Children.Add(pathPillBorder);
            DockPanel.SetDock(pathBlock, Dock.Bottom);
            dock.Children.Add(pathBlock);

            var midScroll = new ScrollViewer
            {
                VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility = ScrollBarVisibility.Disabled
            };
            var mid = new StackPanel { VerticalAlignment = VerticalAlignment.Top };

            if (existingInstall.Status != InstallStatusKind.NotInstalled)
            {
                Color bBg = isUpToDate ? LimeTint : isUpdate ? AmethystTint : C("#221909");
                Color bAccent = isUpToDate ? Lime : isUpdate ? AmethystSoft : C("#F59E0B");

                installStatusBanner = new Border
                {
                    Background = new SolidColorBrush(bBg),
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(14, 10, 14, 10),
                    Margin = new Thickness(0, 0, 0, 12)
                };
                var bannerRow = new DockPanel { LastChildFill = true };
                var dotEl = new Ellipse
                {
                    Width = 8,
                    Height = 8,
                    Fill = new SolidColorBrush(bAccent),
                    VerticalAlignment = VerticalAlignment.Center,
                    Margin = new Thickness(0, 0, 10, 0)
                };
                DockPanel.SetDock(dotEl, Dock.Left);
                bannerRow.Children.Add(dotEl);

                var statusTitle = isUpToDate
                    ? string.Format(L("banner_up_to_date"), "Beta", existingInstall.InstallDir).Replace("vBeta", "Beta")
                    : isUpdate
                        ? string.Format(L("banner_update"), existingInstall.InstallDir, "Beta").Replace("vBeta", "Beta")
                        : string.Format(L("banner_newer"), existingInstall.InstalledVersion, "Beta").Replace("vBeta", "Beta");
                bannerRow.Children.Add(new TextBlock
                {
                    Text = statusTitle,
                    Foreground = new SolidColorBrush(InkPrimary),
                    FontSize = 13,
                    VerticalAlignment = VerticalAlignment.Center,
                    TextTrimming = TextTrimming.CharacterEllipsis
                });
                installStatusBanner.Child = bannerRow;
                mid.Children.Add(installStatusBanner);
            }

            var driveGrid = new Grid { Margin = new Thickness(0, 0, 0, 4) };
            int cols = Math.Min(2, Math.Max(1, drives.Count));
            for (int c = 0; c < cols; c++) driveGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            int rows = (int)Math.Ceiling(drives.Count / (double)cols);
            for (int r = 0; r < rows; r++) driveGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

            for (int idx = 0; idx < drives.Count; idx++)
            {
                var drv = drives[idx];
                bool active = drv.Root == selectedRoot;
                int row = idx / cols;
                int col = idx % cols;

                var card = new Border
                {
                    Background = new SolidColorBrush(active ? BgSurfaceActive : BgSurface),
                    BorderBrush = new SolidColorBrush(active ? Lime : Colors.Transparent),
                    BorderThickness = new Thickness(1.5),
                    CornerRadius = new CornerRadius(10),
                    Padding = new Thickness(16, 13, 16, 13),
                    Margin = new Thickness(col == 0 ? 0 : 6, 0, col == cols - 1 ? 0 : 6, row < rows - 1 ? 10 : 0),
                    Cursor = Cursors.Hand,
                    Tag = drv
                };
                var sp = new StackPanel();

                var topRow = new DockPanel { LastChildFill = false };
                var titleRow = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };

                var radioDot = new Ellipse
                {
                    Width = 8,
                    Height = 8,
                    Fill = new SolidColorBrush(active ? Lime : InkMuted),
                    Margin = new Thickness(0, 0, 9, 0),
                    VerticalAlignment = VerticalAlignment.Center
                };
                driveRadioDots.Add(radioDot);
                titleRow.Children.Add(radioDot);

                var diskIcon = CreateVectorIcon("M 4,14 H 20 V 19 H 4 Z M 5,14 L 7,5 H 17 L 19,14 M 15,17 H 17", 15, InkSecondary, true, 1.7);
                diskIcon.Margin = new Thickness(0, 0, 7, 0);
                titleRow.Children.Add(diskIcon);

                titleRow.Children.Add(new TextBlock
                {
                    Text = drv.Root.TrimEnd('\\'),
                    Foreground = new SolidColorBrush(InkPrimary),
                    FontSize = 15.5,
                    FontWeight = FontWeights.Bold
                });

                if (drv.Recommended)
                {
                    titleRow.Children.Add(new TextBlock
                    {
                        Text = "· " + L("rec_badge"),
                        Foreground = new SolidColorBrush(AmethystSoft),
                        FontSize = 12,
                        FontWeight = FontWeights.Medium,
                        Margin = new Thickness(8, 1, 0, 0),
                        VerticalAlignment = VerticalAlignment.Center
                    });
                }
                DockPanel.SetDock(titleRow, Dock.Left);
                topRow.Children.Add(titleRow);

                var lblTxt = new TextBlock
                {
                    Text = string.IsNullOrWhiteSpace(drv.Label) ? L("local_disk") : drv.Label,
                    Foreground = new SolidColorBrush(InkMuted),
                    FontSize = 12.5,
                    VerticalAlignment = VerticalAlignment.Center
                };
                DockPanel.SetDock(lblTxt, Dock.Right);
                topRow.Children.Add(lblTxt);
                sp.Children.Add(topRow);

                var freeTxt = new TextBlock
                {
                    Text = string.Format(L("free_gb"), drv.FreeGb, drv.TotalGb),
                    Foreground = new SolidColorBrush(InkSecondary),
                    FontSize = 12.5,
                    Margin = new Thickness(0, 8, 0, 8)
                };
                Typography.SetNumeralAlignment(freeTxt, FontNumeralAlignment.Tabular);
                sp.Children.Add(freeTxt);

                var barBg = new Border { Height = 3, Background = new SolidColorBrush(TrackBg), CornerRadius = new CornerRadius(1.5), ClipToBounds = true };
                var barGrid = new Grid();
                barGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(drv.UsedRatio, GridUnitType.Star) });
                barGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(Math.Max(0.01, 1.0 - drv.UsedRatio), GridUnitType.Star) });
                var fill = new Border { Background = new SolidColorBrush(active ? Lime : Amethyst), CornerRadius = new CornerRadius(1.5) };
                driveBarFills.Add(fill);
                Grid.SetColumn(fill, 0);
                barGrid.Children.Add(fill);
                barBg.Child = barGrid;
                sp.Children.Add(barBg);

                card.Child = sp;
                card.MouseLeftButtonUp += (s, e) => SelectDrive(drv);
                driveTileBorders.Add(card);
                Grid.SetRow(card, row);
                Grid.SetColumn(card, col);
                driveGrid.Children.Add(card);
            }
            mid.Children.Add(driveGrid);
            midScroll.Content = mid;
            dock.Children.Add(midScroll);
            container.Child = dock;
            return container;
        }

        private UIElement CreateSlideIcon(string kind)
        {
            string d = kind == "server"
                ? "M 4,6 H 20 V 10 H 4 Z M 4,14 H 20 V 18 H 4 Z M 7,8 H 8 M 7,16 H 8"
                : kind == "studio"
                    ? "M 12,3 L 20,7.5 V 16.5 L 12,21 L 4,16.5 V 7.5 Z M 12,12 L 20,7.5 M 12,12 L 4,7.5 M 12,12 V 21"
                    : kind == "bolt"
                        ? "M 13,2 L 4,14 H 12 L 11,22 L 20,10 H 12 Z"
                        : "M 12,3 L 4,6.5 V 12 C 4,16.8 7.4,20.4 12,21.5 C 16.6,20.4 20,16.8 20,12 V 6.5 Z M 9,12 L 11,14 L 15,10";
            return CreateVectorIcon(d, 22, AmethystSoft, true, 1.8);
        }

        private Border BuildStep2()
        {
            var container = new Border();
            var dock = new DockPanel { LastChildFill = true };

            var header = new StackPanel { Margin = new Thickness(0, 8, 0, 22) };
            step2TitleText = new TextBlock
            {
                Text = uninstallMode ? L("uninst_title") : existingInstall.Status == InstallStatusKind.UpdateAvailable ? L("updating_t") : L("installing_t"),
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 28,
                FontWeight = FontWeights.Bold
            };
            TextOptions.SetTextFormattingMode(step2TitleText, TextFormattingMode.Ideal);
            step2SubtitleText = new TextBlock
            {
                Text = uninstallMode
                    ? string.Format(L("uninst_sub"), uninstallTargetDir)
                    : existingInstall.Status == InstallStatusKind.UpdateAvailable
                        ? string.Format(L("update_s"), "Beta").Replace("vBeta", "Beta")
                        : L("installing_s"),
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 14,
                Margin = new Thickness(0, 6, 0, 0)
            };
            header.Children.Add(step2TitleText);
            header.Children.Add(step2SubtitleText);
            DockPanel.SetDock(header, Dock.Top);
            dock.Children.Add(header);

            var progWrap = new StackPanel { Margin = new Thickness(0, 20, 0, 0) };
            var statRow = new DockPanel { LastChildFill = false, Margin = new Thickness(0, 0, 0, 10) };
            progressPctText = new TextBlock { Text = "0%", Foreground = new SolidColorBrush(InkPrimary), FontFamily = EmbeddedDisplayFont, FontSize = 36, FontWeight = FontWeights.Bold };
            TextOptions.SetTextFormattingMode(progressPctText, TextFormattingMode.Ideal);
            Typography.SetNumeralAlignment(progressPctText, FontNumeralAlignment.Tabular);

            var rightMeta = new StackPanel { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Bottom, Margin = new Thickness(0, 0, 0, 4) };
            progressSpeedText = new TextBlock { Text = string.Format(L("speed_mbs"), 0.0), Foreground = new SolidColorBrush(InkSecondary), FontSize = 13, Margin = new Thickness(0, 0, 14, 0) };
            progressFilesText = new TextBlock { Text = "0 / 0", Foreground = new SolidColorBrush(InkMuted), FontSize = 13 };
            Typography.SetNumeralAlignment(progressSpeedText, FontNumeralAlignment.Tabular);
            Typography.SetNumeralAlignment(progressFilesText, FontNumeralAlignment.Tabular);
            rightMeta.Children.Add(progressSpeedText);
            rightMeta.Children.Add(progressFilesText);
            DockPanel.SetDock(progressPctText, Dock.Left);
            DockPanel.SetDock(rightMeta, Dock.Right);
            statRow.Children.Add(progressPctText);
            statRow.Children.Add(rightMeta);
            progWrap.Children.Add(statRow);

            var track = new Border
            {
                Height = 6,
                Background = new SolidColorBrush(TrackBg),
                CornerRadius = new CornerRadius(3),
                ClipToBounds = true
            };
            var progGrid = new Grid();
            progFillCol = new ColumnDefinition { Width = new GridLength(0.001, GridUnitType.Star) };
            progRemCol = new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) };
            progGrid.ColumnDefinitions.Add(progFillCol);
            progGrid.ColumnDefinitions.Add(progRemCol);
            var fillBar = new Border
            {
                Background = new SolidColorBrush(Lime),
                CornerRadius = new CornerRadius(3)
            };
            Grid.SetColumn(fillBar, 0);
            progGrid.Children.Add(fillBar);
            track.Child = progGrid;
            progWrap.Children.Add(track);

            progressLogText = new TextBlock
            {
                Text = L("prep_archive"),
                Foreground = new SolidColorBrush(InkMuted),
                FontSize = 12,
                Margin = new Thickness(0, 10, 0, 0),
                TextTrimming = TextTrimming.CharacterEllipsis
            };
            progWrap.Children.Add(progressLogText);

            DockPanel.SetDock(progWrap, Dock.Bottom);
            dock.Children.Add(progWrap);

            // Clean tone-step AMOLED feature showcase (0 border outline noise)
            featureCardBorder = new Border
            {
                Background = new SolidColorBrush(BgSurface),
                CornerRadius = new CornerRadius(10),
                Padding = new Thickness(26),
                VerticalAlignment = VerticalAlignment.Center
            };
            var cardGrid = new Grid { VerticalAlignment = VerticalAlignment.Center };
            cardGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            cardGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            slideIconHost = new Border
            {
                Width = 48,
                Height = 48,
                CornerRadius = new CornerRadius(10),
                Background = new SolidColorBrush(AmethystTint),
                VerticalAlignment = VerticalAlignment.Center,
                Margin = new Thickness(0, 0, 20, 0),
                Child = CreateSlideIcon(Slides[0][3])
            };
            Grid.SetColumn(slideIconHost, 0);
            cardGrid.Children.Add(slideIconHost);

            var fStack = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
            slideTagText = new TextBlock
            {
                Text = Slides[0][0],
                Foreground = new SolidColorBrush(AmethystSoft),
                FontSize = 12.5,
                FontWeight = FontWeights.SemiBold,
                Margin = new Thickness(0, 0, 0, 4)
            };
            slideTitleText = new TextBlock
            {
                Text = Slides[0][1],
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 19,
                FontWeight = FontWeights.Bold,
                Margin = new Thickness(0, 0, 0, 6)
            };
            slideBodyText = new TextBlock
            {
                Text = Slides[0][2],
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 13.5,
                TextWrapping = TextWrapping.Wrap,
                LineHeight = 20
            };
            fStack.Children.Add(slideTagText);
            fStack.Children.Add(slideTitleText);
            fStack.Children.Add(slideBodyText);
            Grid.SetColumn(fStack, 1);
            cardGrid.Children.Add(fStack);

            featureCardBorder.Child = cardGrid;
            dock.Children.Add(featureCardBorder);

            container.Child = dock;
            return container;
        }

        private Border BuildStep3()
        {
            var container = new Border();
            var stack = new StackPanel { VerticalAlignment = VerticalAlignment.Center };

            step3CheckCircle = new Border
            {
                Width = 56,
                Height = 56,
                CornerRadius = new CornerRadius(12),
                Background = new SolidColorBrush(LimeTint),
                HorizontalAlignment = HorizontalAlignment.Left,
                Margin = new Thickness(0, 0, 0, 22),
                RenderTransformOrigin = new Point(0.5, 0.5),
                RenderTransform = new ScaleTransform(1, 1),
                Child = CreateVectorIcon("M 4.5,12.5 L 9.5,17.5 L 19.5,6.5", 24, Lime, true, 2.5)
            };
            stack.Children.Add(step3CheckCircle);

            step3TitleText = new TextBlock
            {
                Text = existingInstall.Status == InstallStatusKind.UpdateAvailable ? L("updated_t") : L("ready_t"),
                Foreground = new SolidColorBrush(InkPrimary),
                FontFamily = EmbeddedDisplayFont,
                FontSize = 28,
                FontWeight = FontWeights.Bold
            };
            TextOptions.SetTextFormattingMode(step3TitleText, TextFormattingMode.Ideal);
            stack.Children.Add(step3TitleText);

            finishedPathText = new TextBlock
            {
                Text = "",
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 14,
                LineHeight = 21,
                Margin = new Thickness(0, 8, 0, 26),
                TextWrapping = TextWrapping.Wrap
            };
            stack.Children.Add(finishedPathText);

            var btnRow = new StackPanel { Orientation = Orientation.Horizontal };
            var btnLaunch = CreateLimeButton(L("open_launcher"), false);
            btnLaunch.Click += (s, e) => LaunchInstalledAndClose();

            var btnOpenDir = CreateSecondaryButton(L("open_dir"), () =>
            {
                try
                {
                    string dir = System.IO.Path.GetDirectoryName(installedExePath);
                    if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir)) Process.Start("explorer.exe", dir);
                }
                catch { }
            });
            btnOpenDir.Height = 40;
            btnOpenDir.Margin = new Thickness(10, 0, 0, 0);
            btnOpenDir.Padding = new Thickness(18, 8, 18, 8);

            var btnExit = CreateSecondaryButton(L("close"), () => Close());
            btnExit.Height = 40;
            btnExit.Margin = new Thickness(10, 0, 0, 0);
            btnExit.Padding = new Thickness(18, 8, 18, 8);

            btnRow.Children.Add(btnLaunch);
            btnRow.Children.Add(btnOpenDir);
            btnRow.Children.Add(btnExit);
            stack.Children.Add(btnRow);

            container.Child = stack;
            return container;
        }

        private void SelectDrive(DriveOption drv)
        {
            selectedRoot = drv.Root;
            pathBox.Text = drv.DefaultPath;
            for (int i = 0; i < driveTileBorders.Count; i++)
            {
                var card = driveTileBorders[i];
                var d = card.Tag as DriveOption;
                bool active = d != null && d.Root == drv.Root;
                card.BorderBrush = new SolidColorBrush(active ? Lime : Colors.Transparent);
                card.Background = new SolidColorBrush(active ? BgSurfaceActive : BgSurface);
                if (i < driveBarFills.Count) driveBarFills[i].Background = new SolidColorBrush(active ? Lime : Amethyst);
                if (i < driveRadioDots.Count) driveRadioDots[i].Fill = new SolidColorBrush(active ? Lime : InkMuted);
            }
        }

        private void AnimateStepIn(Border page)
        {
            var slide = new TranslateTransform(10, 0);
            page.RenderTransform = slide;
            page.Opacity = 0;
            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            page.BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(0, 1, TimeSpan.FromMilliseconds(210)) { EasingFunction = ease });
            slide.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(10, 0, TimeSpan.FromMilliseconds(230)) { EasingFunction = ease });
        }

        private void SwitchStep(int idx)
        {
            bool changed = currentStep >= 0 && currentStep != idx;
            currentStep = idx;
            step0Page.Visibility = idx == 0 ? Visibility.Visible : Visibility.Collapsed;
            step1Page.Visibility = idx == 1 ? Visibility.Visible : Visibility.Collapsed;
            step2Page.Visibility = idx == 2 ? Visibility.Visible : Visibility.Collapsed;
            step3Page.Visibility = idx == 3 ? Visibility.Visible : Visibility.Collapsed;

            if (changed && string.IsNullOrEmpty(screenshotOutDir))
            {
                Border activePage = idx == 0 ? step0Page : idx == 1 ? step1Page : idx == 2 ? step2Page : step3Page;
                AnimateStepIn(activePage);
                var st = step3CheckCircle != null ? step3CheckCircle.RenderTransform as ScaleTransform : null;
                if (idx == 3 && st != null)
                {
                    var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
                    st.BeginAnimation(ScaleTransform.ScaleXProperty, new DoubleAnimation(0.86, 1.0, TimeSpan.FromMilliseconds(260)) { EasingFunction = ease });
                    st.BeginAnimation(ScaleTransform.ScaleYProperty, new DoubleAnimation(0.86, 1.0, TimeSpan.FromMilliseconds(260)) { EasingFunction = ease });
                }
            }

            for (int i = 0; i < stepDots.Count; i++)
            {
                bool active = i == idx;
                bool passed = i < idx;
                stepDots[i].Background = new SolidColorBrush(active ? Lime : passed ? Amethyst : BgSurface);
                if (passed)
                {
                    stepDots[i].Child = CreateVectorIcon("M 4.5,12.5 L 9.5,17.5 L 19.5,6.5", 10, Colors.White, true, 2.2);
                }
                else
                {
                    stepDots[i].Child = new Ellipse
                    {
                        Width = 6,
                        Height = 6,
                        Fill = new SolidColorBrush(active ? LimeInk : InkMuted),
                        HorizontalAlignment = HorizontalAlignment.Center,
                        VerticalAlignment = VerticalAlignment.Center
                    };
                }
                stepLabels[i].Foreground = new SolidColorBrush(active ? InkPrimary : passed ? InkSecondary : InkMuted);
                stepLabels[i].FontWeight = active ? FontWeights.SemiBold : FontWeights.Medium;
                if (i < stepConnectors.Count)
                {
                    stepConnectors[i].Background = new SolidColorBrush(passed ? Amethyst : BgSurfaceHover);
                }
            }

            if (idx == 2 && string.IsNullOrEmpty(screenshotOutDir))
            {
                if (slideTimer == null)
                {
                    slideTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3.0) };
                    slideTimer.Tick += (s, e) =>
                    {
                        slideIdx = (slideIdx + 1) % Slides.Length;
                        if (featureCardBorder != null)
                        {
                            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
                            var fadeOut = new DoubleAnimation(1.0, 0.25, TimeSpan.FromMilliseconds(140)) { EasingFunction = ease };
                            fadeOut.Completed += (_s2, _e2) =>
                            {
                                slideTagText.Text = Slides[slideIdx][0];
                                slideTitleText.Text = Slides[slideIdx][1];
                                slideBodyText.Text = Slides[slideIdx][2];
                                if (slideIconHost != null) slideIconHost.Child = CreateSlideIcon(Slides[slideIdx][3]);
                                featureCardBorder.BeginAnimation(UIElement.OpacityProperty, new DoubleAnimation(0.25, 1.0, TimeSpan.FromMilliseconds(200)) { EasingFunction = ease });
                            };
                            featureCardBorder.BeginAnimation(UIElement.OpacityProperty, fadeOut);
                        }
                    };
                }
                slideTimer.Start();
            }
            else if (slideTimer != null)
            {
                slideTimer.Stop();
            }
        }

        private static bool IsUnsafeInstallPath(string rawPath)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(rawPath)) return true;
                if (rawPath.StartsWith("\\\\") || rawPath.StartsWith("//")) return true;
                string full = System.IO.Path.GetFullPath(rawPath).TrimEnd('\\', '/');
                if (rawPath.IndexOfAny(new[] { '"', '<', '>', '|', '&', '^', '%', '\r', '\n' }) >= 0) return true;
                string root = (System.IO.Path.GetPathRoot(full) ?? "").TrimEnd('\\', '/');
                if (string.Equals(full, root, StringComparison.OrdinalIgnoreCase)) return true;
                string winDir = Environment.GetFolderPath(Environment.SpecialFolder.Windows).TrimEnd('\\', '/');
                if (!string.IsNullOrEmpty(winDir) && full.StartsWith(winDir, StringComparison.OrdinalIgnoreCase)) return true;
                foreach (var sf in new[] {
                    Environment.SpecialFolder.UserProfile,
                    Environment.SpecialFolder.DesktopDirectory,
                    Environment.SpecialFolder.MyDocuments,
                    Environment.SpecialFolder.ApplicationData,
                    Environment.SpecialFolder.LocalApplicationData,
                    Environment.SpecialFolder.ProgramFiles,
                    Environment.SpecialFolder.ProgramFilesX86
                })
                {
                    string sp = (Environment.GetFolderPath(sf) ?? "").TrimEnd('\\', '/');
                    if (!string.IsNullOrEmpty(sp) && string.Equals(full, sp, StringComparison.OrdinalIgnoreCase)) return true;
                }
                return false;
            }
            catch { return true; }
        }

        private static bool IsValidatedUninstallDirectory(string rawPath)
        {
            try
            {
                if (IsUnsafeInstallPath(rawPath)) return false;
                string full = System.IO.Path.GetFullPath(rawPath).TrimEnd('\\', '/');
                if (!Directory.Exists(full)) return false;
                bool hasExe = File.Exists(System.IO.Path.Combine(full, "Reit Launcher.exe"))
                    || File.Exists(System.IO.Path.Combine(full, "Reit Lite.exe"));
                bool hasMarker = File.Exists(System.IO.Path.Combine(full, ".reit-version"));
                return hasExe || hasMarker;
            }
            catch { return false; }
        }

        private static string SanitizeUninstallDir(string rawPath)
        {
            if (IsValidatedUninstallDirectory(rawPath))
            {
                return System.IO.Path.GetFullPath(rawPath).TrimEnd('\\', '/');
            }
            string fallback = System.IO.Path.GetDirectoryName(Assembly.GetExecutingAssembly().Location) ?? "";
            return IsValidatedUninstallDirectory(fallback) ? System.IO.Path.GetFullPath(fallback).TrimEnd('\\', '/') : "";
        }

        private void LaunchInstalledAndClose()
        {
            try
            {
                if (!string.IsNullOrEmpty(installedExePath) && File.Exists(installedExePath))
                    Process.Start(new ProcessStartInfo(installedExePath) { WorkingDirectory = System.IO.Path.GetDirectoryName(installedExePath) });
            }
            catch { }
            Close();
        }

        private async void BeginInstall()
        {
            string targetDir = (pathBox.Text ?? "").Trim();
            if (string.IsNullOrWhiteSpace(targetDir) || IsUnsafeInstallPath(targetDir))
            {
                MessageBox.Show(L("err_bad_path"), "Reit Launcher", MessageBoxButton.OK, MessageBoxImage.Warning);
                return;
            }
            bool wantDesktop = chkDesktop.IsChecked == true;
            bool wantStartMenu = chkStartMenu.IsChecked == true;

            SwitchStep(2);

            try
            {
                await Task.Run(() =>
                {
                    StopLauncherProcesses(targetDir);
                    ExtractPayloadDirectly(targetDir, wantDesktop, wantStartMenu);
                });

                installedExePath = System.IO.Path.Combine(targetDir, "Reit Launcher.exe");
                finishedPathText.Text = string.Format(
                    existingInstall.Status == InstallStatusKind.UpdateAvailable
                        ? L("done_updated")
                        : L("done_installed"),
                    "Beta",
                    targetDir).Replace("vBeta", "Beta");
                SwitchStep(3);
            }
            catch (Exception ex)
            {
                MessageBox.Show(string.Format(L("err_install"), ex.Message), "Reit Launcher", MessageBoxButton.OK, MessageBoxImage.Error);
                SwitchStep(1);
            }
        }

        private static void StopLauncherProcesses(string targetDir)
        {
            string normRoot = "";
            try
            {
                if (!string.IsNullOrWhiteSpace(targetDir))
                    normRoot = System.IO.Path.GetFullPath(targetDir).TrimEnd('\\', '/') + "\\";
            }
            catch { }

            foreach (var img in new[] { "Reit Launcher.exe", "ReitLauncher.exe" })
            {
                try
                {
                    var tk = Process.Start(new ProcessStartInfo("taskkill.exe", "/F /T /IM \"" + img + "\"")
                    {
                        CreateNoWindow = true,
                        UseShellExecute = false
                    });
                    if (tk != null) tk.WaitForExit(2500);
                }
                catch { }
            }

            foreach (var pName in new[] { "Reit Launcher", "ReitLauncher" })
            {
                foreach (var pr in Process.GetProcessesByName(pName))
                {
                    try { pr.Kill(); pr.WaitForExit(1500); } catch { }
                }
            }

            if (!string.IsNullOrEmpty(normRoot))
            {
                foreach (var pr in Process.GetProcesses())
                {
                    try
                    {
                        string exe = pr.MainModule != null ? pr.MainModule.FileName : "";
                        if (!string.IsNullOrEmpty(exe) && exe.StartsWith(normRoot, StringComparison.OrdinalIgnoreCase))
                        {
                            pr.Kill();
                            pr.WaitForExit(1500);
                        }
                    }
                    catch { }
                }
            }

            // Wait briefly for OS file handles to close completely
            var waitSw = Stopwatch.StartNew();
            while (waitSw.ElapsedMilliseconds < 2500)
            {
                if (Process.GetProcessesByName("Reit Launcher").Length == 0 &&
                    Process.GetProcessesByName("ReitLauncher").Length == 0)
                    break;
                System.Threading.Thread.Sleep(150);
            }
        }

        private static void CleanupStaleRenamedFiles(string dir)
        {
            try
            {
                if (!Directory.Exists(dir)) return;
                foreach (var stale in Directory.GetFiles(dir, "*.reit_old_*", SearchOption.AllDirectories))
                {
                    try { File.Delete(stale); } catch { }
                }
            }
            catch { }
        }

        private static void WriteEntryWithUnlockFallback(ZipArchiveEntry entry, string destPath)
        {
            Directory.CreateDirectory(System.IO.Path.GetDirectoryName(destPath));
            Exception lastErr = null;
            for (int attempt = 0; attempt < 6; attempt++)
            {
                try
                {
                    using (var inStream = entry.Open())
                    using (var outStream = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        inStream.CopyTo(outStream);
                        outStream.Flush(true);
                    }
                    return;
                }
                catch (IOException ex) { lastErr = ex; }
                catch (UnauthorizedAccessException ex) { lastErr = ex; }

                if (attempt == 1)
                {
                    StopLauncherProcesses(System.IO.Path.GetDirectoryName(destPath) ?? "");
                }
                System.Threading.Thread.Sleep(220);
            }

            // Last-resort atomic move-aside on Windows when a zombie/tray handle lingers
            if (File.Exists(destPath))
            {
                string asidePath = destPath + ".reit_old_" + DateTime.UtcNow.Ticks;
                try
                {
                    File.Move(destPath, asidePath);
                    try { MoveFileEx(asidePath, null, 4); } catch { }
                    using (var inStream = entry.Open())
                    using (var outStream = new FileStream(destPath, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        inStream.CopyTo(outStream);
                        outStream.Flush(true);
                    }
                    return;
                }
                catch { }
            }

            throw new IOException(
                "Файл заблокирован запущенным Reit Launcher (" + System.IO.Path.GetFileName(destPath) + "). Закройте Reit Launcher (и значок в трее возле часов) или запустите установщик от имени администратора.",
                lastErr
            );
        }

        private void ExtractPayloadDirectly(string targetDir, bool wantDesktop, bool wantStartMenu)
        {
            string normalizedTargetRoot = System.IO.Path.GetFullPath(targetDir).TrimEnd('\\', '/') + System.IO.Path.DirectorySeparatorChar;
            Directory.CreateDirectory(normalizedTargetRoot);
            CleanupStaleRenamedFiles(normalizedTargetRoot);
            string selfExe = Assembly.GetExecutingAssembly().Location;
            var sw = Stopwatch.StartNew();
            long extractedBytes = 0;

            using (var fs = new FileStream(selfExe, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (fs.Length < 16) throw new InvalidOperationException("Отсутствует встроенный архив установки");
                fs.Seek(-16, SeekOrigin.End);
                byte[] footer = new byte[16];
                fs.Read(footer, 0, 16);

                for (int i = 0; i < 8; i++)
                {
                    if (footer[8 + i] != MagicFooter[i])
                        throw new InvalidOperationException("Повреждена подпись установщика");
                }

                long payloadOffset = BitConverter.ToInt64(footer, 0);
                long payloadLen = fs.Length - 16 - payloadOffset;
                if (payloadOffset <= 0 || payloadLen <= 0)
                    throw new InvalidOperationException("Некорректное смещение архива");

                fs.Seek(payloadOffset, SeekOrigin.Begin);
                using (var slice = new SubReadStream(fs, payloadOffset, payloadLen))
                using (var archive = new ZipArchive(slice, ZipArchiveMode.Read))
                {
                    int total = archive.Entries.Count;
                    int done = 0;
                    foreach (var entry in archive.Entries)
                    {
                        string rel = (entry.FullName ?? "").Replace('/', '\\');
                        if (rel.IndexOf('\0') >= 0 || System.IO.Path.IsPathRooted(rel))
                            throw new IOException("Заблокирован небезопасный путь в архиве: " + rel);
                        string destPath = System.IO.Path.GetFullPath(System.IO.Path.Combine(normalizedTargetRoot, rel));
                        if (!destPath.StartsWith(normalizedTargetRoot, StringComparison.OrdinalIgnoreCase))
                            throw new IOException("Заблокирован выход за пределы каталога: " + rel);

                        if (string.IsNullOrEmpty(entry.Name))
                        {
                            Directory.CreateDirectory(destPath);
                        }
                        else
                        {
                            WriteEntryWithUnlockFallback(entry, destPath);
                            extractedBytes += entry.Length;
                        }

                        done++;
                        if (done % 4 == 0 || done == total)
                        {
                            int dCopy = done;
                            double mbSec = Math.Max(1.0, (extractedBytes / (1024.0 * 1024.0)) / Math.Max(0.1, sw.Elapsed.TotalSeconds));
                            string nameCopy = rel;
                            Dispatcher.Invoke(() =>
                            {
                                double ratio = total > 0 ? Math.Min(1.0, Math.Max(0.0, (double)dCopy / total)) : 1.0;
                                progFillCol.Width = new GridLength(Math.Max(0.001, ratio), GridUnitType.Star);
                                progRemCol.Width = new GridLength(Math.Max(0.001, 1.0 - ratio), GridUnitType.Star);
                                progressPctText.Text = string.Format("{0}%", (int)Math.Round(ratio * 100));
                                progressSpeedText.Text = string.Format(L("speed_mbs"), mbSec);
                                progressFilesText.Text = string.Format("{0} / {1}", dCopy, total);
                                progressLogText.Text = nameCopy;
                            });
                        }
                    }
                }
            }

            string mainExe = System.IO.Path.Combine(normalizedTargetRoot, "Reit Launcher.exe");
            if (wantDesktop)
            {
                string deskLnk = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Reit Launcher.lnk");
                CreateShortcut(deskLnk, mainExe, normalizedTargetRoot.TrimEnd('\\'), "Reit Launcher");
            }
            if (wantStartMenu)
            {
                string smDir = System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Reit Launcher");
                Directory.CreateDirectory(smDir);
                CreateShortcut(System.IO.Path.Combine(smDir, "Reit Launcher.lnk"), mainExe, normalizedTargetRoot.TrimEnd('\\'), "Reit Launcher");
            }

            string verMarker = System.IO.Path.Combine(normalizedTargetRoot, ".reit-version");
            File.WriteAllText(
                verMarker,
                "version=" + BuildMeta.Version + "\r\nbuildId=" + BuildMeta.BuildId + "\r\nbuildStamp=" + BuildMeta.BuildStamp + "\r\n",
                Encoding.UTF8);

            string uninstExe = System.IO.Path.Combine(normalizedTargetRoot, "ReitUninstall.exe");
            try
            {
                using (var src = new FileStream(selfExe, FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    src.Seek(-16, SeekOrigin.End);
                    byte[] ftr = new byte[16];
                    src.Read(ftr, 0, 16);
                    long stubLen = BitConverter.ToInt64(ftr, 0);
                    if (stubLen > 1024 && stubLen < 10 * 1024 * 1024)
                    {
                        src.Seek(0, SeekOrigin.Begin);
                        byte[] stubBytes = new byte[stubLen];
                        int off = 0;
                        while (off < stubBytes.Length)
                        {
                            int n = src.Read(stubBytes, off, stubBytes.Length - off);
                            if (n <= 0) break;
                            off += n;
                        }
                        File.WriteAllBytes(uninstExe, stubBytes);
                        extractedBytes += stubBytes.Length;
                    }
                }
            }
            catch { }

            try
            {
                using (var key = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\ReitLauncher"))
                {
                    if (key != null)
                    {
                        int estimatedKb = (int)Math.Max(1L, Math.Min((long)int.MaxValue, extractedBytes / 1024L));
                        key.SetValue("DisplayName", "Reit Launcher");
                        key.SetValue("DisplayVersion", BuildMeta.Version);
                        key.SetValue("ReitBuildId", BuildMeta.BuildId);
                        key.SetValue("ReitBuildStamp", BuildMeta.BuildStamp.ToString());
                        key.SetValue("Publisher", "Sen1ireeshk0");
                        key.SetValue("InstallLocation", normalizedTargetRoot.TrimEnd('\\'));
                        key.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                        key.SetValue("EstimatedSize", estimatedKb, Microsoft.Win32.RegistryValueKind.DWord);
                        key.SetValue("DisplayIcon", mainExe);
                        key.SetValue("UninstallString", "\"" + uninstExe + "\" --uninstall --dir=\"" + normalizedTargetRoot.TrimEnd('\\') + "\"");
                        key.SetValue("NoModify", 1, Microsoft.Win32.RegistryValueKind.DWord);
                        key.SetValue("NoRepair", 1, Microsoft.Win32.RegistryValueKind.DWord);
                    }
                }
            }
            catch { }
        }

        private static void CreateShortcut(string lnkPath, string targetExe, string workDir, string desc)
        {
            try
            {
                Type t = Type.GetTypeFromProgID("WScript.Shell");
                if (t == null) return;
                object shell = Activator.CreateInstance(t);
                object shortcut = t.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { lnkPath });
                Type st = shortcut.GetType();
                st.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe });
                st.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workDir });
                st.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetExe + ",0" });
                st.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { desc });
                st.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
            }
            catch { }
        }

        private Viewbox CreateVectorIcon(string pathData, double size, Color color, bool isStroke, double thickness = 1.8)
        {
            var vb = new Viewbox
            {
                Width = size,
                Height = size,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Stretch = Stretch.Uniform
            };
            var canvas = new Canvas { Width = 24, Height = 24 };
            var p = new System.Windows.Shapes.Path { Data = Geometry.Parse(pathData) };
            if (isStroke)
            {
                p.Stroke = new SolidColorBrush(color);
                p.StrokeThickness = thickness * (24.0 / Math.Max(10, size));
                p.StrokeStartLineCap = PenLineCap.Round;
                p.StrokeEndLineCap = PenLineCap.Round;
                p.StrokeLineJoin = PenLineJoin.Round;
            }
            else
            {
                p.Fill = new SolidColorBrush(color);
            }
            canvas.Children.Add(p);
            vb.Child = canvas;
            return vb;
        }

        private UIElement CreateAuthenticLogoMark(double boxSize)
        {
            var c = new Canvas { Width = 128, Height = 128 };
            c.Children.Add(new System.Windows.Shapes.Path
            {
                Fill = new SolidColorBrush(Lime),
                Data = Geometry.Parse("M26 11 C26.8 20.8 31.2 25.2 41 26 C31.2 26.8 26.8 31.2 26 41 C25.2 31.2 20.8 26.8 11 26 C20.8 25.2 25.2 20.8 26 11 Z")
            });
            c.Children.Add(new System.Windows.Shapes.Path
            {
                Fill = new SolidColorBrush(InkPrimary),
                Data = Geometry.Parse("M42 32 H69 C80.5 32 88 38.6 88 49 C88 57.2 83 63.2 74.8 65.2 L89.5 94 H79.2 L65.4 66.2 H51 V94 H42 V32 Z M51 40 V58.4 H68 C74.8 58.4 79 54.8 79 49.2 C79 43.6 74.8 40 68 40 H51 Z")
            });
            c.Children.Add(new System.Windows.Shapes.Path
            {
                Fill = new SolidColorBrush(Amethyst),
                Data = Geometry.Parse("M103 87 C103.7 95.8 107.2 99.3 116 100 C107.2 100.7 103.7 104.2 103 113 C102.3 104.2 98.8 100.7 90 100 C98.8 99.3 102.3 95.8 103 87 Z")
            });

            return new Viewbox
            {
                Width = boxSize,
                Height = boxSize,
                Stretch = Stretch.Uniform,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Child = c
            };
        }

        private CheckBox MakeCustomCheckBox(string label, bool initial)
        {
            var cb = new CheckBox
            {
                Content = label,
                IsChecked = initial,
                Foreground = new SolidColorBrush(InkSecondary),
                FontSize = 13,
                Cursor = Cursors.Hand
            };

            var tpl = new ControlTemplate(typeof(CheckBox));
            var sp = new FrameworkElementFactory(typeof(StackPanel));
            sp.SetValue(StackPanel.OrientationProperty, Orientation.Horizontal);

            var box = new FrameworkElementFactory(typeof(Border));
            box.Name = "ChkBoxBorder";
            box.SetValue(Border.WidthProperty, 17.0);
            box.SetValue(Border.HeightProperty, 17.0);
            box.SetValue(Border.CornerRadiusProperty, new CornerRadius(5));
            box.SetValue(Border.BackgroundProperty, new SolidColorBrush(BgSurface));
            box.SetValue(Border.VerticalAlignmentProperty, VerticalAlignment.Center);
            box.SetValue(Border.MarginProperty, new Thickness(0, 0, 8, 0));

            var checkPath = new FrameworkElementFactory(typeof(System.Windows.Shapes.Path));
            checkPath.Name = "ChkMark";
            checkPath.SetValue(System.Windows.Shapes.Path.DataProperty, Geometry.Parse("M 3.5,8.5 L 6.5,11.5 L 12.5,5"));
            checkPath.SetValue(System.Windows.Shapes.Path.StrokeProperty, new SolidColorBrush(LimeInk));
            checkPath.SetValue(System.Windows.Shapes.Path.StrokeThicknessProperty, 2.0);
            checkPath.SetValue(System.Windows.Shapes.Path.StrokeStartLineCapProperty, PenLineCap.Round);
            checkPath.SetValue(System.Windows.Shapes.Path.StrokeEndLineCapProperty, PenLineCap.Round);
            checkPath.SetValue(System.Windows.Shapes.Path.StrokeLineJoinProperty, PenLineJoin.Round);
            checkPath.SetValue(UIElement.VisibilityProperty, Visibility.Collapsed);
            box.AppendChild(checkPath);

            var cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(FrameworkElement.VerticalAlignmentProperty, VerticalAlignment.Center);

            sp.AppendChild(box);
            sp.AppendChild(cp);
            tpl.VisualTree = sp;

            var checkedTrigger = new Trigger { Property = System.Windows.Controls.Primitives.ToggleButton.IsCheckedProperty, Value = true };
            checkedTrigger.Setters.Add(new Setter(Border.BackgroundProperty, new SolidColorBrush(Lime), "ChkBoxBorder"));
            checkedTrigger.Setters.Add(new Setter(UIElement.VisibilityProperty, Visibility.Visible, "ChkMark"));
            tpl.Triggers.Add(checkedTrigger);

            cb.Template = tpl;
            return cb;
        }

        private Button MakeFlatButton(string text, Color bg, Color hoverBg, Color fg, double radius = 8)
        {
            var btn = new Button
            {
                Content = text,
                Background = new SolidColorBrush(bg),
                Foreground = new SolidColorBrush(fg),
                BorderThickness = new Thickness(0),
                Padding = new Thickness(16, 8, 16, 8),
                FontSize = 13,
                FontWeight = FontWeights.SemiBold,
                Cursor = Cursors.Hand
            };
            AttachFlatButtonTemplate(btn, hoverBg, radius);
            return btn;
        }

        private void AttachFlatButtonTemplate(Button btn, Color hoverBg, double radius)
        {
            var tpl = new ControlTemplate(typeof(Button));
            var bdr = new FrameworkElementFactory(typeof(Border));
            bdr.Name = "BtnRoot";
            bdr.SetValue(Border.BackgroundProperty, new TemplateBindingExtension(Button.BackgroundProperty));
            bdr.SetValue(Border.CornerRadiusProperty, new CornerRadius(radius));
            bdr.SetValue(Border.PaddingProperty, new TemplateBindingExtension(Button.PaddingProperty));
            var cp = new FrameworkElementFactory(typeof(ContentPresenter));
            cp.SetValue(ContentPresenter.HorizontalAlignmentProperty, HorizontalAlignment.Center);
            cp.SetValue(ContentPresenter.VerticalAlignmentProperty, VerticalAlignment.Center);
            bdr.AppendChild(cp);
            tpl.VisualTree = bdr;

            var hoverTrigger = new Trigger { Property = UIElement.IsMouseOverProperty, Value = true };
            hoverTrigger.Setters.Add(new Setter(Border.BackgroundProperty, new SolidColorBrush(hoverBg), "BtnRoot"));
            tpl.Triggers.Add(hoverTrigger);

            btn.RenderTransformOrigin = new Point(0.5, 0.5);
            var scale = new ScaleTransform(1, 1);
            btn.RenderTransform = scale;
            var ease = new CubicEase { EasingMode = EasingMode.EaseOut };
            btn.PreviewMouseLeftButtonDown += (s, e) =>
            {
                scale.BeginAnimation(ScaleTransform.ScaleXProperty, new DoubleAnimation(0.975, TimeSpan.FromMilliseconds(110)) { EasingFunction = ease });
                scale.BeginAnimation(ScaleTransform.ScaleYProperty, new DoubleAnimation(0.975, TimeSpan.FromMilliseconds(110)) { EasingFunction = ease });
            };
            btn.PreviewMouseLeftButtonUp += (s, e) =>
            {
                scale.BeginAnimation(ScaleTransform.ScaleXProperty, new DoubleAnimation(1.0, TimeSpan.FromMilliseconds(130)) { EasingFunction = ease });
                scale.BeginAnimation(ScaleTransform.ScaleYProperty, new DoubleAnimation(1.0, TimeSpan.FromMilliseconds(130)) { EasingFunction = ease });
            };
            btn.MouseLeave += (s, e) =>
            {
                scale.BeginAnimation(ScaleTransform.ScaleXProperty, new DoubleAnimation(1.0, TimeSpan.FromMilliseconds(130)) { EasingFunction = ease });
                scale.BeginAnimation(ScaleTransform.ScaleYProperty, new DoubleAnimation(1.0, TimeSpan.FromMilliseconds(130)) { EasingFunction = ease });
            };
            btn.Template = tpl;
        }

        private Button CreateChromeVectorBtn(string pathData, Action onClick)
        {
            var btn = new Button
            {
                Content = CreateVectorIcon(pathData, 12, InkSecondary, true, 1.8),
                Background = Brushes.Transparent,
                Foreground = new SolidColorBrush(InkSecondary),
                BorderThickness = new Thickness(0),
                Width = 28,
                Height = 28,
                Padding = new Thickness(0),
                Cursor = Cursors.Hand
            };
            AttachFlatButtonTemplate(btn, BgSurfaceHover, 8);
            btn.Click += (s, e) => onClick();
            return btn;
        }

        private Button CreateLimeButton(string text, bool withArrow)
        {
            var row = new StackPanel { Orientation = Orientation.Horizontal };
            row.Children.Add(new TextBlock
            {
                Text = text,
                Foreground = new SolidColorBrush(LimeInk),
                FontSize = 13.5,
                FontWeight = FontWeights.SemiBold,
                VerticalAlignment = VerticalAlignment.Center
            });
            if (withArrow)
            {
                var arrow = CreateVectorIcon("M 5,12 H 19 M 13,6 L 19,12 L 13,18", 14, LimeInk, true, 2.0);
                arrow.Margin = new Thickness(8, 1, 0, 0);
                row.Children.Add(arrow);
            }
            var btn = new Button
            {
                Content = row,
                Background = new SolidColorBrush(Lime),
                Foreground = new SolidColorBrush(LimeInk),
                BorderThickness = new Thickness(0),
                Height = 40,
                Padding = new Thickness(20, 8, 20, 8),
                Cursor = Cursors.Hand
            };
            AttachFlatButtonTemplate(btn, LimeHover, 8);
            return btn;
        }

        private Button CreateSecondaryButton(string text, Action onClick)
        {
            var btn = MakeFlatButton(text, BgSurface, BgSurfaceHover, InkPrimary, 8);
            btn.Padding = new Thickness(14, 6, 14, 6);
            btn.FontSize = 13;
            btn.FontWeight = FontWeights.SemiBold;
            btn.Click += (s, e) => onClick();
            return btn;
        }
    }

    internal class SubReadStream : Stream
    {
        private readonly Stream inner;
        private readonly long start;
        private readonly long length;
        private long pos;

        public SubReadStream(Stream inner, long start, long length)
        {
            this.inner = inner;
            this.start = start;
            this.length = length;
        }

        public override bool CanRead { get { return true; } }
        public override bool CanSeek { get { return true; } }
        public override bool CanWrite { get { return false; } }
        public override long Length { get { return length; } }
        public override long Position
        {
            get { return pos; }
            set { Seek(value, SeekOrigin.Begin); }
        }

        public override int Read(byte[] buffer, int offset, int count)
        {
            long rem = length - pos;
            if (rem <= 0) return 0;
            int toRead = (int)Math.Min(count, rem);
            inner.Seek(start + pos, SeekOrigin.Begin);
            int read = inner.Read(buffer, offset, toRead);
            pos += read;
            return read;
        }

        public override long Seek(long offset, SeekOrigin origin)
        {
            long next = origin == SeekOrigin.Begin ? offset : origin == SeekOrigin.Current ? pos + offset : length + offset;
            if (next < 0) next = 0;
            if (next > length) next = length;
            pos = next;
            return pos;
        }

        public override void Flush() { }
        public override void SetLength(long value) { throw new NotSupportedException(); }
        public override void Write(byte[] buffer, int offset, int count) { throw new NotSupportedException(); }
    }
}
