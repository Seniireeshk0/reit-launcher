import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, HelpCircle, X } from 'lucide-react';
import { LanguageCode } from '../types/launcher';
import { t } from '../lib/i18n';

export type HelpTopic =
  | 'language'
  | 'appearance'
  | 'reeid'
  | 'account'
  | 'build'
  | 'skins'
  | 'coins'
  | 'fun'
  | 'tutorial'
  | 'finish'
  | 'general';

interface HelpFaqModalProps {
  lang: LanguageCode;
  topic?: HelpTopic;
  onClose: () => void;
}

interface SectionHelp {
  title: string;
  where: string;
  steps: string[];
  qas: { q: string; a: string }[];
}

function getSectionHelp(lang: LanguageCode, topic: Exclude<HelpTopic, 'general'>): SectionHelp {
  if (lang === 'uk') {
    const map: Record<Exclude<HelpTopic, 'general'>, SectionHelp> = {
      language: {
        title: 'Вибір мови інтерфейсу',
        where: 'Крок 1 · Мова',
        steps: [
          'Натисни на будь-яку з 10 карток мов — увесь лаунчер переключиться миттєво.',
          'Після вибору натисни «Далі» праворуч знизу.'
        ],
        qas: [
          {
            q: 'Чи можна буде змінити мову пізніше?',
            a: 'Так, у будь-який момент у вкладці «Налаштування» → «Мова інтерфейсу».'
          }
        ]
      },
      appearance: {
        title: 'Оформлення та кольори лаунчера',
        where: 'Крок 2 · Оформлення',
        steps: [
          'Обери тему поверхні: Графіт, Біла, AMOLED або Сіра — вікно зміниться миттєво.',
          'Підбери фірмовий акцент (Reit Original, готові палітри чи власний 1 або 2 кольори).'
        ],
        qas: [
          {
            q: 'Чи впливає тема на FPS у грі?',
            a: 'Ні, оформлення застосовується тільки до інтерфейсу лаунчера.'
          }
        ]
      },
      reeid: {
        title: 'Підключення Ree ID та види входу',
        where: 'Крок 2 · Профіль лаунчера та хмара (необовʼязково)',
        steps: [
          'Google — вхід через браузер і автозбереження профілю, налаштувань, скінів, плащів, серверів і досягнень у Google Drive.',
          'Microsoft — вхід у ліцензійний Minecraft та автоматична привʼязка до Ree ID (відкриває адмін-інструменти власнику).',
          'Ely.by (у профілі або Акаунтах) — безкоштовні скіни/плащі без ліцензії + автосинхронізація скіна і привʼязка до Ree ID.',
          'Локальний нік нижче — швидкий профіль тільки на цьому ПК без хмари.'
        ],
        qas: [
          {
            q: 'Хто бачить мої привʼязки (Google / Microsoft / Ely.by)?',
            a: 'Список підключень у картці Ree ID видимий лише власнику акаунта. Відвʼязати будь-який вхід можна тільки після підтвердження.'
          },
          {
            q: 'Чи потрібен Ree ID для запуску Minecraft?',
            a: 'Ні, це особистий профіль лаунчера (хмара та оформлення). Ігровий акаунт для входу на сервери налаштовується на наступному кроці.'
          }
        ]
      },
      account: {
        title: 'Ігровий акаунт Minecraft (усі види входу)',
        where: 'Крок 3 · Обовʼязковий крок',
        steps: [
          '«Офлайн (Піратка)»: будь-який нік (3–16 латинських літер, цифр або _) — підходить для одиночної гри та піратських/локальних серверів.',
          '«Ely.by»: вхід під акаунтом Ely.by — безкоштовні скіни через authlib-injector + скін автоматично підтягується в акаунт і привʼязується до Ree ID.',
          '«Microsoft»: офіційний вхід у ліцензійний Minecraft — доступ на ліцензійні сервери (Hypixel тощо), синхронізація ліцензійних скінів/плащів і привʼязка до Ree ID.'
        ],
        qas: [
          {
            q: 'Який режим обрати, якщо у мене немає ліцензії?',
            a: 'Обери «Офлайн (Піратка)» або безкоштовний акаунт «Ely.by» — цього достатньо для гри.'
          },
          {
            q: 'Можна мати кілька акаунтів одночасно?',
            a: 'Так! У вкладці «Акаунти» можна додавати скільки завгодно профілів і перемикатися між ними в 1 клік.'
          }
        ]
      },
      build: {
        title: 'Створення першої збірки',
        where: 'Крок 4 · Версія та моди (необовʼязково)',
        steps: [
          'У «Нова збірка» введи назву, обери версію (наприклад 1.21.4 або 26.3) і завантажувач — показуються тільки сумісні для цієї версії.',
          'Для гри з модами обирай Fabric, Quilt, Forge або NeoForge; для Minecraft на Rust (версія 26.3) обирай Horizon.',
          'Або перемкнись на «Modrinth» чи «Імпорт (.mrpack / тека)», щоб встановити готову збірку.'
        ],
        qas: [
          {
            q: 'Чому зникли кнопки Fabric або Forge на певній версії?',
            a: 'Reit приховує несумісні завантажувачі для обраної версії, щоб збірка не вилітала.'
          }
        ]
      },
      skins: {
        title: 'Вбудований редактор скінів',
        where: 'Крок 5 · Скін та плащ (необовʼязково)',
        steps: [
          'Обери частину тіла (Голова, Торс, Руки, Ноги) і малюй на сітці 64×64 — праворуч видно живий 2D-перегляд.',
          'Обери безкоштовний плащ під переглядом та натисни «Зберегти і застосувати».'
        ],
        qas: [
          {
            q: 'Чи працює скін у грі та в Horizon?',
            a: 'Так! Застосований скін зберігається в профілі, синхронізується з ліцензією Microsoft або Ely.by і передається в Horizon.'
          }
        ]
      },
      fun: {
        title: 'Смішнявки: Тюленчики та ефекти',
        where: 'Крок налаштування · Смішнявки (необовʼязково)',
        steps: [
          'Вмикай «Тюленчики, що бігають» або Тілкайо, сніжинки на кнопках, частинки порталу або конфеті.',
          'Усі ефекти декоративні — вони ніяк не знижують FPS у самому Minecraft.'
        ],
        qas: [
          {
            q: 'Де можна вибрати скін тюленчика або завантажити свій PNG?',
            a: 'У будь-який момент у «Налаштуваннях» → розділ «Смішнявки».'
          }
        ]
      },
      coins: {
        title: 'Ree Коїни, Подарунки та Завдання (необовʼязково)',
        where: 'Ліве меню → «Ree Коїни»',
        steps: [
          'Клікай по 3D-монеті (5 кліків = +1 коїн, ліміт клікера 500/день) та забирай безлімітні нагороди за денні, тижневі й одноразові завдання.',
          'Купуй собі або даруй друзям у чаті Тюленчиків, Тілкайо та лімітовані подарунки, а від 500 коїнів (крім звичайних) — покращуй у колекційні!'
        ],
        qas: [
          {
            q: 'Як заробляти більше 500 коїнів на день?',
            a: 'Клікер має денний ліміт 500 коїнів, а нагороди за денні, тижневі й одноразові завдання не обмежені.'
          }
        ]
      },
      tutorial: {
        title: 'Коротке навчання Reit',
        where: 'Крок 7 · Підказки по функціях',
        steps: [
          'Гортай картки 1–6 кнопками внизу: тут показано, де знаходяться збірки, «Полагодити», «Пісочница», скіни та сервери.',
          'Якщо хочеш швидше перейти до гри — натисни «Пропустити» або «Усе навчання та FAQ» нижче.'
        ],
        qas: [
          {
            q: 'Де відкрити ці підказки після завершення налаштування?',
            a: 'У «Налаштуваннях» є кнопка «Навчання та FAQ».'
          }
        ]
      },
      finish: {
        title: 'Запуск лаунчера',
        where: 'Крок 8 · Усе готово',
        steps: [
          'Натисни «Запустити Reit», щоб відкрити головне вікно.',
          'Там обери профіль і натисни зелену кнопку «Грати» — Java і файли завантажаться самі.'
        ],
        qas: [
          {
            q: 'Що робити, якщо гра колись вилетить?',
            a: 'Натисни кнопку «Полагодити» на Головній або в налаштуваннях збірки.'
          }
        ]
      }
    };
    return map[topic];
  }

  if (lang === 'en') {
    const map: Record<Exclude<HelpTopic, 'general'>, SectionHelp> = {
      language: {
        title: 'Interface Language',
        where: 'Step 1 · Language',
        steps: [
          'Click any of the 10 language cards to translate menus and hints right away.',
          'Press Continue at the bottom right when ready.'
        ],
        qas: [
          {
            q: 'Can I change the language later?',
            a: 'Yes, anytime in Settings → Interface language.'
          }
        ]
      },
      appearance: {
        title: 'Surface Theme & Accent Palette',
        where: 'Step 2 · Appearance',
        steps: [
          'Switch between Graphite, White, AMOLED, or Gray surfaces in real time.',
          'Pick Reit Original, curated single/dual tones, or pick your own Custom 1 or 2 colors.'
        ],
        qas: [
          {
            q: 'Does changing the theme affect game performance?',
            a: 'No, theme colors apply strictly to the launcher window.'
          }
        ]
      },
      reeid: {
        title: 'Ree ID Sign-In Methods & Cloud Sync',
        where: 'Step 2 · Launcher Profile & Cloud (optional)',
        steps: [
          'Google — browser OAuth + automatic backup of profile, settings, skins, capes, servers, and achievements to Google Drive.',
          'Microsoft — official Minecraft license login + automatic binding to Ree ID.',
          'Ely.by — free skin system for non-licensed play + auto-syncs skin & links to Ree ID.',
          'Local Nickname — quick offline profile stored only on this PC.'
        ],
        qas: [
          {
            q: 'Who can see my linked accounts?',
            a: 'Connections on the Ree ID card are strictly visible to the account owner only, and unlinking always asks for confirmation first.'
          },
          {
            q: 'Is Ree ID required to play Minecraft?',
            a: 'No, it is your launcher profile & cloud sync. Your Minecraft game account is set in the next step.'
          }
        ]
      },
      account: {
        title: 'Minecraft Game Account (All Login Types)',
        where: 'Step 3 · Required to play',
        steps: [
          'Offline (Cracked): any 3–16 char nickname — works for singleplayer, LAN / Ree Connect, and offline servers.',
          'Ely.by: sign in with Ely.by for free custom skins via authlib-injector — auto-downloads your skin and binds to Ree ID.',
          'Microsoft: official licensed Minecraft sign-in for Hypixel/official servers, licensed skins & capes, and Ree ID binding.'
        ],
        qas: [
          {
            q: 'Can I add multiple accounts and switch later?',
            a: 'Yes, go to Accounts in the left sidebar at any time.'
          }
        ]
      },
      build: {
        title: 'Creating Your First Build',
        where: 'Step 4 · Version & Loader (optional)',
        steps: [
          'Pick a Minecraft version (e.g. 1.21.4 or 26.3). Only compatible loaders are shown automatically.',
          'Pick Horizon (Rust) on 26.3 for the Rust engine, or Modrinth / Import for ready-made packs.'
        ],
        qas: [
          {
            q: 'Why are Fabric or Forge buttons hidden for some versions?',
            a: 'Reit hides unsupported loaders for the selected version to prevent crashes.'
          }
        ]
      },
      skins: {
        title: 'Built-in Skin Editor',
        where: 'Step 5 · Skins & Free Capes (optional)',
        steps: [
          'Select a body part and paint on the 64×64 canvas with live front/back preview.',
          'Pick a free cape and click Save & Apply.'
        ],
        qas: [
          {
            q: 'Does this sync with Microsoft or Ely.by?',
            a: 'Yes, you can apply locally, upload to Microsoft, or sync with Ely.by.'
          }
        ]
      },
      fun: {
        title: 'Fun Pets & Visual Effects',
        where: 'Setup Step · Desktop Vibes (optional)',
        steps: [
          'Toggle Cute Running Seals or Tilkaio pets, interactive snowfall on buttons, portal particles, or confetti.',
          'Effects only run in the launcher UI and never affect Minecraft FPS.'
        ],
        qas: [
          {
            q: 'Can I pick a Seal skin or custom PNG pet later?',
            a: 'Yes, anytime in Settings → Fun & Tweaks.'
          }
        ]
      },
      coins: {
        title: 'Ree Coins, Quests & Gifts (Optional)',
        where: 'Left sidebar → "Ree Coins"',
        steps: [
          'Tap the 3D coin (5 clicks = +1 coin, 500/day clicker limit) and claim unlimited daily, weekly, and one-time quests.',
          'Collect Seals, Tilkaio, and limited relics for your Ree ID card or send signed gifts to friends; upgrade non-common gifts ≥ 500 coins into rare collectibles!'
        ],
        qas: [
          {
            q: 'How can I earn more after reaching the daily 500 clicker cap?',
            a: 'Daily, weekly, and one-time quest rewards are credited on top of the 500/day clicker limit.'
          }
        ]
      },
      tutorial: {
        title: 'Quick Interactive Guide',
        where: 'Step 7 · Key Features',
        steps: [
          'Browse pages 1–6 to see where Builds, Repair, Sandbox, Skins, and Servers live.',
          'You can always reopen the full guide from Settings later.'
        ],
        qas: [
          {
            q: 'Is reading this step mandatory?',
            a: 'No, press Skip anytime to jump straight to the finish.'
          }
        ]
      },
      finish: {
        title: 'Ready to Launch',
        where: 'Step 8 · All Done',
        steps: [
          'Click Launch Reit to enter the main dashboard.',
          'Press Play on your active build — Java and game assets download automatically.'
        ],
        qas: [
          {
            q: 'What if a build ever crashes?',
            a: 'Click Repair on the Home dashboard or inside Build Settings.'
          }
        ]
      }
    };
    return map[topic];
  }

  // Russian (default)
  const map: Record<Exclude<HelpTopic, 'general'>, SectionHelp> = {
    language: {
      title: 'Выбор языка интерфейса',
      where: 'Шаг 1 · Язык',
      steps: [
        'Нажми на любую из 10 карточек языков — весь интерфейс лаунчера переведётся мгновенно.',
        'Когда выберешь нужный язык, нажми «Далее» справа снизу.'
      ],
      qas: [
        {
          q: 'Можно ли поменять язык потом?',
          a: 'Да, в любой момент во вкладке «Настройки» → «Язык интерфейса».'
        }
      ]
    },
    appearance: {
      title: 'Оформление: темы и палитра цветов',
      where: 'Шаг 2 · Оформление',
      steps: [
        'Выбери поверхность окна: Графит, Светлая, AMOLED или Серая — цвета обновятся сразу.',
        'Настрой фирменный акцент: Reit Original, готовый 1 или 2 цвета либо «Свой 1 цвет» / «Свои 2 цвета».'
      ],
      qas: [
        {
          q: 'Можно ли поменять тему и цвета позже?',
          a: 'Да, в любой момент в «Настройках» → «Внешний вид».'
        }
      ]
    },
    reeid: {
      title: 'Подключение Ree ID и виды входа',
      where: 'Шаг 2 · Профиль лаунчера и облако (необязательно)',
      steps: [
        'Google — вход через браузер + автосохранение профиля, настроек, скинов, плащей, серверов и достижений на Google Диск.',
        'Microsoft — официальный вход в лицензию Minecraft + автоматическая привязка к Ree ID и защита прав владельца.',
        'Ely.by — бесплатные скины/плащи без лицензии + автосинхронизация скина в аккаунт Minecraft и привязка к Ree ID.',
        'Локальный ник ниже — быстрый профиль только на этом ПК без облака.'
      ],
      qas: [
        {
          q: 'Кто видит мои подключения и привязки?',
          a: 'Подключения (Microsoft, Google, Ely.by) в карточке Ree ID отображаются только владельцу аккаунта, а отвязка защищена подтверждением.'
        },
        {
          q: 'Нужен ли Ree ID, чтобы запустить Minecraft?',
          a: 'Нет, это профиль лаунчера и облачная синхронизация. Игровой аккаунт для захода на серверы добавляется на следующем шаге.'
        }
      ]
    },
    account: {
      title: 'Игровой аккаунт Minecraft (все виды входа)',
      where: 'Шаг 3 · Обязательный шаг',
      steps: [
        '«Офлайн (Пиратка)»: любой ник (3–16 символов: латиница, цифры, _) — для одиночной игры, пиратских серверов и Ree Connect.',
        '«Ely.by»: вход под логином Ely.by — скины работают бесплатно через authlib-injector, скин сам подтягивается в лаунчер и привязывается к Ree ID.',
        '«Microsoft»: официальный вход в лицензионный Minecraft — лицензионные серверы (Hypixel и др.), скины/плащи Microsoft и привязка к Ree ID.'
      ],
      qas: [
        {
          q: 'Какой вариант выбрать, если у меня нет лицензии?',
          a: 'Выбери «Офлайн (Пиратка)» или «Ely.by» — этого достаточно для одиночной игры и пиратских серверов.'
        },
        {
          q: 'Можно ли добавить несколько аккаунтов?',
          a: 'Да! Позже во вкладке «Аккаунты» можно добавлять сколько угодно профилей и переключаться между ними.'
        }
      ]
    },
    build: {
      title: 'Создание первой сборки',
      where: 'Шаг 4 · Версия и загрузчик (необязательно)',
      steps: [
        'Во вкладке «Новая сборка» выбери версию Minecraft (например 1.21.4 или 26.3). Кнопки загрузчиков фильтруются автоматически — видны только совместимые.',
        'Для игры с модами бери Fabric, Quilt, Forge или NeoForge. На версии 26.3 доступен движок Horizon (Minecraft на Rust).',
        'Также можно скачать готовый модпак с Modrinth или импортировать свой архив/папку.'
      ],
      qas: [
        {
          q: 'Почему на некоторых версиях нет кнопки Fabric или Forge?',
          a: 'Reit автоматически скрывает загрузчики, которых не существует для выбранной версии, чтобы сборка не вылетала.'
        }
      ]
    },
    skins: {
      title: 'Встроенный редактор скинов',
      where: 'Шаг 5 · Скин и плащ (необязательно)',
      steps: [
        'Выбери часть тела над сеткой (Голова, Торс, Руки, Ноги) и рисуй карандашом или заливкой — справа видно живое превью.',
        'Под превью выбери бесплатный плащ и нажми «Сохранить и надеть».'
      ],
      qas: [
        {
          q: 'Где будет виден мой скин?',
          a: 'Скин сразу применяется к твоему профилю, передаётся в Horizon на Rust и может быть загружен на лицензию Microsoft или Ely.by.'
        }
      ]
    },
    fun: {
      title: 'Смешнявки: Тюленчики и эффекты',
      where: 'Шаг настройки · Оформление (необязательно)',
      steps: [
        'Здесь можно включить бегающих тюленчиков, тилкайо, снег на окнах и кнопках, частицы портала и конфетти при клике.',
        'Все эффекты работают только в окне лаунчера и никак не снижают FPS в Minecraft.'
      ],
      qas: [
        {
          q: 'Можно ли выбрать скин тюленчика или загрузить свою PNG?',
          a: 'Да, во вкладке «Настройки» → «Смешнявки» доступны 10 тюленчиков, Тилкайо и «Свой PNG».'
        }
      ]
    },
    coins: {
      title: 'Ree Коины, Задания и Подарки (необязательно)',
      where: 'Левое меню → «Ree Коины»',
      steps: [
        'Кликай по 3D-монете (5 кликов = 1 коин, лимит кликера 500 в день) и забирай награды за дневные, недельные и одноразовые задания.',
        'Покупай Тюленчиков, Тилкайо и лимитные подарки в профиль или дари друзьям в чат с подписью. Не-обычные подарки от 500 коинов можно улучшать в коллекционные!'
      ],
      qas: [
        {
          q: 'Как заработать больше 500 коинов в день?',
          a: 'Дневной лимит действует только на кликер — награды за дневные, недельные и одноразовые задания начисляются без ограничений.'
        }
      ]
    },
    tutorial: {
      title: 'Интерактивное обучение',
      where: 'Шаг 7 · Разбор функций',
      steps: [
        'Полистай 6 карточек, чтобы быстро узнать, где в лаунчере находятся «Починить», «Песочница», моды и свой сервер.',
        'Если уже всё знаешь, смело нажимай «Пропустить» или «Далее».'
      ],
      qas: [
        {
          q: 'Где найти это обучение после настройки?',
          a: 'Во вкладке «Настройки» есть кнопка «Обучение и FAQ».'
        }
      ]
    },
    finish: {
      title: 'Готово к запуску!',
      where: 'Шаг 8 · Финал',
      steps: [
        'Нажми «Запустить Reit», чтобы попасть на главный экран лаунчера.',
        'Выбери сборку и жми большую зелёную кнопку «Играть» — нужная Java и файлы скачаются сами.'
      ],
      qas: [
        {
          q: 'Что делать, если сборка вдруг вылетит?',
          a: 'На Главной есть кнопка «Починить» — она сама проверит логи, найдёт дубликаты модов и починит запуск.'
        }
      ]
    }
  };
  return map[topic];
}

