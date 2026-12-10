import React from 'react';
import {
  formatSmartMyanmarAmount,
  getSmartNumeralStyle,
  getSmartUnitMode,
  setSmartNumeralStyle,
  setSmartUnitMode,
  type AmountDisplayMode,
  type SmartNumeralStyle,
  type SmartUnitMode,
} from '../../utils/formatters';
import type { Lang } from '../../utils/i18n';
import { pick } from '../../utils/i18nText';

interface AmountDisplaySelectorProps {
  lang: Lang;
  amountDisplayMode: AmountDisplayMode;
  onSetAmountDisplayMode: (mode: AmountDisplayMode) => void;
  smartUnitMode?: SmartUnitMode;
  onSetSmartUnitMode?: (mode: SmartUnitMode) => void;
  smartNumeralStyle?: SmartNumeralStyle;
  onSetSmartNumeralStyle?: (style: SmartNumeralStyle) => void;
}

/**
 * Shared Lakh vs Full Kyat radio selector used in Configuration Settings,
 * with optional Smart Myanmar Hierarchical Unit sub-settings (သိန်း / သောင်း / ထောင် / ကျပ်).
 */
export const AmountDisplaySelector: React.FC<AmountDisplaySelectorProps> = ({
  lang,
  amountDisplayMode,
  onSetAmountDisplayMode,
  smartUnitMode,
  onSetSmartUnitMode,
  smartNumeralStyle,
  onSetSmartNumeralStyle,
}) => {
  const activeSmartMode = smartUnitMode ?? getSmartUnitMode();
  const activeNumerals = smartNumeralStyle ?? getSmartNumeralStyle();

  const handleSelectSmartMode = (next: SmartUnitMode) => {
    if (onSetSmartUnitMode) onSetSmartUnitMode(next);
    else setSmartUnitMode(next);
  };

  const handleSelectNumerals = (next: SmartNumeralStyle) => {
    if (onSetSmartNumeralStyle) onSetSmartNumeralStyle(next);
    else setSmartNumeralStyle(next);
  };

  const smartOptions: Array<{ id: SmartUnitMode; title: string; desc: string }> = [
    {
      id: 'off',
      title: pick('မူရင်း (သိန်းတစ်မျိုးတည်း)', 'Classic (Lakhs only)', lang),
      desc: pick('ဥပမာ: 0.45 သိန်း · 0.035 သိန်း', 'e.g. 0.45 L · 0.035 L', lang),
    },
    {
      id: 'decimal',
      title: pick('အဆင့်လိုက် ဒသမ (သိန်း / သောင်း / ထောင်)', 'Smart Units (Decimal)', lang),
      desc: pick(
        `ဥပမာ: ${formatSmartMyanmarAmount(45000, { lang, subStyle: 'decimal', numerals: activeNumerals })} · ${formatSmartMyanmarAmount(3500, { lang, subStyle: 'decimal', numerals: activeNumerals })}`,
        `e.g. ${formatSmartMyanmarAmount(45000, { lang, subStyle: 'decimal', numerals: activeNumerals })} · ${formatSmartMyanmarAmount(3500, { lang, subStyle: 'decimal', numerals: activeNumerals })}`,
        lang,
      ),
    },
    {
      id: 'split',
      title: pick('အဆင့်လိုက် ယူနစ်ခွဲ (သိန်း / သောင်း / ထောင်)', 'Smart Units (Split)', lang),
      desc: pick(
        `ဥပမာ: ${formatSmartMyanmarAmount(45000, { lang, subStyle: 'split', numerals: activeNumerals })} · ${formatSmartMyanmarAmount(3500, { lang, subStyle: 'split', numerals: activeNumerals })}`,
        `e.g. ${formatSmartMyanmarAmount(145000, { lang, subStyle: 'split', numerals: activeNumerals })} · ${formatSmartMyanmarAmount(3500, { lang, subStyle: 'split', numerals: activeNumerals })}`,
        lang,
      ),
    },
  ];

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
            {pick('အတိုချုံး ယူနစ်ဖြင့် ပြမယ်', 'Compact unit display', lang)}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5">
            {activeSmartMode === 'off'
              ? pick('ဥပမာ: 15.07502 သိန်း (သိန်း / သောင်း / ထောင် ရွေးနိုင်သည်)', 'e.g. 15.07502 lakh (or smart 10K / 1K units)', lang)
              : pick(
                  `ဥပမာ: ${formatSmartMyanmarAmount(1507502, { lang, subStyle: activeSmartMode, numerals: activeNumerals })} · ${formatSmartMyanmarAmount(45000, { lang, subStyle: activeSmartMode, numerals: activeNumerals })} · ${formatSmartMyanmarAmount(3500, { lang, subStyle: activeSmartMode, numerals: activeNumerals })}`,
                  `e.g. ${formatSmartMyanmarAmount(1507502, { lang, subStyle: activeSmartMode, numerals: activeNumerals })} · ${formatSmartMyanmarAmount(45000, { lang, subStyle: activeSmartMode, numerals: activeNumerals })} · ${formatSmartMyanmarAmount(3500, { lang, subStyle: activeSmartMode, numerals: activeNumerals })}`,
                  lang,
                )}
          </span>
        </span>
      </button>

      {amountDisplayMode === 'lakh' && (
        <div className="ml-3 pl-3 border-l-2 border-emerald-200 space-y-2 py-1">
          <div className="text-[11px] font-bold text-emerald-800">
            {pick(
              'အဆင့်လိုက် ယူနစ်ရွေးချယ်မှု (သိန်း › သောင်း › ထောင် › ကျပ်)',
              'Hierarchical Unit Formatting',
              lang,
            )}
          </div>
          <div className="grid grid-cols-1 gap-1.5" role="radiogroup" aria-label="Smart unit mode">
            {smartOptions.map((opt) => {
              const selected = activeSmartMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => handleSelectSmartMode(opt.id)}
                  className={`w-full min-h-11 px-3 py-2 rounded-lg border text-left transition-all cursor-pointer ${
                    selected
                      ? 'border-emerald-500 bg-emerald-50/80 text-emerald-950'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.title}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                </button>
              );
            })}
          </div>

          {activeSmartMode !== 'off' && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-semibold text-slate-600">
                {pick('ဂဏန်းဖော်မတ်', 'Numeral format', lang)}
              </span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
                <button
                  type="button"
                  onClick={() => handleSelectNumerals('latin')}
                  className={`min-h-8 px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                    activeNumerals === 'latin'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  0-9
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectNumerals('myanmar')}
                  className={`min-h-8 px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer transition-all ${
                    activeNumerals === 'myanmar'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ၀-၉
                </button>
              </div>
            </div>
          )}
        </div>
      )}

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
            {pick('ကျပ်ဂဏန်း အပြည့်အစုံ ပြမယ်', 'Full kyat numbers', lang)}
          </span>
          <span className="block text-[11px] text-slate-500 mt-0.5">
            {pick('ဥပမာ: 1,507,502 ကျပ်', 'e.g. 1,507,502 MMK', lang)}
          </span>
        </span>
      </button>
    </div>
  );
};
