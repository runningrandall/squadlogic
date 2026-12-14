import type { ReactNode } from 'react';
import { Badge, type BadgeTone } from './badge';

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  scopeLabel?: string;
  scopeTone?: BadgeTone;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  subtitle,
  scopeLabel,
  scopeTone = 'pine',
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--sl-border)]">
      <div className="space-y-1.5 min-w-0">
        {scopeLabel && <Badge tone={scopeTone}>{scopeLabel}</Badge>}
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[var(--sl-ink)]">
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-[var(--sl-ink-muted)] max-w-2xl">
            {subtitle}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}