export interface TutorialStep {
  diagramKey: 'home' | 'builds' | 'mods' | 'skins' | 'friends' | 'servers' | 'achievements' | 'coins' | 'reeid' | 'console' | 'settings';
  shortTab: string;
  title: string;
  where: string;
  steps: string[];
}

export const TutorialPreviewBox: React.FC<{ diagramKey: TutorialStep['diagramKey']; lang: LanguageCode }> = ({ diagramKey, lang }) => {
  const trMini = (ru: string, uk: string, en: string) => (lang === 'uk' ? uk : lang === 'ru' ? ru : en);
  const navItems: { key: TutorialStep['diagramKey']; label: string; badge?: string }[] = [
    { key: 'home', label: trMini('Главная', 'Головна', 'Home') },
    { key: 'builds', label: trMini('Профили', 'Профілі', 'Profiles'), badge: '3' },
    { key: 'skins', label: trMini('Скины', 'Скіни', 'Skins') },
    { key: 'servers', label: trMini('Серверы', 'Сервери', 'Servers') },
    { key: 'friends', label: trMini('Друзья', 'Друзі', 'Friends') },
    { key: 'achievements', label: trMini('Достижения', 'Досягнення', 'Achievements'), badge: '14' },
    { key: 'coins', label: trMini('Ree Коины', 'Ree Коїни', 'Ree Coins'), badge: '840' },
    { key: 'reeid', label: trMini('Ree ID + Аккаунт', 'Ree ID + Акаунт', 'Ree ID + Account') },
    { key: 'console', label: trMini('Консоль', 'Консоль', 'Console') },
    { key: 'settings', label: trMini('Настройки', 'Налаштування', 'Settings') }
  ];
  const activeKey = diagramKey === 'mods' ? 'builds' : diagramKey;

  return (
    <div
      style={{
        marginTop: 4,
        borderRadius: 10,
        border: '1px solid var(--border-subtle)',
        backgroundColor: 'var(--bg-canvas, #0a0b10)',
        overflow: 'hidden',
        boxShadow: '0 8px 24px rgba(0,0,0,0.35)'
      }}
    >
      {/* Window Titlebar (1:1 Reit Window Chrome) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          backgroundColor: 'var(--bg-surface, #11131a)',
          borderBottom: '1px solid var(--border-subtle)',
          fontSize: 10.5
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span
            style={{
              width: 16,
              height: 16,
              borderRadius: 4,
              background: 'linear-gradient(135deg, var(--lime, #8ACE00), var(--violet, #892CDC))',
              color: '#090a0f',
              fontWeight: 800,
              fontSize: 10,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            R
          </span>
          <strong style={{ color: 'var(--ink-primary)' }}>Reit</strong>
          <span style={{ color: 'var(--ink-muted)', fontSize: 9.5 }}>· Preview</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '2px 7px',
              borderRadius: 999,
              background: 'rgba(137,44,220,0.16)',
              border: '1px solid rgba(137,44,220,0.4)',
              fontSize: 9.5,
              color: 'var(--ink-primary)'
            }}
          >
            <img src="./coins/ree-coin-front.png" alt="R" style={{ width: 11, height: 11, borderRadius: '50%' }} />
            <span>840 {trMini('Ree Коинов', 'Ree Коїнів', 'Ree Coins')}</span>
          </span>
          <span style={{ fontSize: 10, color: 'var(--ink-muted)', letterSpacing: 3 }}>— □ ×</span>
        </div>
      </div>

      {/* Main Split: Authentic Left Sidebar + Active View Mock */}
      <div style={{ display: 'grid', gridTemplateColumns: '132px minmax(0, 1fr)', minHeight: 158 }}>
        {/* Left Navigation */}
        <div
          style={{
            borderRight: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-surface, #11131a)',
            padding: '7px 6px',
            display: 'flex',
            flexDirection: 'column',
            gap: 2
          }}
        >
          <div style={{ fontSize: 8.5, color: 'var(--ink-muted)', padding: '0 6px 2px', textTransform: 'uppercase' }}>
            {trMini('Навигация', 'Навігація', 'Navigation')}
          </div>
          {navItems.map((item) => {
            const isActive = item.key === activeKey;
            return (
              <div
                key={item.key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '3px 6px',
                  borderRadius: 5,
                  fontSize: 9.5,
                  fontWeight: isActive ? 600 : 400,
                  color: isActive ? 'var(--ink-primary)' : 'var(--ink-secondary)',
                  backgroundColor: isActive ? 'rgba(255,255,255,0.08)' : 'transparent',
                  borderLeft: isActive ? '2px solid var(--lime, #8ACE00)' : '2px solid transparent'
                }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                {item.badge && (
                  <span style={{ fontSize: 8.5, color: 'var(--ink-muted)', marginLeft: 4 }}>{item.badge}</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Right View Stage */}
        <div style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8, backgroundColor: 'var(--bg-canvas, #0a0b10)' }}>
          {diagramKey === 'home' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: '8px 10px' }}>
                <div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink-primary)' }}>Minecraft 26.1</div>
                  <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                    <span className="spec-chip lime" style={{ fontSize: 9, padding: '1px 6px' }}>MC 26.1</span>
                    <span className="spec-chip" style={{ fontSize: 9, padding: '1px 6px', borderColor: 'rgba(137,44,220,0.45)' }}>Vanilla</span>
                    <span style={{ fontSize: 9.5, color: 'var(--ink-muted)' }}>4.0 GB · 1920×1080</span>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                  <span style={{ fontSize: 9.5, padding: '4px 7px', borderRadius: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>🔧 {trMini('Починить', 'Полагодити', 'Repair')}</span>
                  <span style={{ background: 'var(--lime, #8ACE00)', color: '#090a0f', fontWeight: 700, fontSize: 10.5, padding: '5px 11px', borderRadius: 6 }}>▶ {trMini('Играть', 'Грати', 'Play')}</span>
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
                <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: '6px 8px', fontSize: 9.5 }}>
                  <div style={{ color: 'var(--ink-muted)' }}>Java</div>
                  <strong style={{ color: 'var(--lime)' }}>25.0.5 Ready</strong>
                </div>
                <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: '6px 8px', fontSize: 9.5 }}>
                  <div style={{ color: 'var(--ink-muted)' }}>{trMini('ОЗУ', 'ОЗП', 'RAM')}</div>
                  <strong>4.0 GB / 16 GB</strong>
                </div>
                <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: '6px 8px', fontSize: 9.5 }}>
                  <div style={{ color: 'var(--ink-muted)' }}>{trMini('Песочница', 'Пісочниця', 'Sandbox')}</div>
                  <strong>{trMini('За 5 сек.', 'За 5 сек.', '5s Test')}</strong>
                </div>
              </div>
            </>
          )}

          {diagramKey === 'builds' && (
            <>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {['Java Edition', 'Horizon (Rust)', 'Bedrock Edition'].map((ed, idx) => (
                  <span key={ed} style={{ fontSize: 9.5, padding: '3px 8px', borderRadius: 6, border: idx === 0 ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)', background: idx === 0 ? 'rgba(138,206,0,0.12)' : 'var(--bg-surface)', color: 'var(--ink-primary)' }}>{ed}</span>
                ))}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {[
                  { tag: 'FA', name: 'Fabric 1.21.4', sub: '1.21.4 · Fabric · 4.0 GB', boost: true },
                  { tag: 'BE', name: 'Bedrock Edition', sub: '1.21.70 · Windows', boost: false }
                ].map((b) => (
                  <div key={b.name} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 9px', borderRadius: 7, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', fontSize: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      <span style={{ width: 22, height: 22, borderRadius: 5, background: 'var(--bg-elevated)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 9 }}>{b.tag}</span>
                      <div>
                        <div style={{ fontWeight: 600 }}>{b.name}</div>
                        <div style={{ fontSize: 9, color: 'var(--ink-muted)' }}>{b.sub}</div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {b.boost && <span style={{ padding: '2px 6px', borderRadius: 5, background: 'rgba(138,206,0,0.15)', color: 'var(--lime)', fontSize: 9 }}>⚡ FPS / PvP</span>}
                      <span style={{ padding: '2px 7px', borderRadius: 5, background: 'var(--lime)', color: '#090a0f', fontWeight: 700, fontSize: 9 }}>▶ {trMini('Пуск', 'Пуск', 'Run')}</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {diagramKey === 'mods' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  <span style={{ fontSize: 9.5, padding: '2px 8px', borderRadius: 5, background: 'rgba(138,206,0,0.15)', border: '1px solid var(--lime-border)', color: 'var(--lime)' }}>Modrinth</span>
                  <span style={{ fontSize: 9.5, padding: '2px 8px', borderRadius: 5, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>CurseForge</span>
                </div>
                <span style={{ fontSize: 9, padding: '2px 7px', borderRadius: 5, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)' }}>{trMini('Экспорт .mrpack', 'Експорт .mrpack', 'Export .mrpack')}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {[{ name: 'Sodium', src: 'Modrinth · FPS', on: true }, { name: 'BSL Shaders', src: 'CurseForge · Shaders', on: true }].map((m) => (
                  <div key={m.name} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 9px', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, fontSize: 10 }}>
                    <div>
                      <strong>{m.name}</strong>
                      <div style={{ color: 'var(--ink-muted)', fontSize: 9 }}>{m.src}</div>
                    </div>
                    <span style={{ color: 'var(--lime)', fontWeight: 700, fontSize: 9.5 }}>● ON</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {diagramKey === 'skins' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 90px', gap: 8, alignItems: 'stretch' }}>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: 8, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div style={{ fontSize: 10.5, fontWeight: 600 }}>{trMini('Холст 64×64 + Плащ 64×32', 'Полотно 64×64 + Плащ 64×32', '64×64 Skin + 64×32 Cape')}</div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 6 }}>
                  <span className="spec-chip lime" style={{ fontSize: 9 }}>{trMini('Из Microsoft', 'З Microsoft', 'Microsoft')}</span>
                  <span className="spec-chip" style={{ fontSize: 9 }}>{trMini('Библиотека + Облако', 'Бібліотека + Хмара', 'Library + Cloud')}</span>
                </div>
              </div>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                <div style={{ width: 28, height: 34, borderRadius: 4, background: 'linear-gradient(135deg, var(--lime, #8ACE00) 48%, var(--violet, #892CDC) 52%)' }} />
                <span style={{ fontSize: 8.5, color: 'var(--ink-muted)' }}>3D Preview</span>
              </div>
            </div>
          )}

          {diagramKey === 'coins' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 5 }}>
                <img src="./coins/ree-coin-front.png" alt="Ree Coin R" style={{ width: 42, height: 42, borderRadius: '50%' }} />
                <strong style={{ fontSize: 10.5 }}>5 {trMini('кликов = +1 RC', 'кліків = +1 RC', 'clicks = +1 RC')}</strong>
                <span style={{ fontSize: 9, color: 'var(--ink-secondary)' }}>500/{trMini('день · + Задания', 'день · + Завдання', 'day · + Quests')}</span>
              </div>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 5 }}>
                <div style={{ fontSize: 9.5, fontWeight: 600 }}>{trMini('Подарки · Промокоды', 'Подарунки · Промокоди', 'Gifts · Promos')}</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(137,44,220,0.14)', borderRadius: 6, padding: '4px 6px' }}>
                  <img src="./gifts/diamond.png" alt="Gift" style={{ width: 22, height: 22, objectFit: 'contain' }} />
                  <span style={{ fontSize: 9.5 }}>{trMini('Подарок · Промокод', 'Подарунок · Промокод', 'Gift · Promo code')}</span>
                </div>
              </div>
            </div>
          )}

          {diagramKey === 'friends' && (
            <div style={{ display: 'grid', gridTemplateColumns: '98px 1fr', gap: 7, flex: 1 }}>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: 6, fontSize: 9.5 }}>
                <div style={{ color: 'var(--ink-muted)', fontSize: 8.5 }}>🔍 @username</div>
                <div style={{ marginTop: 6, color: 'var(--lime)', fontWeight: 600 }}>● @Seniiree</div>
                <div style={{ marginTop: 4, color: 'var(--ink-secondary)' }}>○ @Friend</div>
              </div>
              <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: 7, fontSize: 9.5, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div style={{ background: 'rgba(137,44,220,0.16)', borderRadius: 6, padding: '4px 6px' }}>
                  📦 {trMini('Сборка Fabric 1.21.4 → Установить', 'Збірка Fabric 1.21.4 → Встановити', 'Build Fabric 1.21.4 → Install')}
                </div>
                <div style={{ fontSize: 9, color: 'var(--ink-muted)', marginTop: 6 }}>
                  {trMini('🔒 Личные чаты · Фото · Подарки · Звонки', '🔒 Особисті чати · Фото · Подарунки · Дзвінки', '🔒 Private Chat · Photos · Gifts · Calls')}
                </div>
              </div>
            </div>
          )}

          {diagramKey === 'servers' && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: '7px 9px' }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700 }}>My Survival Server</div>
                  <div style={{ fontSize: 9, color: 'var(--ink-muted)' }}>Paper 1.21.4 · SkinsRestorer · 4.0 GB</div>
                </div>
                <span style={{ padding: '3px 8px', borderRadius: 6, background: 'rgba(138,206,0,0.16)', color: 'var(--lime)', fontSize: 9.5, fontWeight: 600 }}>Ree Connect IP</span>
              </div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', fontSize: 9.5 }}>
                {['Paper / Fabric / Forge', '🗺 OneBlock / SkyBlock', '🖥 Консоль & OP'].map((tItem) => (
                  <span key={tItem} style={{ padding: '4px 8px', borderRadius: 6, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>{tItem}</span>
                ))}
              </div>
            </>
          )}

          {diagramKey === 'achievements' && (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: '6px 9px', fontSize: 10 }}>
                <strong>🏆 {trMini('Прогресс: 14 из 26', 'Прогрес: 14 з 26', 'Progress: 14 of 26')}</strong>
                <span className="spec-chip lime" style={{ fontSize: 9 }}>54%</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 9px', background: 'var(--bg-surface)', border: '1px solid var(--lime-border)', borderRadius: 7, fontSize: 10 }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{trMini('Первый запуск', 'Перший запуск', 'First Launch')}</div>
                  <div style={{ fontSize: 9, color: 'var(--ink-muted)' }}>{trMini('Значок: Первопроходец', 'Значок: Першопроходець', 'Badge: Pathfinder')}</div>
                </div>
                <span style={{ padding: '3px 9px', borderRadius: 5, background: 'rgba(138,206,0,0.18)', color: 'var(--lime)', fontWeight: 600 }}>{trMini('Надеть', 'Надіти', 'Equip')}</span>
              </div>
            </>
          )}

          {diagramKey === 'reeid' && (
            <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <div style={{ width: 24, height: 24, borderRadius: '50%', background: 'linear-gradient(135deg, var(--lime), var(--violet))' }} />
                  <div>
                    <div style={{ fontSize: 11, fontWeight: 700 }}>Player <span style={{ fontSize: 9, color: 'var(--ink-muted)' }}>@player</span></div>
                    <div style={{ fontSize: 9, color: 'var(--lime)' }}>✓ Google Drive Cloud</div>
                  </div>
                </div>
                <span className="spec-chip" style={{ fontSize: 9 }}>🎁 {trMini('Витрина', 'Вітрина', 'Showcase')}</span>
              </div>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', fontSize: 9 }}>
                <span style={{ padding: '2px 6px', borderRadius: 5, border: '1px solid var(--border-subtle)' }}>✓ Microsoft</span>
                <span style={{ padding: '2px 6px', borderRadius: 5, border: '1px solid var(--border-subtle)' }}>✓ Ely.by</span>
                <span style={{ padding: '2px 6px', borderRadius: 5, color: 'var(--ink-muted)' }}>🔒 {trMini('Видно только владельцу', 'Видно лише власнику', 'Owner only')}</span>
              </div>
            </div>
          )}

          {diagramKey === 'console' && (
            <div style={{ background: '#07080c', border: '1px solid var(--border-subtle)', borderRadius: 7, padding: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div style={{ display: 'flex', gap: 4, fontSize: 9 }}>
                {['ALL', 'INFO', 'WARN', 'ERROR'].map((lvl, idx) => (
                  <span key={lvl} style={{ padding: '1px 6px', borderRadius: 4, background: idx === 0 ? 'rgba(138,206,0,0.2)' : 'rgba(255,255,255,0.05)', color: idx === 0 ? 'var(--lime)' : 'var(--ink-muted)' }}>{lvl}</span>
                ))}
              </div>
              <div className="mono" style={{ fontSize: 9.5, color: '#a3e635', lineHeight: 1.5 }}>
                [12:04:11] [INFO] Java 21 ready<br />
                [12:04:13] [WARN] Checking mods & logs…
              </div>
            </div>
          )}

          {diagramKey === 'settings' && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, fontSize: 9.5 }}>
              {[
                trMini('🎨 Графит / AMOLED / Белая', '🎨 Графіт / AMOLED / Біла', '🎨 Graphite / AMOLED / White'),
                trMini('🦭 Смешнявки: Тюленчики', '🦭 Смішнявки: Тюленчики', '🦭 Fun: Running Seals'),
                trMini('⚙ Перенос настроек между сборками', '⚙ Перенесення налаштувань', '⚙ Sync build settings'),
                trMini('🧹 Очиститель (saves/ не трогает)', '🧹 Очищувач (saves/ не чіпає)', '🧹 Cleaner (keeps saves/)')
              ].map((sItem) => (
                <span key={sItem} style={{ padding: '5px 8px', borderRadius: 6, background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)' }}>{sItem}</span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const getTutorialSteps = (lang: LanguageCode): TutorialStep[] => {
  if (lang === 'uk') {
    return [
      {
        diagramKey: 'home',
        shortTab: 'Головна',
        title: '1. Головна панель і швидкий старт',
        where: 'Вкладка «Головна»',
        steps: [
          'Згори видно активну збірку, обраний акаунт (Microsoft, Ely.by або Офлайн) та виділену пам’ять.',
          'Натисни зелену кнопку «Грати» — лаунчер сам довантажить потрібну версію Java (8/17/21/25), бібліотеки та запустить гру.',
          '«Пісочница (5 с)» відкриває тестовий плаский світ для миттєвої перевірки модів.',
          '«Полагодити» автоматично читає краш-логи, прибирає дублікати модів і скидає биті конфіги або нативи.'
        ]
      },
      {
        diagramKey: 'builds',
        shortTab: 'Збірки',
        title: '2. Профілі та налаштування збірок',
        where: 'Вкладка «Профілі» та шестерня збірки',
        steps: [
          'Кнопка «+ Нова збірка» створює профіль на Vanilla, Fabric, Quilt, Forge, NeoForge або Horizon (рушій Minecraft на Rust для 26.3).',
          'Можна в 1 клік завантажити готовий модпак із Modrinth або CurseForge, чи імпортувати архів (.mrpack / .zip / готову теку).',
          'Шестерня на картці збірки відкриває керування: Моди, Ресурспаки, Шейдери, Світи (із запуском одразу в світ), Скріншоти, Логи та Нотатки.'
        ]
      },
      {
        diagramKey: 'mods',
        shortTab: 'Моди',
        title: '3. Моди, шейдери та текстурпаки',
        where: 'Шестерня збірки або каталог Modrinth у «Профілях»',
        steps: [
          'Лаунчер сам підбирає файли саме під твою версію Minecraft і обраний завантажувач.',
          'Будь-який мод, шейдер чи ресурспак можна вимкнути перемикачем ON/OFF без видалення файлу.',
          'Кнопкою експорту у налаштуваннях профілю можна зберегти свою збірку у .mrpack і поділитися з друзями.'
        ]
      },
      {
        diagramKey: 'skins',
        shortTab: 'Скіни',
        title: '4. 3D-студія скінів і плащів',
        where: 'Ліве меню → «Скіни»',
        steps: [
          'Малюй на полотні 64×64 (основний та 2-й шар) або малюй власний плащ 64×32 із живим 3D-переглядом персонажу.',
          'Натисни «З Microsoft», щоб імпортувати твою колекцію скінів і плащів з ліцензійного профілю.',
          'Усі збережені скіни та плащі потрапляють до особистої бібліотеки і можуть синхронізуватися з хмарою Ree ID та працювати в грі й у Horizon.'
        ]
      },
      {
        diagramKey: 'coins',
        shortTab: 'Ree Коїни',
        title: '5. Ree Коїни, Завдання та Подарунки',
        where: 'Ліве меню → «Ree Коїни»',
        steps: [
          'Натискай на 3D-монету з літерою R (5 кліків = +1 коїн, ліміт клікера 500 на день) і забирай нагороди за денні, тижневі та одноразові завдання.',
          'Купуй собі чи даруй друзям у чат Тюленчиків, Тілкайо та лімітовані подарунки. Не-звичайні подарунки від 500 коїнів можна покращувати у колекційні #номери!'
        ]
      },
      {
        diagramKey: 'servers',
        shortTab: 'Сервери',
        title: '6. Власні сервери (студія серверів) та Ree Connect',
        where: 'Ліве меню → «Сервери»',
        steps: [
          'Натисни «+ Новий сервер», обери ядро (Paper, Purpur, Fabric, Forge, NeoForge або Vanilla) і версію — ядро скачається саме.',
          'Встановлюй плагіни або моди прямо з Modrinth або свої .jar, завантажуй готові світи (.zip / теку) та роби бекапи світу.',
          'Керуй server.properties, видавай OP права і вводь команди у живій консолі сервера.',
          'Увімкни «Ree Connect», щоб отримати публічний IP:порт у 1 клік без сторонніх VPN та відкриття портів, або став мод e4mc.'
        ]
      },
      {
        diagramKey: 'achievements',
        shortTab: 'Досягнення',
        title: '7. Досягнення та значки лаунчера',
        where: 'Ліве меню → «Досягнення»',
        steps: [
          'Виконуй дії в лаунчері (створення збірок, малювання скіна, запуск сервера, підключення Ree ID тощо).',
          'За відкриті досягнення розблоковуються унікальні значки, які можна прикріпити до своєї картки Ree ID.'
        ]
      },
      {
        diagramKey: 'friends',
        shortTab: 'Друзі',
        title: '8. Друзі, пошук профілів @username та збірки в 1 клік',
        where: 'Ліве меню → «Друзі»',
        steps: [
          'Шукай будь-який профіль за @username зверху, переглядай живі картки Ree ID із подарунками та додавай у зашифровані чати.',
          'Надсилай текст, фото, подарунки, дзвінки та запрошення на сервер — друг скопіює IP в 1 клік, а сервер і всі відсутні моди та залежності підтягнуться автоматично.',
          'Вхідні повідомлення (автозакриття за 5 с або ×) і дзвінки приходять окремим вікном поверх усіх ігор; прибрати їх можна своєю комбінацією клавіш (за замовчуванням Ctrl+Shift+H).'
        ]
      },
      {
        diagramKey: 'reeid',
        shortTab: 'Ree ID і Входи',
        title: '9. Профіль Ree ID, усі види входу та хмара',
        where: 'Ліве меню → «Ree ID» / «Акаунти»',
        steps: [
          'Google (OAuth) зберігає профіль, скіни, плащі, сервери й налаштування на Google Drive.',
          'Microsoft (Xbox/MC) дає вхід на ліцензійні сервери та скіни з ліцензії й автоматично привʼязується до Ree ID.',
          'Ely.by вмикає безкоштовні скіни через authlib-injector, сам підтягує скін в акаунт і привʼязує його до Ree ID; Офлайн — гра за будь-яким ніком без пароля.',
          'Усі ваші підключення видно лише власнику акаунта, а випадкову відвʼязку захищено підтвердженням.'
        ]
      },
      {
        diagramKey: 'console',
        shortTab: 'Консоль',
        title: '10. Консоль та лог запуску',
        where: 'Ліве меню або кнопка «Консоль» у шапці вікна',
        steps: [
          'У консолі відображаються логи завантаження Java, бібліотек, Horizon та вивід гри в реальному часі.',
          'Фільтри WARN / ERROR допомагають одразу побачити, через який мод чи налаштування стався збій.'
        ]
      },
      {
        diagramKey: 'settings',
        shortTab: 'Налаштування',
        title: '11. Налаштування, Java та безпечний очищувач',
        where: 'Ліве меню → «Налаштування»',
        steps: [
          'Змінюй мову, тему акценту (Brat Lime, Amethyst, Cyan), щільність інтерфейсу та гарячу клавішу приховування оверлею повідомлень і дзвінків.',
          'Каталоги Modrinth і CurseForge показують статус «Встановлено», автоматично перекладають описи модів/шейдерів/ресурспаків і самі докачують відсутні залежності (навіть для .jar з інтернету).',
          'Налаштовуй шлях до Java, ОЗУ (RAM) і параметри JVM (G1GC / ZGC).',
          '«Очищувач сміття» видаляє дублікати модів, старі логи та кеші, ніколи не торкаючись твоїх світів у saves/.',
          'У кінці сторінки можна будь-коли відкрити цей туторіал, налаштувати «Смішнявки» або перезапустити майстер налаштування.'
        ]
      }
    ];
  }

  if (lang === 'en') {
    return [
      {
        diagramKey: 'home',
        shortTab: 'Home',
        title: '1. Home Dashboard & Quick Launch',
        where: 'Left sidebar → "Home"',
        steps: [
          'View your active build, selected Minecraft account (Microsoft, Ely.by, or Offline), RAM allocation, and Java status at a glance.',
          'Click Play — Reit automatically downloads the exact Java version (8/17/21/25), assets, and launches the game.',
          'Use "Sandbox (5s)" to spin up a superflat Creative world for fast mod testing.',
          'Use "Repair" to automatically read crash logs, isolate duplicate mods, and reset broken configs or natives.'
        ]
      },
      {
        diagramKey: 'builds',
        shortTab: 'Builds',
        title: '2. Profiles, Modpacks & Build Settings',
        where: 'Left sidebar → "Profiles" & gear icon',
        steps: [
          'Click "+ New build" to create a profile with Vanilla, Fabric, Quilt, Forge, NeoForge, or Horizon (Rust engine for 26.3).',
          'Install Modrinth modpacks in one click or import local archives (.mrpack / CurseForge / Prism / existing folders).',
          'Click the gear icon on any build to manage Mods, Resource Packs, Shaders, Worlds (direct launch), Screenshots, Logs, and Notes.'
        ]
      },
      {
        diagramKey: 'mods',
        shortTab: 'Mods',
        title: '3. Mods, Shaders & Resource Packs',
        where: 'Build settings or "+ New build" → Modrinth',
        steps: [
          'Reit filters compatible files strictly matching your Minecraft version and loader.',
          'Toggle any mod, shader, or resource pack ON/OFF cleanly without deleting the file.',
          'Export any build as a clean .mrpack archive to share with friends.'
        ]
      },
      {
        diagramKey: 'skins',
        shortTab: 'Skins',
        title: '4. 3D Skin & Cape Studio',
        where: 'Left sidebar → "Skins"',
        steps: [
          'Paint on a 64×64 skin canvas (base + 2nd layer) or draw a custom 64×32 cape with live 3D character preview.',
          'Click "From Microsoft" to import your licensed skins and capes collection.',
          'Save outfits into your local & cloud library and sync straight to Microsoft, Ely.by, or Horizon Rust.'
        ]
      },
      {
        diagramKey: 'coins',
        shortTab: 'Ree Coins',
        title: '5. Ree Coins, Quests & Upgradable Gifts',
        where: 'Left sidebar → "Ree Coins"',
        steps: [
          'Tap the 3D R-coin (5 clicks = +1 coin, 500/day clicker limit) and claim unlimited daily, weekly, and one-time quests.',
          'Buy Seals, Tilkaio, and limited collectibles for your Ree ID card or send signed gifts to friends; upgrade non-common gifts ≥ 500 coins into rare numbered editions!'
        ]
      },
      {
        diagramKey: 'servers',
        shortTab: 'Servers',
        title: '6. Server Studio & Ree Connect',
        where: 'Left sidebar → "Servers"',
        steps: [
          'Create dedicated servers powered by Paper, Purpur, Fabric, Forge, NeoForge, or Vanilla right on your PC.',
          'Install plugins/mods from Modrinth or local .jar files, import existing worlds (.zip/folder), and create world backups.',
          'Edit server.properties, grant OP permissions, and run commands in the live server console.',
          'Start "Ree Connect" for an instant public tunnel address for friends (no third-party VPN needed) or install the e4mc mod.'
        ]
      },
      {
        diagramKey: 'achievements',
        shortTab: 'Achievements',
        title: '7. Launcher Achievements & Badges',
        where: 'Left sidebar → "Achievements"',
        steps: [
          'Unlock milestones by creating builds, designing skins, hosting servers, and connecting Ree ID.',
          'Equip unlocked achievement badges directly onto your Ree ID profile card.'
        ]
      },
      {
        diagramKey: 'friends',
        shortTab: 'Friends',
        title: '8. Friends, Profile Search & 1-Click Modpacks',
        where: 'Left sidebar → "Friends"',
        steps: [
          'Search any @username at the top to view live Ree ID cards and gifts, add friends, and chat in encrypted channels.',
          'Send text, photos, voice/video calls, gifts, and server invites — one-click copy IP, auto-add to server list, and auto-verify/download every missing mod & dependency.',
          'Incoming messages (auto-dismiss in 5s or ×) and calls appear in floating always-on-top windows above games; dismiss anytime with your custom hotkey (default Ctrl+Shift+H).'
        ]
      },
      {
        diagramKey: 'reeid',
        shortTab: 'Ree ID & Auth',
        title: '9. Ree ID, All Sign-In Modes & Cloud Sync',
        where: 'Left sidebar → "Ree ID" / "Accounts"',
        steps: [
          'Google OAuth backs up your profile, skins, capes, servers, and settings to Google Drive.',
          'Microsoft signs into licensed Minecraft (Hypixel/official servers + MS skins/capes) and binds directly to Ree ID.',
          'Ely.by enables free custom skins via authlib-injector, syncs your skin into Minecraft automatically, and binds to Ree ID; Offline plays with any nickname locally.',
          'Linked connections are shown only to the account owner, and unlinking requires confirmation.'
        ]
      },
      {
        diagramKey: 'console',
        shortTab: 'Console',
        title: '10. Real-Time Console & Diagnostics',
        where: 'Sidebar or top-bar "Console" button',
        steps: [
          'Monitor Java downloads, Horizon preparation, and live Minecraft/server stdout logs.',
          'Filter by INFO / WARN / ERROR to pinpoint failing mods instantly.'
        ]
      },
      {
        diagramKey: 'settings',
        shortTab: 'Settings',
        title: '11. Settings, Java & Safe Junk Cleaner',
        where: 'Left sidebar → "Settings"',
        steps: [
          'Switch UI language, accent theme (Brat Lime, Amethyst, Cyan), compact mode, and customize the global overlay dismiss hotkey.',
          'Modrinth and CurseForge catalogs show Installed badges, auto-translate descriptions for mods/shaders/resource packs, and automatically fetch missing dependencies (even for manual internet JARs).',
          'Configure Java runtime, RAM slider, and JVM presets (G1GC / ZGC).',
          'Smart Junk Cleaner clears duplicate mods, old logs, and shader caches — saves/ worlds are strictly untouched.',
          'Reopen this full Tutorial, tweak Fun effects, or rerun the onboarding wizard anytime.'
        ]
      }
    ];
  }

  // Russian (default) — Complete 9-section interactive guide
  return [
    {
      diagramKey: 'home',
      shortTab: 'Главная',
      title: '1. Главная панель и быстрый запуск',
      where: 'Левое меню → «Главная»',
      steps: [
        'Вверху отображается активная сборка, выбранный игровой аккаунт (Microsoft, Ely.by или Офлайн) и выделенная память.',
        'Нажми зелёную кнопку «Играть» — лаунчер сам скачает нужную Java (8/17/21/25), библиотеки и запустит Minecraft.',
        '«Песочница (5 с)» за пару секунд создаёт и открывает плоский креативный мир для быстрой проверки модов.',
        '«Починить» читает краш-логи, убирает дубликаты модов и очищает битые конфиги или нативы.'
      ]
    },
    {
      diagramKey: 'builds',
      shortTab: 'Сборки',
      title: '2. Издания (Java / Rust / Bedrock), Буст FPS и PvP',
      where: 'Левое меню → «Профили» и шестерёнка сборки',
      steps: [
        'В «+ Новый профиль» выбери Издание: Java Edition (Vanilla, Fabric, Quilt, Forge, NeoForge), Horizon (Rust — только версия 26.3) или Bedrock Edition (0.13 / 1.0.0 – последняя с установкой MS Store или своим .exe).',
        'На карточке любой не-ванильной сборки нажимай «Буст FPS» (авто-установка Sodium/Lithium/Embeddium/Entity Culling) и «PvP» (ToggleSprint, Crosshair, HUD+, AppleSkin и др.).',
        'Шестерёнка «Настроить» открывает менеджер Модов (Modrinth и CurseForge), Ресурспаков, Шейдеров, Миров, Скриншотов и Заметок.'
      ]
    },
    {
      diagramKey: 'mods',
      shortTab: 'Моды',
      title: '3. Моды, шейдеры и текстурпаки',
      where: 'Шестерёнка сборки или вкладка «Профили» → Modrinth',
      steps: [
        'Поиск подбирает файлы строго под версию игры и загрузчик выбранной сборки.',
        'Любой мод, шейдер или текстурпак можно временно отключить переключателем ON/OFF без удаления.',
        'Через меню сборки её можно в любой момент экспортировать в .mrpack и отправить друзьям.'
      ]
    },
    {
      diagramKey: 'skins',
      shortTab: 'Скины',
      title: '4. 3D-студия скинов и плащей',
      where: 'Левое меню → «Скины»',
      steps: [
        'Рисуй на сетке 64×64 (основной и 2-й слой) или создавай свой плащ 64×32 — справа видно живое 3D-превью персонажа.',
        'Кнопка «Из Microsoft» загружает всю твою коллекцию скинов и плащей из лицензионного аккаунта.',
        'Все сохранённые скины и плащи хранятся в библиотеке, синхронизируются в облаке Ree ID и работают в Minecraft, Ely.by и Horizon.'
      ]
    },
    {
      diagramKey: 'coins',
      shortTab: 'Ree Коины',
      title: '5. Ree Коины, Задания и Подарки',
      where: 'Левое меню → «Ree Коины»',
      steps: [
        'Кликай по 3D-монете с буквой R (5 кликов = +1 коин, лимит кликера 500 в день) и забирай награды за дневные, недельные и одноразовые задания.',
        'Покупай Тюленчиков, Тилкайо и лимитные подарки в профиль или дари друзьям в чат с подписью.',
        'Любой не-обычный подарок от 500 коинов можно улучшить в коллекционный экземпляр (#номер, модель, фон и узор).'
      ]
    },
    {
      diagramKey: 'servers',
      shortTab: 'Серверы',
      title: '6. Свои серверы, карты и Ree Connect',
      where: 'Левое меню → «Серверы»',
      steps: [
        'Жми «+ Новый сервер» и выбирай ядро: Paper, Purpur, Fabric, Forge, NeoForge или Vanilla — на все серверы автоматически ставится поддержка скинов (SkinsRestorer).',
        'Устанавливай плагины/моды с Modrinth с иконками, загружай свои миры или готовые режимы (OneBlock, SkyBlock) и делай бэкапы.',
        'Настраивай server.properties, выдавай OP и пиши команды в живую консоль сервера.',
        'Нажми «Ree Connect (сделать публичный IP)» — выбирай Pinggy (с автопереподключением) или Playit.gg без лимита 30 минут.'
      ]
    },
    {
      diagramKey: 'friends',
      shortTab: 'Друзья',
      title: '7. Друзья, поиск профилей @username и чаты',
      where: 'Левое меню → «Друзья»',
      steps: [
        'Ищи любой живой профиль Ree ID по @username вверху, смотри подарки и значки игрока и добавляй в друзья по @username или ключу REITKEY1.',
        'Отправляй сообщения, фото, звонки, подарки и приглашения на сервер — IP копируется в 1 клик, сервер сам добавляется в список, а все недостающие моды и зависимости докачиваются автоматически.',
        'Сообщения (крестик × или автозакрытие через 5 сек) и звонки (только Принять/Отклонить) приходят отдельным окном поверх всех игр и окон — скрыть их можно своей комбинацией клавиш (по умолчанию Ctrl+Shift+H).'
      ]
    },
    {
      diagramKey: 'achievements',
      shortTab: 'Достижения',
      title: '8. Достижения и значки лаунчера',
      where: 'Левое меню → «Достижения»',
      steps: [
        'Получай достижения за создание сборок, рисование скина, запуск своего сервера, привязку Ree ID и другие действия.',
        'Открытые награды можно надевать как эксклюзивные значки прямо в карточку своего профиля Ree ID.'
      ]
    },
    {
      diagramKey: 'reeid',
      shortTab: 'Ree ID и Входы',
      title: '9. Ree ID, все виды входов и облако',
      where: 'Левое меню → «Ree ID» / «Аккаунты»',
      steps: [
        'Google OAuth сохраняет профиль, скины, плащи, серверы и настройки на Google Диск.',
        'Microsoft (Xbox/MC) даёт вход на лицензионные серверы (Hypixel и др.), загружает лицензионные скины/плащи и привязывается к Ree ID.',
        'Ely.by даёт бесплатные скины без лицензии через authlib-injector, автоматически подтягивает твой скин в аккаунт и привязывается к Ree ID; Офлайн — вход под любым ником без пароля.',
        'Список привязок виден только владельцу аккаунта, а перед отвязкой любого входа показывается окно подтверждения.'
      ]
    },
    {
      diagramKey: 'console',
      shortTab: 'Консоль',
      title: '10. Консоль и диагностика запусков',
      where: 'Левое меню или кнопка «Консоль» в шапке окна',
      steps: [
        'Показывает логи загрузки Java, подготовки Horizon и живой вывод работы Minecraft или твоего сервера.',
        'Используй фильтры INFO / WARN / ERROR и поиск, чтобы быстро найти конфликт модов или причину ошибки.'
      ]
    },
    {
      diagramKey: 'settings',
      shortTab: 'Настройки',
      title: '11. Темы, Тюленчики, перенос настроек и Очиститель',
      where: 'Левое меню → «Настройки»',
      steps: [
        'Выбирай тему оформления (Графит, Белая, AMOLED, Серая), готовый акцент, «Свои цвета» и свою комбинацию клавиш скрытия оверлея сообщений и звонков.',
        'Каталоги Modrinth и CurseForge (10 000+ модов) показывают статус «Установлено», сами переводят описания модов/шейдеров/ресурспаков и докачивают зависимости даже для старых и ручных .jar модов.',
        'Включи «Бегающие тюленчики» или Тилкайо в «Смешнявках» — питомцы весело реагируют на курсор и прыгают по экрану.',
        'Включи тумблер «Перенести настройки (графика, язык, FOV, клавиши)», чтобы настройки автоматически копировались между сборками.',
        'Настраивай Java, ОЗУ и запускай «Очиститель мусора» (никогда не трогает папку saves/).'
      ]
    }
  ];
};

export const HelpFaqModal: React.FC<HelpFaqModalProps> = ({ lang, topic = 'general', onClose }) => {
  const [tab, setTab] = useState<'tutorial' | 'faq'>('tutorial');
  const [tutIdx, setTutIdx] = useState(0);
  const [showGeneral, setShowGeneral] = useState(topic === 'general');

  useEffect(() => {
    setShowGeneral(topic === 'general');
    setTab('tutorial');
    setTutIdx(0);
  }, [topic]);

  const tutorialSteps = getTutorialSteps(lang);
  const currentTut = tutorialSteps[tutIdx];
  const sectionHelp = topic !== 'general' ? getSectionHelp(lang, topic) : null;

  const faqs =
    lang === 'uk'
      ? [
          {
            q: 'Гра вилітає під час запуску або не відкривається. Що робити?',
            a: 'Натисни кнопку «Полагодити» на Головній або в налаштуваннях збірки: Reit перевірить логи, прибере дублікати модів, скине пошкоджені конфіги/нативи та підбере потрібну Java.'
          },
          {
            q: 'Чи потрібно вручну встановлювати Java 8, 17, 21 або 25?',
            a: 'Ні. Reit автоматично визначає потрібну версію Java для кожної версії Minecraft і самостійно завантажує її при першому запуску.'
          },
          {
            q: 'Як працює Horizon (Minecraft на Rust) всередині Reit?',
            a: 'Створи збірку 26.3 і вибери рушій Horizon. Reit сам завантажить клієнт, підготує ресурси і передасть твій скін або акаунт без сторонніх лаунчерів.'
          },
          {
            q: 'Чи видалить «Очищувач сміття» мої світи?',
            a: 'Ні. Очищувач ніколи не торкається теки saves/ — видаляються лише дублікати модів, старі архіви логів (.log.gz), тимчасові кеші та биті порожні конфіги.'
          }
        ]
      : lang === 'en'
        ? [
            {
              q: 'Game crashes on startup. What should I do?',
              a: 'Click Repair on Home or inside Build Settings: Reit scans logs, isolates duplicate mods, clears corrupt configs/natives, and verifies Java.'
            },
            {
              q: 'Do I need to install Java 8, 17, 21 or 25 manually?',
              a: 'No. Reit reads the Minecraft version metadata and downloads the exact required Java runtime automatically.'
            },
            {
              q: 'How does Horizon (Minecraft in Rust) work inside Reit?',
              a: 'Create a 26.3 build and pick Horizon as the engine. Reit downloads the binary, prepares resources, and passes your skin and account directly.'
            },
            {
              q: 'Will the Smart Cleaner delete my worlds?',
              a: 'Never. saves/ is strictly untouched — only duplicate mods, old gzipped logs, temporary caches, and empty corrupt configs are cleaned.'
            }
          ]
        : [
            {
              q: 'Игра вылетает при запуске или не открывается. Что делать?',
              a: 'Нажми кнопку «Починить» на Главной или в настройках сборки: Reit проверит логи, уберёт дубликаты модов, сбросит битые конфиги/кэши нативов и проверит Java.'
            },
            {
              q: 'Нужно ли вручную скачивать Java 8, 17, 21 или 25?',
              a: 'Нет. Reit сам определяет требуемую Java для выбранной версии Minecraft и автоматически скачивает её при первом запуске.'
            },
            {
              q: 'Как работает Horizon (Minecraft на Rust) внутри Reit?',
              a: 'Создай сборку версии 26.3 и выбери движок Horizon. Reit сам скачает бинарник, подготовит ресурсы из 26.3 и передаст ник, скин или аккаунт без посторонних программ.'
            },
            {
              q: 'Как работают чаты, звонки и передача сборок в «Друзьях»?',
              a: 'При добавлении друга по @username (или через ключ приглашения) создаётся защищённый приватный канал: чаты, фото, IP и звонки шифруются на устройствах участников и недоступны посторонним.'
            },
            {
              q: 'Как переключать официальные версии Bedrock и играть с друзьями?',
              a: 'В «Новый профиль» → «Bedrock Edition» выберите версию и нажмите «Скачать и установить (MS Store)» — Reit установит официальный пакет для вашей лицензии Microsoft. Для игры с Java можно включить GeyserMC на сервере.'
            },
            {
              q: 'Не удалит ли «Очиститель мусора» мои миры?',
              a: 'Нет. Очиститель никогда не трогает папку saves/ — удаляются только дубликаты модов, старые архивы логов (.log.gz), временные кэши и повреждённые пустые конфиги.'
            }
          ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 680 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <HelpCircle size={18} style={{ color: 'var(--lime)' }} />
            <h2 className="modal-title">
              {!showGeneral && sectionHelp ? sectionHelp.title : t(lang, 'helpAndFaqTitle')}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost" style={{ height: 30, padding: '0 8px' }} onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        {!showGeneral && sectionHelp ? (
          <div className="row-list" style={{ gap: 14 }}>
            <div className="spec-chip lime" style={{ alignSelf: 'flex-start' }}>
              {sectionHelp.where}
            </div>

            <div className="empty-state-box" style={{ gap: 10, padding: 18 }}>
              <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--ink-secondary)', fontSize: 13 }}>
                {sectionHelp.steps.map((st, i) => (
                  <li key={i}>{st}</li>
                ))}
              </ol>
            </div>

            {sectionHelp.qas.map((item) => (
              <div key={item.q} className="empty-state-box" style={{ gap: 6 }}>
                <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink-primary)' }}>{item.q}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{item.a}</div>
              </div>
            ))}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowGeneral(true)}
              >
                <BookOpen size={14} />
                <span>{lang === 'uk' ? 'Усе навчання та FAQ' : lang === 'ru' ? 'Всё обучение и FAQ' : 'Full Tutorial & FAQ'}</span>
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                <span>{t(lang, 'closeBtn')}</span>
              </button>
            </div>
          </div>
        ) : (
        <>
        <div className="segmented">
          <button
            type="button"
            className={`seg-btn ${tab === 'tutorial' ? 'active' : ''}`}
            onClick={() => setTab('tutorial')}
          >
            <BookOpen size={13} style={{ marginRight: 6 }} />
            {t(lang, 'tutorialTab')}
          </button>
          <button
            type="button"
            className={`seg-btn ${tab === 'faq' ? 'active' : ''}`}
            onClick={() => setTab('faq')}
          >
            FAQ
          </button>
        </div>

        {tab === 'tutorial' ? (
          <div className="row-list" style={{ gap: 14 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {tutorialSteps.map((st, idx) => (
                <button
                  key={idx}
                  type="button"
                  className={`seg-btn ${tutIdx === idx ? 'active' : ''}`}
                  style={{
                    border: tutIdx === idx ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                    padding: '6px 10px',
                    fontSize: 12
                  }}
                  onClick={() => setTutIdx(idx)}
                >
                  {idx + 1}. {st.shortTab}
                </button>
              ))}
            </div>

            <div className="empty-state-box" style={{ gap: 10, padding: 18 }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-primary)' }}>
                {currentTut.title}
              </div>
              <div className="spec-chip lime" style={{ alignSelf: 'flex-start' }}>
                {currentTut.where}
              </div>
              <TutorialPreviewBox diagramKey={currentTut.diagramKey} lang={lang} />
              <ol style={{ margin: '4px 0 0', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--ink-secondary)', fontSize: 13 }}>
                {currentTut.steps.map((st, i) => (
                  <li key={i}>{st}</li>
                ))}
              </ol>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={tutIdx === 0}
                onClick={() => setTutIdx((i) => Math.max(0, i - 1))}
              >
                <ArrowLeft size={14} />
                <span>{t(lang, 'obBack')}</span>
              </button>
              <span className="panel-meta tabular">{tutIdx + 1} / {tutorialSteps.length}</span>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  if (tutIdx < tutorialSteps.length - 1) setTutIdx((i) => i + 1);
                  else onClose();
                }}
              >
                <span>{tutIdx < tutorialSteps.length - 1 ? t(lang, 'obNext') : t(lang, 'closeBtn')}</span>
                <ArrowRight size={14} />
              </button>
            </div>
          </div>
        ) : (
          <div className="row-list">
            {faqs.map((item) => (
              <div key={item.q} className="empty-state-box" style={{ gap: 6 }}>
                <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--ink-primary)' }}>{item.q}</div>
                <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{item.a}</div>
              </div>
            ))}
          </div>
        )}
        </>
        )}
      </div>
    </div>
  );
};
