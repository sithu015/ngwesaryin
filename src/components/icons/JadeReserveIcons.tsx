import React, { useId } from 'react';
import type { FinancialHealthTier } from '../../utils/financialHealth';

export interface JadeIconProps {
  className?: string;
  active?: boolean;
  strokeWidth?: number;
}

export type JadeNavKey =
  | 'dashboard'
  | 'transactions'
  | 'budget'
  | 'reports'
  | 'wallets'
  | 'debts'
  | 'badges'
  | 'categories'
  | 'data_management'
  | 'settings'
  | 'education'
  | 'feedback'
  | 'plans'
  | 'vehicles'
  | 'shops'
  | 'compare'
  | string;

/**
 * Unified 2-layer Duotone Navigation Icon Family (24x24 grid, 1.75px/2.1px optical rounded strokes).
 * Combines a translucent tinted interior depth plane with crisp foreground strokes so inactive tabs
 * feel refined and active tabs come alive without harsh rainbow colors.
 */
export const JadeNavIcon: React.FC<{
  name: JadeNavKey;
  active?: boolean;
  className?: string;
}> = ({ name, active = false, className = 'w-4 h-4' }) => {
  const sw = active ? 2.05 : 1.75;
  const fillOp = active ? 0.28 : 0.14;
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className: `${className} transition-transform duration-200`,
    'aria-hidden': true as const,
  };

  switch (name) {
    case 'dashboard':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="8" height="10" rx="2.2" fill="currentColor" fillOpacity={active ? 0.34 : 0.16} stroke="currentColor" strokeWidth={sw} />
          <rect x="13" y="3" width="8" height="6" rx="2" fill="currentColor" fillOpacity={fillOp * 0.8} stroke="currentColor" strokeWidth={sw} />
          <rect x="13" y="11" width="8" height="10" rx="2.2" fill="currentColor" fillOpacity={fillOp} stroke="currentColor" strokeWidth={sw} />
          <rect x="3" y="15" width="8" height="6" rx="2" fill="currentColor" fillOpacity={fillOp * 0.8} stroke="currentColor" strokeWidth={sw} />
        </svg>
      );

    case 'transactions':
      return (
        <svg {...common}>
          <rect x="2.5" y="4" width="19" height="16" rx="4" fill="currentColor" fillOpacity={fillOp * 0.75} />
          <path d="M7.5 9.5h11m0 0-3-3m3 3-3 3" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M16.5 14.5h-11m0 0 3 3m-3-3 3-3" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'budget':
      return (
        <svg {...common}>
          <path d="M12 3a9 9 0 1 0 9 9h-9V3Z" fill="currentColor" fillOpacity={fillOp * 0.85} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M14.5 2.5A7.5 7.5 0 0 1 21.5 9.5h-7v-7Z" fill="currentColor" fillOpacity={active ? 0.45 : 0.25} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'reports':
    case 'analytics':
      return (
        <svg {...common}>
          <rect x="3" y="12" width="4.5" height="8" rx="1.5" fill="currentColor" fillOpacity={fillOp * 0.7} stroke="currentColor" strokeWidth={sw} />
          <rect x="9.75" y="4" width="4.5" height="16" rx="1.5" fill="currentColor" fillOpacity={active ? 0.36 : 0.22} stroke="currentColor" strokeWidth={sw} />
          <rect x="16.5" y="8" width="4.5" height="12" rx="1.5" fill="currentColor" fillOpacity={fillOp} stroke="currentColor" strokeWidth={sw} />
        </svg>
      );

    case 'wallets':
      return (
        <svg {...common}>
          <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H18a2 2 0 0 1 2 2v2H6.5A2.5 2.5 0 0 1 4 6.5Z" fill="currentColor" fillOpacity={fillOp * 1.2} />
          <rect x="3" y="6" width="18" height="14" rx="3" fill="currentColor" fillOpacity={fillOp * 0.75} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="M3 8.5V6a2.5 2.5 0 0 1 2.5-2.5H17A1.5 1.5 0 0 1 18.5 5v1" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <path d="M16 11.5h5v4h-5a2 2 0 0 1 0-4Z" fill="currentColor" fillOpacity={active ? 0.4 : 0.2} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <circle cx="17.25" cy="13.5" r="0.9" fill="currentColor" />
        </svg>
      );

    case 'debts':
      return (
        <svg {...common}>
          <circle cx="15" cy="9" r="5" fill="currentColor" fillOpacity={fillOp * 1.15} stroke="currentColor" strokeWidth={sw} />
          <circle cx="9.5" cy="14.5" r="5.5" fill="currentColor" fillOpacity={fillOp * 0.75} stroke="currentColor" strokeWidth={sw} />
          <path d="M9.5 12v5M7.8 13.7h3.4" stroke="currentColor" strokeWidth={sw * 0.9} strokeLinecap="round" />
        </svg>
      );

    case 'badges':
      return (
        <svg {...common}>
          <circle cx="12" cy="9.5" r="6" fill="currentColor" fillOpacity={fillOp * 1.1} stroke="currentColor" strokeWidth={sw} />
          <path d="m12 6.8.9 1.8 2 .3-1.45 1.4.35 2-1.8-.95-1.8.95.35-2L9.1 8.9l2-.3.9-1.8Z" fill="currentColor" fillOpacity={active ? 0.55 : 0.25} />
          <path d="m8.5 14.5-1.2 6.5 4.7-2.2 4.7 2.2-1.2-6.5" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );

    case 'categories':
      return (
        <svg {...common}>
          <path d="M12.5 3.5H6a2.5 2.5 0 0 0-2.5 2.5v6.5l8.2 8.2a2 2 0 0 0 2.83 0l6.17-6.17a2 2 0 0 0 0-2.83L12.5 3.5Z" fill="currentColor" fillOpacity={fillOp} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <circle cx="8.25" cy="8.25" r="1.4" fill="currentColor" />
        </svg>
      );

    case 'data_management':
      return (
        <svg {...common}>
          <ellipse cx="12" cy="6.5" rx="7.5" ry="3" fill="currentColor" fillOpacity={fillOp * 1.2} stroke="currentColor" strokeWidth={sw} />
          <path d="M4.5 6.5v11c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-11" fill="currentColor" fillOpacity={fillOp * 0.55} stroke="currentColor" strokeWidth={sw} />
          <path d="M4.5 12c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3" stroke="currentColor" strokeWidth={sw} />
        </svg>
      );

    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="7.5" fill="currentColor" fillOpacity={fillOp * 0.55} />
          <circle cx="12" cy="12" r="3" fill="currentColor" fillOpacity={fillOp} stroke="currentColor" strokeWidth={sw} />
          <path d="M12 2.5v2.2M12 19.3v2.2M4.93 4.93l1.55 1.55M17.52 17.52l1.55 1.55M2.5 12h2.2M19.3 12h2.2M4.93 19.07l1.55-1.55M17.52 6.48l1.55-1.55" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
        </svg>
      );

    case 'education':
      return (
        <svg {...common}>
          <path d="m12 4-9 4.5L12 13l9-4.5L12 4Z" fill="currentColor" fillOpacity={fillOp * 1.1} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="M6.5 10.5v5c0 1.8 2.5 3 5.5 3s5.5-1.2 5.5-3v-5" fill="currentColor" fillOpacity={fillOp * 0.5} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          <path d="M21 8.5v5.5" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
        </svg>
      );

    case 'feedback':
      return (
        <svg {...common}>
          <path d="M4 6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H9l-5 4V6Z" fill="currentColor" fillOpacity={fillOp} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <circle cx="9" cy="10" r="1" fill="currentColor" />
          <circle cx="12" cy="10" r="1" fill="currentColor" />
          <circle cx="15" cy="10" r="1" fill="currentColor" />
        </svg>
      );

    case 'plans':
      return (
        <svg {...common}>
          <path d="M3.5 17.5 5 7l5 4 2-6 2 6 5-4 1.5 10.5H3.5Z" fill="currentColor" fillOpacity={fillOp * 1.25} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="M4.5 20.5h15" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
        </svg>
      );

    case 'vehicles':
      return (
        <svg {...common}>
          <path d="M5.5 10.5 7.4 6a2 2 0 0 1 1.85-1.25h5.5A2 2 0 0 1 16.6 6l1.9 4.5H5.5Z" fill="currentColor" fillOpacity={fillOp * 1.15} />
          <rect x="3" y="10.5" width="18" height="6.5" rx="2.2" fill="currentColor" fillOpacity={fillOp * 0.8} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="M5.5 10.5 7.2 6.2A2 2 0 0 1 9.05 5h5.9a2 2 0 0 1 1.85 1.2l1.7 4.3" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <circle cx="7" cy="18.25" r="1.75" fill="currentColor" fillOpacity={0.35} stroke="currentColor" strokeWidth={sw * 0.9} />
          <circle cx="17" cy="18.25" r="1.75" fill="currentColor" fillOpacity={0.35} stroke="currentColor" strokeWidth={sw * 0.9} />
        </svg>
      );

    case 'shops':
      return (
        <svg {...common}>
          <path d="M3.5 9 5 4.5h14L20.5 9a2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-2 0Z" fill="currentColor" fillOpacity={fillOp * 1.2} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="M5 10.5v8.5a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-8.5" fill="currentColor" fillOpacity={fillOp * 0.55} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <rect x="9.5" y="14" width="5" height="6.5" rx="1" stroke="currentColor" strokeWidth={sw * 0.9} />
        </svg>
      );

    case 'compare':
    default:
      return (
        <svg {...common}>
          <path d="M12 4v16M7.5 20h9" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <path d="m4.5 7.5 15-2" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <path d="m6.5 7.2-2.5 5.3a2.7 2.7 0 0 0 5 0l-2.5-5.3ZM17.5 5.8 15 11.1a2.7 2.7 0 0 0 5 0l-2.5-5.3Z" fill="currentColor" fillOpacity={fillOp * 1.1} stroke="currentColor" strokeWidth={sw * 0.9} strokeLinejoin="round" />
        </svg>
      );
  }
};

