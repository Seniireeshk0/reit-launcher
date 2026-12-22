import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { LanguageCode } from '../types/launcher';

interface LaunchSplashProps {
  mode: 'normal' | 'onboarding' | 'finish';
  preferredLang?: LanguageCode;
  summaryText?: string;
  onBack?: () => void;
  onDone: (pickedLang?: LanguageCode) => void;
}

const FINISH_GREETINGS: { code: LanguageCode; hello: string; cta: string }[] = [
  { code: 'ru', hello: 'Всё готово', cta: 'Перейти в Reit' },
  { code: 'uk', hello: 'Усе готово', cta: 'Перейти в Reit' },
  { code: 'en', hello: 'All set', cta: 'Enter Reit' },
  { code: 'de', hello: 'Alles bereit', cta: 'Zu Reit' },
  { code: 'pl', hello: 'Wszystko gotowe', cta: 'Przejdź do Reit' },
  { code: 'es', hello: 'Todo listo', cta: 'Ir a Reit' },
  { code: 'fr', hello: 'Tout est prêt', cta: 'Ouvrir Reit' }
];

const GREETINGS: { code: LanguageCode; hello: string; cta: string }[] = [
  { code: 'ru', hello: 'Привет', cta: 'Начать' },
  { code: 'uk', hello: 'Привіт', cta: 'Почати' },
  { code: 'en', hello: 'Hello', cta: 'Get started' },
  { code: 'de', hello: 'Hallo', cta: 'Starten' },
  { code: 'pl', hello: 'Cześć', cta: 'Rozpocznij' },
  { code: 'es', hello: 'Hola', cta: 'Comenzar' },
  { code: 'fr', hello: 'Bonjour', cta: 'Commencer' },
  { code: 'tr', hello: 'Merhaba', cta: 'Başla' },
  { code: 'pt', hello: 'Olá', cta: 'Começar' },
  { code: 'zh', hello: '你好', cta: '开始' }
];

type SplashPhase = 'blank' | 'drop' | 'stars' | 'zoom' | 'wash' | 'dark' | 'greet' | 'exit';

