import React from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, LogIn, ShieldCheck, X } from 'lucide-react';
import { LanguageCode } from '../types/launcher';
import { tr } from '../lib/i18n';

interface GoogleConsentModalProps {
  open: boolean;
  lang: LanguageCode;
  busy?: boolean;
  reason?: 'connect' | 'save-reauth';
  onConfirm: () => void;
  onClose: () => void;
}

export const GoogleConsentModal: React.FC<GoogleConsentModalProps> = ({
  open,
  lang,
  busy = false,
  reason = 'connect',
  onConfirm,
  onClose
}) => {
  if (!open) return null;

  return createPortal(
    <div className="modal-backdrop" onClick={() => { if (!busy) onClose(); }}>
      <div className="modal-card" style={{ maxWidth: 440 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-.9 2.4-2 3.1l3.2 2.5c1.9-1.7 3-4.3 3-7.3 0-.7-.1-1.4-.2-2.2H12z" />
              <path fill="#4285F4" d="M21.4 12.4c0-.7-.1-1.4-.2-2.2H12v3.9h5.4c-.2 1.3-.9 2.4-2 3.1l3.2 2.5c1.9-1.7 3-4.3 3-7.3z" />
              <path fill="#FBBC05" d="M5.3 14.3a5.9 5.9 0 0 1 0-4.6L2 7.2A9.8 9.8 0 0 0 2 16.8l3.3-2.5z" />
              <path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.9-1.8-5.7-4.2L2.9 16.4A10 10 0 0 0 12 22z" />
              <path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8A9.8 9.8 0 0 0 12 2 10 10 0 0 0 2.9 7.6l3.4 2.5c.8-2.4 3.1-4.2 5.7-4.2z" />
            </svg>
            <h2 className="modal-title">
              {reason === 'save-reauth'
                ? tr(lang, {
                    ru: 'Повторный вход в Google',
                    uk: 'Повторний вхід у Google',
                    en: 'Sign in with Google Again'
                  })
                : tr(lang, {
                    ru: 'Вход через Google',
                    uk: 'Вхід через Google',
                    en: 'Sign in with Google'
                  })}
            </h2>
          </div>
          <button
            type="button"
            className="win-btn"
            aria-label={tr(lang, { ru: 'Закрыть', uk: 'Закрити', en: 'Close' })}
            onClick={onClose}
            disabled={busy}
          >
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '10px 12px',
            borderRadius: 10,
            border: '1px solid rgba(251, 191, 36, 0.34)',
            background: 'rgba(251, 191, 36, 0.08)',
            fontSize: 13,
            lineHeight: 1.48,
            color: 'var(--ink-primary)'
          }}
        >
          <AlertTriangle size={16} style={{ color: '#fbbf24', flexShrink: 0, marginTop: 2 }} />
          <span>
            {reason === 'save-reauth'
              ? tr(lang, {
                  ru: 'Сессия Google истекла. Нажмите «Войти через Google» и обязательно поставьте галочку доступа к Google Диску, чтобы синхронизация продолжилась.',
                  uk: 'Сесія Google минула. Натисніть «Увійти через Google» та обовʼязково поставте галочку доступу до Google Диска, щоб синхронізація продовжилась.',
                  en: 'Your Google session expired. Click "Sign in with Google" and make sure to check the Google Drive permission box to resume syncing.'
                })
              : tr(lang, {
                  ru: 'Сейчас откроется браузер. При входе обязательно поставьте галочку доступа к Google Диску — без неё не будет синхронизации.',
                  uk: 'Зараз відкриється браузер. Під час входу обовʼязково поставте галочку доступу до Google Диска — без неї не працюватиме синхронізація.',
                  en: 'Your browser will open. During sign-in, please check the Google Drive access box — cloud sync will not work without it.'
                })}
          </span>
        </div>

        <div
          className="empty-state-box"
          style={{ gap: 6, padding: 12, marginTop: 10, textAlign: 'left', alignItems: 'flex-start' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 13, color: 'var(--ink-primary)' }}>
            <ShieldCheck size={15} style={{ color: 'var(--lime)', flexShrink: 0 }} />
            <span>
              {tr(lang, {
                ru: 'Ваши данные в безопасности',
                uk: 'Ваші дані в безпеці',
                en: 'Your data is safe'
              })}
            </span>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', lineHeight: 1.48 }}>
            {tr(lang, {
              ru: 'Доступ к Google Диску нужен только для синхронизации настроек, сборок, скинов, плащей и серверов. Лаунчер не видит, не читает и не меняет ваши личные файлы, фото или документы. Отвязать аккаунт можно в любой момент.',
              uk: 'Доступ до Google Диска потрібен лише для синхронізації налаштувань, збірок, скінів, плащів і серверів. Лаунчер не бачить, не читає та не змінює ваші особисті файли, фото чи документи. Відвʼязати акаунт можна будь-коли.',
              en: 'Google Drive access is only used to sync your settings, instances, skins, capes, and servers. Reit cannot view, read, or modify your personal files, photos, or documents. You can unlink your account anytime.'
            })}
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            {tr(lang, { ru: 'Закрыть', uk: 'Закрити', en: 'Close' })}
          </button>
          <button type="button" className="btn btn-primary" onClick={onConfirm} disabled={busy}>
            <LogIn size={14} />
            <span>
              {busy
                ? '…'
                : tr(lang, {
                    ru: 'Войти через Google',
                    uk: 'Увійти через Google',
                    en: 'Sign in with Google'
                  })}
            </span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
