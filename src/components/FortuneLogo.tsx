import React, { useId } from 'react';

export type LogoStyle = 'money_bag' | 'gold_ingot' | 'pixiu';

interface FortuneLogoProps {
  className?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  style?: LogoStyle;
  animate?: boolean;
}

/**
 * Auspicious Wealth & Prosperity Logo Component (လာဘ်ရွှင်စေသော ရွှေငွေထုပ် / တရုတ်ရွှေတုံး / ဖီချူး Logo)
 * Harmonized with the Jade Reserve medallion housing and fixed template gradient IDs.
 */
export const FortuneLogo: React.FC<FortuneLogoProps> = ({
  className = '',
  size = 'md',
  style = 'pixiu',
  animate = false,
}) => {
  const sizeMap = {
    sm: 'w-8 h-8',
    md: 'w-10 h-10',
    lg: 'w-12 h-12',
    xl: 'w-16 h-16',
  };

  const currentSizeClass = sizeMap[size] || sizeMap.md;

  // [v7.5.60 N2] Gradient IDs must be unique per instance: use backtick JSX
  // template literals so url(#<uid>-...) resolves cleanly across all mounted emblems.
  const uid = useId().replace(/:/g, '');

  return (
    <div
      className={`relative inline-flex items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 via-amber-500 to-amber-700 p-[2px] shadow-sm shadow-amber-500/20 ring-1 ring-amber-400/35 select-none ${currentSizeClass} ${className} ${
        animate ? 'hover:scale-105 transition-transform duration-300' : ''
      }`}
      title="ငွေစာရင်း - လာဘ်ရွှင်ငွေဝင်"
    >
      <div className="w-full h-full rounded-[14px] bg-gradient-to-b from-[#0E342B] via-[#0B2620] to-[#061814] flex items-center justify-center p-1 overflow-hidden relative shadow-inner">
        {/* Subtle jade + gold radial aura inside */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 30% 25%, rgba(254, 240, 138, 0.22), rgba(16, 185, 129, 0.08) 55%, rgba(0, 0, 0, 0.35) 100%)',
          }}
        />

        {style === 'money_bag' && (
          <svg
            viewBox="0 0 48 48"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full drop-shadow-sm relative z-10"
          >
            <path
              d="M12 24C12 18 17 18 20 18H28C31 18 36 18 36 24C36 34 33 42 24 42C15 42 12 34 12 24Z"
              fill={`url(#${uid}-goldGradient)`}
              stroke="#FDE047"
              strokeWidth="1.5"
            />
            <path
              d="M19 18C17 14 16 11 18 9C20 7 22 9 24 10C26 9 28 7 30 9C32 11 31 14 29 18"
              fill={`url(#${uid}-goldLightGradient)`}
              stroke="#FDE047"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <rect x="18" y="17" width="12" height="3" rx="1.5" fill="#DC2626" stroke="#991B1B" strokeWidth="0.5" />
            <circle cx="24" cy="18.5" r="2.5" fill="#EF4444" stroke="#FDE047" strokeWidth="0.8" />
            <path d="M22 20L20 25" stroke="#DC2626" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M26 20L28 25" stroke="#DC2626" strokeWidth="1.5" strokeLinecap="round" />

            <circle cx="24" cy="29" r="6" fill="#FEF08A" stroke="#CA8A04" strokeWidth="1" />
            <rect x="22" y="27" width="4" height="4" rx="0.5" fill="#0B2620" stroke="#A16207" strokeWidth="0.8" />

            <path d="M17 22L18.5 25L20 22L18.5 19Z" fill="#FFFFFF" opacity="0.9" />

            <defs>
              <linearGradient id={`${uid}-goldGradient`} x1="24" y1="18" x2="24" y2="42" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FACC15" />
                <stop offset="0.5" stopColor="#EAB308" />
                <stop offset="1" stopColor="#CA8A04" />
              </linearGradient>
              <linearGradient id={`${uid}-goldLightGradient`} x1="24" y1="7" x2="24" y2="18" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FEF08A" />
                <stop offset="1" stopColor="#EAB308" />
              </linearGradient>
            </defs>
          </svg>
        )}

        {style === 'gold_ingot' && (
          <svg
            viewBox="0 0 48 48"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full drop-shadow-sm relative z-10"
          >
            <path
              d="M7 21C6 27 10 38 24 38C38 38 42 27 41 21C39 24 33 28 24 28C15 28 9 24 7 21Z"
              fill={`url(#${uid}-ingotBaseGrad)`}
              stroke="#FDE047"
              strokeWidth="1.5"
            />
            <ellipse
              cx="24"
              cy="21"
              rx="17"
              ry="7"
              fill={`url(#${uid}-ingotTopGrad)`}
              stroke="#FDE047"
              strokeWidth="1.5"
            />
            <ellipse
              cx="24"
              cy="18"
              rx="9"
              ry="4.5"
              fill={`url(#${uid}-ingotCrownGrad)`}
              stroke="#FEF08A"
              strokeWidth="1"
            />
            <rect x="22.5" y="16.5" width="3" height="3" rx="0.5" fill="#CA8A04" />

            <path d="M12 16L13 18L14 16L13 14Z" fill="#FFF" opacity="0.9" />
            <path d="M35 15L36 17L37 15L36 13Z" fill="#FFF" opacity="0.9" />

            <defs>
              <linearGradient id={`${uid}-ingotBaseGrad`} x1="24" y1="21" x2="24" y2="38" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FACC15" />
                <stop offset="0.6" stopColor="#CA8A04" />
                <stop offset="1" stopColor="#854D0E" />
              </linearGradient>
              <linearGradient id={`${uid}-ingotTopGrad`} x1="24" y1="14" x2="24" y2="28" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FEF08A" />
                <stop offset="0.5" stopColor="#EAB308" />
                <stop offset="1" stopColor="#CA8A04" />
              </linearGradient>
              <linearGradient id={`${uid}-ingotCrownGrad`} x1="24" y1="13" x2="24" y2="22" gradientUnits="userSpaceOnUse">
                <stop stopColor="#FFFFFF" />
                <stop offset="0.4" stopColor="#FEF08A" />
                <stop offset="1" stopColor="#EAB308" />
              </linearGradient>
            </defs>
          </svg>
        )}

        {style === 'pixiu' && (
          <svg
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full drop-shadow-md relative z-10"
          >
            <circle cx="50" cy="50" r="48" fill={`url(#${uid}-pixiuBgGrad)`} stroke="#CA8A04" strokeWidth="1.5" />
            <circle cx="50" cy="50" r="46.5" stroke="#FDE047" strokeWidth="0.5" strokeDasharray="1 1.5" opacity="0.6" />

            <path
              d="M38 28C32 24 26 21 28 15C32 17 38 22 41 28Z"
              fill={`url(#${uid}-pixiuGoldGrad2)`}
              stroke="#FDE047"
              strokeWidth="0.8"
            />
            <path
              d="M35 24C30 20 25 17 27 12C31 15 36 20 38 25Z"
              fill={`url(#${uid}-pixiuGoldGrad1)`}
              stroke="#FEF08A"
              strokeWidth="0.5"
            />

            <path
              d="M62 28C68 24 74 21 72 15C68 17 62 22 59 28Z"
              fill={`url(#${uid}-pixiuGoldGrad2)`}
              stroke="#FDE047"
              strokeWidth="0.8"
            />
            <path
              d="M65 24C70 20 75 17 73 12C69 15 64 20 62 25Z"
              fill={`url(#${uid}-pixiuGoldGrad1)`}
              stroke="#FEF08A"
              strokeWidth="0.5"
            />

            <path d="M46 14C44 9 46 7 48 8C49 10 48 12 47 14Z" fill="#FEF08A" stroke="#CA8A04" strokeWidth="0.6" />
            <path d="M54 14C56 9 54 7 52 8C51 10 52 12 53 14Z" fill="#FEF08A" stroke="#CA8A04" strokeWidth="0.6" />
            <path
              d="M42 18C42 13 46 11 50 11C54 11 58 13 58 18C58 23 55 26 50 26C45 26 42 23 42 18Z"
              fill={`url(#${uid}-pixiuGoldGrad1)`}
              stroke="#FDE047"
              strokeWidth="1"
            />
            <path d="M44 20C47 22 53 22 56 20C55 24 45 24 44 20Z" fill="#7F1D1D" stroke="#D97706" strokeWidth="0.6" />
            <path d="M45 20L46 22M55 20L54 22" stroke="#FFF" strokeWidth="0.8" strokeLinecap="round" />
            <circle cx="46" cy="16" r="1.8" fill="#451A03" stroke="#FDE047" strokeWidth="0.5" />
            <circle cx="46.3" cy="15.7" r="0.6" fill="#FFF" />
            <circle cx="54" cy="16" r="1.8" fill="#451A03" stroke="#FDE047" strokeWidth="0.5" />
            <circle cx="53.7" cy="15.7" r="0.6" fill="#FFF" />
            <path d="M40 19C37 21 35 20 36 18" stroke="#FEF08A" strokeWidth="0.8" strokeLinecap="round" />
            <path d="M60 19C63 21 65 20 64 18" stroke="#FEF08A" strokeWidth="0.8" strokeLinecap="round" />

            <ellipse cx="43" cy="29" rx="3.5" ry="2" fill="#EAB308" stroke="#78350F" strokeWidth="0.6" />
            <ellipse cx="57" cy="29" rx="3.5" ry="2" fill="#EAB308" stroke="#78350F" strokeWidth="0.6" />

            <circle cx="50" cy="52" r="23" fill={`url(#${uid}-coinGoldGrad)`} stroke="#FDE047" strokeWidth="1.5" />
            <circle cx="50" cy="52" r="20" stroke="#B45309" strokeWidth="0.8" />
            <circle cx="50" cy="52" r="18.5" stroke="#FEF08A" strokeWidth="0.5" strokeDasharray="1.5 1.5" />

            <rect x="43" y="45" width="14" height="14" fill="#0B2620" stroke="#FDE047" strokeWidth="1.2" rx="1" />
            <rect x="44.5" y="46.5" width="11" height="11" fill="#113B31" stroke="#B45309" strokeWidth="0.6" rx="0.5" />

            <polygon points="31,52 35,48 39,52 35,56" fill="#DC2626" stroke="#FEF08A" strokeWidth="0.6" />
            <polygon points="61,52 65,48 69,52 65,56" fill="#DC2626" stroke="#FEF08A" strokeWidth="0.6" />

            <path d="M41 38C45 36 55 36 59 38" stroke="#CA8A04" strokeWidth="0.8" strokeLinecap="round" />
            <path d="M41 66C45 68 55 68 59 66" stroke="#CA8A04" strokeWidth="0.8" strokeLinecap="round" />

            <path
              d="M20 71C30 63 38 78 50 78C62 78 70 63 80 71C72 84 62 88 50 88C38 88 28 84 20 71Z"
              fill={`url(#${uid}-pedestalGrad)`}
              stroke="#FDE047"
              strokeWidth="1.2"
            />

            <path d="M28 73C32 68 36 74 40 76C35 78 30 78 28 73Z" fill="#991B1B" stroke="#FDE047" strokeWidth="0.5" />
            <path d="M72 73C68 68 64 74 60 76C65 78 70 78 72 73Z" fill="#991B1B" stroke="#FDE047" strokeWidth="0.5" />
            <path d="M42 82C46 80 54 80 58 82C54 85 46 85 42 82Z" fill="#991B1B" stroke="#FEF08A" strokeWidth="0.5" />

            <circle cx="50" cy="78" r="4" fill="#FEF08A" stroke="#B45309" strokeWidth="0.8" />
            <circle cx="50" cy="78" r="1.8" fill="#DC2626" />
            <circle cx="50" cy="73" r="1.2" fill="#FACC15" />
            <circle cx="50" cy="83" r="1.2" fill="#FACC15" />
            <circle cx="45" cy="78" r="1.2" fill="#FACC15" />
            <circle cx="55" cy="78" r="1.2" fill="#FACC15" />

            <defs>
              <radialGradient id={`${uid}-pixiuBgGrad`} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#123D32" />
                <stop offset="70%" stopColor="#0B2620" />
                <stop offset="100%" stopColor="#051410" />
              </radialGradient>
              <linearGradient id={`${uid}-pixiuGoldGrad1`} x1="50" y1="10" x2="50" y2="30" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FEF08A" />
                <stop offset="50%" stopColor="#FACC15" />
                <stop offset="100%" stopColor="#CA8A04" />
              </linearGradient>
              <linearGradient id={`${uid}-pixiuGoldGrad2`} x1="50" y1="10" x2="50" y2="30" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#EAB308" />
                <stop offset="100%" stopColor="#854D0E" />
              </linearGradient>
              <linearGradient id={`${uid}-coinGoldGrad`} x1="50" y1="29" x2="50" y2="75" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FEF08A" />
                <stop offset="35%" stopColor="#EAB308" />
                <stop offset="70%" stopColor="#CA8A04" />
                <stop offset="100%" stopColor="#78350F" />
              </linearGradient>
              <linearGradient id={`${uid}-pedestalGrad`} x1="50" y1="65" x2="50" y2="90" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FACC15" />
                <stop offset="60%" stopColor="#CA8A04" />
                <stop offset="100%" stopColor="#78350F" />
              </linearGradient>
            </defs>
          </svg>
        )}
      </div>
    </div>
  );
};
