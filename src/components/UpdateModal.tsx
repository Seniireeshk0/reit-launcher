import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, Download, ExternalLink, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { LanguageCode, ResolvedAppUpdate } from '../types/launcher';
import { tr } from '../lib/i18n';

interface UpdateOverlayModalProps {
  open: boolean;
  update: ResolvedAppUpdate | null;
  lang: LanguageCode;
  onLater: () => void;
}

export const UpdateOverlayModal: React.FC<UpdateOverlayModalProps> = ({
  open,
  update,
  lang,
  onLater
}) => {
  const resetTimerRef = useRef<number | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<{ percent: number; receivedMb: number; totalMb: number } | null>(null);

  useEffect(() => {
    if (!open) {
      setDownloading(false);
      setProgress(null);
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
        resetTimerRef.current = null;
      }
      return;
    }
    if (!window.obsidianAPI?.updates?.onProgress) return;
    return window.obsidianAPI.updates.onProgress((p) => {
      setProgress(p);
    });
  }, [open]);

  useEffect(() => {
    if (!open || downloading) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onLater();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, downloading, onLater]);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  if (!open || !update) return null;

  const isDirectExe = Boolean(update.downloadUrl && /\.exe(\?|$)/i.test(update.downloadUrl));
  const fallbackExternal = update.releaseUrl || update.downloadUrl;

  const handleInstallClick = async () => {
    if (downloading) return;
    if (isDirectExe && update.downloadUrl && window.obsidianAPI?.updates?.downloadAndInstall) {
      setDownloading(true);
      setProgress({ percent: 2, receivedMb: 0, totalMb: 0 });
      try {
        const res = await window.obsidianAPI.updates.downloadAndInstall({
          url: update.downloadUrl,
          version: update.version
        });
        if (!res.ok) {
          toast.error(
            res.error ||
              tr(lang, {
                ru: 'Не удалось скачать установщик обновления',
                uk: 'Не вдалося завантажити інсталятор оновлення',
                en: 'Failed to download update installer'
              })
          );
          setDownloading(false);
          setProgress(null);
        } else {
          // If UAC is cancelled or exit is delayed, re-enable controls after 6s
          if (resetTimerRef.current !== null) window.clearTimeout(resetTimerRef.current);
          resetTimerRef.current = window.setTimeout(() => {
            resetTimerRef.current = null;
            setDownloading(false);
          }, 6000);
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Update error');
        setDownloading(false);
        setProgress(null);
      }
      return;
    }

    if (fallbackExternal) {
      let safeExternal = '';
      try {
        const u = new URL(fallbackExternal);
        if (u.protocol === 'https:' || u.protocol === 'http:') safeExternal = u.toString();
      } catch {}
      if (!safeExternal) {
        toast.error(tr(lang, { ru: 'Небезопасная ссылка обновления', uk: 'Небезпечне посилання оновлення', en: 'Unsafe update URL' }));
        return;
      }
      if (window.obsidianAPI?.system?.openExternal) {
        void window.obsidianAPI.system.openExternal(safeExternal);
      } else {
        window.open(safeExternal, '_blank', 'noopener,noreferrer');
      }
      toast.info(
        tr(lang, {
          ru: 'Открыта страница загрузки новой версии',
          uk: 'Відкрито сторінку завантаження нової версії',
          en: 'Download page opened in browser'
        })
      );
      onLater();
      return;
    }

    toast.info(
      tr(lang, {
        ru: 'Новая версия объявлена разработчиком — проверьте канал/репозиторий загрузок',
        uk: 'Нову версію оголошено розробником — перевірте сторінку релізу',
        en: 'New version announced — check the official download channel'
      })
    );
    onLater();
  };

  const modalEl = (
    <div className="reit-update-backdrop" role="dialog" aria-modal="true" aria-labelledby="reit-update-title">
      <div className="reit-update-modal">
        <div className="reit-update-glow" aria-hidden="true" />

        <div className="reit-update-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="spec-chip lime" style={{ fontSize: 11, fontWeight: 700 }}>
              <Sparkles size={12} style={{ marginRight: 4 }} />
              {tr(lang, { ru: 'Доступно обновление', uk: 'Доступне оновлення', en: 'Update Available' })}
            </span>
            <span className="spec-chip" style={{ fontSize: 11 }}>
              {update.source === 'github' ? 'GitHub Releases' : 'Reit Live'}
            </span>
          </div>
          {!downloading && (
            <button
              type="button"
              className="btn btn-ghost"
              style={{ height: 30, padding: '0 8px' }}
              onClick={onLater}
              aria-label={tr(lang, { ru: 'Потом', uk: 'Пізніше', en: 'Later' })}
            >
              <X size={16} />
            </button>
          )}
        </div>

        <h1 id="reit-update-title" className="reit-update-title">
          {update.title || 'Reit Launcher Beta'}
        </h1>

        <div className="reit-update-version-row tabular">
          <span className="reit-ver-pill muted">Beta</span>
          <ArrowRight size={15} style={{ color: 'var(--lime)' }} />
          <span className="reit-ver-pill next">Beta</span>
        </div>

        <div className="reit-update-notes-box">
          <div className="field-label" style={{ marginBottom: 6 }}>
            {tr(lang, { ru: 'Что нового в версии', uk: 'Що нового у версії', en: 'What is new' })}
          </div>
          <div className="reit-update-notes-scroll">
            {update.notes?.trim()
              ? update.notes
              : tr(lang, {
                  ru: 'Улучшения стабильности, оптимизация лаунчера и исправление ошибок.',
                  uk: 'Покращення стабільності, оптимізація лаунчера та виправлення помилок.',
                  en: 'Stability improvements, performance optimizations, and bug fixes.'
                })}
          </div>
        </div>

        {downloading && (
          <div className="reit-update-progress-wrap">
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
              <span>
                {tr(lang, {
                  ru: 'Скачивание установщика…',
                  uk: 'Завантаження інсталятора…',
                  en: 'Downloading installer…'
                })}
              </span>
              <span className="tabular" style={{ color: 'var(--lime)', fontWeight: 700 }}>
                {Math.max(0, Math.min(100, Number(progress?.percent ?? 0)))}%
                {progress && progress.totalMb > 0 ? ` (${progress.receivedMb} / ${progress.totalMb} MB)` : ''}
              </span>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${Math.max(0, Math.min(100, Number(progress?.percent ?? 0)))}%` }} />
            </div>
          </div>
        )}

        <div className="reit-update-actions">
          <button
            type="button"
            className="btn btn-secondary"
            style={{ height: 40, padding: '0 18px' }}
            disabled={downloading}
            onClick={onLater}
          >
            {tr(lang, { ru: 'Потом', uk: 'Пізніше', en: 'Later' })}
          </button>

          <button
            type="button"
            className="btn btn-primary"
            style={{ height: 40, padding: '0 22px', flex: 1 }}
            disabled={downloading}
            onClick={handleInstallClick}
          >
            {isDirectExe ? <Download size={15} /> : <ExternalLink size={15} />}
            <span>
              {downloading
                ? tr(lang, { ru: 'Загрузка…', uk: 'Завантаження…', en: 'Downloading…' })
                : isDirectExe
                  ? tr(lang, { ru: 'Обновить сейчас', uk: 'Оновити зараз', en: 'Update Now' })
                  : fallbackExternal
                    ? tr(lang, { ru: 'Скачать обновление', uk: 'Завантажити оновлення', en: 'Download Update' })
                    : tr(lang, { ru: 'Понятно', uk: 'Зрозуміло', en: 'Got it' })}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' ? createPortal(modalEl, document.body) : modalEl;
};

interface UpdateReminderBannerProps {
  update: ResolvedAppUpdate | null;
  lang: LanguageCode;
  onOpenModal: () => void;
  onDismissSession: () => void;
}

export const UpdateReminderBanner: React.FC<UpdateReminderBannerProps> = ({
  update,
  lang,
  onOpenModal,
  onDismissSession
}) => {
  if (!update) return null;

  return (
    <div className="reit-update-banner" role="status">
      <div className="reit-update-banner-left">
        <span className="status-dot ready" aria-hidden="true" />
        <span style={{ fontWeight: 700, fontSize: 12.5 }}>
          {tr(lang, {
            ru: 'Доступно обновление Reit Launcher Beta',
            uk: 'Доступне оновлення Reit Launcher Beta',
            en: 'Reit Launcher Beta update is available'
          })}
        </span>
        {update.title && update.title !== `Reit Launcher ${update.version}` && (
          <span className="panel-meta reit-update-banner-note">{update.title}</span>
        )}
      </div>

      <div className="reit-update-banner-actions">
        <button
          type="button"
          className="btn btn-lime-soft"
          style={{ height: 26, padding: '0 12px', fontSize: 11.5 }}
          onClick={onOpenModal}
        >
          <Download size={12} />
          <span>{tr(lang, { ru: 'Обновить', uk: 'Оновити', en: 'Update' })}</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          style={{ height: 26, width: 26, padding: 0 }}
          onClick={onDismissSession}
          aria-label={tr(lang, { ru: 'Скрыть до следующего запуска', uk: 'Сховати до наступного запуску', en: 'Hide until next launch' })}
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
};
