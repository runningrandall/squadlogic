import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type SelectHTMLAttributes,
} from 'react';

const CONTROL_BASE =
  'w-full min-h-[44px] rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] px-3 py-2 text-sm text-[var(--sl-ink)] placeholder:text-[var(--sl-ink-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--sl-pine)] focus:border-[var(--sl-pine)] disabled:opacity-50 disabled:cursor-not-allowed';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, helperText, error, id, className = '', ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const describedBy = error
    ? `${inputId}-error`
    : helperText
      ? `${inputId}-helper`
      : undefined;

  return (
    <div className="space-y-1">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-sm font-medium text-[var(--sl-ink)]"
        >
          {label}
        </label>
      )}
      <input
        ref={ref}
        id={inputId}
        aria-invalid={error ? 'true' : props['aria-invalid']}
        aria-describedby={describedBy ?? props['aria-describedby']}
        className={`${CONTROL_BASE} ${error ? 'border-[var(--sl-danger)]' : ''} ${className}`.trim()}
        {...props}
      />
      {helperText && !error && (
        <p id={`${inputId}-helper`} className="text-xs text-[var(--sl-ink-muted)]">
          {helperText}
        </p>
      )}
      {error && (
        <p id={`${inputId}-error`} role="alert" className="text-xs text-[var(--sl-danger)]">
          {error}
        </p>
      )}
    </div>
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  helperText?: string;
  error?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, helperText, error, id, className = '', children, ...props },
  ref,
) {
  const generatedId = useId();
  const selectId = id ?? generatedId;
  const describedBy = error
    ? `${selectId}-error`
    : helperText
      ? `${selectId}-helper`
      : undefined;

  return (
    <div className="space-y-1">
      {label && (
        <label
          htmlFor={selectId}
          className="block text-sm font-medium text-[var(--sl-ink)]"
        >
          {label}
        </label>
      )}
      <select
        ref={ref}
        id={selectId}
        aria-invalid={error ? 'true' : props['aria-invalid']}
        aria-describedby={describedBy ?? props['aria-describedby']}
        className={`${CONTROL_BASE} ${error ? 'border-[var(--sl-danger)]' : ''} ${className}`.trim()}
        {...props}
      >
        {children}
      </select>
      {helperText && !error && (
        <p id={`${selectId}-helper`} className="text-xs text-[var(--sl-ink-muted)]">
          {helperText}
        </p>
      )}
      {error && (
        <p id={`${selectId}-error`} role="alert" className="text-xs text-[var(--sl-danger)]">
          {error}
        </p>
      )}
    </div>
  );
});
