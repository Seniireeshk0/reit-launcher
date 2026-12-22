import React, { useMemo, useState } from 'react';
import {
  Award,
  Box,
  Check,
  Clock,
  Cloud,
  Gamepad2,
  Globe,
  Layers,
  Lock,
  Package,
  Palette,
  Play,
  ShieldCheck,
  Sparkles,
  Swords,
  Trophy,
  Users,
  Zap
} from 'lucide-react';
import { toast } from 'sonner';
import { LanguageCode, PersistedState } from '../types/launcher';
import {
  AchievementIconKey,
  LAUNCHER_ACHIEVEMENTS
} from '../lib/achievements';
import { tr } from '../lib/i18n';

interface AchievementsViewProps {
  state: PersistedState;
  lang: LanguageCode;
  onEquipAchievementBadge: (badgeId: string) => void;
  onNavigateReeId: () => void;
}

function renderIcon(key: AchievementIconKey, unlocked: boolean) {
  const color = unlocked ? 'var(--lime)' : 'var(--ink-muted)';
  switch (key) {
    case 'play':
      return <Play size={18} style={{ color }} />;
    case 'layers':
      return <Layers size={18} style={{ color }} />;
    case 'package':
      return <Package size={18} style={{ color }} />;
    case 'palette':
      return <Palette size={18} style={{ color }} />;
    case 'shield':
      return <ShieldCheck size={18} style={{ color }} />;
    case 'cloud':
      return <Cloud size={18} style={{ color }} />;
    case 'zap':
      return <Zap size={18} style={{ color }} />;
    case 'box':
      return <Box size={18} style={{ color }} />;
    case 'globe':
      return <Globe size={18} style={{ color }} />;
    case 'users':
      return <Users size={18} style={{ color }} />;
    case 'gamepad':
      return <Gamepad2 size={18} style={{ color }} />;
    case 'clock':
      return <Clock size={18} style={{ color }} />;
    case 'award':
      return <Award size={18} style={{ color }} />;
    case 'swords':
      return <Swords size={18} style={{ color }} />;
    default:
      return <Sparkles size={18} style={{ color }} />;
  }
}

