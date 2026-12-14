import { forwardRef, type ButtonHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--sl-pine)] text-[var(--sl-on-pine)] hover:bg-[var(--sl-pine-hover)] border border-transparent shadow-xs',
  accent:
    'bg-[var(--sl-sandstone)] text-[var(--sl-on-sandstone)] hover:bg-[var(--sl-sandstone-hover)] border border-transparent shadow-xs',
  secondary:
    'bg-[var(--sl-surface)] text-[var(--sl-ink)] border border-[var(--sl-border-strong)] hover:bg-[var(--sl-surface-subtle)]',
  ghost:
    'bg-transparent text-[var(--sl-ink)] border border-transparent hover:bg-[var(--sl-surface-subtle)]',
  danger:
    'bg-[#B91C1C] text-white hover:bg-[#991B1B] border border-transparent shadow-xs',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-xs',
  md: 'min-h-[44px] px-4 py-2 text-sm',
  lg: 'min-h-[48px] px-5 py-2.5 text-base',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    fullWidth = false,
    type = 'button',
    className = '',
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={[
        'inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sl-pine)]',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        fullWidth ? 'w-full' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...props}
    />
  );
});
