'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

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
}

const FOCUS_OPTIONS: { value: GoalFocus; label: string; desc: string }[] = [
  { value: 'fun_and_friends', label: 'Have Fun & Ride With Friends', desc: 'Enjoy trails, stay active, zero pressure' },
  { value: 'build_skills', label: 'Build Trail Skills & Confidence', desc: 'Cornering, climbs, descents, technical features' },
  { value: 'finish_races', label: 'Finish My Races Strong', desc: 'Steady pacing and completing every lap' },
  { value: 'move_up_group', label: 'Move Up a Ride Group', desc: 'Build endurance and speed over the season' },
  { value: 'podium_state', label: 'Podium / Peak for State Champs', desc: 'Structured build & race-week taper' },
];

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
  const [committedDaysPerWeek, setCommittedDaysPerWeek] = useState(3);
  const [committedHoursPerWeek, setCommittedHoursPerWeek] = useState(4);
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
        const body = await res.json();
        if (!res.ok) throw new Error(body?.message ?? 'Invalid or expired link');
        const data = body as IntakeInfo;
        setInfo(data);
        if (data.existingGoal) {
          setPrimaryFocus(data.existingGoal.primaryFocus);
          setCategoryTier(data.existingGoal.categoryTier);
          setTargetEventName(data.existingGoal.targetEventName ?? '');
          setTargetEventDate(data.existingGoal.targetEventDate ?? '');
          setCommittedDaysPerWeek(data.existingGoal.committedDaysPerWeek);
          setCommittedHoursPerWeek(data.existingGoal.committedHoursPerWeek);
          setRiderStatement(data.existingGoal.riderStatement);
          setSkillGoal(data.existingGoal.skillGoal ?? '');
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load form'))
      .finally(() => setLoading(false));
  }, [searchParams, apiBase]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const orgId = searchParams.get('orgId');
    const token = searchParams.get('token');
    if (!orgId || !token || riderStatement.trim().length < 2) return;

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
          committedDaysPerWeek,
          committedHoursPerWeek,
          riderStatement: riderStatement.trim(),
          skillGoal: skillGoal.trim() || undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body?.message ?? 'Failed to save your season goals');
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit goals');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl rounded-2xl bg-white shadow-sm border border-gray-200 p-6 sm:p-8 space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">
            SquadLogic · Season Goal Check-In
          </p>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">
            {info ? `Hey ${info.athleteFirstName}! Set Your ${info.seasonYear} Goals` : 'Season Goals'}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Tell your coaches what you want out of this season so we can help you train smart and
            have a blast.
          </p>
        </div>

        {loading ? (
          <p className="text-sm text-gray-500">Loading your check-in...</p>
        ) : submitted ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 space-y-2">
            <h2 className="text-lg font-semibold text-emerald-900">Goals Sent to Your Coaches!</h2>
            <p className="text-sm text-emerald-800">
              Your coach will review your goals and baseline with you so we can build the right
              weekly rhythm together. You can close this page.
            </p>
          </div>
        ) : error && !info ? (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
            {error}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700">
                {error}
              </div>
            )}

            <div>
              <label className="block text-sm font-semibold text-gray-800 mb-2">
                1. What&apos;s your #1 focus this season?
              </label>
              <div className="space-y-2">
                {FOCUS_OPTIONS.map((opt) => (
                  <label
                    key={opt.value}
                    className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${
                      primaryFocus === opt.value
                        ? 'border-blue-500 bg-blue-50'
                        : 'border-gray-200 hover:bg-gray-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="primaryFocus"
                      value={opt.value}
                      checked={primaryFocus === opt.value}
                      onChange={() => setPrimaryFocus(opt.value)}
                      className="mt-1"
                    />
                    <div>
                      <div className="text-sm font-medium text-gray-900">{opt.label}</div>
                      <div className="text-xs text-gray-500">{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-gray-800 mb-1">
                  2. Rider Level / Category
                </label>
                <select
                  value={categoryTier}
                  onChange={(e) => setCategoryTier(e.target.value as GoalCategoryTier)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                >
                  <option value="devo">Devo / Beginner (6th–8th)</option>
                  <option value="freshman_jvb">Freshman / JV B</option>
                  <option value="jva">JV A</option>
                  <option value="varsity">Varsity</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-semibold text-gray-800 mb-1">
                  Big Milestone / A-Race (optional)
                </label>
                <input
                  type="text"
                  value={targetEventName}
                  onChange={(e) => setTargetEventName(e.target.value)}
                  placeholder="e.g. State Champs or First 15-mi Ride"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Target Date (optional)
                </label>
                <input
                  type="date"
                  value={targetEventDate}
                  onChange={(e) => setTargetEventDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Realistic Days / Week
                </label>
                <input
                  type="number"
                  min={1}
                  max={7}
                  value={committedDaysPerWeek}
                  onChange={(e) => setCommittedDaysPerWeek(Number(e.target.value))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Realistic Hours / Week
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  step={0.5}
                  value={committedHoursPerWeek}
                  onChange={(e) => setCommittedHoursPerWeek(Number(e.target.value))}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-800 mb-1">
                3. In your own words: What would make this season awesome? *
              </label>
              <textarea
                required
                rows={3}
                minLength={2}
                value={riderStatement}
                onChange={(e) => setRiderStatement(e.target.value)}
                placeholder="I want to finish every region race without walking the climbs and move up to Ride Group 2."
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-800 mb-1">
                4. One skill or trail feature you want to conquer (optional)
              </label>
              <input
                type="text"
                value={skillGoal}
                onChange={(e) => setSkillGoal(e.target.value)}
                placeholder="e.g. Smooth cornering on loose gravel or cleaning switchbacks"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Sending...' : 'Share Goals With My Coaches'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

export default function PublicGoalIntakePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
          <p className="text-sm text-gray-500">Loading season goal check-in...</p>
        </main>
      }
    >
      <GoalIntakeContent />
    </Suspense>
  );
}