/**
 * Tactile Duotone Wallet Type Icons for Wallet Cards & WalletModal selector.
 */
export const JadeWalletIcon: React.FC<{
  iconKey: string;
  className?: string;
}> = ({ iconKey, className = 'w-5 h-5' }) => {
  const sw = 1.85;
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className,
    'aria-hidden': true as const,
  };

  switch (iconKey) {
    case 'bank':
    case 'landmark':
      return (
        <svg {...common}>
          <path d="m12 3 8.5 5h-17L12 3Z" fill="currentColor" fillOpacity={0.28} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="M6 10.5v6.5M10 10.5v6.5M14 10.5v6.5M18 10.5v6.5" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <rect x="3.5" y="17.5" width="17" height="3" rx="1" fill="currentColor" fillOpacity={0.22} stroke="currentColor" strokeWidth={sw} />
        </svg>
      );
    case 'card':
      return (
        <svg {...common}>
          <rect x="2.5" y="5" width="19" height="14" rx="3" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={sw} />
          <path d="M2.5 9.5h19" stroke="currentColor" strokeWidth={sw} />
          <rect x="6" y="13.5" width="4.5" height="2.2" rx="0.8" fill="currentColor" fillOpacity={0.5} />
        </svg>
      );
    case 'mobile':
      return (
        <svg {...common}>
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={sw} />
          <path d="M10 5.5h4" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <circle cx="12" cy="17.75" r="1" fill="currentColor" />
        </svg>
      );
    case 'cash':
    case 'dollar':
      return (
        <svg {...common}>
          <rect x="2.5" y="6" width="19" height="12" rx="2.5" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={sw} />
          <circle cx="12" cy="12" r="3" fill="currentColor" fillOpacity={0.28} stroke="currentColor" strokeWidth={sw} />
          <path d="M6 9.5v5M18 9.5v5" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" />
        </svg>
      );
    case 'piggy':
      return (
        <svg {...common}>
          <path d="M19 12c0 3.31-3.13 6-7 6-1.08 0-2.1-.21-3-.58L6.5 19v-3.2A5.5 5.5 0 0 1 5 12c0-3.31 3.13-6 7-6 3.87 0 7 2.69 7 6Z" fill="currentColor" fillOpacity={0.2} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="M10.5 8.5h3" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" />
          <circle cx="15" cy="10.8" r="0.9" fill="currentColor" />
        </svg>
      );
    case 'globe':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={sw} />
          <ellipse cx="12" cy="12" rx="4" ry="9" stroke="currentColor" strokeWidth={1.5} />
          <path d="M3.5 12h17" stroke="currentColor" strokeWidth={1.5} />
        </svg>
      );
    case 'shield':
      return (
        <svg {...common}>
          <path d="M12 3 4.5 6.5v5.3c0 4.6 3.2 8.1 7.5 9.4 4.3-1.3 7.5-4.8 7.5-9.4V6.5L12 3Z" fill="currentColor" fillOpacity={0.2} stroke="currentColor" strokeWidth={sw} strokeLinejoin="round" />
          <path d="m9 12.2 2 2 4-4.2" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'wallet':
    default:
      return <JadeNavIcon name="wallets" active className={className} />;
  }
};

