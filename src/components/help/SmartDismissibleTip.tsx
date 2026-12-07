import React from 'react';
import { Lightbulb, X } from 'lucide-react';
import { usePreferences } from '../../context/PreferencesContext';
import type { Lang } from '../../utils/i18n';
import { pick } from '../../utils/i18nText';

interface SmartDismissibleTipProps {
  tipId: string;
  text: string;
  lang: Lang;
  variant?: 'slate' | 'amber' | 'indigo';
  className?: string;
}

const VARIANT_STYLES: Record<'slate' | 'amber' | 'indigo', string> = {
  slate: 'bg-slate-50 border-slate-200/90 text-slate-600',
  amber: 'bg-amber-50 border-amber-200 text-amber-900',
  indigo: 'bg-indigo-50 border-indigo-200 text-indigo-900',
};

/**
 * Quiet inline contextual tip that stays helpful for newer users and can be
 * permanently dismissed with one tap so active daily users keep a clutter-free view.
 */
export const SmartDismissibleTip: React.FC<SmartDismissibleTipProps> = ({
  tipId,
  text,
  lang,
  variant = 'slate',
  className = '',
}) => {
  const { isTipDismissed, dismissTip } = usePreferences();

  if (isTipDismissed(tipId)) {
    return null;
  }

  return (
    <div
      className={`flex items-start justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] leading-relaxed ${VARIANT_STYLES[variant]} ${className}`}
    >
      <div className="flex items-start gap-1.5 min-w-0">
        <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
        <span className="font-medium">{text}</span>
      </div>
      <button
        type="button"
        onClick={() => dismissTip(tipId)}
        className="shrink-0 p-0.5 rounded-md opacity-70 hover:opacity-100 hover:bg-slate-200/70 transition-colors cursor-pointer"
        aria-label={pick('နားလည်ပြီ — ပိတ်မည်', 'Got it, hide this tip', lang)}
        title={pick('နားလည်ပြီ — ထပ်မပြတော့ပါ', 'Got it, do not show again', lang)}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
