import React from 'react';
import type { AmountDisplayMode } from '../../utils/formatters';
import type { Lang } from '../../utils/i18n';
import { pick } from '../../utils/i18nText';

interface AmountDisplaySelectorProps {
  lang: Lang;
  amountDisplayMode: AmountDisplayMode;
  onSetAmountDisplayMode: (mode: AmountDisplayMode) => void;
}

/**
 * Shared Lakh vs Full Kyat radio selector used in Configuration Settings.
 */
export const AmountDisplaySelector: React.FC<AmountDisplaySelectorProps> = ({
  lang,
  amountDisplayMode,
  onSetAmountDisplayMode,
}) => {
  return (
    <div
      className="space-y-2"
      role="radiogroup"
      aria-label={pick('ပမာဏ ပြပုံ', 'Amount display', lang)}
    >
      <button
        type="button"
        role="radio"
        aria-checked={amountDisplayMode === 'lakh'}
        onClick={() => onSetAmountDisplayMode('lakh')}
        className={`w-full min-h-11 p-3 rounded-xl border-2 text-left transition-all cursor-pointer active:scale-98 flex items-start gap-3 ${
          amountDisplayMode === 'lakh'
            ? 'border-emerald-500 bg-emerald-50/60 shadow-sm'
            : 'border-slate-200 hover:border-emerald-300 hover:bg-slate-50'
        }`}
      >
        <span
          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
            amountDisplayMode === 'lakh' ? 'border-emerald-600' : 'border-slate-300'
          }`}
        >
          {amountDisplayMode === 'lakh' && (
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
          )}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold text-sm text-slate-900">
            {pick('သိန်းဂဏန်း ဖြတ်မယ်', 'Show amounts in lakhs', lang)}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5">
            {pick('ဥပမာ: 15.07502 သိန်း', 'e.g. 15.07502 lakh', lang)}
          </span>
        </span>
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={amountDisplayMode === 'kyat'}
        onClick={() => onSetAmountDisplayMode('kyat')}
        className={`w-full min-h-11 p-3 rounded-xl border-2 text-left transition-all cursor-pointer active:scale-98 flex items-start gap-3 ${
          amountDisplayMode === 'kyat'
            ? 'border-emerald-500 bg-emerald-50/60 shadow-sm'
            : 'border-slate-200 hover:border-emerald-300 hover:bg-slate-50'
        }`}
      >
        <span
          className={`mt-0.5 w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
            amountDisplayMode === 'kyat' ? 'border-emerald-600' : 'border-slate-300'
          }`}
        >
          {amountDisplayMode === 'kyat' && (
            <span className="w-2 h-2 rounded-full bg-emerald-600" />
          )}
        </span>
        <span className="min-w-0">
          <span className="block font-semibold text-sm text-slate-900">
            {pick('သိန်းဂဏန်း မဖြတ်ဘူး', 'Show full kyat amounts', lang)}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5">
            {pick('ဥပမာ: 1,507,502 ကျပ်', 'e.g. 1,507,502 MMK', lang)}
          </span>
        </span>
      </button>
    </div>
  );
};
