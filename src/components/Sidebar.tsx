import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronUp,
  Coins,
  Globe,
  Home,
  Layers,
  MessageSquare,
  Palette,
  Plus,
  Settings,
  Shield,
  Sparkles,
  Terminal,
  Ticket,
  Trophy,
  User,
  UserCheck,
  X
} from 'lucide-react';
import { LanguageCode, LauncherAccount, NavTab, ReeIdProfile, SavedReeAccount } from '../types/launcher';
import { t, tr } from '../lib/i18n';
import { SkinHeadAvatar } from './SkinHeadAvatar';

interface SidebarProps {
  activeTab: NavTab;
  isOpen: boolean;
  lang: LanguageCode;
  instancesCount: number;
  serversCount: number;
  friendsCount?: number;
  friendsUnreadCount?: number;
  achievementsUnlocked?: number;
  achievementsTotal?: number;
  reeCoinsBalance?: number;
  logsCount: number;
  reeIdConnected: boolean;
  reeId?: ReeIdProfile | null;
  reeAccounts?: SavedReeAccount[];
  isOwnerAdmin?: boolean;
  activeAccount: LauncherAccount | undefined;
  onSwitchReeAccount?: (id: string) => void;
  onRemoveReeAccount?: (id: string) => void;
  onAddReeAccount?: () => void;
  onOpenMinecraftAccounts?: () => void;
  onSelectTab: (tab: NavTab) => void;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({
  activeTab,
  isOpen,
  lang,
  instancesCount,
  serversCount,
  friendsCount = 0,
  friendsUnreadCount = 0,
  achievementsUnlocked = 0,
  achievementsTotal: _achievementsTotal = 18,
  reeCoinsBalance = 0,
  logsCount,
  reeIdConnected,
  reeId = null,
  reeAccounts = [],
  isOwnerAdmin = false,
  activeAccount,
  onSwitchReeAccount,
  onRemoveReeAccount,
  onAddReeAccount,
  onOpenMinecraftAccounts,
  onSelectTab,
  onCloseMobile
}) => {
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const footerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!switcherOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (footerRef.current && !footerRef.current.contains(e.target as Node)) {
        setSwitcherOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [switcherOpen]);

  const navItems: { id: NavTab; label: string; icon: React.ReactNode; count?: number; isUnread?: boolean }[] = [
    { id: 'home', label: t(lang, 'navHome'), icon: <Home size={16} /> },
    {
      id: 'instances',
      label: t(lang, 'navInstances'),
      icon: <Layers size={16} />,
      count: instancesCount
    },
    { id: 'skins', label: t(lang, 'navSkins'), icon: <Palette size={16} /> },
    {
      id: 'servers',
      label: t(lang, 'navServers'),
      icon: <Globe size={16} />,
      count: serversCount > 0 ? serversCount : undefined
    },
    {
      id: 'friends',
      label: t(lang, 'navFriends'),
      icon: <MessageSquare size={16} />,
      count: friendsUnreadCount > 0 ? friendsUnreadCount : (friendsCount > 0 ? friendsCount : undefined),
      isUnread: friendsUnreadCount > 0
    },
    {
      id: 'achievements',
      label: t(lang, 'navAchievements'),
      icon: <Trophy size={16} />,
      count: achievementsUnlocked > 0 ? achievementsUnlocked : undefined
    },
    {
      id: 'coins',
      label: t(lang, 'navCoins'),
      icon: <Coins size={16} />,
      count: reeIdConnected && reeCoinsBalance > 0 ? reeCoinsBalance : undefined
    },
    {
      id: 'promos',
      label: tr(lang, { ru: 'Промокоды', uk: 'Промокоди', en: 'Promo Codes' }),
      icon: <Ticket size={16} />
    },
    ...(reeIdConnected
      ? [{ id: 'reeid_account' as NavTab, label: t(lang, 'navReeIdAccount'), icon: <UserCheck size={16} /> }]
      : [
          { id: 'reeid' as NavTab, label: t(lang, 'navReeId'), icon: <Sparkles size={16} /> },
          { id: 'accounts' as NavTab, label: t(lang, 'navAccounts'), icon: <User size={16} /> }
        ]),
    ...(isOwnerAdmin
      ? [
          {
            id: 'admin' as NavTab,
            label: t(lang, 'navAdmin'),
            icon: <Shield size={16} />
          }
        ]
      : []),
    {
      id: 'console',
      label: t(lang, 'navConsole'),
      icon: <Terminal size={16} />,
      count: logsCount > 0 ? logsCount : undefined
    },
    { id: 'settings', label: t(lang, 'navSettings'), icon: <Settings size={16} /> }
  ];

  const handleClick = (id: NavTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const accountKindLabel = reeIdConnected && reeId
    ? `${reeId.statusEmoji ? `${reeId.statusEmoji} ` : ''}@${reeId.username}`
    : !activeAccount
      ? t(lang, 'noAccountYet')
      : activeAccount.type === 'microsoft'
        ? 'Microsoft'
        : activeAccount.type === 'elyby'
          ? 'Ely.by'
          : t(lang, 'offlineTag');

  const currentAccountId = reeId?.accountKey || (reeId?.username ? reeId.username.toLowerCase() : '');

  return (
    <>
      <div
        className={`sidebar-overlay ${isOpen ? 'open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside className={`sidebar ${isOpen ? 'open' : ''}`} aria-label={t(lang, 'navSectionMain')}>
        <div>
          <div className="sidebar-group-label">{t(lang, 'navSectionMain')}</div>
          <nav className="nav-list">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeTab === item.id ? 'active' : ''}`}
                onClick={() => handleClick(item.id)}
              >
                <span className="nav-item-main">
                  {item.icon}
                  <span>{item.label}</span>
                </span>
                {item.count !== undefined && (
                  <span className={item.isUnread ? 'nav-unread-pill' : 'nav-count'}>
                    {item.isUnread ? `+${item.count}` : item.count}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>

        <div className="sidebar-footer" ref={footerRef} style={{ position: 'relative' }}>
          {/* Telegram-style Account Switcher Popover */}
          {switcherOpen && (
            <div className="tg-account-popover" role="menu">
              {reeIdConnected && reeId && (
                <>
                  <div className="tg-pop-header">
                    {reeId.avatarUrl ? (
                      <img src={reeId.avatarUrl} alt="" className="tg-pop-avatar-lg" />
                    ) : (
                      <span className="tg-pop-avatar-lg tg-pop-fallback">
                        {(reeId.displayName || reeId.username || 'R').slice(0, 1).toUpperCase()}
                      </span>
                    )}
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="tg-pop-name">{reeId.displayName || reeId.username}</div>
                      <button
                        type="button"
                        className="tg-pop-status-link"
                        onClick={() => {
                          setSwitcherOpen(false);
                          handleClick('reeid_account');
                        }}
                      >
                        {reeId.statusText
                          ? `${reeId.statusEmoji || '✨'} ${reeId.statusText}`
                          : tr(lang, { ru: 'Установить эмодзи-статус', uk: 'Встановити емодзі-статус', en: 'Set emoji status' })}
                      </button>
                    </div>
                  </div>
                  <div className="tg-pop-divider" />
                </>
              )}

              <div className="tg-pop-list">
                {reeAccounts.map((acc) => {
                  const isCurrent = Boolean(
                    reeIdConnected &&
                      (currentAccountId
                        ? acc.id === currentAccountId
                        : acc.username.toLowerCase() === (reeId?.username || '').toLowerCase())
                  );
                  const badgeCnt = new Set([...(acc.profile?.badges || []), ...(acc.profile?.grantedBadges || [])]).size;
                  return (
                    <div
                      key={acc.id}
                      className={`tg-pop-row ${isCurrent ? 'current' : ''}`}
                      onClick={() => {
                        if (!isCurrent) onSwitchReeAccount?.(acc.id);
                        setSwitcherOpen(false);
                        onCloseMobile();
                      }}
                    >
                      <span className={`tg-pop-ring ${isCurrent ? 'active' : ''}`}>
                        {acc.avatarUrl ? (
                          <img src={acc.avatarUrl} alt="" className="tg-pop-avatar-sm" />
                        ) : (
                          <span className="tg-pop-avatar-sm tg-pop-fallback-sm">
                            {(acc.displayName || acc.username || 'R').slice(0, 1).toUpperCase()}
                          </span>
                        )}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="tg-pop-row-name">{acc.displayName || acc.username}</div>
                        <div className="tg-pop-row-sub mono">@{acc.username}</div>
                      </div>
                      {badgeCnt > 0 && (
                        <span className={`tg-pop-pill ${isCurrent ? 'accent' : ''}`}>{badgeCnt}</span>
                      )}
                      {onRemoveReeAccount && (
                        <button
                          type="button"
                          className="tg-pop-del"
                          title={tr(lang, { ru: 'Удалить аккаунт Ree ID (3 подтверждения)', uk: 'Видалити акаунт Ree ID (3 підтвердження)', en: 'Delete Ree ID account (3 confirmations)' })}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSwitcherOpen(false);
                            onRemoveReeAccount(acc.id);
                          }}
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="tg-pop-divider" />
              <div className="tg-pop-actions">
                <button
                  type="button"
                  className="tg-pop-action-btn"
                  onClick={() => {
                    setSwitcherOpen(false);
                    if (onAddReeAccount) {
                      onAddReeAccount();
                      onCloseMobile();
                    } else {
                      handleClick('reeid');
                    }
                  }}
                >
                  <Plus size={14} style={{ color: 'var(--lime)' }} />
                  <span>{tr(lang, { ru: '+ Новый аккаунт Ree ID', uk: '+ Новий акаунт Ree ID', en: '+ Add Ree ID Account' })}</span>
                </button>
                <button
                  type="button"
                  className="tg-pop-action-btn"
                  onClick={() => {
                    setSwitcherOpen(false);
                    if (onOpenMinecraftAccounts) {
                      onOpenMinecraftAccounts();
                      onCloseMobile();
                    } else {
                      handleClick(reeIdConnected ? 'reeid_account' : 'accounts');
                    }
                  }}
                >
                  <User size={14} style={{ color: 'var(--violet-soft)' }} />
                  <span>
                    {activeAccount
                      ? `${tr(lang, { ru: 'Minecraft:', uk: 'Minecraft:', en: 'Minecraft:' })} ${activeAccount.username}`
                      : t(lang, 'addAccount')}
                  </span>
                </button>
              </div>
            </div>
          )}

          <div className="sidebar-support-card">
            <span className="sidebar-support-title">
              {tr(lang, {
                ru: 'Хочешь поддержать проект?',
                uk: 'Хочеш підтримати проєкт?',
                en: 'Support the project?'
              })}
            </span>
            <div className="sidebar-support-btns">
              <button
                type="button"
                className="support-donate-btn donatello"
                title="donatello.to/Seniiree"
                onClick={() => window.obsidianAPI?.system.openExternal('https://donatello.to/Seniiree')}
              >
                {/* Official Donatello blue circle brand emblem */}
                <span className="donate-brand-badge donatello-badge" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="11" fill="#3B6EB5" stroke="#2D5691" strokeWidth="1" />
                    <path
                      d="M7.6 6.7h4.9c3.6 0 6 2.15 6 5.3s-2.4 5.3-6 5.3H7.6V6.7zm3 2.55v5.5h1.85c1.9 0 3.05-1.1 3.05-2.75s-1.15-2.75-3.05-2.75H10.6z"
                      fill="#FFFFFF"
                    />
                  </svg>
                </span>
                <span>Donatello</span>
              </button>
              <button
                type="button"
                className="support-donate-btn dalink"
                title="dalink.to/sen1ireeshk0"
                onClick={() => window.obsidianAPI?.system.openExternal('https://dalink.to/sen1ireeshk0')}
              >
                {/* Official DaLink orange speech-shield + tilted dark chain link emblem */}
                <span className="donate-brand-badge dalink-badge" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M4.2 3.2h9.2l4.8 4.4v5.7l-4.2 4.3H8.5L5.2 21.4V17.6H4.2a1 1 0 0 1-1-1V4.2a1 1 0 0 1 1-1z"
                      fill="#FF9800"
                    />
                    <g transform="rotate(-45 10.8 10.6)" stroke="#141418" strokeWidth="2.1" strokeLinecap="round">
                      <rect x="4.5" y="8.2" width="6.2" height="4.8" rx="2.4" fill="none" />
                      <rect x="10.8" y="8.2" width="6.2" height="4.8" rx="2.4" fill="none" />
                      <line x1="9.2" y1="10.6" x2="12.3" y2="10.6" />
                    </g>
                  </svg>
                </span>
                <span>DaLink</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            className={`account-pill ${switcherOpen ? 'open' : ''}`}
            onClick={() => setSwitcherOpen((v) => !v)}
            aria-label={t(lang, 'navAccounts')}
          >
            {reeIdConnected && reeId?.avatarUrl ? (
              <img
                src={reeId.avatarUrl}
                alt=""
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '1.5px solid var(--violet-soft)',
                  flexShrink: 0
                }}
              />
            ) : (
              <SkinHeadAvatar
                skinDataUrl={activeAccount?.skinDataUrl}
                username={activeAccount?.username || reeId?.username || 'Steve'}
                size={30}
              />
            )}
            <span className="account-meta">
              <span className="account-name">
                {reeIdConnected && reeId ? reeId.displayName || reeId.username : activeAccount?.username || t(lang, 'addAccount')}
              </span>
              <span className="account-kind">{accountKindLabel}</span>
            </span>
            <ChevronUp
              size={14}
              style={{
                color: 'var(--ink-muted)',
                transform: switcherOpen ? 'rotate(180deg)' : 'rotate(0deg)',
                transition: 'transform 160ms ease',
                flexShrink: 0
              }}
            />
          </button>
        </div>
      </aside>
    </>
  );
});
