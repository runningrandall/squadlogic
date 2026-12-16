'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  getContrastTextColor,
  sanitizeHexColor,
  sanitizeHttpUrl,
  type PublicTeamBrandSummary,
} from '@/lib/brand-theme';

type GoalFocus =
  | 'fun_and_friends'
  | 'build_skills'
  | 'finish_races'
  | 'move_up_group'
  | 'podium_state';
type GoalCategoryTier = 'devo' | 'freshman_jvb' | 'jva' | 'varsity';

interface IntakeInfo {
  organizationId: string;
  athleteId: string;
  teamId: string;
  athleteFirstName: string;
  seasonYear: number;
  existingGoal: {
    primaryFocus: GoalFocus;
    categoryTier: GoalCategoryTier;
    targetEventName: string | null;
    targetEventDate: string | null;
    committedDaysPerWeek: number;
    committedHoursPerWeek: number;
    riderStatement: string;
    skillGoal: string | null;
    status: string;
  } | null;
  teamBranding?: PublicTeamBrandSummary | null;
}

const FOCUS_OPTIONS: { value: GoalFocus; label: string; desc: string }[] = [
  { value: 'fun_and_friends', label: 'Have Fun & Ride With Friends', desc: 'Enjoy trails, stay active, zero pressure' },
  { value: 'build_skills', label: 'Build Trail Skills & Confidence', desc: 'Cornering, climbs, descents, technical features' },
  { value: 'finish_races', label: 'Finish My Races Strong', desc: 'Steady pacing and completing every lap' },
  { value: 'move_up_group', label: 'Move Up a Ride Group', desc: 'Build endurance and speed over the season' },
  { value: 'podium_state', label: 'Podium / Peak for State Champs', desc: 'Structured build & race-week taper' },
];

