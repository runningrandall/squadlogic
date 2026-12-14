'use client';

import { useEffect, useState } from 'react';
import {
  applyThemePreference,
  getStoredThemePreference,
  getSystemColorScheme,
  subscribeThemeChanges,
  syncMetaColorScheme,
  type ResolvedColorScheme,
  type ThemePreference,
} from '@/lib/theme';

export function ThemeSelector() {
  const [preference, setPreference] = useState<ThemePreference>('system');
  const [systemScheme, setSystemScheme] = useState<ResolvedColorScheme>('light');

  useEffect(() => {
    const initialPref = getStoredThemePreference();
    setPreference(initialPref);
    setSystemScheme(getSystemColorScheme());
    syncMetaColorScheme(initialPref);

    return subscribeThemeChanges(({ preference: nextPref, systemScheme: nextSys }) => {
      setPreference(nextPref);
      setSystemScheme(nextSys);
    });
  }, []);

  const handleSelect = (next: ThemePreference) => {
    setPreference(next);
    applyThemePreference(next);
  };

  const options: Array<{
    value: ThemePreference;
    label: string;
    description: string;
  }> = [
    {
      value: 'system',
      label: `System (Currently ${systemScheme})`,
      description: 'Automatically matches your device appearance.',
    },
    {
      value: 'light',
      label: 'Light',
      description: 'Warm Limestone canvas optimized for bright trailheads.',
    },
    {
      value: 'dark',
      label: 'Dark',
      description: 'Charcoal Trail canvas for low-light and evening planning.',
    },
  ];

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold text-[var(--sl-ink)]">
        Color scheme
      </legend>
      <div
        role="radiogroup"
        aria-label="Appearance preference"
        className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
      >
        {options.map((opt) => {
          const isSelected = preference === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => handleSelect(opt.value)}
              className={`min-h-[44px] rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--sl-pine)] ${
                isSelected
                  ? 'border-[var(--sl-pine)] bg-[var(--sl-pine-soft)] text-[var(--sl-ink)]'
                  : 'border-[var(--sl-border)] bg-[var(--sl-surface)] text-[var(--sl-ink)] hover:bg-[var(--sl-surface-subtle)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{opt.label}</span>
                <span
                  aria-hidden="true"
                  className={`h-4 w-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    isSelected
                      ? 'border-[var(--sl-pine)]'
                      : 'border-[var(--sl-border-strong)]'
                  }`}
                >
                  {isSelected && (
                    <span className="h-2 w-2 rounded-full bg-[var(--sl-pine)]" />
                  )}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--sl-ink-muted)]">
                {opt.description}
              </p>
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
