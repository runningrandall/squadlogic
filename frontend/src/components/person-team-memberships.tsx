'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useOptionalNav, type Team } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';

export interface DirectoryTeamMembership {
  teamId: string;
  teamName: string;
  role: string;
  status: string;
}

interface RawTeamMember {
  teamMemberId: string;
  teamId: string;
  memberId: string;
  memberType: 'athlete' | 'coach';
  role: string;
  status: string;
}

interface ResolvedTeamMembership extends DirectoryTeamMembership {
  teamMemberId: string;
}

const ORG_TEAM_ASSIGNMENT_ROLES: Array<'SuperAdmin' | 'OrgAdmin' | 'OrgManager'> = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
];

const ATHLETE_TEAM_ROLES = [
  { value: 'player', label: 'Player' },
  { value: 'captain', label: 'Captain' },
] as const;

const COACH_TEAM_ROLES = [
  { value: 'head_coach', label: 'Head Coach' },
  { value: 'assistant_coach', label: 'Assistant Coach' },
  { value: 'manager', label: 'Manager' },
] as const;

export function TeamMembershipBadges({
  memberships,
}: {
  memberships?: DirectoryTeamMembership[];
}) {
  const active = (memberships ?? []).filter((m) => m.status === 'active');

  if (active.length === 0) {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 px-2.5 py-0.5 text-xs font-medium">
        Unassigned
      </span>
    );
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {active.map((membership) => (
        <Link
          key={`${membership.teamId}-${membership.role}`}
          href={`/teams/${membership.teamId}`}
          className="inline-flex items-center rounded-full bg-sl-pine-soft border border-sl-pine/30 text-sl-pine px-2.5 py-0.5 text-xs font-medium hover:opacity-90 transition-colors"
        >
          {membership.teamName} · {membership.role}
        </Link>
      ))}
    </div>
  );
}

export interface PersonTeamMembershipsManagerProps {
  memberId: string;
  memberType: 'athlete' | 'coach';
  personName?: string;
  onUpdated?: () => void | Promise<void>;
}

