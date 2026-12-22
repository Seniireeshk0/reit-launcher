import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, LogIn, Plus, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { LanguageCode, LauncherAccount } from '../types/launcher';
import { t, tr } from '../lib/i18n';
import { authenticateElyBy, authenticateMicrosoft } from '../lib/bridge';
import { SkinHeadAvatar } from '../components/SkinHeadAvatar';

const SkinFrontCanvas: React.FC<{ skinDataUrl: string }> = ({ skinDataUrl }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    let alive = true;
    const img = new window.Image();
    img.onerror = () => {
      if (!alive) return;
      ctx.clearRect(0, 0, c.width, c.height);
    };
    img.onload = () => {
      if (!alive) return;
      const u = 6;
      const cx = c.width / 2;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 8, 8, 8, 8, cx - 4 * u, 8, 8 * u, 8 * u);
      ctx.drawImage(img, 40, 8, 8, 8, cx - 4 * u, 8, 8 * u, 8 * u);
      ctx.drawImage(img, 20, 20, 8, 12, cx - 4 * u, 8 + 8 * u, 8 * u, 12 * u);
      ctx.drawImage(img, 44, 20, 4, 12, cx - 8 * u, 8 + 8 * u, 4 * u, 12 * u);
      if (img.height <= 32) {
        ctx.drawImage(img, 44, 20, 4, 12, cx + 4 * u, 8 + 8 * u, 4 * u, 12 * u);
        ctx.drawImage(img, 4, 20, 4, 12, cx - 4 * u, 8 + 20 * u, 4 * u, 12 * u);
        ctx.drawImage(img, 4, 20, 4, 12, cx, 8 + 20 * u, 4 * u, 12 * u);
      } else {
        ctx.drawImage(img, 36, 52, 4, 12, cx + 4 * u, 8 + 8 * u, 4 * u, 12 * u);
        ctx.drawImage(img, 4, 20, 4, 12, cx - 4 * u, 8 + 20 * u, 4 * u, 12 * u);
        ctx.drawImage(img, 20, 52, 4, 12, cx, 8 + 20 * u, 4 * u, 12 * u);
      }
    };
    img.src = skinDataUrl;
    return () => {
      alive = false;
    };
  }, [skinDataUrl]);
  return <canvas ref={ref} width={120} height={210} style={{ imageRendering: 'pixelated' }} />;
};

