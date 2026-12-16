'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';

export type SetupChecklistStepId =
  | 'coaches_invited'
  | 'roster_imported'
  | 'ride_groups_ready'
  | 'first_practice_scheduled'
  | 'comms_connected'
  | 'strava_configured';

export interface SetupChecklistStep {
  id: SetupChecklistStepId;
  title: string;
  description: string;
  completed: boolean;
  optional: boolean;
  estimatedMinutes: number;
  href: string;
  ctaLabel: string;
  metricSummary: string;
  warning?: string;
}

export interface TeamSetupChecklist {
  teamId: string;
  teamName: string;
  completedRequiredCount: number;
  totalRequiredCount: number;
  completedOptionalCount: number;
  totalOptionalCount: number;
  percentComplete: number;
  isComplete: boolean;
  estimatedMinutesRemaining: number;
  steps: SetupChecklistStep[];
}

export interface SetupChecklistTeamOption {
  teamId: string;
  name: string;
}

export interface SetupChecklistCardProps {
  checklist: TeamSetupChecklist;
  defaultExpanded?: boolean;
  teams?: SetupChecklistTeamOption[];
  onSelectTeam?: (teamId: string) => void;
  isLoading?: boolean;
}

export function getDismissStorageKey(teamId: string): string {
  return `squadlogic:setup-checklist:dismissed:${teamId}`;
}

function readDismissed(teamId: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(getDismissStorageKey(teamId)) === '1';
  } catch {
    return false;
  }
}

function writeDismissed(teamId: string, dismissed: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const key = getDismissStorageKey(teamId);
    if (dismissed) {
      window.localStorage.setItem(key, '1');
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors (e.g. private browsing quota)
  }
}

