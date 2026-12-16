'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

interface Challenge {
  challengeId: string;
  title: string;
  description: string;
  dueDate: string;
  points: number;
  status: string;
  routeUrl?: string | null;
}

function statusBadgeClasses(status: string): string {
  switch (status) {
    case 'active':
      return 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200';
    case 'draft':
      return 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200';
    case 'completed':
      return 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200';
    case 'expired':
      return 'bg-sl-surface-subtle text-sl-ink';
    default:
      return 'bg-sl-surface-subtle text-sl-ink';
  }
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength) + '...';
}

export default function ChallengesPage() {
  const { teamId } = useParams() as { teamId: string };
  const { user } = useAuth();
  const router = useRouter();
  const [challenges, setChallenges] = useState<Challenge[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchChallenges() {
      try {
        setIsLoading(true);
        const data = await api.get<{ items: Challenge[] }>(`/teams/${teamId}/challenges`);
        setChallenges(data.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load challenges');
      } finally {
        setIsLoading(false);
      }
    }

    if (user && teamId) {
      fetchChallenges();
    }
  }, [user, teamId]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading challenges...</div>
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

  return (
    <div>
      <div className="mb-6">
        <Link href={`/teams/${teamId}`} className="text-sm text-sl-pine hover:underline">
          &larr; Back to Team
        </Link>
      </div>

      <div className="flex items-center justify-between mb-8">
        <h1 className="text-3xl font-bold text-sl-ink">Challenges</h1>
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push(`/teams/${teamId}/challenges/stats`)}
            className="rounded-lg border border-sl-border-strong px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle transition-colors"
          >
            View Stats
          </button>
          <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'TeamAdmin']}>
            <button
              onClick={() => router.push(`/teams/${teamId}/challenges/new`)}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors"
            >
              Create Challenge
            </button>
          </RoleGuard>
        </div>
      </div>

      {challenges.length === 0 ? (
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-12 text-center">
          <p className="text-sm text-sl-ink-muted">No challenges yet. Create a challenge to get started.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {challenges.map((challenge) => (
            <Link
              key={challenge.challengeId}
              href={`/teams/${teamId}/challenges/${challenge.challengeId}`}
              className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:border-sl-pine hover:shadow-md transition-all"
            >
              <div className="flex items-start justify-between mb-2">
                <h3 className="text-lg font-semibold text-sl-ink">{challenge.title}</h3>
                <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadgeClasses(challenge.status)}`}>
                  {challenge.status}
                </span>
              </div>
              {challenge.description && (
                <p className="text-sm text-sl-ink-muted mt-1">{truncate(challenge.description, 100)}</p>
              )}
              <div className="flex items-center gap-4 mt-4 text-sm text-sl-ink-muted">
                <span>Due: {new Date(challenge.dueDate).toLocaleDateString()}</span>
                <span>{challenge.points} pts</span>
                {challenge.routeUrl && (
                  <svg className="h-4 w-4 text-sl-pine" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2} aria-label="Has route link">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M10.172 13.828a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
                  </svg>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
