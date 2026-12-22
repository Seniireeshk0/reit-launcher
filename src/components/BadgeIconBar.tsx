import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Award,
  BadgeCheck,
  Cloud,
  Code2,
  Coins,
  Compass,
  Crown,
  Flame,
  Gem,
  Gift,
  Hash,
  Heart,
  Layers,
  MoreHorizontal,
  Palette,
  Pin,
  Server,
  ShieldCheck,
  Sparkles,
  Star,
  Trophy,
  X,
  Zap
} from 'lucide-react';
import { LanguageCode } from '../types/launcher';
import { getBadgeDisplayMeta } from '../lib/achievements';
import { tr } from '../lib/i18n';

export function sortBadgeIds(
  badgeIds: string[],
  pinnedBadges: string[] = [],
  badgeOrder: string[] = []
): string[] {
  const unique = Array.from(new Set((badgeIds || []).filter(Boolean)));
  const pinIdx = new Map<string, number>();
  (pinnedBadges || []).forEach((id, i) => {
    if (!pinIdx.has(id)) pinIdx.set(id, i);
  });
  const orderIdx = new Map<string, number>();
  (badgeOrder || []).forEach((id, i) => {
    if (!orderIdx.has(id)) orderIdx.set(id, i);
  });
  const uniqueIdx = new Map<string, number>();
  unique.forEach((id, i) => uniqueIdx.set(id, i));
  return [...unique].sort((a, b) => {
    const ap = pinIdx.has(a) ? 0 : 1;
    const bp = pinIdx.has(b) ? 0 : 1;
    if (ap !== bp) return ap - bp;
    if (ap === 0) return pinIdx.get(a)! - pinIdx.get(b)!;
    const ai = orderIdx.has(a) ? orderIdx.get(a)! : 9999;
    const bi = orderIdx.has(b) ? orderIdx.get(b)! : 9999;
    if (ai !== bi) return ai - bi;
    return (uniqueIdx.get(a) ?? 0) - (uniqueIdx.get(b) ?? 0);
  });
}

export function renderBadgeGlyph(badgeId: string, size = 14): React.ReactNode {
  const id = String(badgeId || '').toLowerCase();
  if (id === 'owner-creator') return <Crown size={size} />;
  if (id === 'owner-dev') return <Code2 size={size} />;
  if (id === 'owner-founder') return <Flame size={size} />;
  if (id === 'owner-staff') return <ShieldCheck size={size} />;
  if (id === 'grant-verified') return <BadgeCheck size={size} />;
  if (id === 'grant-vip') return <Gem size={size} />;
  if (id === 'grant-friend') return <Heart size={size} />;
  if (id === 'grant-legend') return <Star size={size} />;
  if (id.includes('cloud')) return <Cloud size={size} />;
  if (id.includes('server') || id.includes('host')) return <Server size={size} />;
  if (id.includes('coin') || id.includes('rich') || id.includes('click')) return <Coins size={size} />;
  if (id.includes('gift') || id.includes('collect')) return <Gift size={size} />;
  if (id.includes('skin') || id.includes('style') || id.includes('cape')) return <Palette size={size} />;
  if (id.includes('mod') || id.includes('pack') || id.includes('arch')) return <Layers size={size} />;
  if (id.includes('serial') || id.includes('num') || id.includes('hash')) return <Hash size={size} />;
  if (id.includes('speed') || id.includes('boost') || id.includes('launch')) return <Zap size={size} />;
  if (id.includes('pioneer') || id.includes('first') || id.includes('explore')) return <Compass size={size} />;
  if (id.includes('legend') || id.includes('trophy') || id.includes('master')) return <Trophy size={size} />;
  if (id.includes('star') || id.includes('spark')) return <Sparkles size={size} />;
  return <Award size={size} />;
}

interface BadgeIconBarProps {
  badgeIds: string[];
  pinnedBadges?: string[];
  badgeOrder?: string[];
  lang: LanguageCode;
  maxVisible?: number;
}

