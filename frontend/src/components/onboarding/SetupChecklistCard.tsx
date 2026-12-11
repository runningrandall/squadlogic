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
      <div className="mb-6 flex items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5">
        <div className="flex items-center gap-2 text-sm text-blue-900">
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-xs font-semibold text-white">
            {checklist.completedRequiredCount}
          </span>
          <span className="font-medium">
            {checklist.teamName} setup: {checklist.completedRequiredCount} of{' '}
            {checklist.totalRequiredCount} required steps complete
          </span>
          <span className="hidden sm:inline text-blue-700">
            · ~{checklist.estimatedMinutesRemaining} min left
          </span>
        </div>
        <button
          type="button"
          onClick={handleRestore}
          className="rounded-full bg-white px-3.5 py-1 text-xs font-semibold text-blue-700 shadow-xs ring-1 ring-blue-300 hover:bg-blue-50 transition-colors shrink-0"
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
          ? 'border-emerald-200 bg-emerald-50/60'
          : 'border-gray-200 bg-white'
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
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-blue-100 text-blue-800'
                }`}
              >
                {checklist.isComplete ? 'Pilot-Ready' : '5-Minute Setup'}
              </span>
              <h2 className="text-lg font-bold text-gray-900">
                {checklist.teamName}
              </h2>
              {teams && teams.length > 1 && onSelectTeam && (
                <label className="inline-flex items-center gap-1.5 text-xs text-gray-600">
                  <span className="sr-only">Select team</span>
                  <select
                    aria-label="Select team"
                    value={checklist.teamId}
                    onChange={(e) => onSelectTeam(e.target.value)}
                    disabled={isLoading}
                    className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-medium text-gray-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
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
            <p id={progressId} className="text-sm text-gray-600">
              {progressText}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-controls={bodyId}
              onClick={() => setIsExpanded((prev) => !prev)}
              className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50 transition-colors"
            >
              {isExpanded ? 'Collapse' : 'Expand'}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-gray-800 transition-colors"
            >
              Dismiss checklist
            </button>
          </div>
        </div>

        {/* Accessible native progress bar */}
        <div className="mt-4">
          <div className="flex items-center justify-between text-xs font-medium text-gray-500 mb-1.5">
            <span>Setup progress</span>
            <span>{checklist.percentComplete}%</span>
          </div>
          <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-gray-200">
            <progress
              aria-labelledby={progressId}
              value={checklist.completedRequiredCount}
              max={checklist.totalRequiredCount}
              className="sr-only"
            />
            <div
              aria-hidden="true"
              className={`h-full rounded-full transition-all duration-300 ${
                checklist.isComplete ? 'bg-emerald-600' : 'bg-blue-600'
              }`}
              style={{ width: `${checklist.percentComplete}%` }}
            />
          </div>
        </div>

        {/* Celebration banner when all required steps are done */}
        {checklist.isComplete && (
          <div
            role="status"
            className="mt-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-emerald-200 bg-white p-4"
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 font-bold"
              >
                ✓
              </span>
              <div>
                <p className="text-sm font-bold text-emerald-900">
                  Your team is ready to roll!
                </p>
                <p className="text-xs text-emerald-700 mt-0.5">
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
          className="border-t border-gray-200/80 divide-y divide-gray-100"
        >
          {checklist.steps.map((step) => {
            const stepNum = requiredStepNumbers.get(step.id);

            return (
              <div
                key={step.id}
                className={`p-4 sm:px-6 transition-colors ${
                  step.completed ? 'bg-gray-50/60' : 'bg-white'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3.5 min-w-0">
                    {/* Status / Step number badge */}
                    {step.completed ? (
                      <span
                        aria-label={`${step.title} completed`}
                        className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 text-sm font-bold"
                      >
                        ✓
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                          step.optional
                            ? 'bg-gray-100 text-gray-600'
                            : 'bg-blue-100 text-blue-700'
                        }`}
                      >
                        {step.optional ? 'Opt' : stepNum}
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3
                          className={`text-sm font-semibold ${
                            step.completed ? 'text-gray-700' : 'text-gray-900'
                          }`}
                        >
                          {step.title}
                        </h3>
                        {step.optional && (
                          <span className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                            Optional
                          </span>
                        )}
                        {!step.completed && (
                          <span className="inline-flex items-center rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                            ~{step.estimatedMinutes} min
                          </span>
                        )}
                      </div>

                      <p className="mt-1 text-xs text-gray-600">
                        {step.description}
                      </p>

                      <p className="mt-1.5 text-xs font-medium text-gray-500">
                        {step.metricSummary}
                      </p>

                      {step.warning && (
                        <div
                          role="alert"
                          className="mt-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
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
                          ? 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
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
