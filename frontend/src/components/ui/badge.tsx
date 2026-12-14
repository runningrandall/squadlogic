import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeTone =
  | 'pine'
  | 'sandstone'
  | 'neutral'
  | 'success'
  | 'warning'
  | 'danger';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
  icon?: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  pine: 'bg-[var(--sl-pine-soft)] text-[var(--sl-pine)] border-[var(--sl-pine)]/25',
  sandstone:
    'bg-[var(--sl-sandstone-soft)] text-[var(--sl-sandstone)] border-[var(--sl-sandstone)]/30',
  neutral:
    'bg-[var(--sl-surface-subtle)] text-[var(--sl-ink)] border-[var(--sl-border)]',
  success:
    'bg-[var(--sl-pine-soft)] text-[var(--sl-success)] border-[var(--sl-success)]/30',
  warning:
    'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-700',
  danger:
    'bg-red-50 text-red-900 border-red-300 dark:bg-red-950/50 dark:text-red-200 dark:border-red-700',
};

export function Badge({
  tone = 'neutral',
  icon,
  className = '',
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${TONE_CLASSES[tone]} ${className}`.trim()}
      {...props}
    >
      {icon && (
        <span aria-hidden="true" className="shrink-0 inline-flex items-center">
          {icon}
        </span>
      )}
      {children}
    </span>
  );
}
