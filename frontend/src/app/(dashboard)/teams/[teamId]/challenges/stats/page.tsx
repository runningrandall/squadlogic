'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface SquadStat {
  groupId: string;
  completionCount: number;
  pointsEarned: number;
}

interface ChallengeStats {
  totalChallenges: number;
  totalCompletions: number;
  totalPointsAvailable: number;
  totalPointsEarned: number;
  squadStats: SquadStat[];
}

interface Group {
  groupId: string;
  name: string;
}

export default function ChallengeStatsPage() {
  const { teamId } = useParams() as { teamId: string };
  const { user } = useAuth();
  const [stats, setStats] = useState<ChallengeStats | null>(null);
  const [groups, setGroups] = useState<Group[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchData() {
      try {
        setIsLoading(true);
        const [statsData, groupsData] = await Promise.all([
          api.get<ChallengeStats>(`/teams/${teamId}/challenge-stats`),
          api.get<{ items: Group[] }>(`/teams/${teamId}/groups`),
        ]);
        setStats(statsData);
        setGroups(groupsData.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load challenge stats');
      } finally {
        setIsLoading(false);
      }
    }

    if (user && teamId) {
      fetchData();
    }
  }, [user, teamId]);

  const getGroupName = (groupId: string): string => {
    const group = groups.find((g) => g.groupId === groupId);
    return group?.name ?? groupId;
  };

  const progressPercent =
    stats && stats.totalPointsAvailable > 0
      ? Math.round((stats.totalPointsEarned / stats.totalPointsAvailable) * 100)
      : 0;

  const sortedSquadStats = stats
    ? [...stats.squadStats].sort((a, b) => b.pointsEarned - a.pointsEarned)
    : [];

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading stats...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4">
        <p className="text-red-800 dark:text-red-200">{error}</p>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="text-center py-12 text-sl-ink-muted">No stats available.</div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <Link href={`/teams/${teamId}/challenges`} className="text-sm text-sl-pine hover:underline">
          &larr; Back to Challenges
        </Link>
      </div>

      <h1 className="text-3xl font-bold text-sl-ink mb-8">Challenge Stats</h1>

      {/* Overview cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Total Challenges</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{stats.totalChallenges}</p>
        </div>
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Total Completions</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{stats.totalCompletions}</p>
        </div>
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Points Available</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{stats.totalPointsAvailable}</p>
        </div>
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Points Earned</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{stats.totalPointsEarned}</p>
        </div>
      </div>

      {/* Progress bar */}
      <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 mb-8">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-medium text-sl-ink">Overall Progress</h3>
          <span className="text-sm font-medium text-sl-ink-muted">{progressPercent}%</span>
        </div>
        <div className="w-full bg-sl-surface-subtle rounded-full h-3">
          <div
            className="bg-sl-pine h-3 rounded-full transition-all"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
        <p className="text-xs text-sl-ink-muted mt-2">
          {stats.totalPointsEarned} / {stats.totalPointsAvailable} points earned
        </p>
      </div>

      {/* Squad leaderboard */}
      <div className="rounded-xl bg-sl-surface shadow-sm border border-sl-border">
        <div className="px-6 py-4 border-b border-sl-border">
          <h2 className="text-lg font-semibold text-sl-ink">Squad Leaderboard</h2>
        </div>

        {sortedSquadStats.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-sl-ink-muted">
            No squad stats available yet.
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-sl-border">
                <th className="px-6 py-3 text-left text-xs font-medium text-sl-ink-muted uppercase tracking-wider">
                  Rank
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-sl-ink-muted uppercase tracking-wider">
                  Squad
                </th>
                <th className="px-6 py-3 text-right text-xs font-medium text-sl-ink-muted uppercase tracking-wider">
                  Completions
                </th>
                <th className="px-6 py-3 text-right text-xs font-medium text-sl-ink-muted uppercase tracking-wider">
                  Points
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sl-border">
              {sortedSquadStats.map((squad, index) => (
                <tr key={squad.groupId} className="hover:bg-sl-surface-subtle">
                  <td className="px-6 py-4 text-sm text-sl-ink-muted">{index + 1}</td>
                  <td className="px-6 py-4 text-sm font-medium text-sl-ink">
                    {getGroupName(squad.groupId)}
                  </td>
                  <td className="px-6 py-4 text-sm text-sl-ink-muted text-right">
                    {squad.completionCount}
                  </td>
                  <td className="px-6 py-4 text-sm font-semibold text-sl-ink text-right">
                    {squad.pointsEarned}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
