'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { RoleGuard } from '@/components/role-guard';

export type GoalFocus =
  | 'fun_and_friends'
  | 'build_skills'
  | 'finish_races'
  | 'move_up_group'
  | 'podium_state';
export type GoalCategoryTier = 'devo' | 'freshman_jvb' | 'jva' | 'varsity';

export interface AthleteGoalSummary {
  goal: {
    seasonYear: number;
    primaryFocus: GoalFocus;
    categoryTier: GoalCategoryTier;
    targetEventName: string | null;
    targetEventDate: string | null;
    committedDaysPerWeek: number;
    committedHoursPerWeek: number;
    riderStatement: string;
    skillGoal: string | null;
    coachNotes: string | null;
    status: 'pending_review' | 'active' | 'achieved' | 'revised';
    submittedBy: 'coach' | 'athlete';
    targetWeeklyHours: number | null;
    targetWeeklyMiles: number | null;
    targetWeeklyElevationFeet: number | null;
    targetPeakCtl: number | null;
    baseline: {
      capturedAt: string;
      startingCtl: number;
      baselineWeeklyHours: number;
      baselineWeeklyMiles: number;
      baselineWeeklyElevationFeet: number;
      baselineTimeTrialSeconds: number | null;
      baselineSkillAverage: number | null;
    } | null;
  };
  requirements: {
    targetWeeklyHours: number;
    targetWeeklyMiles: number;
    targetWeeklyElevationFeet: number;
    targetDaysPerWeek: number;
    targetPeakCtl: number;
    maxSafeWeeklyCtlRamp: number;
    weeksToTargetEvent: number | null;
    requiredCtlRampPerWeek: number | null;
    taperStartDate: string | null;
    feasibilityWarnings: { code: string; severity: string; title: string; message: string }[];
  };
  progress: {
    pacingStatus: 'on_track' | 'ahead' | 'behind' | 'over_pacing';
    weeklyHoursCompliancePct: number;
    weeklyMilesCompliancePct: number;
    weeklyElevationCompliancePct: number;
    ctlProgressPct: number;
    daysToTargetEvent: number | null;
    inTaperWindow: boolean;
  };
}

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const FOCUS_LABELS: Record<GoalFocus, string> = {
  fun_and_friends: 'Fun & Friends',
  build_skills: 'Build Skills',
  finish_races: 'Finish Races Strong',
  move_up_group: 'Move Up a Group',
  podium_state: 'Podium / State Peak',
};