export const BadgeIconBar: React.FC<BadgeIconBarProps> = ({
  badgeIds,
  pinnedBadges = [],
  badgeOrder = [],
  lang,
  maxVisible = 4
}) => {
  const [selectedBadgeId, setSelectedBadgeId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!selectedBadgeId && !moreOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedBadgeId(null);
        setMoreOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedBadgeId, moreOpen]);

  const items = useMemo(() => {
    const sorted = sortBadgeIds(badgeIds, pinnedBadges, badgeOrder);
    return sorted
      .map((id) => {
        const meta = getBadgeDisplayMeta(id, lang);
        return meta ? { id, meta, pinned: pinnedBadges.includes(id) } : null;
      })
      .filter((x): x is { id: string; meta: { label: string; tone: string; description?: string }; pinned: boolean } => Boolean(x));
  }, [badgeIds, pinnedBadges, badgeOrder, lang]);

  if (items.length === 0) return null;

  const visible = items.slice(0, maxVisible);
  const hasMore = items.length > maxVisible;
  const activeSingle = selectedBadgeId ? items.find((i) => i.id === selectedBadgeId) || null : null;

  return (
    <>
      <div className="ree-badge-icon-bar">
        {visible.map(({ id, meta }) => (
          <button
            key={id}
            type="button"
            className={`ree-badge-icon-btn tone-${meta.tone}`}
            title={meta.label}
            aria-label={meta.label}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedBadgeId(id);
            }}
          >
            {renderBadgeGlyph(id, 17)}
          </button>
        ))}
        {hasMore && (
          <button
            type="button"
            className="ree-badge-icon-btn ree-badge-more-btn"
            title={tr(lang, {
              ru: `Ещё значки (${items.length})`,
              uk: `Ще значки (${items.length})`,
              en: `More badges (${items.length})`
            })}
            aria-label={tr(lang, { ru: 'Ещё значки', uk: 'Ще значки', en: 'More badges' })}
            onClick={(e) => {
              e.stopPropagation();
              setMoreOpen(true);
            }}
          >
            <MoreHorizontal size={17} />
          </button>
        )}
      </div>

      {activeSingle &&
        createPortal(
          <div className="modal-backdrop" style={{ zIndex: 980 }} onClick={() => setSelectedBadgeId(null)}>
            <div className="modal-card" style={{ maxWidth: 360, padding: 20, gap: 12 }} onClick={(e) => e.stopPropagation()}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                  <span className={`ree-badge-icon-btn tone-${activeSingle.meta.tone}`} style={{ width: 42, height: 42, borderRadius: 12, cursor: 'default' }}>
                    {renderBadgeGlyph(activeSingle.id, 20)}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--ink-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span>{activeSingle.meta.label}</span>
                      {activeSingle.pinned && (
                        <Pin size={12} style={{ color: 'var(--lime)' }} />
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                      {activeSingle.pinned
                        ? tr(lang, { ru: 'Закреплённый значок Ree ID', uk: 'Закріплений значок Ree ID', en: 'Pinned Ree ID Badge' })
                        : tr(lang, { ru: 'Значок профиля Ree ID', uk: 'Значок профілю Ree ID', en: 'Ree ID Profile Badge' })}
                    </div>
                  </div>
                </div>
                <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 6px' }} onClick={() => setSelectedBadgeId(null)}>
                  <X size={15} />
                </button>
              </div>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.5, color: 'var(--ink-secondary)' }}>
                {activeSingle.meta.description || tr(lang, { ru: 'Эксклюзивный значок профиля Reit.', uk: 'Ексклюзивний значок профілю Reit.', en: 'Exclusive Reit profile badge.' })}
              </p>
            </div>
          </div>,
          document.body
        )}

      {moreOpen &&
        createPortal(
          <div className="modal-backdrop" style={{ zIndex: 980 }} onClick={() => setMoreOpen(false)}>
            <div className="modal-card" style={{ maxWidth: 460, maxHeight: '78vh', display: 'flex', flexDirection: 'column', gap: 12 }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header" style={{ marginBottom: 0 }}>
                <h3 className="modal-title">
                  {tr(lang, {
                    ru: `Все значки (${items.length})`,
                    uk: `Усі значки (${items.length})`,
                    en: `All Badges (${items.length})`
                  })}
                </h3>
                <button type="button" className="btn btn-ghost" style={{ height: 28, padding: '0 6px' }} onClick={() => setMoreOpen(false)}>
                  <X size={16} />
                </button>
              </div>
              <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, paddingRight: 2 }}>
                {items.map(({ id, meta, pinned }) => (
                  <div
                    key={id}
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 12,
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: pinned ? '1px solid rgba(163, 230, 53, 0.42)' : '1px solid var(--border-subtle)',
                      background: 'var(--bg-surface)'
                    }}
                  >
                    <span className={`ree-badge-icon-btn tone-${meta.tone}`} style={{ width: 38, height: 38, borderRadius: 11, cursor: 'default' }}>
                      {renderBadgeGlyph(id, 18)}
                    </span>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span>{meta.label}</span>
                        {pinned && <Pin size={11} style={{ color: 'var(--lime)' }} />}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--ink-secondary)', marginTop: 2, lineHeight: 1.45 }}>
                        {meta.description || tr(lang, { ru: 'Значок профиля Ree ID.', uk: 'Значок профілю Ree ID.', en: 'Ree ID profile badge.' })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