/**
 * Lively Tier Emblems replacing Unicode emojis across Hero badge, FinancialHealthCard, & HealthModal.
 */
export const JadeHealthIcon: React.FC<{
  tier: FinancialHealthTier | 'no_data';
  className?: string;
}> = ({ tier, className = 'w-5 h-5' }) => {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    xmlns: 'http://www.w3.org/2000/svg',
    className,
    'aria-hidden': true as const,
  };

  switch (tier) {
    case 'super_surplus':
      return (
        <svg {...common}>
          <path d="M6.5 4h11L21 9.5 12 20.5 3 9.5 6.5 4Z" fill="currentColor" fillOpacity={0.24} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M3 9.5h18M9 4l-1.5 5.5L12 20.5l4.5-11L15 4" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    case 'perfect':
      return (
        <svg {...common}>
          <path d="M12 2.8 4.5 6.2v5.4c0 4.6 3.2 8.2 7.5 9.6 4.3-1.4 7.5-5 7.5-9.6V6.2L12 2.8Z" fill="currentColor" fillOpacity={0.24} stroke="currentColor" strokeWidth="1.85" strokeLinejoin="round" />
          <path d="m8.8 12.2 2.2 2.2 4.3-4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'good':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth="1.8" />
          <path d="m7.5 14.5 3.2-3.2 2.5 2.4 3.8-4.2" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M14.5 9.5H17V12" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'moderate':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth="1.8" />
          <path d="M12 12l3.8-3.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="12" cy="12" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'caution':
      return (
        <svg {...common}>
          <path d="M12 3.5 2.8 19.5h18.4L12 3.5Z" fill="currentColor" fillOpacity={0.2} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M12 9.5v4.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="16.8" r="1" fill="currentColor" />
        </svg>
      );
    case 'critical':
    case 'negative':
      return (
        <svg {...common}>
          <path d="M8.5 3h7L21 8.5v7L15.5 21h-7L3 15.5v-7L8.5 3Z" fill="currentColor" fillOpacity={0.24} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M12 8v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="12" cy="16.2" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'no_data':
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth="1.75" />
          <path d="m14.8 9.2-1.8 4.4-4.4 1.8 1.8-4.4 4.4-1.8Z" fill="currentColor" fillOpacity={0.35} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
  }
};

/**
 * Achievement Medallion SVG Pack for BadgesView (replaces plain OS emojis).
 */
export const JadeBadgeEmblem: React.FC<{
  badgeId: string;
  unlocked: boolean;
  className?: string;
}> = ({ badgeId, unlocked, className = 'w-6 h-6' }) => {
  const uid = useId().replace(/:/g, '');
  const colorCls = unlocked ? 'text-emerald-600' : 'text-slate-400';
  const fillOp = unlocked ? 0.24 : 0.1;
  const sw = 1.8;

  const glyph = () => {
    switch (badgeId) {
      case 'streak_3':
      case 'streak_7':
      case 'streak_30':
        return (
          <>
            <path d="M12.5 3.5c.8 3.2 4 4.7 4 8.5a4.5 4.5 0 1 1-9 0c0-1.9.9-3.6 2.2-4.8.2 1.6 1 2.4 1.8 2.6-.4-1.8.2-4.4 1-6.3Z" fill={unlocked ? `url(#${uid}-gold)` : 'currentColor'} fillOpacity={unlocked ? 0.9 : 0.18} stroke={unlocked ? '#B45309' : 'currentColor'} strokeWidth={sw} strokeLinejoin="round" />
          </>
        );
      case 'wallet_pro':
        return <JadeNavIcon name="wallets" active={unlocked} className="w-full h-full" />;
      case 'budget_planner':
        return <JadeNavIcon name="budget" active={unlocked} className="w-full h-full" />;
      case 'debt_cleared':
        return <JadeHealthIcon tier="perfect" className="w-full h-full" />;
      case 'privacy_guardian':
        return <JadeWalletIcon iconKey="shield" className="w-full h-full" />;
      case 'fifty_records':
      case 'ten_records':
        return (
          <>
            <circle cx="12" cy="9.5" r="5.5" fill={unlocked ? `url(#${uid}-gold)` : 'currentColor'} fillOpacity={unlocked ? 0.85 : fillOp} stroke={unlocked ? '#B45309' : 'currentColor'} strokeWidth={sw} />
            <path d="m9 14.3-1 6.2 4-2 4 2-1-6.2" stroke={unlocked ? '#059669' : 'currentColor'} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" />
          </>
        );
      case 'first_record':
      default:
        return (
          <>
            <path d="M12 3.5 14.3 9l5.7.5-4.3 3.7 1.3 5.6L12 15.8l-5 3 1.3-5.6L4 9.5 9.7 9 12 3.5Z" fill={unlocked ? `url(#${uid}-gold)` : 'currentColor'} fillOpacity={unlocked ? 0.88 : fillOp} stroke={unlocked ? '#B45309' : 'currentColor'} strokeWidth={sw} strokeLinejoin="round" />
          </>
        );
    }
  };

  if (['wallet_pro', 'budget_planner', 'debt_cleared', 'privacy_guardian'].includes(badgeId)) {
    return <span className={`inline-flex items-center justify-center ${colorCls} ${className}`}>{glyph()}</span>;
  }

  return (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={`${colorCls} ${className}`} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-gold`} x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FEF08A" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#D97706" />
        </linearGradient>
      </defs>
      {glyph()}
    </svg>
  );
};

export const JadeCalendarEmblem: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="3" y="4.5" width="18" height="16.5" rx="3" fill="currentColor" fillOpacity={0.14} stroke="currentColor" strokeWidth="1.8" />
    <path d="M3 9.5h18" stroke="currentColor" strokeWidth="1.8" />
    <path d="M8 2.8v3.2M16 2.8v3.2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <rect x="7" y="13" width="3" height="2.6" rx="0.6" fill="currentColor" fillOpacity={0.65} />
    <rect x="12" y="13" width="3" height="2.6" rx="0.6" fill="currentColor" fillOpacity={0.35} />
  </svg>
);

export const JadeStreakFlame: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-fl`} x1="12" y1="3" x2="12" y2="21" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#EA580C" />
        </linearGradient>
      </defs>
      <path d="M12.6 2.8c.9 3.4 4.4 5 4.4 9.2a5 5 0 1 1-10 0c0-2.1 1-3.9 2.4-5.2.3 1.7 1.1 2.7 2 2.9-.4-2 .3-4.8 1.2-6.9Z" fill={`url(#${uid}-fl)`} stroke="#B45309" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M12 13.5c1 1.2 1.8 2 1.8 3.2a1.8 1.8 0 1 1-3.6 0c0-1.1.8-2 1.8-3.2Z" fill="#FEF9C3" />
    </svg>
  );
};

export const JadeTrophyEmblem: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <path d="M6.5 4.5h11v4.5a5.5 5.5 0 0 1-11 0V4.5Z" fill="#F59E0B" fillOpacity={0.28} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    <path d="M6.5 6H4a1.5 1.5 0 0 0-1.5 1.5v1A3 3 0 0 0 5.5 11.5h1M17.5 6H20a1.5 1.5 0 0 1 1.5 1.5v1a3 3 0 0 1-3 3h-1" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <path d="M12 14.5V19M8.5 19.5h7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

export const JadeQuickBolt: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <path d="M13.2 2.8 5.5 13h5.7l-1 8.2L18.5 11h-5.8l.5-8.2Z" fill="#10B981" fillOpacity={0.25} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
  </svg>
);

