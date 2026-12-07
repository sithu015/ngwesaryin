import React from 'react';
import { ChevronRight } from 'lucide-react';

interface SettingsCardGroupProps {
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  danger?: boolean;
}

/**
 * Grouped section card modeled on Mobbin Monarch/Origin settings anatomy:
 * clear section header + crisp 1-line subtitle + bordered inset container.
 */
export const SettingsCardGroup: React.FC<SettingsCardGroupProps> = ({
  icon,
  title,
  subtitle,
  badge,
  children,
  danger = false,
}) => (
  <section
    className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-2xs ${
      danger
        ? 'bg-rose-50/70 border-rose-200'
        : 'bg-white border-slate-200/90'
    }`}
  >
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <div
          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
            danger
              ? 'bg-rose-100 text-rose-700 border-rose-200'
              : 'bg-emerald-50 text-emerald-700 border-emerald-200/80'
          }`}
        >
          {icon}
        </div>
        <div className="min-w-0">
          <h3
            className={`text-sm font-bold leading-snug ${
              danger ? 'text-rose-800' : 'text-slate-900'
            }`}
          >
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {badge && <div className="shrink-0">{badge}</div>}
    </div>
    <div>{children}</div>
  </section>
);

interface SettingsActionRowProps {
  id?: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  rightBadge?: React.ReactNode;
  onClick: () => void;
  danger?: boolean;
}

/**
 * Scannable Origin-style action row: leading icon + bold title + 1-line helper + chevron.
 */
export const SettingsActionRow: React.FC<SettingsActionRowProps> = ({
  id,
  icon,
  title,
  subtitle,
  rightBadge,
  onClick,
  danger = false,
}) => (
  <button
    type="button"
    id={id}
    onClick={onClick}
    className={`w-full min-h-11 p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-all cursor-pointer active:scale-[0.99] ${
      danger
        ? 'bg-rose-50 hover:bg-rose-100/80 border-rose-200 text-rose-900'
        : 'bg-slate-50/80 hover:bg-slate-100 border-slate-200/90 text-slate-900'
    }`}
  >
    <div className="flex items-center gap-3 min-w-0">
      <div
        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
          danger
            ? 'bg-rose-100 text-rose-700'
            : 'bg-white text-slate-700 border border-slate-200'
        }`}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs sm:text-sm font-bold leading-snug truncate">
          {title}
        </div>
        <div className="text-[11px] text-slate-500 leading-snug truncate">
          {subtitle}
        </div>
      </div>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {rightBadge}
      <ChevronRight className="w-4 h-4 text-slate-400" />
    </div>
  </button>
);

interface SettingsToggleRowProps {
  id?: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  checked: boolean;
  onToggle: () => void;
}

/**
 * Unified toggle row with accessible 44px touch target & role="switch".
 */
export const SettingsToggleRow: React.FC<SettingsToggleRowProps> = ({
  id,
  icon,
  title,
  subtitle,
  checked,
  onToggle,
}) => (
  <div className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/90 flex items-center justify-between gap-3">
    <div className="flex items-center gap-3 min-w-0">
      <div className="w-8 h-8 rounded-lg bg-white text-slate-700 border border-slate-200 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
          {title}
        </div>
        <div className="text-[11px] text-slate-500 leading-snug mt-0.5">
          {subtitle}
        </div>
      </div>
    </div>
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className={`relative w-11 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
        checked ? 'bg-emerald-600' : 'bg-slate-300'
      }`}
    >
      <span
        className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
          checked ? 'left-[22px]' : 'left-0.5'
        }`}
      />
    </button>
  </div>
);