const PACING_META = {
  on_track: { label: 'On Track', classes: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200' },
  ahead: { label: 'Ahead of Pace', classes: 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200' },
  behind: { label: 'Behind Pace', classes: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200' },
  over_pacing: { label: 'Over-Pacing (Watch Fatigue)', classes: 'bg-red-100 text-red-900 dark:bg-red-950/60 dark:text-red-200' },
};

export function AthleteGoalCard({
  athleteId,
  teamId,
  seasonYear,
  goalSummary,
  onUpdated,
}: {
  athleteId: string;
  teamId: string;
  seasonYear: number;
  goalSummary: AthleteGoalSummary | null;
  onUpdated: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const g = goalSummary?.goal;
  const [primaryFocus, setPrimaryFocus] = useState<GoalFocus>(g?.primaryFocus ?? 'finish_races');
  const [categoryTier, setCategoryTier] = useState<GoalCategoryTier>(
    g?.categoryTier ?? 'freshman_jvb',
  );
  const [targetEventName, setTargetEventName] = useState(g?.targetEventName ?? '');
  const [targetEventDate, setTargetEventDate] = useState(g?.targetEventDate ?? '');
  const [committedDaysPerWeek, setCommittedDaysPerWeek] = useState(g?.committedDaysPerWeek ?? 3);
  const [committedHoursPerWeek, setCommittedHoursPerWeek] = useState(g?.committedHoursPerWeek ?? 4);
  const [riderStatement, setRiderStatement] = useState(g?.riderStatement ?? '');
  const [skillGoal, setSkillGoal] = useState(g?.skillGoal ?? '');
  const [coachNotes, setCoachNotes] = useState(g?.coachNotes ?? '');
  const [overrideHours, setOverrideHours] = useState(
    g?.targetWeeklyHours !== null && g?.targetWeeklyHours !== undefined
      ? String(g.targetWeeklyHours)
      : '',
  );
  const [overrideCtl, setOverrideCtl] = useState(
    g?.targetPeakCtl !== null && g?.targetPeakCtl !== undefined ? String(g.targetPeakCtl) : '',
  );

  function openEditor() {
    setPrimaryFocus(g?.primaryFocus ?? 'finish_races');
    setCategoryTier(g?.categoryTier ?? 'freshman_jvb');
    setTargetEventName(g?.targetEventName ?? '');
    setTargetEventDate(g?.targetEventDate ?? '');
    setCommittedDaysPerWeek(g?.committedDaysPerWeek ?? 3);
    setCommittedHoursPerWeek(g?.committedHoursPerWeek ?? 4);
    setRiderStatement(g?.riderStatement ?? '');
    setSkillGoal(g?.skillGoal ?? '');
    setCoachNotes(g?.coachNotes ?? '');
    setOverrideHours(g?.targetWeeklyHours ? String(g.targetWeeklyHours) : '');
    setOverrideCtl(g?.targetPeakCtl ? String(g.targetPeakCtl) : '');
    setErr(null);
    setEditing(true);
  }

  async function handleCopyIntakeLink() {
    try {
      setErr(null);
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : undefined;
      const endpoint = teamId
        ? `/teams/${encodeURIComponent(teamId)}/athletes/${encodeURIComponent(athleteId)}/goal-intake-link`
        : `/athletes/${encodeURIComponent(athleteId)}/goals/intake-link`;
      const res = await api.post<{ intakeUrl: string }>(endpoint, {
        seasonYear,
        ...(teamId ? { teamId } : {}),
        baseUrl,
      });
      await navigator.clipboard?.writeText(res.intakeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to generate intake link');
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!riderStatement.trim()) return;
    try {
      setSaving(true);
      setErr(null);
      await api.put(`/athletes/${athleteId}/goals`, {
        seasonYear,
        teamId,
        primaryFocus,
        categoryTier,
        targetEventName: targetEventName.trim() || undefined,
        targetEventDate: targetEventDate || '',
        committedDaysPerWeek,
        committedHoursPerWeek,
        riderStatement: riderStatement.trim(),
        skillGoal: skillGoal.trim() || undefined,
        coachNotes: coachNotes.trim() || undefined,
        status: 'active',
        targetWeeklyHours: overrideHours ? Number(overrideHours) : undefined,
        targetPeakCtl: overrideCtl ? Number(overrideCtl) : undefined,
      });
      setEditing(false);
      await onUpdated();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save athlete goal');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-xl bg-sl-surface border border-sl-border p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold text-sl-ink">
            {seasonYear} Athlete Goals &amp; Personal Baseline
          </h2>
          {goalSummary?.goal.status === 'pending_review' && (
            <span className="rounded-full bg-amber-100 dark:bg-amber-950/60 px-2.5 py-0.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
              Athlete Submitted — Needs Coach Review
            </span>
          )}
          {goalSummary && (
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PACING_META[goalSummary.progress.pacingStatus].classes}`}
            >
              {PACING_META[goalSummary.progress.pacingStatus].label} (
              {goalSummary.progress.weeklyHoursCompliancePct}% hrs)
            </span>
          )}
        </div>

        <RoleGuard allowedRoles={MANAGER_ROLES}>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleCopyIntakeLink}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-1.5 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              {copied ? 'Copied Goal Link!' : 'Copy Athlete Goal Link'}
            </button>
            <button
              type="button"
              onClick={openEditor}
              className="rounded-lg bg-sl-pine px-3 py-1.5 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
            >
              {goalSummary
                ? goalSummary.goal.status === 'pending_review'
                  ? 'Review & Approve Goal'
                  : 'Edit Goal'
                : 'Enter Athlete Goal'}
            </button>
          </div>
        </RoleGuard>
      </div>

      {err && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3 text-xs text-red-800 dark:text-red-200">
          {err}
        </div>
      )}

      {editing ? (
        <form onSubmit={handleSave} className="space-y-4 border-t border-sl-border pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Primary Focus</label>
              <select
                value={primaryFocus}
                onChange={(e) => setPrimaryFocus(e.target.value as GoalFocus)}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2 text-sm"
              >
                {Object.entries(FOCUS_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Category Tier</label>
              <select
                value={categoryTier}
                onChange={(e) => setCategoryTier(e.target.value as GoalCategoryTier)}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2 text-sm"
              >
                <option value="devo">Devo / Beginner</option>
                <option value="freshman_jvb">Freshman / JV B</option>
                <option value="jva">JV A</option>
                <option value="varsity">Varsity</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Target A-Race / Milestone
              </label>
              <input
                type="text"
                value={targetEventName}
                onChange={(e) => setTargetEventName(e.target.value)}
                placeholder="e.g. State Champs"
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Target Date</label>
              <input
                type="date"
                value={targetEventDate}
                onChange={(e) => setTargetEventDate(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Athlete Committed Days / Week
              </label>
              <input
                type="number"
                min={1}
                max={7}
                value={committedDaysPerWeek}
                onChange={(e) => setCommittedDaysPerWeek(Number(e.target.value))}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Athlete Committed Hours / Week
              </label>
              <input
                type="number"
                min={1}
                max={20}
                step={0.5}
                value={committedHoursPerWeek}
                onChange={(e) => setCommittedHoursPerWeek(Number(e.target.value))}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-sl-ink mb-1">
              In Athlete&apos;s Own Words *
            </label>
            <textarea
              required
              rows={2}
              value={riderStatement}
              onChange={(e) => setRiderStatement(e.target.value)}
              placeholder="What did the athlete say they want to accomplish this season?"
              className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Skill / Trail Feature Goal
              </label>
              <input
                type="text"
                value={skillGoal}
                onChange={(e) => setSkillGoal(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Coach Notes</label>
              <input
                type="text"
                value={coachNotes}
                onChange={(e) => setCoachNotes(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Override Weekly Target Hours (optional)
              </label>
              <input
                type="number"
                min={0.5}
                max={25}
                step={0.5}
                value={overrideHours}
                onChange={(e) => setOverrideHours(e.target.value)}
                placeholder="Auto-calculated if blank"
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Override Peak Target CTL (optional)
              </label>
              <input
                type="number"
                min={5}
                max={120}
                value={overrideCtl}
                onChange={(e) => setOverrideCtl(e.target.value)}
                placeholder="Auto-calculated if blank"
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-sl-pine px-4 py-2 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save & Lock Baseline'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : !goalSummary ? (
        <p className="text-sm text-sl-ink-muted">
          No {seasonYear} goal recorded yet. Ask the rider what they want out of the season and
          click <strong>Enter Athlete Goal</strong>, or send them a zero-login{' '}
          <strong>Athlete Goal Link</strong>.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="rounded-lg bg-sl-pine-soft border border-sl-pine/30 p-4 space-y-1">
            <div className="text-xs font-semibold text-sl-pine uppercase">
              {FOCUS_LABELS[goalSummary.goal.primaryFocus]} ·{' '}
              {goalSummary.goal.targetEventName
                ? `${goalSummary.goal.targetEventName}${
                    goalSummary.progress.daysToTargetEvent !== null
                      ? ` (${goalSummary.progress.daysToTargetEvent}d out${goalSummary.progress.inTaperWindow ? ' — TAPER' : ''})`
                      : ''
                  }`
                : 'Season Progression'}
            </div>
            <p className="text-sm text-sl-ink italic">
              &ldquo;{goalSummary.goal.riderStatement}&rdquo;
            </p>
            {goalSummary.goal.skillGoal && (
              <p className="text-xs text-sl-ink-muted">
                <strong>Skill Target:</strong> {goalSummary.goal.skillGoal}
              </p>
            )}
          </div>

          {goalSummary.requirements.feasibilityWarnings.length > 0 && (
            <div className="space-y-1.5">
              {goalSummary.requirements.feasibilityWarnings.map((w) => (
                <div
                  key={w.code}
                  className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200"
                >
                  <strong>{w.title}:</strong> {w.message}
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg bg-sl-surface-subtle p-3">
              <div className="text-sl-ink-muted">Weekly Target Hours</div>
              <div className="text-base font-bold text-sl-ink mt-0.5">
                {goalSummary.requirements.targetWeeklyHours} hrs
              </div>
              <div className="text-sl-ink-muted">
                4w compliance: {goalSummary.progress.weeklyHoursCompliancePct}%
              </div>
            </div>
            <div className="rounded-lg bg-sl-surface-subtle p-3">
              <div className="text-sl-ink-muted">Weekly Target Miles</div>
              <div className="text-base font-bold text-sl-ink mt-0.5">
                {goalSummary.requirements.targetWeeklyMiles} mi
              </div>
              <div className="text-sl-ink-muted">
                4w compliance: {goalSummary.progress.weeklyMilesCompliancePct}%
              </div>
            </div>
            <div className="rounded-lg bg-sl-surface-subtle p-3">
              <div className="text-sl-ink-muted">Target Peak Fitness (CTL)</div>
              <div className="text-base font-bold text-sl-pine mt-0.5">
                {goalSummary.requirements.targetPeakCtl}
              </div>
              <div className="text-sl-ink-muted">
                Progress: {goalSummary.progress.ctlProgressPct}%
              </div>
            </div>
            <div className="rounded-lg bg-sl-surface-subtle p-3">
              <div className="text-sl-ink-muted">Starting Baseline</div>
              <div className="text-base font-bold text-sl-ink mt-0.5">
                CTL {goalSummary.goal.baseline?.startingCtl ?? 0}
              </div>
              <div className="text-sl-ink-muted">
                {goalSummary.goal.baseline
                  ? `${goalSummary.goal.baseline.baselineWeeklyHours} hrs · ${goalSummary.goal.baseline.baselineWeeklyMiles} mi/wk`
                  : 'Not snapshotted'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
