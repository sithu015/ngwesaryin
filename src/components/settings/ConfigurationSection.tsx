import React, { useEffect, useState } from 'react';
import { Eye, Flame, FolderTree, Sliders, Target, Wallet } from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { db, safeSetDoc } from '../../lib/firebase';
import {
  formatMMK,
  type AmountDisplayMode,
  type SmartNumeralStyle,
  type SmartUnitMode,
} from '../../utils/formatters';
import { parseMyanmarNumber } from '../../utils/myanmarDigits';
import { safeGetItem, safeSetItem } from '../../utils/storage';
import { t, type Lang } from '../../utils/i18n';
import { AmountDisplaySelector } from './AmountDisplaySelector';
import { SettingsActionRow, SettingsCardGroup } from './SettingsPrimitives';

interface ConfigurationSectionProps {
  lang: Lang;
  amountDisplayMode: AmountDisplayMode;
  onSetAmountDisplayMode: (mode: AmountDisplayMode) => void;
  smartUnitMode?: SmartUnitMode;
  onSetSmartUnitMode?: (mode: SmartUnitMode) => void;
  smartNumeralStyle?: SmartNumeralStyle;
  onSetSmartNumeralStyle?: (style: SmartNumeralStyle) => void;
  onNavigateTab: (tab: string) => void;
}

export const ConfigurationSection: React.FC<ConfigurationSectionProps> = ({
  lang,
  amountDisplayMode,
  onSetAmountDisplayMode,
  smartUnitMode,
  onSetSmartUnitMode,
  smartNumeralStyle,
  onSetSmartNumeralStyle,
  onNavigateTab,
}) => {
  const { user } = useAuth();
  const [limitInput, setLimitInput] = useState<string>(() => {
    const saved = safeGetItem('ngwe_daily_spending_limit');
    return saved || '20000';
  });
  const [limitFeedback, setLimitFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!user?.uid) return;
    let cancelled = false;
    import('../../lib/postgresSyncBridge')
      .then(async ({ usePgCloud }) => {
        if (!usePgCloud()) return false;
        const { apiGetMe } = await import('../../lib/postgresApiClient');
        const { user: apiUser } = await apiGetMe();
        if (!cancelled && typeof apiUser.dailySpendingLimit === 'number') {
          setLimitInput(String(apiUser.dailySpendingLimit));
        }
        return true;
      })
      .then((handled) => {
        if (handled || cancelled) return;
        getDoc(doc(db, 'users', user.uid))
          .then((snap) => {
            if (cancelled) return;
            const val = snap.exists()
              ? (snap.data() as { dailySpendingLimit?: unknown }).dailySpendingLimit
              : undefined;
            if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
              setLimitInput(String(val));
            }
          })
          .catch(() => {});
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.uid]);

  const handleSaveLimit = () => {
    setLimitFeedback(null);
    const parsed = parseMyanmarNumber(limitInput);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setLimitFeedback({
        kind: 'err',
        text: t('settings.config.dailyLimitInvalid', lang),
      });
      return;
    }
    const cleanVal = Math.round(parsed);
    safeSetItem('ngwe_daily_spending_limit', String(cleanVal));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ngwe:daily-limit-changed', { detail: cleanVal }));
    }
    if (user?.uid) {
      safeSetDoc(
        doc(db, 'users', user.uid),
        { dailySpendingLimit: cleanVal },
        { merge: true },
      ).catch(() => {});
    }
    setLimitInput(String(cleanVal));
    setLimitFeedback({
      kind: 'ok',
      text: `${t('settings.config.dailyLimitSaved', lang)} (${formatMMK(cleanVal)})`,
    });
  };

  return (
    <div className="space-y-4">
      {/* 1. Amount Display Format (Lakh vs Full Kyats) */}
      <SettingsCardGroup
        icon={<Eye className="w-4 h-4" />}
        title={t('settings.config.amountFormatTitle', lang)}
        subtitle={t('settings.config.amountFormatDesc', lang)}
      >
        <AmountDisplaySelector
          lang={lang}
          amountDisplayMode={amountDisplayMode}
          onSetAmountDisplayMode={onSetAmountDisplayMode}
          smartUnitMode={smartUnitMode}
          onSetSmartUnitMode={onSetSmartUnitMode}
          smartNumeralStyle={smartNumeralStyle}
          onSetSmartNumeralStyle={onSetSmartNumeralStyle}
        />
      </SettingsCardGroup>

      {/* 2. Daily Spending Limit */}
      <SettingsCardGroup
        icon={<Flame className="w-4 h-4" />}
        title={t('settings.config.dailyLimitTitle', lang)}
        subtitle={t('settings.config.dailyLimitDesc', lang)}
      >
        <div className="space-y-2.5">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="settings-daily-limit-input"
              type="text"
              inputMode="numeric"
              value={limitInput}
              onChange={(e) => setLimitInput(e.target.value)}
              className="flex-1 min-h-11 px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              placeholder="20000"
            />
            <button
              type="button"
              id="settings-daily-limit-save"
              onClick={handleSaveLimit}
              className="min-h-11 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition-all cursor-pointer active:scale-95 shrink-0"
            >
              {t('common.save', lang)}
            </button>
          </div>
          {limitFeedback && (
            <p
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg border ${
                limitFeedback.kind === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border-rose-200'
              }`}
            >
              {limitFeedback.text}
            </p>
          )}
        </div>
      </SettingsCardGroup>

      {/* 3. Core Financial Configuration Shortcuts */}
      <SettingsCardGroup
        icon={<Sliders className="w-4 h-4" />}
        title={t('settings.config.setupShortcutsTitle', lang)}
        subtitle={t('settings.config.setupShortcutsDesc', lang)}
      >
        <div className="space-y-2">
          <SettingsActionRow
            id="settings-goto-wallets"
            icon={<Wallet className="w-4 h-4 text-emerald-600" />}
            title={t('settings.config.manageWallets', lang)}
            subtitle={t('settings.config.manageWalletsDesc', lang)}
            onClick={() => onNavigateTab('wallets')}
          />
          <SettingsActionRow
            id="settings-goto-categories"
            icon={<FolderTree className="w-4 h-4 text-indigo-600" />}
            title={t('settings.config.manageCategories', lang)}
            subtitle={t('settings.config.manageCategoriesDesc', lang)}
            onClick={() => onNavigateTab('categories')}
          />
          <SettingsActionRow
            id="settings-goto-budget"
            icon={<Target className="w-4 h-4 text-amber-600" />}
            title={t('settings.config.manageBudgets', lang)}
            subtitle={t('settings.config.manageBudgetsDesc', lang)}
            onClick={() => onNavigateTab('budget')}
          />
        </div>
      </SettingsCardGroup>
    </div>
  );
};