/**
 * Clean Bakkt/Revolut-inspired Duotone Empty-State Pedestal Art for empty ledger/wallet/debt views.
 */
export const JadeEmptyStateArt: React.FC<{
  variant?: 'records' | 'wallets' | 'debts' | 'calendar';
  className?: string;
}> = ({ variant = 'records', className = 'w-20 h-20' }) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 88 88" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}-mint`} x1="20" y1="16" x2="68" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#34D399" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#059669" stopOpacity="0.1" />
        </linearGradient>
      </defs>
      <circle cx="44" cy="48" r="30" fill={`url(#${uid}-mint)`} />
      <ellipse cx="44" cy="70" rx="22" ry="4" fill="#059669" fillOpacity="0.12" />
      {variant === 'wallets' ? (
        <>
          <rect x="22" y="30" width="44" height="30" rx="6" fill="var(--ngwe-surface, #FFFFFF)" stroke="#059669" strokeWidth="2" />
          <path d="M22 36v-4a4 4 0 0 1 4-4h32a3 3 0 0 1 3 3v3" stroke="#059669" strokeWidth="2" />
          <path d="M52 42h14v8H52a4 4 0 0 1 0-8Z" fill="#E6F4EE" stroke="#059669" strokeWidth="2" />
          <circle cx="54" cy="46" r="1.6" fill="#059669" />
        </>
      ) : (
        <>
          <rect x="27" y="21" width="34" height="44" rx="5" fill="var(--ngwe-surface, #FFFFFF)" stroke="#059669" strokeWidth="2" />
          <path d="M34 33h20M34 41h14M34 49h10" stroke="#94A3B8" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="58" cy="56" r="10" fill="#0B2620" stroke="#34D399" strokeWidth="2" />
          <path d="M58 52v8M54 56h8" stroke="#34D399" strokeWidth="2" strokeLinecap="round" />
        </>
      )}
      <circle cx="21" cy="26" r="2.2" fill="#34D399" fillOpacity="0.6" />
      <circle cx="69" cy="28" r="1.8" fill="#F59E0B" fillOpacity="0.7" />
    </svg>
  );
};
