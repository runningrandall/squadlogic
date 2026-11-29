'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

interface Athlete {
  athleteId: string;
  firstName: string;
  lastName: string;
}

interface SkillAssessment {
  assessmentId: string;
  athleteId: string;
  assessedAt: string;
  label: string;
  scores: Record<string, number>;
  averageScore: number;
  notes?: string | null;
}

const SKILLS = [
  { key: 'cornering', label: 'Cornering' },
  { key: 'braking', label: 'Braking' },
  { key: 'climbing', label: 'Climbing' },
  { key: 'descending', label: 'Descending' },
  { key: 'dropsObstacles', label: 'Drops / Obstacles' },
  { key: 'shiftingCadence', label: 'Shifting / Cadence' },
  { key: 'groupEtiquette', label: 'Group Etiquette' },
];

export default function SkillsPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const { user } = useAuth();
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [assessments, setAssessments] = useState<SkillAssessment[]>([]);
  const [athleteId, setAthleteId] = useState('');
  const [assessedAt, setAssessedAt] = useState('2027-04-20');
  const [label, setLabel] = useState('Baseline');
  const [scores, setScores] = useState<Record<string, number>>(
    Object.fromEntries(SKILLS.map((s) => [s.key, 2])),
  );
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError(null);
      const [athRes, skRes] = await Promise.all([
        api.get<{ items: Athlete[] }>('/athletes?limit=100'),
        api.get<{ items: SkillAssessment[] }>(`/teams/${teamId}/skill-assessments`),
      ]);
      setAthletes(athRes.items);
      setAssessments(skRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load skill assessments');
    }
  }, [teamId]);

  useEffect(() => {
    if (user && teamId) loadData();
  }, [user, teamId, loadData]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!athleteId) return;
    try {
      await api.post(`/teams/${teamId}/skill-assessments`, {
        athleteId,
        assessedAt,
        label,
        scores,
        notes: notes.trim() || undefined,
      });
      setNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save assessment');
    }
  }

  const athleteMap = new Map(athletes.map((a) => [a.athleteId, `${a.firstName} ${a.lastName}`]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">Skills Progression</h1>
        <p className="text-sm text-gray-500 mt-1">
          Assess MTB skills (1 = Beginner, 2 = Developing, 3 = Proficient, 4 = Advanced) at baseline and each time trial.
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-800">{error}</div>
      )}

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
        <form onSubmit={handleSubmit} className="rounded-xl bg-white border border-gray-200 p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Rider</label>
              <select
                value={athleteId}
                onChange={(e) => setAthleteId(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">Select rider...</option>
                {athletes.map((a) => (
                  <option key={a.athleteId} value={a.athleteId}>
                    {a.firstName} {a.lastName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Milestone Label</label>
              <input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Baseline / TT #1 / TT #2"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Date</label>
              <input
                type="date"
                value={assessedAt}
                onChange={(e) => setAssessedAt(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {SKILLS.map((skill) => (
              <div key={skill.key} className="rounded-lg border border-gray-200 p-2.5">
                <div className="text-xs font-semibold text-gray-700 mb-2">{skill.label}</div>
                <div className="flex gap-1.5">
                  {[1, 2, 3, 4].map((rating) => (
                    <button
                      type="button"
                      key={rating}
                      onClick={() => setScores({ ...scores, [skill.key]: rating })}
                      className={`flex-1 rounded py-1 text-xs font-bold ${
                        scores[skill.key] === rating
                          ? 'bg-blue-600 text-white'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {rating}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional coach notes..."
              className="flex-1 min-w-60 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={!athleteId}
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
            >
              Save Assessment
            </button>
          </div>
        </form>
      </RoleGuard>

      <div className="rounded-xl bg-white border border-gray-200 shadow-sm overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Date</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Rider</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Milestone</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Average</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Notes</th>
            </tr>
          </thead>
          <tbody>
            {assessments.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-10 text-center text-sm text-gray-500">
                  No skill assessments recorded yet.
                </td>
              </tr>
            ) : (
              assessments.map((a) => (
                <tr key={a.assessmentId} className="border-b border-gray-100">
                  <td className="px-5 py-3 text-xs text-gray-600">{a.assessedAt}</td>
                  <td className="px-5 py-3 text-sm font-medium text-gray-900">
                    {athleteMap.get(a.athleteId) ?? a.athleteId}
                  </td>
                  <td className="px-5 py-3 text-xs text-gray-700">{a.label}</td>
                  <td className="px-5 py-3">
                    <span className="inline-flex items-center rounded-full bg-purple-100 text-purple-800 px-2.5 py-0.5 text-xs font-bold">
                      {a.averageScore} / 4
                    </span>
                  </td>
                  <td className="px-5 py-3 text-xs text-gray-500">{a.notes ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
