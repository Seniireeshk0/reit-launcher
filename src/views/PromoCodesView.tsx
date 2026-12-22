import React, { useRef, useState } from 'react';
import { AlertCircle, Award, CheckCircle2, Coins, Gift, Sparkles, Tag, Ticket, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { LanguageCode, ReeIdProfile } from '../types/launcher';
import { tr } from '../lib/i18n';
import { parseGrantCode } from '../lib/grants';

interface PromoCodesViewProps {
  reeId: ReeIdProfile | null;
  redeemedPromos: string[];
  lang: LanguageCode;
  onRedeemPromo: (code: string) => Promise<{ ok: boolean; message: string }>;
  onUpdateReeId: (next: ReeIdProfile) => void;
  onOpenReeId: () => void;
}

export const PromoCodesView: React.FC<PromoCodesViewProps> = ({
  reeId,
  redeemedPromos,
  lang,
  onRedeemPromo,
  onUpdateReeId,
  onOpenReeId
}) => {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const reeIdRef = useRef(reeId);
  reeIdRef.current = reeId;

  const isConnected = Boolean(reeId?.connected);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = code.trim();
    if (!raw || busy) return;
    if (!isConnected || !reeId) {
      toast.warning(
        tr(lang, {
          ru: 'Сначала войдите в Ree ID, чтобы активировать промокоды!',
          uk: 'Спочатку увійдіть у Ree ID, щоб активувати промокоди!',
          en: 'Sign in to Ree ID first to redeem promo codes!'
        })
      );
      return;
    }

    const startKey = reeId.accountKey || reeId.username.toLowerCase();
    setBusy(true);
    setResult(null);
    try {
      const upper = raw.toUpperCase();
      const isTagGrant = upper.startsWith('TAG-') || upper.startsWith('REIT3.');
      if (isTagGrant) {
        const parsed = await parseGrantCode(raw, reeId.username);
        const cur = reeIdRef.current;
        if (!cur || (cur.accountKey || cur.username.toLowerCase()) !== startKey) return;
        if (!parsed.ok || !parsed.payload) {
          const msg = tr(lang, {
            ru: parsed.errorRu || 'Неверный код тега/значка',
            uk: parsed.errorUk || 'Невірний код тегу/значка',
            en: parsed.errorEn || 'Invalid tag/badge code'
          });
          setResult({ ok: false, message: msg });
          toast.error(msg);
          return;
        }
        const mergedGranted = Array.from(new Set([...(cur.grantedBadges || []), ...parsed.payload.badges]));
        const mergedEquipped = Array.from(new Set([...(cur.badges || []), ...parsed.payload.badges]));
        onUpdateReeId({
          ...cur,
          grantedBadges: mergedGranted,
          badges: mergedEquipped,
          ...(parsed.payload.customTag ? { grantedTag: parsed.payload.customTag } : {})
        });
        const okMsg = tr(lang, {
          ru: parsed.payload.customTag
            ? `Активирован тег «${parsed.payload.customTag}» и значки (${parsed.payload.badges.length})!`
            : `Активированы значки (${parsed.payload.badges.length}) от @${parsed.payload.issuedBy}!`,
          uk: parsed.payload.customTag
            ? `Активовано тег «${parsed.payload.customTag}» і значки (${parsed.payload.badges.length})!`
            : `Активовано значки (${parsed.payload.badges.length}) від @${parsed.payload.issuedBy}!`,
          en: parsed.payload.customTag
            ? `Activated tag "${parsed.payload.customTag}" and ${parsed.payload.badges.length} badge(s)!`
            : `Activated ${parsed.payload.badges.length} badge(s)!`
        });
        setResult({ ok: true, message: okMsg });
        setCode('');
        toast.success(okMsg);
      } else {
        const res = await onRedeemPromo(raw);
        if (!reeIdRef.current || (reeIdRef.current.accountKey || reeIdRef.current.username.toLowerCase()) !== startKey) return;
        if (!res.ok && /не найден|not found/i.test(res.message || '')) {
          const fallbackGrant = await parseGrantCode(raw, reeIdRef.current.username).catch(() => null);
          const cur = reeIdRef.current;
          if (!cur || (cur.accountKey || cur.username.toLowerCase()) !== startKey) return;
          if (fallbackGrant?.ok && fallbackGrant.payload) {
            const mergedGranted = Array.from(new Set([...(cur.grantedBadges || []), ...fallbackGrant.payload.badges]));
            const mergedEquipped = Array.from(new Set([...(cur.badges || []), ...fallbackGrant.payload.badges]));
            onUpdateReeId({
              ...cur,
              grantedBadges: mergedGranted,
              badges: mergedEquipped,
              ...(fallbackGrant.payload.customTag ? { grantedTag: fallbackGrant.payload.customTag } : {})
            });
            const okMsg = tr(lang, {
              ru: fallbackGrant.payload.customTag
                ? `Активирован тег «${fallbackGrant.payload.customTag}» и значки (${fallbackGrant.payload.badges.length})!`
                : `Активированы значки (${fallbackGrant.payload.badges.length}) от @${fallbackGrant.payload.issuedBy}!`,
              uk: fallbackGrant.payload.customTag
                ? `Активовано тег «${fallbackGrant.payload.customTag}» і значки (${fallbackGrant.payload.badges.length})!`
                : `Активовано значки (${fallbackGrant.payload.badges.length}) від @${fallbackGrant.payload.issuedBy}!`,
              en: fallbackGrant.payload.customTag
                ? `Activated tag "${fallbackGrant.payload.customTag}" and ${fallbackGrant.payload.badges.length} badge(s)!`
                : `Activated ${fallbackGrant.payload.badges.length} badge(s)!`
            });
            setResult({ ok: true, message: okMsg });
            setCode('');
            toast.success(okMsg);
            return;
          }
        }
        setResult(res);
        if (res.ok) {
          setCode('');
          toast.success(res.message);
        } else {
          toast.error(res.message);
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="view-container">
      <header className="page-header">
        <div className="page-title-group">
          <h1 className="page-title">
            {tr(lang, { ru: 'Промокоды', uk: 'Промокоди', en: 'Promo Codes' })}
          </h1>
          <p className="page-subtitle">
            {tr(lang, {
              ru: 'Единое место для всех кодов: Ree Коины, подарки, личные теги (TAG-XXXX-XXXX) и значки профиля.',
              uk: 'Єдине місце для всіх кодів: Ree Коїни, подарунки, особисті теги (TAG-XXXX-XXXX) та значки профілю.',
              en: 'One unified place for all codes: Ree Coins, gifts, custom tags (TAG-XXXX-XXXX), and profile badges.'
            })}
          </p>
        </div>
      </header>

      {!isConnected && (
        <section className="panel" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span className="instance-mark" style={{ width: 40, height: 40 }}>
              <UserCheck size={18} style={{ color: 'var(--lime)' }} />
            </span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 14.5 }}>
                {tr(lang, { ru: 'Требуется вход в Ree ID', uk: 'Потрібен вхід у Ree ID', en: 'Ree ID required' })}
              </div>
              <div className="panel-meta" style={{ fontSize: 12.5 }}>
                {tr(lang, {
                  ru: 'Войдите, чтобы привязать монеты, подарки, теги и значки к своему профилю.',
                  uk: 'Увійдіть, щоб привʼязати монети, подарунки, теги й значки до свого профілю.',
                  en: 'Sign in so coins, gifts, tags, and badges save to your profile.'
                })}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-primary" onClick={onOpenReeId}>
            <Sparkles size={14} />
            <span>{tr(lang, { ru: 'Войти в Ree ID', uk: 'Увійти в Ree ID', en: 'Open Ree ID' })}</span>
          </button>
        </section>
      )}

      <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="panel-header" style={{ marginBottom: 0 }}>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Ticket size={17} style={{ color: 'var(--lime)' }} />
            <span>{tr(lang, { ru: 'Активация кода', uk: 'Активація коду', en: 'Redeem Code' })}</span>
          </h2>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <input
            className="input mono"
            style={{ flex: 1, minWidth: 220, height: 42, fontSize: 14 }}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder={tr(lang, {
              ru: 'Введите промокод, TAG-XXXX-XXXX или REIT3.…',
              uk: 'Введіть промокод, TAG-XXXX-XXXX або REIT3.…',
              en: 'Enter promo code, TAG-XXXX-XXXX, or REIT3.…'
            })}
          />
          <button
            type="submit"
            className="btn btn-primary"
            style={{ height: 42, padding: '0 22px' }}
            disabled={busy || !code.trim() || !isConnected}
          >
            <Ticket size={15} />
            <span>
              {busy
                ? '…'
                : tr(lang, { ru: 'Активировать', uk: 'Активувати', en: 'Redeem' })}
            </span>
          </button>
        </form>

        {result && (
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 600,
              background: result.ok ? 'rgba(163, 230, 53, 0.12)' : 'rgba(239, 68, 68, 0.12)',
              border: `1px solid ${result.ok ? 'rgba(163, 230, 53, 0.4)' : 'rgba(239, 68, 68, 0.4)'}`,
              color: result.ok ? 'var(--lime)' : '#f87171',
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}
          >
            {result.ok ? (
              <CheckCircle2 size={15} style={{ flexShrink: 0 }} />
            ) : (
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
            )}
            <span>{result.message}</span>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, marginTop: 4 }}>
          <div className="instance-row" style={{ cursor: 'default', padding: '12px 14px', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 10 }}>
            <Coins size={16} style={{ color: 'var(--lime)', marginTop: 2, flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                {tr(lang, { ru: 'Промокоды на Ree Коины', uk: 'Промокоди на Ree Коїни', en: 'Ree Coins Promos' })}
              </div>
              <div className="panel-meta" style={{ fontSize: 12 }}>
                {tr(lang, { ru: 'Мгновенно начисляют валюту на ваш баланс.', uk: 'Миттєво нараховують валюту на баланс.', en: 'Instantly add coins to your balance.' })}
              </div>
            </div>
          </div>
          <div className="instance-row" style={{ cursor: 'default', padding: '12px 14px', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 10 }}>
            <Gift size={16} style={{ color: 'var(--violet-soft)', marginTop: 2, flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                {tr(lang, { ru: 'Промокоды на подарки', uk: 'Промокоди на подарунки', en: 'Gift Promos' })}
              </div>
              <div className="panel-meta" style={{ fontSize: 12 }}>
                {tr(lang, { ru: 'Выдают редкие и лимитированные подарки с общим порядковым номером.', uk: 'Видають рідкісні й лімітовані подарунки зі спільним номером.', en: 'Grant limited gifts using the shared serial counter.' })}
              </div>
            </div>
          </div>
          <div className="instance-row" style={{ cursor: 'default', padding: '12px 14px', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 10 }}>
            <Tag size={16} style={{ color: '#38bdf8', marginTop: 2, flexShrink: 0 }} />
            <div>
              <div style={{ fontWeight: 700, fontSize: 13 }}>
                {tr(lang, { ru: 'Коды тегов и значков', uk: 'Коди тегів і значків', en: 'Tag & Badge Codes' })}
              </div>
              <div className="panel-meta" style={{ fontSize: 12 }}>
                {tr(lang, { ru: 'Форматы TAG-XXXX-XXXX и REIT3.… от @Seniiree.', uk: 'Формати TAG-XXXX-XXXX та REIT3.… від @Seniiree.', en: 'TAG-XXXX-XXXX and REIT3.… codes from @Seniiree.' })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {isConnected && (
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="panel-header" style={{ marginBottom: 0 }}>
            <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Award size={16} style={{ color: 'var(--violet-soft)' }} />
              <span>
                {tr(lang, {
                  ru: `Активированные промокоды (${redeemedPromos.length})`,
                  uk: `Активовані промокоди (${redeemedPromos.length})`,
                  en: `Redeemed Codes (${redeemedPromos.length})`
                })}
              </span>
            </h2>
          </div>
          {redeemedPromos.length === 0 ? (
            <div className="panel-meta" style={{ fontSize: 12.5 }}>
              {tr(lang, { ru: 'Вы ещё не активировали ни одного промокода.', uk: 'Ви ще не активували жодного промокоду.', en: 'No promo codes redeemed yet.' })}
            </div>
          ) : (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {redeemedPromos.map((c) => (
                <span key={c} className="spec-chip lime mono" style={{ fontSize: 12 }}>
                  <CheckCircle2 size={12} style={{ marginRight: 4 }} />
                  {c}
                </span>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