export const LaunchSplash: React.FC<LaunchSplashProps> = ({
  mode,
  preferredLang,
  summaryText,
  onBack,
  onDone
}) => {
  const uid = useId().replace(/:/g, '');
  const [phase, setPhase] = useState<SplashPhase>(mode === 'finish' ? 'greet' : 'blank');
  const wordList = React.useMemo(() => {
    if (mode !== 'finish') return GREETINGS;
    const base = [...FINISH_GREETINGS];
    if (preferredLang) {
      const idx = base.findIndex((g) => g.code === preferredLang);
      if (idx > 0) {
        const [picked] = base.splice(idx, 1);
        base.unshift(picked);
      }
    }
    return base;
  }, [mode, preferredLang]);
  const [greetIndex, setGreetIndex] = useState(0);
  const [typedChars, setTypedChars] = useState(0);
  const [starsStarted, setStarsStarted] = useState(false);
  const exitingRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);
  const greetIndexRef = useRef(0);
  const onDoneRef = useRef(onDone);
  const wordListRef = useRef(wordList);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    wordListRef.current = wordList;
  }, [wordList]);

  useEffect(() => {
    greetIndexRef.current = greetIndex;
  }, [greetIndex]);

  const finishWithFade = useCallback((pickedLang?: LanguageCode) => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setPhase('exit');
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      onDoneRef.current(pickedLang);
    }, 320);
  }, []);

  // Continuous storyboard choreography — runs ONCE per mode regardless of parent App background hydration re-renders
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (mode === 'normal') {
        onDoneRef.current();
        return;
      }
      setPhase('greet');
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          finishWithFade(wordListRef.current[greetIndexRef.current]?.code);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }

    const timers: number[] = [];
    if (mode === 'finish') {
      setTypedChars(0);
      setPhase('greet');
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          finishWithFade(wordListRef.current[greetIndexRef.current]?.code);
        }
      };
      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
    }

    if (mode === 'normal') {
      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setPhase('drop');
          timers.push(
            window.setTimeout(() => {
              setStarsStarted(true);
              setPhase('stars');
            }, 380)
          );
          timers.push(window.setTimeout(() => setPhase('zoom'), 960));
          timers.push(window.setTimeout(() => finishWithFade(), 1340));
        });
      });
      const origOnKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
          finishWithFade();
        }
      };
      window.addEventListener('keydown', origOnKeyDown);
      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
        timers.forEach((id) => window.clearTimeout(id));
        window.removeEventListener('keydown', origOnKeyDown);
      };
    } else {
      let raf1 = 0;
      let raf2 = 0;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setPhase('drop');
          timers.push(
            window.setTimeout(() => {
              setStarsStarted(true);
              setPhase('stars');
            }, 400)
          );
          timers.push(window.setTimeout(() => setPhase('zoom'), 1200));
          timers.push(
            window.setTimeout(() => {
              if (!exitingRef.current) {
                setTypedChars(0);
                setPhase('greet');
              }
            }, 1620)
          );
        });
      });

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === 'Enter') {
          finishWithFade(wordListRef.current[greetIndexRef.current]?.code);
        }
      };
      window.addEventListener('keydown', onKeyDown);

      return () => {
        window.cancelAnimationFrame(raf1);
        window.cancelAnimationFrame(raf2);
        timers.forEach((id) => window.clearTimeout(id));
        window.removeEventListener('keydown', onKeyDown);
      };
    }
  }, [mode, finishWithFade]);

  // PC Typewriter loop during 'greet' phase on first-run onboarding or finish finale
  useEffect(() => {
    if ((mode !== 'onboarding' && mode !== 'finish') || phase !== 'greet') return;

    let cancelled = false;
    let timerId: number | null = null;
    let idx = 0;
    let chars = 0;
    let deleting = false;

    const tick = () => {
      if (cancelled || exitingRef.current) return;
      const word = wordList[idx].hello;

      if (!deleting) {
        if (chars < word.length) {
          chars += 1;
          setTypedChars(chars);
          timerId = window.setTimeout(tick, 85);
        } else {
          deleting = true;
          timerId = window.setTimeout(tick, 1450);
        }
      } else {
        if (chars > 0) {
          chars -= 1;
          setTypedChars(chars);
          timerId = window.setTimeout(tick, 55);
        } else {
          deleting = false;
          idx = (idx + 1) % wordList.length;
          setGreetIndex(idx);
          timerId = window.setTimeout(tick, 320);
        }
      }
    };

    timerId = window.setTimeout(tick, 110);

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [mode, phase, wordList]);

  const currentGreeting = wordList[greetIndex] || wordList[0];
  const visibleText = currentGreeting.hello.slice(0, typedChars);
  const limeGradId = `splash-lime-${uid}`;
  const purpleGradId = `splash-purple-${uid}`;
  const showGreet = phase === 'greet' || ((mode === 'onboarding' || mode === 'finish') && phase === 'exit');

  return (
    <div
      className={`splash-overlay ${mode === 'normal' ? 'is-fast' : ''} phase-${phase} ${phase === 'exit' ? 'is-exit' : ''}`}
      onClick={mode === 'normal' ? () => finishWithFade() : undefined}
      role="presentation"
    >

      {!showGreet ? (
        <div className={`splash-stage phase-${phase} ${starsStarted ? 'has-stars' : ''}`}>
          {/* Lime 4-point star: single continuous sweep left -> through R -> right */}
          <svg
            className="splash-star splash-star-lime"
            width="48"
            height="48"
            viewBox="0 0 52 52"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={limeGradId} x1="12" y1="12" x2="40" y2="40" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#00E676" />
                <stop offset="50%" stopColor="#8ACE00" />
                <stop offset="100%" stopColor="#D4FF00" />
              </linearGradient>
            </defs>
            <path
              d="M26 6 C27.2 19.6 32.4 24.8 46 26 C32.4 27.2 27.2 32.4 26 46 C24.8 32.4 19.6 27.2 6 26 C19.6 24.8 24.8 19.6 26 6 Z"
              fill={`url(#${limeGradId})`}
            />
          </svg>

          {/* Purple-blue 4-point star: single continuous sweep right -> through R -> left */}
          <svg
            className="splash-star splash-star-purple"
            width="48"
            height="48"
            viewBox="0 0 52 52"
            fill="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={purpleGradId} x1="10" y1="10" x2="42" y2="42" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#D946EF" />
                <stop offset="52%" stopColor="#892CDC" />
                <stop offset="100%" stopColor="#4F7BFF" />
              </linearGradient>
            </defs>
            <path
              d="M26 6 C27.2 19.6 32.4 24.8 46 26 C32.4 27.2 27.2 32.4 26 46 C24.8 32.4 19.6 27.2 6 26 C19.6 24.8 24.8 19.6 26 6 Z"
              fill={`url(#${purpleGradId})`}
            />
          </svg>

          {/* White geometric R */}
          <div className="splash-r-wrap">
            <svg
              className="splash-r-svg"
              width="120"
              height="148"
              viewBox="38 28 56 70"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M42 32 H69 C80.5 32 88 38.6 88 49 C88 57.2 83 63.2 74.8 65.2 L89.5 94 H79.2 L65.4 66.2 H51 V94 H42 V32 Z M51 40 V58.4 H68 C74.8 58.4 79 54.8 79 49.2 C79 43.6 74.8 40 68 40 H51 Z"
                fill="#FFFFFF"
              />
            </svg>
          </div>
        </div>
      ) : (
        <div className="splash-greet-wrap">
          <div className="splash-greet-stage" aria-live="polite">
            <span className="splash-greeting">{visibleText}</span>
            <span className="splash-caret" aria-hidden="true" />
          </div>

          <button
            type="button"
            className="btn btn-play splash-start-btn"
            onClick={() => finishWithFade(currentGreeting.code)}
          >
            <span>{currentGreeting.cta}</span>
            <ArrowRight size={16} />
          </button>

          {mode === 'finish' && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, marginTop: 14 }}>
              {summaryText && (
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', opacity: 0.9 }}>
                  {summaryText}
                </div>
              )}
              {onBack && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ height: 28, fontSize: 12, opacity: 0.7 }}
                  onClick={onBack}
                >
                  ← {preferredLang === 'uk' ? 'Назад до налаштувань' : preferredLang === 'en' ? 'Back to setup' : 'Назад к настройкам'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Always visible from frame 1 through end */}
      <span className="splash-credit-persistent">Made by Sen1ireeshk0</span>
    </div>
  );
};