export function PersonTeamMembershipsManager({
  memberId,
  memberType,
  personName,
  onUpdated,
}: PersonTeamMembershipsManagerProps) {
  const nav = useOptionalNav();
  const [fallbackTeams, setFallbackTeams] = useState<Team[]>([]);
  const [memberships, setMemberships] = useState<ResolvedTeamMembership[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [targetTeamId, setTargetTeamId] = useState('');
  const [targetRole, setTargetRole] = useState(
    memberType === 'athlete' ? 'player' : 'assistant_coach',
  );
  const [isMutating, setIsMutating] = useState(false);

  const navTeams = nav?.teams;
  const teams = navTeams && navTeams.length > 0 ? navTeams : fallbackTeams;

  useEffect(() => {
    if (navTeams && navTeams.length > 0) return;
    let cancelled = false;
    api
      .get<{ items: Team[] }>('/teams')
      .then((res) => {
        if (!cancelled) {
          setFallbackTeams(Array.isArray(res.items) ? res.items : []);
        }
      })
      .catch(() => {
        if (!cancelled) setFallbackTeams([]);
      });
    return () => {
      cancelled = true;
    };
  }, [navTeams]);

  const loadMemberships = useCallback(async () => {
    if (teams.length === 0) {
      setMemberships([]);
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const perTeam = await Promise.all(
        teams.map(async (team) => {
          try {
            const res = await api.get<{ items: RawTeamMember[] }>(
              `/teams/${team.teamId}/members`,
            );
            const matched = (res.items ?? []).filter(
              (m) =>
                m.status === 'active' &&
                m.memberType === memberType &&
                m.memberId === memberId,
            );
            return matched.map((m) => ({
              teamMemberId: m.teamMemberId,
              teamId: team.teamId,
              teamName: team.name,
              role: m.role,
              status: m.status,
            }));
          } catch {
            return [] as ResolvedTeamMembership[];
          }
        }),
      );
      setMemberships(perTeam.flat());
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load team memberships',
      );
    } finally {
      setIsLoading(false);
    }
  }, [memberId, memberType, teams]);

  useEffect(() => {
    void loadMemberships();
  }, [loadMemberships]);

  const availableTeamsToAdd = useMemo(() => {
    const activeIds = new Set(memberships.map((m) => m.teamId));
    return teams.filter((team) => !activeIds.has(team.teamId));
  }, [memberships, teams]);

  const roleOptions =
    memberType === 'athlete' ? ATHLETE_TEAM_ROLES : COACH_TEAM_ROLES;

  async function handleAddToTeam(e: FormEvent) {
    e.preventDefault();
    if (!targetTeamId) return;
    setIsMutating(true);
    setError(null);
    try {
      await api.post(`/teams/${targetTeamId}/members`, {
        memberId,
        memberType,
        role: targetRole,
      });
      setTargetTeamId('');
      await loadMemberships();
      await onUpdated?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to assign team membership',
      );
    } finally {
      setIsMutating(false);
    }
  }

  async function handleRemoveFromTeam(teamMemberId: string) {
    setIsMutating(true);
    setError(null);
    try {
      await api.delete(`/team-members/${teamMemberId}`);
      await loadMemberships();
      await onUpdated?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to remove team membership',
      );
    } finally {
      setIsMutating(false);
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3 text-sm text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {isLoading ? (
        <p className="text-sm text-sl-ink-muted">Loading team memberships...</p>
      ) : memberships.length === 0 ? (
        <p className="text-sm text-sl-ink-muted">
          {personName ? `${personName} is` : 'Not'} currently unassigned to any
          team.
        </p>
      ) : (
        <ul className="space-y-2.5">
          {memberships.map((membership) => (
            <li
              key={membership.teamMemberId}
              className="flex items-center justify-between gap-3 rounded-lg border border-sl-border bg-sl-surface-subtle px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/teams/${membership.teamId}`}
                  className="text-sm font-medium text-sl-pine hover:underline"
                >
                  {membership.teamName}
                </Link>
                <span className="inline-flex items-center rounded-full bg-sl-pine-soft border border-sl-pine/30 text-sl-pine px-2 py-0.5 text-xs font-medium">
                  {membership.role}
                </span>
              </div>
              <RoleGuard allowedRoles={ORG_TEAM_ASSIGNMENT_ROLES}>
                <button
                  type="button"
                  disabled={isMutating}
                  onClick={() => handleRemoveFromTeam(membership.teamMemberId)}
                  className="text-xs font-medium text-sl-danger hover:underline disabled:opacity-50"
                >
                  Remove
                </button>
              </RoleGuard>
            </li>
          ))}
        </ul>
      )}

      <RoleGuard allowedRoles={ORG_TEAM_ASSIGNMENT_ROLES}>
        {availableTeamsToAdd.length > 0 && (
          <form
            onSubmit={handleAddToTeam}
            className="pt-3 border-t border-sl-border flex flex-wrap items-end gap-2.5"
          >
            <div className="flex-1 min-w-[160px]">
              <label
                htmlFor={`assign-team-${memberId}`}
                className="block text-xs font-medium text-sl-ink mb-1"
              >
                Add to Team
              </label>
              <select
                id={`assign-team-${memberId}`}
                aria-label="Add to Team"
                value={targetTeamId}
                onChange={(e) => setTargetTeamId(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-2.5 py-1.5 text-sm"
              >
                <option value="">Select a team...</option>
                {availableTeamsToAdd.map((team) => (
                  <option key={team.teamId} value={team.teamId}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor={`assign-role-${memberId}`}
                className="block text-xs font-medium text-sl-ink mb-1"
              >
                Team Role
              </label>
              <select
                id={`assign-role-${memberId}`}
                aria-label="Team Role"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                className="rounded-lg border border-sl-border-strong bg-sl-surface text-sl-ink px-2.5 py-1.5 text-sm"
              >
                {roleOptions.map((role) => (
                  <option key={role.value} value={role.value}>
                    {role.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={isMutating || !targetTeamId}
              className="rounded-lg bg-sl-pine px-3.5 py-1.5 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
            >
              {isMutating ? 'Saving...' : 'Assign'}
            </button>
          </form>
        )}
      </RoleGuard>
    </div>
  );
}

export function ManagePersonTeamsModal({
  memberId,
  memberType,
  personName,
  onClose,
  onUpdated,
}: PersonTeamMembershipsManagerProps & { onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage teams for ${personName ?? memberType}`}
    >
      <div className="w-full max-w-lg rounded-2xl bg-sl-surface shadow-xl border border-sl-border p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-bold text-sl-ink">
              Manage Team Assignments
            </h2>
            {personName && (
              <p className="text-sm text-sl-ink-muted">{personName}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-1.5 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
          >
            Close
          </button>
        </div>

        <PersonTeamMembershipsManager
          memberId={memberId}
          memberType={memberType}
          personName={personName}
          onUpdated={onUpdated}
        />
      </div>
    </div>
  );
}
