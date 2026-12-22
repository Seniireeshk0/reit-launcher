import React from 'react';
import { LanguageCode, LauncherSettings, SurfaceTheme } from '../types/launcher';
import { t, tr } from '../lib/i18n';

interface ThemeAppearanceControlsProps {
  lang: LanguageCode;
  settings: LauncherSettings;
  onUpdateSettings: (next: LauncherSettings) => void;
  /** Render compact stacked layout (great for onboarding) vs settings row layout. */
  stacked?: boolean;
}

/**
 * Shared surface theme and accent palette selector for Settings and Onboarding.
 */
export const ThemeAppearanceControls: React.FC<ThemeAppearanceControlsProps> = ({
  lang,
  settings,
  onUpdateSettings,
  stacked = false
}) => {
  const surfaces: { id: SurfaceTheme; label: string }[] = [
    { id: 'graphite', label: lang === 'uk' ? 'Графіт' : lang === 'ru' ? 'Графит' : 'Graphite' },
    { id: 'white', label: lang === 'uk' ? 'Біла' : lang === 'ru' ? 'Белая' : 'White' },
    { id: 'amoled', label: 'AMOLED' },
    { id: 'gray', label: lang === 'uk' ? 'Сіра' : lang === 'ru' ? 'Серая' : 'Gray' }
  ];

  const presets = [
    { id: 'reit', label: 'Reit Original', c1: '#8ACE00', c2: '#892CDC' },
    { id: 'emerald', label: 'Emerald', c1: '#10B981', c2: '#10B981' },
    { id: 'cybercyan', label: 'Cyan', c1: '#06B6D4', c2: '#06B6D4' },
    { id: 'crimson', label: 'Crimson', c1: '#EF4444', c2: '#EF4444' },
    { id: 'ambergold', label: 'Amber', c1: '#F59E0B', c2: '#F59E0B' },
    { id: 'royal', label: 'Royal Blue', c1: '#3B82F6', c2: '#3B82F6' },
    { id: 'rose', label: 'Rose', c1: '#F43F5E', c2: '#F43F5E' },
    { id: 'mint-indigo', label: 'Mint + Indigo', c1: '#34D399', c2: '#6366F1' },
    { id: 'sunset-violet', label: 'Coral + Violet', c1: '#FB7185', c2: '#8B5CF6' },
    { id: 'ice-pink', label: 'Ice + Pink', c1: '#38BDF8', c2: '#EC4899' },
    { id: 'lime-gold', label: 'Lime + Gold', c1: '#8ACE00', c2: '#FACC15' },
    {
      id: 'custom-1',
      label: tr(lang, { ru: 'Свой 1 цвет', uk: 'Свій 1 колір', en: 'Custom 1-Color' }),
      c1: settings.customAccent1 || '#8ACE00',
      c2: settings.customAccent1 || '#8ACE00'
    },
    {
      id: 'custom-2',
      label: tr(lang, { ru: 'Свои 2 цвета', uk: 'Свої 2 кольори', en: 'Custom 2-Color' }),
      c1: settings.customAccent1 || '#8ACE00',
      c2: settings.customAccent2 || '#892CDC'
    }
  ];

  return (
    <>
      <div
        className="switch-row"
        style={stacked ? { alignItems: 'flex-start', flexDirection: 'column', gap: 10 } : undefined}
      >
        <div className="field-label">{t(lang, 'surfaceThemeLabel')}</div>
        <div className="segmented" style={{ flexWrap: 'wrap' }}>
          {surfaces.map((surface) => (
            <button
              key={surface.id}
              type="button"
              className={`seg-btn ${(settings.surfaceTheme || 'graphite') === surface.id ? 'active' : ''}`}
              onClick={() => onUpdateSettings({ ...settings, surfaceTheme: surface.id })}
            >
              {surface.label}
            </button>
          ))}
        </div>
      </div>

      <div className="switch-row" style={{ alignItems: 'flex-start', flexDirection: 'column', gap: 10 }}>
        <div className="field-label">{t(lang, 'accentThemeLabel')}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {presets.map((p) => {
            const active = (settings.accentPreset || 'reit') === p.id;
            return (
              <button
                key={p.id}
                type="button"
                className={`seg-btn ${active ? 'active' : ''}`}
                style={{
                  padding: '5px 10px',
                  border: active ? '1px solid var(--lime-border)' : '1px solid var(--border-subtle)'
                }}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    accentTheme: 'brat',
                    accentPreset: p.id
                  })
                }
              >
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 4,
                    background:
                      p.c1 === p.c2 ? p.c1 : `linear-gradient(135deg, ${p.c1} 50%, ${p.c2} 50%)`,
                    display: 'inline-block',
                    flexShrink: 0
                  }}
                />
                <span style={{ fontSize: 12 }}>{p.label}</span>
              </button>
            );
          })}
        </div>

        {(settings.accentPreset === 'custom-1' || settings.accentPreset === 'custom-2') && (
          <div className="color-picker-row">
            <label className="color-chip-pill">
              <span
                className="color-chip-swatch"
                style={{ backgroundColor: settings.customAccent1 || '#8ACE00' }}
              />
              <span>{tr(lang, { ru: 'Основной', uk: 'Основний', en: 'Primary' })}</span>
              <span className="mono" style={{ color: 'var(--ink-secondary)', fontSize: 11.5 }}>
                {(settings.customAccent1 || '#8ACE00').toUpperCase()}
              </span>
              <input
                type="color"
                className="color-chip-input"
                aria-label={tr(lang, { ru: 'Основной цвет', uk: 'Основний колір', en: 'Primary color' })}
                value={settings.customAccent1 || '#8ACE00'}
                onChange={(e) => onUpdateSettings({ ...settings, customAccent1: e.target.value })}
              />
            </label>
            {settings.accentPreset === 'custom-2' && (
              <label className="color-chip-pill">
                <span
                  className="color-chip-swatch"
                  style={{ backgroundColor: settings.customAccent2 || '#892CDC' }}
                />
                <span>{tr(lang, { ru: 'Второй', uk: 'Другий', en: 'Secondary' })}</span>
                <span className="mono" style={{ color: 'var(--ink-secondary)', fontSize: 11.5 }}>
                  {(settings.customAccent2 || '#892CDC').toUpperCase()}
                </span>
                <input
                  type="color"
                  className="color-chip-input"
                  aria-label={tr(lang, { ru: 'Второй цвет', uk: 'Другий колір', en: 'Secondary color' })}
                  value={settings.customAccent2 || '#892CDC'}
                  onChange={(e) => onUpdateSettings({ ...settings, customAccent2: e.target.value })}
                />
              </label>
            )}
          </div>
        )}
      </div>
    </>
  );
};
