'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

interface Team {
  teamId: string;
  name: string;
  sport: string;
  season: string;
  description: string;
  status: string;
  maxRosterSize: number;
  memberCount?: number;
  groupCount?: number;
}

export default function TeamDetailPage() {
  const { teamId } = useParams() as { teamId: string };
  const { user } = useAuth();
  const [team, setTeam] = useState<Team | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchTeam() {
      try {
        setIsLoading(true);
        const data = await api.get<Team>(`/teams/${teamId}`);
        setTeam(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load team');
      } finally {
        setIsLoading(false);
      }
    }

    if (user && teamId) {
      fetchTeam();
    }
  }, [user, teamId]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading team...</div>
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

  if (!team) {
    return (
      <div className="text-center py-12 text-sl-ink-muted">Team not found.</div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <Link href="/teams" className="text-sm text-sl-pine hover:underline">
          &larr; Back to Teams
        </Link>
      </div>

      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-sl-ink">{team.name}</h1>
          <p className="text-sl-ink-muted mt-1">{team.sport} &middot; {team.season}</p>
        </div>
        <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${
          team.status === 'active'
            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
            : 'bg-sl-surface-subtle text-sl-ink'
        }`}>
          {team.status}
        </span>
      </div>

      {team.description && (
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 mb-6">
          <h2 className="text-sm font-medium text-sl-ink-muted mb-2">Description</h2>
          <p className="text-sl-ink">{team.description}</p>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Members</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{team.memberCount ?? 0}</p>
          {team.maxRosterSize > 0 && (
            <p className="text-xs text-sl-ink-muted mt-1">Max: {team.maxRosterSize}</p>
          )}
        </div>
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Squads</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{team.groupCount ?? 0}</p>
        </div>
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Season</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{team.season}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          href={`/teams/${teamId}/roster`}
          className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:border-sl-pine hover:shadow-md transition-all"
        >
          <h3 className="text-lg font-semibold text-sl-ink">Roster</h3>
          <p className="text-sm text-sl-ink-muted mt-1">Manage team members, athletes, and coaches</p>
        </Link>
        <Link
          href={`/teams/${teamId}/groups`}
          className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:border-sl-pine hover:shadow-md transition-all"
        >
          <h3 className="text-lg font-semibold text-sl-ink">Squads</h3>
          <p className="text-sm text-sl-ink-muted mt-1">Organize members into squads</p>
        </Link>
        <Link
          href={`/teams/${teamId}/challenges`}
          className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:border-sl-pine hover:shadow-md transition-all"
        >
          <h3 className="text-lg font-semibold text-sl-ink">Challenges</h3>
          <p className="text-sm text-sl-ink-muted mt-1">Create and track team challenges</p>
        </Link>
        <Link
          href={`/teams/${teamId}/rulesets`}
          className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:border-sl-pine hover:shadow-md transition-all"
        >
          <h3 className="text-lg font-semibold text-sl-ink">League Rulesets</h3>
          <p className="text-sm text-sl-ink-muted mt-1">Configure league presets, eligibility thresholds, and categories</p>
        </Link>
        <Link
          href={`/teams/${teamId}`}
          className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:border-sl-pine hover:shadow-md transition-all"
        >
          <h3 className="text-lg font-semibold text-sl-ink">Settings</h3>
          <p className="text-sm text-sl-ink-muted mt-1">Team configuration and preferences</p>
        </Link>
      </div>
    </div>
  );
}
