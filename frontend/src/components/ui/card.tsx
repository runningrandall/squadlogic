import type { HTMLAttributes } from 'react';

export function Card({
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-sl-card="true"
      className={`rounded-2xl bg-[var(--sl-surface)] border border-[var(--sl-border)] text-[var(--sl-ink)] shadow-xs ${className}`.trim()}
      {...props}
    />
  );
}

export function CardHeader({
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`px-5 py-4 border-b border-[var(--sl-border)] flex flex-wrap items-center justify-between gap-2 ${className}`.trim()}
      {...props}
    />
  );
}

export function CardTitle({
  className = '',
  ...props
}: HTMLAttributes<HTMLHeadingElement>) {
  return (
    <h2
      className={`font-display text-lg font-bold tracking-tight text-[var(--sl-ink)] ${className}`.trim()}
      {...props}
    />
  );
}

export function CardDescription({
  className = '',
  ...props
}: HTMLAttributes<HTMLParagraphElement>) {
  return (
    <p
      className={`text-sm text-[var(--sl-ink-muted)] ${className}`.trim()}
      {...props}
    />
  );
}

export function CardContent({
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return <div className={`p-5 ${className}`.trim()} {...props} />;
}

export function CardFooter({
  className = '',
  ...props
}: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`px-5 py-3.5 border-t border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/50 rounded-b-2xl flex flex-wrap items-center justify-end gap-2 ${className}`.trim()}
      {...props}
    />
  );
}
