import React, { useEffect } from 'react';
import { Check, Download, Package, Search, X } from 'lucide-react';
import { LanguageCode, ModrinthHit } from '../types/launcher';
import { tr } from '../lib/i18n';
import { useTranslatedDescriptions } from '../hooks/useTranslatedDescriptions';

interface FullscreenCatalogModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  lang: LanguageCode;
  sources: { id: 'modrinth' | 'curseforge' | 'horizon'; label: string }[];
  activeSource: 'modrinth' | 'curseforge' | 'horizon';
  onChangeSource: (src: 'modrinth' | 'curseforge' | 'horizon') => void;
  query: string;
  onChangeQuery: (val: string) => void;
  onSubmitSearch: () => void;
  items: ModrinthHit[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  onLoadMore: () => void;
  installingId: string | null;
  installingIds?: Set<string>;
  onInstall: (hit: ModrinthHit) => void;
  onClose: () => void;
  installLabel?: string;
  isInstalled?: (hit: ModrinthHit) => boolean;
}

function formatDownloads(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}K`;
  return String(n);
}

export const FullscreenCatalogModal: React.FC<FullscreenCatalogModalProps> = ({
  open,
  title,
  subtitle,
  lang,
  sources,
  activeSource,
  onChangeSource,
  query,
  onChangeQuery,
  onSubmitSearch,
  items,
  loading,
  loadingMore,
  hasMore,
  onLoadMore,
  installingId,
  installingIds,
  onInstall,
  onClose,
  installLabel,
  isInstalled
}) => {
  const translatedDescs = useTranslatedDescriptions(open ? items : [], lang);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="reit-catalog-fullscreen-backdrop" onClick={onClose}>
      <div className="reit-catalog-fullscreen-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
            flexWrap: 'wrap',
            flexShrink: 0,
            background: 'var(--bg-surface)'
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 700, color: 'var(--ink-primary)' }}>{title}</h2>
            {subtitle && (
              <div className="panel-meta mono" style={{ fontSize: 12, marginTop: 2 }}>
                {subtitle}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {sources.length > 1 && (
              <div className="segmented" style={{ padding: 2 }}>
                {sources.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={`seg-btn ${activeSource === s.id ? 'active' : ''}`}
                    style={{ height: 30, fontSize: 12, padding: '0 12px' }}
                    onClick={() => onChangeSource(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}
            <button type="button" className="btn btn-secondary" style={{ height: 34, padding: '0 10px' }} onClick={onClose}>
              <X size={16} />
              <span>{tr(lang, { ru: 'Закрыть', uk: 'Закрити', en: 'Close' })}</span>
            </button>
          </div>
        </div>

        <form
          style={{
            padding: '12px 20px',
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            gap: 8,
            flexShrink: 0
          }}
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch();
          }}
        >
          <div className="search-box" style={{ flex: 1, maxWidth: 'none' }}>
            <Search size={15} className="search-icon" />
            <input
              className="input"
              style={{ height: 38 }}
              value={query}
              autoFocus
              onChange={(e) => onChangeQuery(e.target.value)}
              placeholder={tr(lang, {
                ru: 'Поиск по названию (от 1 буквы, понимает русские названия, напр. «тин» → Tinkers)…',
                uk: 'Пошук за назвою (від 1 літери, напр. «тин» → Tinkers)…',
                en: 'Search by prefix or name…'
              })}
            />
          </div>
          <button type="submit" className="btn btn-primary" style={{ height: 38, padding: '0 18px' }} disabled={loading}>
            <Search size={14} />
            <span>{loading ? '…' : tr(lang, { ru: 'Найти', uk: 'Знайти', en: 'Search' })}</span>
          </button>
        </form>

        <div
          style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 20 }}
          onScroll={(e) => {
            const el = e.currentTarget;
            if (hasMore && !loading && !loadingMore && el.scrollHeight - el.scrollTop - el.clientHeight < 140) {
              onLoadMore();
            }
          }}
        >
          {loading && items.length === 0 ? (
            <div className="panel-meta" style={{ textAlign: 'center', padding: 48, fontSize: 14 }}>
              {tr(lang, { ru: 'Загрузка каталога…', uk: 'Завантаження каталогу…', en: 'Loading catalog…' })}
            </div>
          ) : items.length === 0 ? (
            <div className="panel-meta" style={{ textAlign: 'center', padding: 48, fontSize: 14 }}>
              {tr(lang, { ru: 'Ничего не найдено. Попробуйте другой запрос.', uk: 'Нічого не знайдено.', en: 'No results found.' })}
            </div>
          ) : (
            <>
              <div className="reit-catalog-grid">
                {items.map((hit) => {
                  const installed = isInstalled ? isInstalled(hit) : false;
                  const desc = translatedDescs[hit.project_id] || hit.description;
                  const isInstallingThis = installingIds ? installingIds.has(hit.project_id) : installingId === hit.project_id;
                  return (
                  <article key={hit.project_id} className="reit-catalog-item-card">
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0 }}>
                      {hit.icon_url ? (
                        <img
                          src={hit.icon_url}
                          alt={hit.title}
                          style={{ width: 46, height: 46, borderRadius: 10, objectFit: 'cover', flexShrink: 0, background: 'var(--bg-elevated)' }}
                        />
                      ) : (
                        <span className="instance-mark" style={{ width: 46, height: 46, flexShrink: 0 }}>
                          <Package size={20} />
                        </span>
                      )}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: 14.5, color: 'var(--ink-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {hit.title}
                        </div>
                        <div className="panel-meta mono" style={{ fontSize: 11, marginTop: 2 }}>
                          {[hit.author, formatDownloads(hit.downloads) ? `${formatDownloads(hit.downloads)} ↓` : '', hit.source === 'curseforge' ? 'CurseForge' : hit.source === 'horizon' ? 'Horizon' : 'Modrinth'].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </div>
                    <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.45, flex: 1, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {desc}
                    </p>
                    <button
                      type="button"
                      className={`btn ${installed ? 'btn-lime-soft' : 'btn-primary'}`}
                      style={{ height: 34, width: '100%', justifyContent: 'center' }}
                      disabled={installed || isInstallingThis}
                      onClick={() => onInstall(hit)}
                    >
                      {installed ? <Check size={14} /> : <Download size={14} />}
                      <span>
                        {isInstallingThis
                          ? '…'
                          : installed
                            ? tr(lang, { ru: 'Установлено', uk: 'Встановлено', en: 'Installed' })
                            : installLabel || tr(lang, { ru: 'Установить', uk: 'Встановити', en: 'Install' })}
                      </span>
                    </button>
                  </article>
                  );
                })}
              </div>
              {loadingMore && (
                <div className="panel-meta" style={{ textAlign: 'center', padding: 18, fontSize: 13 }}>
                  {tr(lang, { ru: 'Подгрузка ещё…', uk: 'Підвантаження ще…', en: 'Loading more…' })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
