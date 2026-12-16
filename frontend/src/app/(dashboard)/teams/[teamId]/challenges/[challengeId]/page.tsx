'use client';
import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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

interface ChallengeCompletion {
  completionId: string;
  challengeId: string;
  groupId: string;
  completedAt: string;
  completedBy: string;
}

interface Group {
  groupId: string;
  name: string;
  description: string;
  memberCount: number;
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

export default function ChallengeDetailPage() {
  const { teamId, challengeId } = useParams() as { teamId: string; challengeId: string };
  const { user } = useAuth();
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [completions, setCompletions] = useState<ChallengeCompletion[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markingGroupId, setMarkingGroupId] = useState<string | null>(null);

  const fetchCompletions = useCallback(async () => {
    const data = await api.get<{ items: ChallengeCompletion[] }>(`/challenges/${challengeId}/completions`);
    setCompletions(data.items);
  }, [challengeId]);

  useEffect(() => {
    async function fetchData() {
      try {
        setIsLoading(true);
        const [challengeData, completionsData, groupsData] = await Promise.all([
          api.get<Challenge>(`/challenges/${challengeId}`),
          api.get<{ items: ChallengeCompletion[] }>(`/challenges/${challengeId}/completions`),
          api.get<{ items: Group[] }>(`/teams/${teamId}/groups`),
        ]);
        setChallenge(challengeData);
        setCompletions(completionsData.items);
        setGroups(groupsData.items);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load challenge');
      } finally {
        setIsLoading(false);
      }
    }

    if (user && teamId && challengeId) {
      fetchData();
    }
  }, [user, teamId, challengeId, fetchCompletions]);

  const handleMarkComplete = async (groupId: string) => {
    setMarkingGroupId(groupId);
    try {
      await api.post(`/challenges/${challengeId}/completions`, { groupId });
      await fetchCompletions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark challenge as complete');
    } finally {
      setMarkingGroupId(null);
    }
  };

  const getCompletionForGroup = (groupId: string): ChallengeCompletion | undefined => {
    return completions.find((c) => c.groupId === groupId);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading challenge...</div>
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

  if (!challenge) {
    return (
      <div className="text-center py-12 text-sl-ink-muted">Challenge not found.</div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <Link href={`/teams/${teamId}/challenges`} className="text-sm text-sl-pine hover:underline">
          &larr; Back to Challenges
        </Link>
      </div>

      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-sl-ink">{challenge.title}</h1>
          {challenge.description && (
            <p className="text-sl-ink-muted mt-1">{challenge.description}</p>
          )}
          {challenge.routeUrl && (
            <a
              href={challenge.routeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sm text-sl-pine hover:text-sl-pine-hover mt-2"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M10.172 13.828a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
              </svg>
              View Route
              <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
            </a>
          )}
        </div>
        <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${statusBadgeClasses(challenge.status)}`}>
          {challenge.status}
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Due Date</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">
            {new Date(challenge.dueDate).toLocaleDateString()}
          </p>
        </div>
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Points</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">{challenge.points}</p>
        </div>
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h3 className="text-sm font-medium text-sl-ink-muted">Completions</h3>
          <p className="text-2xl font-bold text-sl-ink mt-1">
            {completions.length} / {groups.length}
          </p>
        </div>
      </div>

      <div className="rounded-xl bg-sl-surface shadow-sm border border-sl-border">
        <div className="px-6 py-4 border-b border-sl-border">
          <h2 className="text-lg font-semibold text-sl-ink">Squad Completion Status</h2>
        </div>

        {groups.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-sl-ink-muted">
            No squads in this team yet.
          </div>
        ) : (
          <ul className="divide-y divide-sl-border">
            {groups.map((group) => {
              const completion = getCompletionForGroup(group.groupId);
              const isCompleted = !!completion;
              const isMarking = markingGroupId === group.groupId;

              return (
                <li key={group.groupId} className="flex items-center justify-between px-6 py-4 hover:bg-sl-surface-subtle">
                  <div className="flex items-center gap-3">
                    {isCompleted ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200">
                        <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
                          <path
                            fillRule="evenodd"
                            d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                            clipRule="evenodd"
                          />
                        </svg>
                      </span>
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-sl-border-strong" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-sl-ink">{group.name}</p>
                      {isCompleted && completion && (
                        <p className="text-xs text-sl-ink-muted">
                          Completed {new Date(completion.completedAt).toLocaleDateString()} by {completion.completedBy}
                        </p>
                      )}
                    </div>
                  </div>

                  {!isCompleted && (
                    <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'TeamAdmin', 'TeamManager']}>
                      <button
                        onClick={() => handleMarkComplete(group.groupId)}
                        disabled={isMarking}
                        className="rounded-lg bg-sl-pine px-3 py-1.5 text-sm text-sl-on-pine font-medium hover:bg-sl-pine-hover transition-colors disabled:opacity-50"
                      >
                        {isMarking ? 'Marking...' : 'Mark Complete'}
                      </button>
                    </RoleGuard>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