async function parseJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function GoalIntakeContent() {
  const searchParams = useSearchParams();
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? '';

  const [info, setInfo] = useState<IntakeInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [primaryFocus, setPrimaryFocus] = useState<GoalFocus>('finish_races');
  const [categoryTier, setCategoryTier] = useState<GoalCategoryTier>('freshman_jvb');
  const [targetEventName, setTargetEventName] = useState('');
  const [targetEventDate, setTargetEventDate] = useState('');
  const [daysInput, setDaysInput] = useState('3');
  const [hoursInput, setHoursInput] = useState('4');
  const [riderStatement, setRiderStatement] = useState('');
  const [skillGoal, setSkillGoal] = useState('');

  useEffect(() => {
    const orgId = searchParams.get('orgId');
    const token = searchParams.get('token');
    if (!orgId || !token) {
      setError('This goal check-in link is incomplete. Ask your coach for a fresh link.');
      setLoading(false);
      return;
    }

    fetch(
      `${apiBase}/public/goals/intake-info?orgId=${encodeURIComponent(orgId)}&token=${encodeURIComponent(token)}`,
    )
      .then(async (res) => {
        const body = await parseJsonSafe(res);
        if (!res.ok || !body) {
          const msg =
            typeof body?.message === 'string'
              ? body.message
              : 'This goal check-in link is invalid or expired. Ask your coach for a fresh link.';
          throw new Error(msg);
        }
        const data = body as unknown as IntakeInfo;
        setInfo(data);
        if (data.existingGoal) {
          setPrimaryFocus(data.existingGoal.primaryFocus);
          setCategoryTier(data.existingGoal.categoryTier);
          setTargetEventName(data.existingGoal.targetEventName ?? '');
          setTargetEventDate(data.existingGoal.targetEventDate ?? '');
          setDaysInput(String(data.existingGoal.committedDaysPerWeek));
          setHoursInput(String(data.existingGoal.committedHoursPerWeek));
          setRiderStatement(data.existingGoal.riderStatement);
          setSkillGoal(data.existingGoal.skillGoal ?? '');
        }
      })
      .catch((err) =>
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load your goal check-in. Check your connection and try again.',
        ),
      )
      .finally(() => setLoading(false));
  }, [searchParams, apiBase]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const orgId = searchParams.get('orgId');
    const token = searchParams.get('token');
    if (!orgId || !token) {
      setError('Missing check-in token. Please re-open the link from your coach.');
      return;
    }

    const parsedDays = Number.parseInt(daysInput, 10);
    if (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 7) {
      setError('Please enter between 1 and 7 realistic riding days per week.');
      return;
    }

    const parsedHours = Number.parseFloat(hoursInput);
    if (!Number.isFinite(parsedHours) || parsedHours < 1 || parsedHours > 20) {
      setError('Please enter between 1 and 20 realistic riding hours per week.');
      return;
    }

    const trimmedStatement = riderStatement.trim();
    if (trimmedStatement.length < 2) {
      setError('Please share a short note about what would make this season awesome.');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await fetch(`${apiBase}/public/goals/intake-submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: orgId,
          token,
          primaryFocus,
          categoryTier,
          targetEventName: targetEventName.trim() || undefined,
          targetEventDate: targetEventDate || '',
          committedDaysPerWeek: parsedDays,
          committedHoursPerWeek: parsedHours,
          riderStatement: trimmedStatement,
          skillGoal: skillGoal.trim() || undefined,
        }),
      });
      const body = await parseJsonSafe(res);
      if (!res.ok) {
        const msg =
          typeof body?.message === 'string'
            ? body.message
            : 'Failed to save your season goals. Please try again.';
        throw new Error(msg);
      }
      setSubmitted(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Network error while saving your goals. Please check your signal and try again.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  const selectedFocusLabel =
    FOCUS_OPTIONS.find((opt) => opt.value === primaryFocus)?.label ?? primaryFocus;
  const teamBrand = info?.teamBranding ?? null;
  const brandPrimary = teamBrand
    ? sanitizeHexColor(teamBrand.primaryColor, '#2563eb')
    : null;
  const brandLogoUrl = sanitizeHttpUrl(teamBrand?.logoUrl);

  return (
    <main className="min-h-screen bg-sl-bg flex items-center justify-center p-4 sm:p-6">
      <div
        className="w-full max-w-xl rounded-2xl bg-sl-surface shadow-sm border border-sl-border overflow-hidden"
        style={brandPrimary ? { accentColor: brandPrimary } : undefined}
      >
        {brandPrimary && (
          <div className="h-2 w-full" style={{ backgroundColor: brandPrimary }} />
        )}
        <div className="p-5 sm:p-8 space-y-6">
          <div className="flex items-start gap-3.5">
            {brandLogoUrl && (
              <img
                src={brandLogoUrl}
                alt={`${teamBrand?.teamDisplayName ?? 'Team'} logo`}
                className="h-12 w-12 rounded-xl object-contain border border-sl-border bg-sl-surface-subtle p-1 shrink-0"
              />
            )}
            <div className="min-w-0">
              <p
                className="text-xs font-semibold uppercase tracking-wide text-sl-pine"
                style={brandPrimary ? { color: brandPrimary } : undefined}
              >
                {teamBrand
                  ? `${teamBrand.teamDisplayName} · Season Goal Check-In`
                  : 'SquadLogic · Season Goal Check-In'}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-sl-ink mt-1">
                {info ? `Hey ${info.athleteFirstName}! Set Your ${info.seasonYear} Goals` : 'Season Goals'}
              </h1>
              <p className="text-sm text-sl-ink-muted mt-1">
                Tell your coaches what you want out of this season so we can help you train smart and
                have a blast.
              </p>
            </div>
          </div>

        {loading ? (
          <p role="status" className="text-sm text-sl-ink-muted">
            Loading your check-in...
          </p>
        ) : submitted ? (
          <div
            role="status"
            className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-5 space-y-3"
          >
            <h2 className="text-lg font-semibold text-emerald-900 dark:text-emerald-200">Goals Sent to Your Coaches!</h2>
            <p className="text-sm text-emerald-900 dark:text-emerald-200 leading-relaxed">
              Your coach will review your goals and baseline with you so we can build the right
              weekly rhythm together. You can close this page.
            </p>
            <div className="rounded-lg bg-sl-surface/90 border border-emerald-200 dark:border-emerald-800 p-3 text-xs text-sl-ink space-y-1">
              <div>
                <strong>#1 Focus:</strong> {selectedFocusLabel}
              </div>
              <div>
                <strong>Weekly Target:</strong> {daysInput} day(s)/wk · {hoursInput} hr(s)/wk
              </div>
              {targetEventName.trim() && (
                <div>
                  <strong>Milestone:</strong> {targetEventName.trim()}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSubmitted(false)}
              className="min-h-[44px] rounded-lg border border-emerald-300 dark:border-emerald-700 bg-sl-surface px-4 py-2 text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-950/70"
            >
              Edit My Goals
            </button>
          </div>
        ) : error && !info ? (
          <div
            role="alert"
            className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200 space-y-1"
          >
            <div className="font-semibold">Unable to Open Check-In</div>
            <p className="leading-relaxed">{error}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {info?.existingGoal && (
              <div
                role="status"
                className="rounded-xl bg-sl-pine-soft border border-sl-border p-3.5 text-xs text-sl-ink"
              >
                You already submitted {info.seasonYear} goals — editing below will update your
                goals for your coaches.
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3.5 text-sm text-red-800 dark:text-red-200"
              >
                {error}
              </div>
            )}

            <fieldset className="space-y-2">
              <legend className="block text-sm font-semibold text-sl-ink mb-2">
                1. What&apos;s your #1 focus this season?
              </legend>
              <div className="space-y-2">
                {FOCUS_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    htmlFor={`focus-${opt.value}`}
                    className={`flex items-start gap-3 rounded-xl border p-3.5 cursor-pointer min-h-[48px] ${
                      primaryFocus === opt.value
                        ? 'border-sl-pine bg-sl-pine-soft'
                        : 'border-sl-border hover:bg-sl-surface-subtle'
                    }`}
                  >
                    <input
                      id={`focus-${opt.value}`}
                      type="radio"
                      name="primaryFocus"
                      value={opt.value}
                      checked={primaryFocus === opt.value}
                      onChange={() => setPrimaryFocus(opt.value)}
                      className="mt-1 h-4 w-4 shrink-0 accent-sl-pine"
                    />
                    <div>
                      <div className="text-sm font-medium text-sl-ink">{opt.label}</div>
                      <div className="text-xs text-sl-ink-muted">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </fieldset>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="category-tier"
                  className="block text-sm font-semibold text-sl-ink mb-1"
                >
                  2. Rider Level / Category
                </label>
                <select
                  id="category-tier"
                  name="categoryTier"
                  value={categoryTier}
                  onChange={(e) => setCategoryTier(e.target.value as GoalCategoryTier)}
                  className="min-h-[48px] w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2.5 text-base sm:text-sm"
                >
                  <option value="devo">Devo / Beginner (6th–8th)</option>
                  <option value="freshman_jvb">Freshman / JV B</option>
                  <option value="jva">JV A</option>
                  <option value="varsity">Varsity</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="target-event-name"
                  className="block text-sm font-semibold text-sl-ink mb-1"
                >
                  Big Milestone / A-Race (optional)
                </label>
                <input
                  id="target-event-name"
                  name="targetEventName"
                  type="text"
                  maxLength={150}
                  enterKeyHint="next"
                  value={targetEventName}
                  onChange={(e) => setTargetEventName(e.target.value)}
                  placeholder="e.g. State Champs or First 15-mi Ride"
                  className="min-h-[48px] w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted px-3 py-2.5 text-base sm:text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="target-event-date"
                  className="block text-xs font-semibold text-sl-ink mb-1"
                >
                  Target Date (optional)
                </label>
                <input
                  id="target-event-date"
                  name="targetEventDate"
                  type="date"
                  value={targetEventDate}
                  onChange={(e) => setTargetEventDate(e.target.value)}
                  className="min-h-[48px] w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2.5 text-base sm:text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="committed-days"
                  className="block text-xs font-semibold text-sl-ink mb-1"
                >
                  Realistic Days / Week (1–7)
                </label>
                <input
                  id="committed-days"
                  name="committedDaysPerWeek"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={7}
                  step={1}
                  required
                  value={daysInput}
                  onChange={(e) => {
                    setDaysInput(e.target.value);
                    if (error) setError(null);
                  }}
                  className="min-h-[48px] w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2.5 text-base sm:text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="committed-hours"
                  className="block text-xs font-semibold text-sl-ink mb-1"
                >
                  Realistic Hours / Week (1–20)
                </label>
                <input
                  id="committed-hours"
                  name="committedHoursPerWeek"
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={20}
                  step={0.5}
                  required
                  value={hoursInput}
                  onChange={(e) => {
                    setHoursInput(e.target.value);
                    if (error) setError(null);
                  }}
                  className="min-h-[48px] w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-3 py-2.5 text-base sm:text-sm"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="rider-statement"
                className="block text-sm font-semibold text-sl-ink mb-1"
              >
                3. In your own words: What would make this season awesome?{' '}
                <span aria-hidden="true">*</span>
              </label>
              <textarea
                id="rider-statement"
                name="riderStatement"
                required
                rows={3}
                minLength={2}
                maxLength={1000}
                value={riderStatement}
                onChange={(e) => {
                  setRiderStatement(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="I want to finish every region race without walking the climbs and move up to Ride Group 2."
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted px-3 py-2.5 text-base sm:text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="skill-goal"
                className="block text-sm font-semibold text-sl-ink mb-1"
              >
                4. One skill or trail feature you want to conquer (optional)
              </label>
              <input
                id="skill-goal"
                name="skillGoal"
                type="text"
                maxLength={400}
                enterKeyHint="done"
                value={skillGoal}
                onChange={(e) => setSkillGoal(e.target.value)}
                placeholder="e.g. Smooth cornering on loose gravel or cleaning switchbacks"
                className="min-h-[48px] w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted px-3 py-2.5 text-base sm:text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] w-full rounded-lg bg-sl-pine px-4 py-3 text-base sm:text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-60"
              style={
                brandPrimary
                  ? {
                      backgroundColor: brandPrimary,
                      color: getContrastTextColor(brandPrimary),
                    }
                  : undefined
              }
            >
              {submitting ? 'Sending...' : 'Share Goals With My Coaches'}
            </button>
          </form>
        )}
        </div>
      </div>
    </main>
  );
}

export default function PublicGoalIntakePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-sl-bg flex items-center justify-center p-6">
          <p className="text-sm text-sl-ink-muted">Loading season goal check-in...</p>
        </main>
      }
    >
      <GoalIntakeContent />
    </Suspense>
  );
}
