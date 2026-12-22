import React from 'react';
import { Menu, Minus, Square, X } from 'lucide-react';
import { LanguageCode } from '../types/launcher';
import { isElectronEnv } from '../lib/bridge';
import { tr } from '../lib/i18n';
import { formatReeCoins } from '../lib/reeCoins';
import { ReitLogo } from './ReitLogo';

interface TitleBarProps {
  reeCoinsBalance: number;
  reeIdConnected?: boolean;
  lang: LanguageCode;
  onToggleSidebar: () => void;
  onOpenCoins: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = React.memo(({
  reeCoinsBalance,
  reeIdConnected = false,
  lang,
  onToggleSidebar,
  onOpenCoins
}) => {
  const inElectron = isElectronEnv();

  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label={tr(lang, { ru: 'Открыть меню', uk: 'Відкрити меню', en: 'Open menu' })}
          onClick={onToggleSidebar}
        >
          <Menu size={16} />
        </button>

        <div className="titlebar-brand">
          <ReitLogo size={20} />
          <span>Reit</span>
        </div>
      </div>

      <div className="titlebar-right">
        {reeIdConnected && (
          <button
            type="button"
            className="titlebar-coins-btn"
            onClick={onOpenCoins}
            aria-label="Ree Coins"
            title={tr(lang, { ru: 'Ree Коины — кликер и подарки', uk: 'Ree Коїни — клікер і подарунки', en: 'Ree Coins — clicker & gifts' })}
          >
            <img src="./coins/ree-coin-front.png" alt="R" className="titlebar-coin-icon" />
            <span className="tabular">{formatReeCoins(reeCoinsBalance)}</span>
            <span className="titlebar-coin-unit">{tr(lang, { ru: 'Ree Коинов', uk: 'Ree Коїнів', en: 'Ree Coins' })}</span>
          </button>
        )}

        {inElectron && (
          <div className="win-controls">
            <button
              type="button"
              className="win-btn"
              aria-label="Minimize"
              onClick={() => window.obsidianAPI?.window.minimize()}
            >
              <Minus size={14} />
            </button>
            <button
              type="button"
              className="win-btn"
              aria-label="Maximize"
              onClick={() => window.obsidianAPI?.window.maximize()}
            >
              <Square size={12} />
            </button>
            <button
              type="button"
              className="win-btn close"
              aria-label="Close"
              onClick={() => window.obsidianAPI?.window.close()}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
});