interface AccountsViewProps {
  accounts: LauncherAccount[];
  activeAccountId: string;
  lang: LanguageCode;
  embedded?: boolean;
  reeIdConnected?: boolean;
  onOpenReeId?: () => void;
  onSelectAccount: (id: string) => void;
  onAddAccount: (account: Omit<LauncherAccount, 'id' | 'addedAt'>) => void;
  onMicrosoftAuthSuccess?: (ms: { username: string; uuid: string; mclcAuth?: Record<string, unknown>; refreshToken?: string }) => void;
  onElyByAuthSuccess?: (ely: { username: string; uuid: string; accessToken: string; clientToken: string }) => void;
  onUpdateSkin: (id: string, skinDataUrl: string) => void;
  onDeleteAccount: (id: string) => void;
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  accounts,
  activeAccountId,
  lang,
  embedded = false,
  reeIdConnected = false,
  onOpenReeId,
  onSelectAccount,
  onAddAccount,
  onMicrosoftAuthSuccess,
  onElyByAuthSuccess,
  onUpdateSkin,
  onDeleteAccount
}) => {
  const [authMode, setAuthMode] = useState<'offline' | 'elyby' | 'microsoft'>('offline');
  const [nickname, setNickname] = useState('');

  // Ely.by form state
  const [elyUser, setElyUser] = useState('');
  const [elyPass, setElyPass] = useState('');
  const [elyTotp, setElyTotp] = useState('');
  const [elyNeeds2fa, setElyNeeds2fa] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);

  const activeAccount = accounts.find((a) => a.id === activeAccountId) || accounts[0];

  const handleOfflineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nickname.trim();
    if (!clean) return;
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(clean)) {
      toast.error(
        tr(lang, {
          ru: 'Никнейм должен содержать от 3 до 16 латинских символов, цифр или _',
          uk: 'Нікнейм повинен містити від 3 до 16 латинських символів, цифр або _',
          en: 'Nickname must be 3–16 alphanumeric or underscore characters'
        })
      );
      return;
    }
    onAddAccount({ username: clean, type: 'offline', skinDataUrl: null });
    setNickname('');
    toast.success(
      tr(lang, {
        ru: `Офлайн-профиль ${clean} добавлен`,
        uk: `Офлайн-профіль ${clean} додано`,
        en: `Offline account ${clean} added`
      })
    );
  };

  const handleElyBySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!elyUser.trim() || !elyPass) return;
    setAuthBusy(true);
    try {
      const res = await authenticateElyBy({
        username: elyUser.trim(),
        password: elyPass,
        totp: elyNeeds2fa ? elyTotp.trim() : undefined
      });
      if (!res.ok) {
        if (res.needs2fa) {
          setElyNeeds2fa(true);
          toast.info(tr(lang, { ru: 'Введите 6-значный код 2FA Ely.by', uk: 'Введіть 6-значний код 2FA Ely.by', en: 'Enter Ely.by 2FA code' }));
        } else {
          toast.error(res.error || 'Ely.by login failed');
        }
        return;
      }
      if (onElyByAuthSuccess) {
        onElyByAuthSuccess({
          username: res.username || elyUser.trim(),
          uuid: res.uuid || '',
          accessToken: res.accessToken || '',
          clientToken: res.clientToken || ''
        });
      } else {
        onAddAccount({
          username: res.username || elyUser.trim(),
          type: 'elyby',
          uuid: res.uuid,
          accessToken: res.accessToken,
          clientToken: res.clientToken,
          skinDataUrl: null
        });
      }
      setElyUser('');
      setElyPass('');
      setElyTotp('');
      setElyNeeds2fa(false);
      toast.success(`Ely.by: ${res.username}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Ely.by login failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleMicrosoftLogin = async () => {
    setAuthBusy(true);
    try {
      const res = await authenticateMicrosoft();
      if (!res.ok) {
        if (!res.cancelled) {
          toast.error(res.error || 'Microsoft login cancelled');
        }
        return;
      }
      if (onMicrosoftAuthSuccess) {
        onMicrosoftAuthSuccess({
          username: res.username || 'Player',
          uuid: res.uuid || '',
          mclcAuth: res.mclcAuth,
          refreshToken: res.refreshToken
        });
      } else {
        onAddAccount({
          username: res.username || 'Player',
          type: 'microsoft',
          uuid: res.uuid,
          mclcAuth: res.mclcAuth,
          refreshToken: res.refreshToken,
          skinDataUrl: null
        });
      }
      toast.success(`Microsoft: ${res.username}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Microsoft login failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUploadSkin = async () => {
    if (!activeAccount) return;
    if (window.obsidianAPI) {
      try {
        const picked = await window.obsidianAPI.system.pickSkin();
        if (picked?.dataUrl) {
          onUpdateSkin(activeAccount.id, picked.dataUrl);
          toast.success(
            tr(lang, {
              ru: `Скин загружен: ${picked.fileName}`,
              uk: `Скін завантажено: ${picked.fileName}`,
              en: `Skin loaded: ${picked.fileName}`
            })
          );
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Skin load failed');
      }
      return;
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file || file.type !== 'image/png') return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && /^data:image\/png;base64,/i.test(reader.result)) {
          onUpdateSkin(activeAccount.id, reader.result);
          toast.success(
            tr(lang, {
              ru: `Скин загружен: ${file.name}`,
              uk: `Скін завантажено: ${file.name}`,
              en: `Skin loaded: ${file.name}`
            })
          );
        }
      };
      reader.readAsDataURL(file);
    };
    input.click();
  };

  const bodyUrl = activeAccount?.skinDataUrl
    ? activeAccount.skinDataUrl
    : `https://mc-heads.net/body/${encodeURIComponent(activeAccount?.username || 'Steve')}/160`;

  const accountBadge = (type: LauncherAccount['type']) => {
    if (type === 'microsoft') return 'Microsoft';
    if (type === 'elyby') return 'Ely.by';
    return t(lang, 'offlineTag');
  };

  return (
    <div className={embedded ? 'row-list' : 'view-container'}>
      {!embedded && (
        <header className="page-header">
          <div className="page-title-group">
            <h1 className="page-title">{t(lang, 'navAccounts')}</h1>
            <p className="page-subtitle">
              {tr(lang, {
                ru: 'Офлайн-профили для пиратских серверов, вход по Ely.by (скины через authlib-injector) и Microsoft',
                uk: 'Офлайн-профілі для піратських серверів, вхід через Ely.by (скіни через authlib-injector) та Microsoft',
                en: 'Cracked/offline profiles, Ely.by auth (with authlib-injector skins), and Microsoft OAuth'
              })}
            </p>
          </div>
          {!reeIdConnected && onOpenReeId && (
            <button type="button" className="btn btn-lime-soft" onClick={onOpenReeId}>
              <Sparkles size={14} />
              <span>{tr(lang, { ru: 'Подключить Ree ID', uk: 'Підключити Ree ID', en: 'Connect Ree ID' })}</span>
            </button>
          )}
        </header>
      )}

      <div className="accounts-grid">
        <div className="home-col">
          <section className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="panel-header" style={{ marginBottom: 0 }}>
              <h2 className="panel-title">{t(lang, 'addAccount')}</h2>
            </div>

            <div className="segmented" style={{ width: '100%' }}>
              <button
                type="button"
                className={`seg-btn ${authMode === 'offline' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setAuthMode('offline')}
              >
                {t(lang, 'offlineTag')}
              </button>
              <button
                type="button"
                className={`seg-btn ${authMode === 'elyby' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setAuthMode('elyby')}
              >
                Ely.by
              </button>
              <button
                type="button"
                className={`seg-btn ${authMode === 'microsoft' ? 'active' : ''}`}
                style={{ flex: 1 }}
                onClick={() => setAuthMode('microsoft')}
              >
                Microsoft
              </button>
            </div>

            {authMode === 'offline' && (
              <form className="field-row" onSubmit={handleOfflineSubmit}>
                <input
                  type="text"
                  className="input"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  placeholder={t(lang, 'nicknamePlaceholder')}
                  maxLength={16}
                  aria-label={t(lang, 'nicknamePlaceholder')}
                />
                <button type="submit" className="btn btn-primary">
                  <Plus size={15} />
                  <span>{t(lang, 'createAccount')}</span>
                </button>
              </form>
            )}

            {authMode === 'elyby' && (
              <form onSubmit={handleElyBySubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <input
                  type="text"
                  className="input"
                  value={elyUser}
                  onChange={(e) => setElyUser(e.target.value)}
                  placeholder={tr(lang, { ru: 'Логин или Email Ely.by', uk: 'Логін або Email Ely.by', en: 'Ely.by username or email' })}
                  required
                />
                <input
                  type="password"
                  className="input"
                  value={elyPass}
                  onChange={(e) => setElyPass(e.target.value)}
                  placeholder={tr(lang, { ru: 'Пароль Ely.by', uk: 'Пароль Ely.by', en: 'Ely.by password' })}
                  required
                />
                {elyNeeds2fa && (
                  <input
                    type="text"
                    className="input tabular"
                    value={elyTotp}
                    onChange={(e) => setElyTotp(e.target.value)}
                    placeholder={tr(lang, { ru: 'Код 2FA (из приложения)', uk: 'Код 2FA (із застосунку)', en: '2FA code' })}
                    autoFocus
                  />
                )}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span className="panel-meta">
                    {tr(lang, {
                      ru: 'Скины и плащи Ely.by работают автоматически',
                      uk: 'Скіни та плащі Ely.by працюють автоматично',
                      en: 'Ely.by skins work automatically via authlib-injector'
                    })}
                  </span>
                  <button type="submit" className="btn btn-primary" disabled={authBusy}>
                    <LogIn size={14} />
                    <span>{authBusy ? '…' : tr(lang, { ru: 'Войти в Ely.by', uk: 'Увійти в Ely.by', en: 'Sign in Ely.by' })}</span>
                  </button>
                </div>
              </form>
            )}

            {authMode === 'microsoft' && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
                <span style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>
                  {tr(lang, {
                    ru: 'Официальная авторизация Xbox Live / Microsoft для лицензионных серверов (Hypixel и др.).',
                    uk: 'Офіційна авторизація Xbox Live / Microsoft для ліцензійних серверів (Hypixel тощо).',
                    en: 'Official Microsoft / Xbox Live OAuth login for licensed servers.'
                  })}
                </span>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={authBusy}
                  onClick={handleMicrosoftLogin}
                >
                  <ShieldCheck size={15} />
                  <span>{authBusy ? '…' : tr(lang, { ru: 'Войти через Microsoft', uk: 'Увійти через Microsoft', en: 'Microsoft Login' })}</span>
                </button>
              </div>
            )}
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2 className="panel-title">
                {tr(lang, { ru: 'Список профилей', uk: 'Список профілів', en: 'Saved profiles' })} ({accounts.length})
              </h2>
            </div>
            <div className="row-list">
              {accounts.map((acc) => {
                const isActive = acc.id === activeAccount?.id;
                return (
                  <div
                    key={acc.id}
                    className={`instance-row ${isActive ? 'selected' : ''}`}
                    style={{ cursor: 'default' }}
                  >
                    <div className="instance-row-left">
                      <SkinHeadAvatar
                        skinDataUrl={acc.skinDataUrl}
                        username={acc.username}
                        size={32}
                      />
                      <div>
                        <div className="instance-title">{acc.username}</div>
                        <div className="instance-sub">{accountBadge(acc.type)}</div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {isActive ? (
                        <span className="spec-chip accent">
                          <Check size={12} />
                          <span>{t(lang, 'activeAccount')}</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ height: 30, padding: '0 10px', fontSize: 12 }}
                          onClick={() => onSelectAccount(acc.id)}
                        >
                          {t(lang, 'chooseAccount')}
                        </button>
                      )}

                      {accounts.length > 1 && (
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ height: 30, width: 30, padding: 0, color: 'var(--negative)' }}
                          onClick={() => onDeleteAccount(acc.id)}
                          aria-label="Delete account"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <section className="panel">
          <div className="panel-header">
            <h2 className="panel-title">
              {activeAccount?.username || tr(lang, { ru: 'Игрок', uk: 'Гравець', en: 'Player' })}
            </h2>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ height: 30, padding: '0 10px', fontSize: 12 }}
              onClick={handleUploadSkin}
            >
              <ImagePlus size={14} />
              <span>{tr(lang, { ru: 'Загрузить .png', uk: 'Завантажити .png', en: 'Upload .png' })}</span>
            </button>
          </div>

          <div className="skin-stage">
            {activeAccount?.skinDataUrl ? (
              <SkinFrontCanvas skinDataUrl={activeAccount.skinDataUrl} />
            ) : (
              <img
                key={activeAccount?.id || activeAccount?.username || 'none'}
                src={bodyUrl}
                alt={activeAccount?.username || 'Skin preview'}
                className="skin-body-img"
                onLoad={(e) => {
                  e.currentTarget.style.display = '';
                }}
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            )}
            <span className="panel-meta">
              {activeAccount?.skinDataUrl
                ? tr(lang, { ru: 'Локальный скин (.png)', uk: 'Локальний скін (.png)', en: 'Local skin (.png)' })
                : accountBadge(activeAccount?.type || 'offline')}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
