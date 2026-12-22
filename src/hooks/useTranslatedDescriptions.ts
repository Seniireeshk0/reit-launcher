import { useEffect, useState } from 'react';
import { LanguageCode, ModrinthHit } from '../types/launcher';

const CLIENT_TRANSLATION_CACHE = new Map<string, string>();
const MAX_CLIENT_CACHE = 1000;
const IN_FLIGHT_TRANSLATIONS = new Map<string, Promise<Record<string, string> | null>>();

function setClientCache(key: string, value: string): void {
  if (CLIENT_TRANSLATION_CACHE.has(key)) {
    CLIENT_TRANSLATION_CACHE.delete(key);
  } else if (CLIENT_TRANSLATION_CACHE.size >= MAX_CLIENT_CACHE) {
    const oldest = CLIENT_TRANSLATION_CACHE.keys().next().value;
    if (oldest !== undefined) CLIENT_TRANSLATION_CACHE.delete(oldest);
  }
  CLIENT_TRANSLATION_CACHE.set(key, value);
}

export function useTranslatedDescriptions(items: ModrinthHit[], lang: LanguageCode): Record<string, string> {
  const [map, setMap] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!lang || lang === 'en' || !Array.isArray(items) || items.length === 0) {
      setMap({});
      return;
    }

    const initial: Record<string, string> = {};
    const toTranslate: string[] = [];
    const seen = new Set<string>();

    for (const hit of items) {
      const desc = String(hit?.description || '').trim();
      if (!desc) continue;
      const cKey = `${lang}::${desc}`;
      if (CLIENT_TRANSLATION_CACHE.has(cKey)) {
        initial[hit.project_id] = CLIENT_TRANSLATION_CACHE.get(cKey)!;
      } else if (!seen.has(desc)) {
        seen.add(desc);
        toTranslate.push(desc);
      }
    }

    setMap(initial);

    if (toTranslate.length === 0 || !window.obsidianAPI?.tools?.translateTexts) {
      return;
    }

    let cancelled = false;
    const reqKey = `${lang}::${toTranslate.join('\u0001')}`;
    const timer = window.setTimeout(() => {
      let promise = IN_FLIGHT_TRANSLATIONS.get(reqKey);
      if (!promise) {
        promise = window.obsidianAPI?.tools
          ?.translateTexts?.({ texts: toTranslate, targetLang: lang })
          .then((res) => res?.translations || null)
          .catch(() => null)
          .finally(() => {
            IN_FLIGHT_TRANSLATIONS.delete(reqKey);
          }) || Promise.resolve(null);
        IN_FLIGHT_TRANSLATIONS.set(reqKey, promise);
      }
      promise.then((translations) => {
        if (cancelled || !translations) return;
        const next: Record<string, string> = {};
        for (const hit of items) {
          const desc = String(hit?.description || '').trim();
          if (!desc) continue;
          const trVal = translations[desc];
          if (trVal) {
            setClientCache(`${lang}::${desc}`, trVal);
            next[hit.project_id] = trVal;
          }
        }
        if (Object.keys(next).length > 0) {
          setMap((prev) => ({ ...prev, ...next }));
        }
      });
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [items, lang]);

  return map;
}