export const AchievementsView: React.FC<AchievementsViewProps> = ({
  state,
  lang,
  onEquipAchievementBadge,
  onNavigateReeId
}) => {
  const [filter, setFilter] = useState<'all' | 'unlocked' | 'locked'>('all');

  const unlockedSet = useMemo(
    () => new Set(state.stats?.unlockedAchievements || []),
    [state.stats?.unlockedAchievements]
  );
  const datesMap = state.stats?.achievementDates || {};
  const equippedSet = useMemo(() => new Set(state.reeId?.badges || []), [state.reeId?.badges]);

  const evaluatedList = useMemo(() => {
    return LAUNCHER_ACHIEVEMENTS.map((ach) => {
      const rawCurrent = Number(ach.getCurrent(state));
      const safeCurrent = Number.isFinite(rawCurrent) ? Math.max(0, rawCurrent) : 0;
      const current = Math.min(ach.target, safeCurrent);
      const earned = unlockedSet.has(ach.id) || current >= ach.target;
      return { ach, current, earned };
    });
  }, [state, unlockedSet]);

  const unlockedCount = useMemo(
    () => evaluatedList.filter((item) => item.earned).length,
    [evaluatedList]
  );
  const totalCount = LAUNCHER_ACHIEVEMENTS.length;
  const pct = Math.round((unlockedCount / totalCount) * 100);

  const visibleItems = useMemo(() => {
    if (filter === 'unlocked') return evaluatedList.filter((item) => item.earned);
    if (filter === 'locked') return evaluatedList.filter((item) => !item.earned);
    return evaluatedList;
  }, [evaluatedList, filter]);

  const handleEquipClick = (badgeId: string, badgeLabel: string) => {
    if (!state.reeId?.connected) {
      toast.info(
        tr(lang, {
          ru: 'Сначала войдите в Ree ID, чтобы надеть значок на карточку профиля',
          uk: 'Спочатку увійдіть у Ree ID, щоб надіти значок на картку профілю',
          en: 'Sign in to Ree ID first to equip this badge on your profile'
        })
      );
      onNavigateReeId();
      return;
    }
    onEquipAchievementBadge(badgeId);
    toast.success(
      equippedSet.has(badgeId)
        ? tr(lang, {
            ru: `Значок «${badgeLabel}» снят`,
            uk: `Значок «${badgeLabel}» знято`,
            en: `Badge "${badgeLabel}" removed`
          })
        : tr(lang, {
            ru: `Значок «${badgeLabel}» добавлен в профиль Ree ID`,
            uk: `Значок «${badgeLabel}» додано в профіль Ree ID`,
            en: `Badge "${badgeLabel}" equipped to Ree ID`
          })
    );
  };

  return (
    <div className="view-container">
      <header className="page-header" style={{ flexWrap: 'wrap' }}>
        <div className="page-title-group" style={{ flex: '1 1 280px' }}>
          <h1 className="page-title">
            {tr(lang, {
              ru: 'Достижения лаунчера',
              uk: 'Досягнення лаунчера',
              en: 'Launcher Achievements'
            })}
          </h1>
          <p className="page-subtitle">
            {tr(lang, {
              ru: 'Выполняйте реальные действия в лаунчере и открывайте значки для своего профиля Ree ID',
              uk: 'Виконуйте реальні дії в лаунчері та відкривайте значки для свого профілю Ree ID',
              en: 'Complete real launcher milestones to unlock authentic badges for your Ree ID profile'
            })}
          </p>
        </div>

        <div className="segmented" style={{ flexShrink: 0 }}>
          <button
            type="button"
            className={`seg-btn ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            {tr(lang, { ru: `Все (${totalCount})`, uk: `Усі (${totalCount})`, en: `All (${totalCount})` })}
          </button>
          <button
            type="button"
            className={`seg-btn ${filter === 'unlocked' ? 'active' : ''}`}
            onClick={() => setFilter('unlocked')}
          >
            {tr(lang, {
              ru: `Открытые (${unlockedCount})`,
              uk: `Відкриті (${unlockedCount})`,
              en: `Unlocked (${unlockedCount})`
            })}
          </button>
          <button
            type="button"
            className={`seg-btn ${filter === 'locked' ? 'active' : ''}`}
            onClick={() => setFilter('locked')}
          >
            {tr(lang, {
              ru: `Закрытые (${totalCount - unlockedCount})`,
              uk: `Закриті (${totalCount - unlockedCount})`,
              en: `Locked (${totalCount - unlockedCount})`
            })}
          </button>
        </div>
      </header>

      {/* Progress Banner */}
      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Trophy size={18} style={{ color: 'var(--lime)' }} />
            <span className="panel-title">
              {tr(lang, {
                ru: `Прогресс: ${unlockedCount} из ${totalCount}`,
                uk: `Прогрес: ${unlockedCount} з ${totalCount}`,
                en: `Progress: ${unlockedCount} of ${totalCount}`
              })}
            </span>
          </div>
          <span className="spec-chip lime tabular">{pct}%</span>
        </div>
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${pct}%` }} />
        </div>
      </section>

      {/* Achievement Grid */}
      <div className="ach-grid">
        {visibleItems.map(({ ach, current, earned }) => {
          const title = lang === 'uk' ? ach.titleUk : lang === 'ru' ? ach.titleRu : ach.titleEn;
          const desc = lang === 'uk' ? ach.descUk : lang === 'ru' ? ach.descRu : ach.descEn;
          const badgeLabel = lang === 'uk' ? ach.badgeUk : lang === 'ru' ? ach.badgeRu : ach.badgeEn;
          const equipped = equippedSet.has(ach.badgeId);
          const parsedDate = datesMap[ach.id] ? new Date(datesMap[ach.id]) : null;
          const unlockedDate =
            parsedDate && !Number.isNaN(parsedDate.getTime())
              ? parsedDate.toLocaleDateString(
                  lang === 'ru' ? 'ru-RU' : lang === 'uk' ? 'uk-UA' : 'en-US'
                )
              : '';

          return (
            <article
              key={ach.id}
              className={`ach-card ${earned ? 'active' : ''}`}
              style={{ opacity: earned ? 1 : 0.78 }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 'var(--radius-md)',
                    backgroundColor: 'var(--bg-elevated)',
                    border: earned ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  {renderIcon(ach.icon, earned)}
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span className="instance-title" style={{ fontSize: 14 }}>{title}</span>
                    {earned ? (
                      <span className="spec-chip lime" style={{ fontSize: 11, padding: '2px 7px' }}>
                        <Check size={11} />
                        <span>{tr(lang, { ru: 'Открыто', uk: 'Відкрито', en: 'Unlocked' })}</span>
                      </span>
                    ) : (
                      <span className="spec-chip" style={{ fontSize: 11, padding: '2px 7px' }}>
                        <Lock size={11} />
                        <span className="tabular">{current}/{ach.target}</span>
                      </span>
                    )}
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.38 }}>
                    {desc}
                  </p>
                </div>
              </div>

              <div className="ach-card-footer">
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                  <span className="panel-meta" style={{ fontSize: 11.5 }}>
                    {tr(lang, { ru: 'Значок:', uk: 'Значок:', en: 'Badge:' })}
                  </span>
                  <span className={`ree-badge-tag ${earned ? ach.tone : ''}`} style={{ fontSize: 11, padding: '2px 8px' }}>
                    {badgeLabel}
                  </span>
                  {unlockedDate && (
                    <span className="panel-meta tabular" style={{ fontSize: 11 }}>
                      · {unlockedDate}
                    </span>
                  )}
                </div>

                {earned && (
                  <button
                    type="button"
                    className={`btn ${equipped ? 'btn-lime-soft' : 'btn-secondary'}`}
                    style={{ height: 28, fontSize: 11.5, padding: '0 10px', flexShrink: 0 }}
                    onClick={() => handleEquipClick(ach.badgeId, badgeLabel)}
                  >
                    {equipped ? (
                      <>
                        <Check size={11} />
                        <span>{tr(lang, { ru: 'В профиле', uk: 'У профілі', en: 'Equipped' })}</span>
                      </>
                    ) : (
                      <span>{tr(lang, { ru: 'Надеть', uk: 'Надіти', en: 'Equip' })}</span>
                    )}
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
