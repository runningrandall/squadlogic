import type { HTMLAttributes } from 'react';

export interface BrandMarkProps extends HTMLAttributes<HTMLSpanElement> {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'default' | 'inverted' | 'light' | 'dark';
  showWordmark?: boolean;
}

const ICON_SIZES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'h-7 w-7',
  md: 'h-8 w-8',
  lg: 'h-10 w-10',
};

const TEXT_SIZES: Record<NonNullable<BrandMarkProps['size']>, string> = {
  sm: 'text-base',
  md: 'text-lg',
  lg: 'text-2xl',
};

export function BrandMark({
  size = 'md',
  variant = 'default',
  showWordmark = true,
  className = '',
  ...props
}: BrandMarkProps) {
  const isDarkSurface = variant === 'inverted' || variant === 'dark';

  return (
    <span
      data-sl-brand-mark="true"
      className={`inline-flex items-center gap-2.5 select-none ${className}`.trim()}
      {...props}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={`${ICON_SIZES[size]} shrink-0`}
      >
        <path
          d="M32 4L54 12.5V30.5C54 44.8 44.7 55.6 32 60C19.3 55.6 10 44.8 10 30.5V12.5L32 4Z"
          fill="#1B5E3F"
          stroke={isDarkSurface ? '#34A874' : '#144730'}
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path
          d="M15.5 39.5L26.5 22L33.5 31.5L39.5 24.5L48.5 39.5C45.2 46.8 39.4 51.9 32 54.5C24.6 51.9 18.8 46.8 15.5 39.5Z"
          fill="#F6F5F1"
        />
        <path
          d="M26.5 22L33.5 31.5L31 35L24.5 28.5L26.5 22Z"
          fill="#D5D2C8"
        />
        <path
          d="M22 46.5C24.5 43.2 38.5 43 39.5 39.2C40.4 35.8 25.5 36.2 26.8 32.5C27.8 29.5 34.8 28.2 39.2 24.8"
          stroke="#C24A27"
          strokeWidth="3.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle
          cx="39.5"
          cy="24.5"
          r="2.6"
          fill="#C24A27"
          stroke="#F6F5F1"
          strokeWidth="1.2"
        />
      </svg>

      {showWordmark && (
        <span
          className={`font-display font-bold tracking-tight leading-none ${TEXT_SIZES[size]}`}
        >
          <span
            className={
              isDarkSurface
                ? 'text-[#F4F3EE]'
                : variant === 'light'
                  ? 'text-[#181A1B]'
                  : 'text-[var(--sl-ink)]'
            }
          >
            Squad
          </span>
          <span
            className={
              isDarkSurface
                ? 'text-[#EF7B56]'
                : variant === 'light'
                  ? 'text-[#1B5E3F]'
                  : 'text-[var(--sl-pine)]'
            }
          >
            Logic
          </span>
        </span>
      )}
    </span>
  );
}
