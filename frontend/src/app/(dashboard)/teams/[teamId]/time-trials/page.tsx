'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

interface TimeTrial {
  timeTrialId: string;
  name: string;
  courseName: string;
  date: string;
  laps: number;
  distanceMiles?: number | null;
}

interface RankedResult {
  athleteId: string;
  durationSeconds: number;
  lapsCompleted: number;
  rank: number;
  deltaFromLeaderSeconds: number;
}

interface Athlete {
  athleteId: string;
  firstName: string;
  lastName: string;
}

function formatTime(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.round(totalSeconds % 60);
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export default function TimeTrialsPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const { user } = useAuth();
  const [trials, setTrials] = useState<TimeTrial[]>([]);
  const [selectedTrialId, setSelectedTrialId] = useState<string>('');
  const [results, setResults] = useState<RankedResult[]>([]);
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [courseName, setCourseName] = useState('');
  const [date, setDate] = useState('2027-05-15');
  const [laps, setLaps] = useState(1);

  const [resultAthleteId, setResultAthleteId] = useState('');
  const [minutes, setMinutes] = useState('');
  const [seconds, setSeconds] = useState('');

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [ttRes, athRes] = await Promise.all([
        api.get<{ items: TimeTrial[] }>(`/teams/${teamId}/time-trials`),
        api.get<{ items: Athlete[] }>('/athletes?limit=100'),
      ]);
      setTrials(ttRes.items);
      setAthletes(athRes.items);
      if (ttRes.items.length > 0 && !selectedTrialId) {
        setSelectedTrialId(ttRes.items[0].timeTrialId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load time trials');
    }
  }, [teamId, selectedTrialId]);

  const loadResults = useCallback(async (trialId: string) => {
    if (!trialId) return;
    try {
      const res = await api.get<{ items: RankedResult[] }>(`/time-trials/${trialId}/results`);
      setResults(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load results');
    }
  }, []);

  useEffect(() => {
    if (user && teamId) loadData();
  }, [user, teamId, loadData]);

  useEffect(() => {
    if (selectedTrialId) loadResults(selectedTrialId);
  }, [selectedTrialId, loadResults]);

  async function handleCreateTrial(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !courseName.trim()) return;
    try {
      const created = await api.post<TimeTrial>(`/teams/${teamId}/time-trials`, {
        name: name.trim(),
        courseName: courseName.trim(),
        date,
        laps,
      });
      setName('');
      setCourseName('');
      setSelectedTrialId(created.timeTrialId);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create time trial');
    }
  }

  async function handleRecordResult(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTrialId || !resultAthleteId) return;
    const totalSeconds = (parseInt(minutes || '0', 10) * 60) + parseFloat(seconds || '0');
    if (totalSeconds <= 0) return;
    try {
      await api.put(`/time-trials/${selectedTrialId}/results/${resultAthleteId}`, {
        durationSeconds: totalSeconds,
        lapsCompleted: 1,
      });
      setMinutes('');
      setSeconds('');
      await loadResults(selectedTrialId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record result');
    }
  }

  const athleteMap = new Map(athletes.map((a) => [a.athleteId, `${a.firstName} ${a.lastName}`]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-sl-ink">Time Trials</h1>
        <p className="text-sm text-sl-ink-muted mt-1">
          Track team time trial benchmarks to inform ride group placement and progression.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200">{error}</div>
      )}

      <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager']}>
        <form
          onSubmit={handleCreateTrial}
          className="rounded-xl bg-sl-surface border border-sl-border p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Time Trial Name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. TT #1 — Eagle Mtn"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Course</label>
            <input
              value={courseName}
              onChange={(e) => setCourseName(e.target.value)}
              placeholder="Trail / Loop name"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Date</label>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Laps</label>
            <input
              type="number"
              min={1}
              max={10}
              value={laps}
              onChange={(e) => setLaps(Number(e.target.value))}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-sl-pine px-4 py-2 text-sm text-sl-on-pine font-semibold hover:bg-sl-pine-hover"
          >
            Create TT
          </button>
        </form>
      </RoleGuard>

      <div className="flex flex-wrap items-center gap-3">
        <label className="text-sm font-medium text-sl-ink">Selected Time Trial:</label>
        <select
          value={selectedTrialId}
          onChange={(e) => setSelectedTrialId(e.target.value)}
          className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink"
        >
          <option value="">Select a time trial...</option>
          {trials.map((t) => (
            <option key={t.timeTrialId} value={t.timeTrialId}>
              {t.date} — {t.name} ({t.courseName})
            </option>
          ))}
        </select>
      </div>

      {selectedTrialId && (
        <>
          <RoleGuard
            allowedRoles={[
              'SuperAdmin',
              'OrgAdmin',
              'OrgManager',
              'TeamAdmin',
              'TeamManager',
              'RideLeader',
            ]}
          >
            <form
              onSubmit={handleRecordResult}
              className="rounded-xl bg-sl-surface border border-sl-border p-5 flex flex-wrap gap-3 items-end"
            >
              <div className="min-w-52 flex-1">
                <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Rider</label>
                <select
                  value={resultAthleteId}
                  onChange={(e) => setResultAthleteId(e.target.value)}
                  className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                >
                  <option value="">Select rider...</option>
                  {athletes.map((a) => (
                    <option key={a.athleteId} value={a.athleteId}>
                      {a.firstName} {a.lastName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-24">
                <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Minutes</label>
                <input
                  type="number"
                  min={0}
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                  placeholder="14"
                  className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                />
              </div>
              <div className="w-24">
                <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Seconds</label>
                <input
                  type="number"
                  min={0}
                  max={59}
                  value={seconds}
                  onChange={(e) => setSeconds(e.target.value)}
                  placeholder="35"
                  className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-sl-pine px-4 py-2 text-sm text-sl-on-pine font-semibold hover:bg-sl-pine-hover"
              >
                Record Time
              </button>
            </form>
          </RoleGuard>

          <div className="rounded-xl bg-sl-surface border border-sl-border shadow-sm overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-sl-border">
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">Rank</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">Rider</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">Time</th>
                  <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">Gap to Leader</th>
                </tr>
              </thead>
              <tbody>
                {results.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-6 py-10 text-center text-sm text-sl-ink-muted">
                      No times recorded yet for this time trial.
                    </td>
                  </tr>
                ) : (
                  results.map((r) => (
                    <tr key={r.athleteId} className="border-b border-sl-border">
                      <td className="px-6 py-3 text-sm font-bold text-sl-ink">#{r.rank}</td>
                      <td className="px-6 py-3 text-sm text-sl-ink">
                        {athleteMap.get(r.athleteId) ?? r.athleteId}
                      </td>
                      <td className="px-6 py-3 text-sm font-mono font-semibold text-sl-pine">
                        {formatTime(r.durationSeconds)}
                      </td>
                      <td className="px-6 py-3 text-xs font-mono text-sl-ink-muted">
                        {r.deltaFromLeaderSeconds === 0
                          ? 'Leader'
                          : `+${formatTime(r.deltaFromLeaderSeconds)}`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