export function SetupChecklistCard({
  checklist,
  defaultExpanded = false,
  teams,
  onSelectTeam,
  isLoading = false,
}: SetupChecklistCardProps) {
  const bodyId = useId();
  const progressId = useId();

  const [isDismissed, setIsDismissed] = useState<boolean>(() =>
    defaultExpanded ? false : readDismissed(checklist.teamId),
  );
  const [isExpanded, setIsExpanded] = useState<boolean>(
    defaultExpanded || !checklist.isComplete,
  );

  useEffect(() => {
    if (defaultExpanded) {
      setIsDismissed(false);
      setIsExpanded(true);
    } else {
      setIsDismissed(readDismissed(checklist.teamId));
    }
  }, [checklist.teamId, defaultExpanded]);

  const handleDismiss = () => {
    writeDismissed(checklist.teamId, true);
    setIsDismissed(true);
  };

  const handleRestore = () => {
    writeDismissed(checklist.teamId, false);
    setIsDismissed(false);
    setIsExpanded(true);
  };

  if (isDismissed) {
    if (checklist.isComplete) {
      return null;
    }

    return (
      <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-sl-pine/30 bg-sl-pine-soft px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm text-sl-ink">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-sl-pine text-xs font-semibold text-sl-on-pine">
            {checklist.completedRequiredCount}
          </span>
          <span className="font-medium">
            {checklist.teamName} setup: {checklist.completedRequiredCount} of{' '}
            {checklist.totalRequiredCount} required steps complete
          </span>
          <span className="hidden sm:inline text-sl-pine">
            · ~{checklist.estimatedMinutesRemaining} min left
          </span>
        </div>
        <button
          type="button"
          onClick={handleRestore}
          className="rounded-full bg-sl-surface px-3.5 py-1 text-xs font-semibold text-sl-pine shadow-xs ring-1 ring-sl-pine/40 hover:bg-sl-surface-subtle transition-colors shrink-0"
        >
          Show Setup Checklist
        </button>
      </div>
    );
  }

  const progressText = checklist.isComplete
    ? `${checklist.completedRequiredCount} of ${checklist.totalRequiredCount} required steps complete · 100% ready`
    : `${checklist.completedRequiredCount} of ${checklist.totalRequiredCount} required steps complete · ~${checklist.estimatedMinutesRemaining} min left`;

  const requiredStepNumbers = new Map<string, number>();
  let seq = 1;
  for (const step of checklist.steps) {
    if (!step.optional) {
      requiredStepNumbers.set(step.id, seq++);
    }
  }

  return (
    <section
      aria-label="New Team Setup Checklist"
      className={`mb-8 rounded-2xl border shadow-sm transition-colors ${
        checklist.isComplete
          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30'
          : 'border-sl-border bg-sl-surface'
      }`}
    >
      {/* Header */}
      <div className="p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  checklist.isComplete
                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200'
                    : 'bg-sl-pine-soft text-sl-pine'
                }`}
              >
                {checklist.isComplete ? 'Pilot-Ready' : '5-Minute Setup'}
              </span>
              <h2 className="text-lg font-bold text-sl-ink">
                {checklist.teamName}
              </h2>
              {teams && teams.length > 1 && onSelectTeam && (
                <label className="inline-flex items-center gap-1.5 text-xs text-sl-ink-muted">
                  <span className="sr-only">Select team</span>
                  <select
                    aria-label="Select team"
                    value={checklist.teamId}
                    onChange={(e) => onSelectTeam(e.target.value)}
                    disabled={isLoading}
                    className="rounded-md border border-sl-border-strong bg-sl-surface px-2 py-1 text-xs font-medium text-sl-ink focus:border-sl-pine focus:ring-1 focus:ring-sl-pine"
                  >
                    {teams.map((t) => (
                      <option key={t.teamId} value={t.teamId}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <p id={progressId} className="text-sm text-sl-ink-muted">
              {progressText}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-controls={bodyId}
              onClick={() => setIsExpanded((prev) => !prev)}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-1.5 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle transition-colors"
            >
              {isExpanded ? 'Collapse' : 'Expand'}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-sl-ink-muted hover:bg-sl-surface-subtle hover:text-sl-ink transition-colors"
            >
              Dismiss checklist
            </button>
          </div>
        </div>

        {/* Accessible native progress bar */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs font-medium text-sl-ink-muted mb-1.5">
            <span>Setup progress</span>
            <span>{checklist.percentComplete}%</span>
          </div>
          <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-sl-surface-subtle">
            <progress
              aria-labelledby={progressId}
              value={checklist.completedRequiredCount}
              max={checklist.totalRequiredCount}
              className="sr-only"
            />
            <div
              aria-hidden="true"
              className={`h-full rounded-full transition-all duration-300 ${
                checklist.isComplete ? 'bg-sl-success' : 'bg-sl-pine'
              }`}
              style={{ width: `${checklist.percentComplete}%` }}
            />
          </div>
        </div>

        {/* Celebration banner when all required steps are done */}
        {checklist.isComplete && (
          <div
            role="status"
            className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-sl-surface p-4"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-bold"
              >
                ✓
              </span>
              <div>
                <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                  Your team is ready to roll!
                </p>
                <p className="text-xs text-emerald-900 dark:text-emerald-200 mt-0.5">
                  All {checklist.totalRequiredCount} required launch steps are
                  complete for {checklist.teamName}.
                  {checklist.completedOptionalCount <
                  checklist.totalOptionalCount
                    ? ' You can also connect optional Strava volume tracking below whenever you are ready.'
                    : ' Optional Strava volume tracking is connected too.'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Expandable steps list */}
      {isExpanded && (
        <div
          id={bodyId}
          className="border-t border-sl-border divide-y divide-sl-border"
        >
          {checklist.steps.map((step) => {
            const stepNum = requiredStepNumbers.get(step.id);

            return (
              <div
                key={step.id}
                className={`p-4 sm:px-6 transition-colors ${
                  step.completed ? 'bg-sl-surface-subtle/60' : 'bg-sl-surface'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3.5 min-w-0">
                    {/* Status / Step number badge */}
                    {step.completed ? (
                      <span
                        aria-label={`${step.title} completed`}
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 text-sm font-bold"
                      >
                        ✓
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          step.optional
                            ? 'bg-sl-surface-subtle text-sl-ink-muted'
                            : 'bg-sl-pine-soft text-sl-pine'
                        }`}
                      >
                        {step.optional ? 'Opt' : stepNum}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3
                          className={`text-sm font-semibold ${
                            step.completed ? 'text-sl-ink-muted' : 'text-sl-ink'
                          }`}
                        >
                          {step.title}
                        </h3>
                        {step.optional && (
                          <span className="inline-flex items-center rounded-full bg-sl-surface-subtle px-2 py-0.5 text-[11px] font-medium text-sl-ink-muted">
                            Optional
                          </span>
                        )}
                        {!step.completed && (
                          <span className="inline-flex items-center rounded-full bg-sl-pine-soft px-2 py-0.5 text-[11px] font-medium text-sl-pine">
                            ~{step.estimatedMinutes} min
                          </span>
                        )}
                      </div>

                      <p className="mt-1 text-xs text-sl-ink-muted">
                        {step.description}
                      </p>

                      <p className="mt-1.5 text-xs font-medium text-sl-ink-muted">
                        {step.metricSummary}
                      </p>

                      {step.warning && (
                        <div
                          role="alert"
                          className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 px-3 py-2 text-xs text-amber-900 dark:text-amber-200"
                        >
                          <span aria-hidden="true" className="font-bold shrink-0">
                            !
                          </span>
                          <span>{step.warning}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="pl-10 sm:pl-0 shrink-0">
                    <Link
                      href={step.href}
                      className={`inline-flex items-center justify-center rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                        step.completed
                          ? 'border border-sl-border-strong bg-sl-surface text-sl-ink hover:bg-sl-surface-subtle'
                          : 'bg-sl-pine text-sl-on-pine hover:bg-sl-pine-hover'
                      }`}
                    >
                      {step.ctaLabel}
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
