'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

interface Group {
  groupId: string;
  name: string;
  description: string;
  memberCount: number;
}

export default function GroupsPage() {
  const { teamId } = useParams() as { teamId: string };
  const { user } = useAuth();
  const router = useRouter();
  const [groups, setGroups] = useState<Group[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchGroups() {
      try {
        setIsLoading(true);
        const { items: data } = await api.get<{ items: Group[] }>(`/teams/${teamId}/groups`);
        setGroups(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load groups');
      } finally {
        setIsLoading(false);
      }
    }

    if (user && teamId) {
      fetchGroups();
    }
  }, [user, teamId]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading squads...</div>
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
        <h1 className="text-3xl font-bold text-sl-ink">Squads</h1>
        <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager']}>
          <button
            onClick={() => router.push(`/teams/${teamId}/groups/new`)}
            className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors"
          >
            Create Squad
          </button>
        </RoleGuard>
      </div>

      {groups.length === 0 ? (
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-12 text-center">
          <p className="text-sm text-sl-ink-muted">No squads yet. Create a squad to organize team members.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map((group) => (
            <Link
              key={group.groupId}
              href={`/teams/${teamId}/groups/${group.groupId}`}
              className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:border-sl-pine hover:shadow-md transition-all"
            >
              <h3 className="text-lg font-semibold text-sl-ink">{group.name}</h3>
              {group.description && (
                <p className="text-sm text-sl-ink-muted mt-1">{group.description}</p>
              )}
              <p className="text-sm text-sl-ink-muted mt-3">{group.memberCount} member{group.memberCount !== 1 ? 's' : ''}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
