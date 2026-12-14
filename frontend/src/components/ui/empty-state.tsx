import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--sl-border-strong)] bg-[var(--sl-surface)] p-8 text-center flex flex-col items-center justify-center gap-3">
      {icon && (
        <div
          aria-hidden="true"
          className="h-12 w-12 rounded-xl bg-[var(--sl-pine-soft)] text-[var(--sl-pine)] flex items-center justify-center"
        >
          {icon}
        </div>
      )}
      <div className="space-y-1 max-w-md">
        <h3 className="font-display text-lg font-bold text-[var(--sl-ink)]">
          {title}
        </h3>
        <p className="text-sm text-[var(--sl-ink-muted)]">{description}</p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
