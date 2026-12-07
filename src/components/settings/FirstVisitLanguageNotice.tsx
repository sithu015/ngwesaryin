import React from 'react';
import { Check, Globe, X } from 'lucide-react';
import { getLocaleMeta, t, type Lang } from '../../utils/i18n';

interface FirstVisitLanguageNoticeProps {
  visible: boolean;
  lang: Lang;
  langMode: 'auto' | 'manual';
  onOpenPicker: () => void;
  onDismiss: () => void;
}

/**
 * Unobtrusive Copilot-style top notice shown on first visit instead of blocking
 * startup with a full-screen language modal.
 */
export const FirstVisitLanguageNotice: React.FC<FirstVisitLanguageNoticeProps> = ({
  visible,
  lang,
  langMode,
  onOpenPicker,
  onDismiss,
}) => {
  if (!visible) return null;

  const meta = getLocaleMeta(lang);
  const modeLabel =
    langMode === 'auto'
      ? t('settings.detectedAutoBadge', lang)
      : t('settings.manualOverrideBadge', lang);

  return (
    <div
      id="first-visit-lang-notice"
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2.5 animate-fadeIn"
    >
      <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200/90 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shadow-2xs">
        <div className="flex items-center gap-2 min-w-0">
          <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
          <span className="text-xs font-semibold text-emerald-950 leading-snug">
            {meta.flag}{' '}
            {t('settings.firstVisitNotice', lang, meta.nativeLabel, modeLabel)}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            id="first-visit-lang-switch-btn"
            onClick={onOpenPicker}
            className="min-h-8 px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-bold transition-colors cursor-pointer"
          >
            {t('settings.firstVisitSwitch', lang)}
          </button>
          <button
            type="button"
            id="first-visit-lang-ok-btn"
            onClick={onDismiss}
            className="min-h-8 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Check className="w-3 h-3" />
            <span>{t('settings.firstVisitOk', lang)}</span>
          </button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('common.close', lang)}
            className="min-h-8 min-w-8 rounded-lg hover:bg-emerald-100 text-emerald-700 flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
