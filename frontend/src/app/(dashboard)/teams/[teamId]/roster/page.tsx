'use client';

import { useEffect, useMemo, useState, useCallback, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useOptionalNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';
import {
  FamilyInvitationsPanel,
  type RosterAthleteOption,
} from '@/components/family-invitations-panel';

interface TeamMember {
  teamMemberId: string;
  teamId?: string;
  memberId: string;
  memberType: 'athlete' | 'coach';
  role: string;
  jerseyNumber?: string | null;
  status: string;
}

interface MemberDetails {
  firstName: string;
  lastName: string;
  email: string;
  dateOfBirth?: string | null;
  userId?: string | null;
}

interface Athlete {
  athleteId: string;
  firstName: string;
  lastName: string;
  email: string;
  dateOfBirth?: string | null;
  userId?: string | null;
}

interface Coach {
  coachId: string;
  firstName: string;
  lastName: string;
  email: string;
}

interface AddMemberForm {
  memberType: 'athlete' | 'coach';
  memberId: string;
  role: string;
  jerseyNumber: string;
}

const TEAM_MANAGER_ROLES: Array<
  'SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager'
> = ['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager'];

const ATHLETE_ROLES = [
  { value: 'player', label: 'Player' },
  { value: 'captain', label: 'Captain' },
];

const COACH_ROLES = [
  { value: 'head_coach', label: 'Head Coach' },
  { value: 'assistant_coach', label: 'Assistant Coach' },
  { value: 'manager', label: 'Manager' },
];

export default function RosterPage() {
  const { teamId } = useParams() as { teamId: string };
  const { user } = useAuth();
  const nav = useOptionalNav();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [memberDetailsMap, setMemberDetailsMap] = useState<
    Record<string, MemberDetails>
  >({});
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [availableMembers, setAvailableMembers] = useState<
    Array<{ id: string; label: string }>
  >([]);
  const [isFetchingMembers, setIsFetchingMembers] = useState(false);
  const [addForm, setAddForm] = useState<AddMemberForm>({
    memberType: 'athlete',
    memberId: '',
    role: 'player',
    jerseyNumber: '',
  });

  const currentTeam = nav?.teams.find((t) => t.teamId === teamId) ?? null;

  const fetchMembers = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const { items: rawMembers } = await api.get<{ items: TeamMember[] }>(
        `/teams/${teamId}/members`,
      );
      const activeMembers = (rawMembers ?? []).filter(
        (m) => m.status === 'active',
      );
      setMembers(activeMembers);

      const detailsMap: Record<string, MemberDetails> = {};
      const hasAthletes = activeMembers.some((m) => m.memberType === 'athlete');
      const hasCoaches = activeMembers.some((m) => m.memberType === 'coach');

      const [teamAthletes, teamCoaches] = await Promise.all([
        hasAthletes
          ? api
              .get<{ items: Athlete[] }>(
                `/athletes?teamId=${encodeURIComponent(teamId)}&limit=200`,
              )
              .then((res) => res.items ?? [])
              .catch(() => [] as Athlete[])
          : Promise.resolve([] as Athlete[]),
        hasCoaches
          ? api
              .get<{ items: Coach[] }>(
                `/coaches?teamId=${encodeURIComponent(teamId)}&limit=200`,
              )
              .then((res) => res.items ?? [])
              .catch(() => [] as Coach[])
          : Promise.resolve([] as Coach[]),
      ]);

      for (const athlete of teamAthletes) {
        detailsMap[athlete.athleteId] = {
          firstName: athlete.firstName,
          lastName: athlete.lastName,
          email: athlete.email,
          dateOfBirth: athlete.dateOfBirth ?? null,
          userId: athlete.userId ?? null,
        };
      }
      for (const coach of teamCoaches) {
        detailsMap[coach.coachId] = {
          firstName: coach.firstName,
          lastName: coach.lastName,
          email: coach.email,
        };
      }

      // Fallback individual lookup for any active member missing from batch list
      const missingMembers = activeMembers.filter(
        (m) => !detailsMap[m.memberId],
      );
      await Promise.all(
        missingMembers.map(async (member) => {
          try {
            if (member.memberType === 'athlete') {
              const athlete = await api.get<Athlete>(
                `/athletes/${member.memberId}`,
              );
              detailsMap[member.memberId] = {
                firstName: athlete.firstName,
                lastName: athlete.lastName,
                email: athlete.email,
                dateOfBirth: athlete.dateOfBirth ?? null,
                userId: athlete.userId ?? null,
              };
            } else {
              const coach = await api.get<Coach>(`/coaches/${member.memberId}`);
              detailsMap[member.memberId] = {
                firstName: coach.firstName,
                lastName: coach.lastName,
                email: coach.email,
              };
            }
          } catch {
            detailsMap[member.memberId] = {
              firstName: 'Unknown',
              lastName: '',
              email: '',
            };
          }
        }),
      );

      setMemberDetailsMap(detailsMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load roster');
    } finally {
      setIsLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    if (user?.userId && teamId) {
      void fetchMembers();
    }
  }, [user?.userId, teamId, fetchMembers]);

  const fetchAvailableMembers = useCallback(
    async (memberType: 'athlete' | 'coach') => {
      setIsFetchingMembers(true);
      setAvailableMembers([]);
      const existingIds = new Set(
        members
          .filter((m) => m.memberType === memberType && m.status === 'active')
          .map((m) => m.memberId),
      );
      try {
        if (memberType === 'athlete') {
          const data = await api.get<{ items: Athlete[] }>('/athletes?limit=200');
          setAvailableMembers(
            (data.items ?? [])
              .filter((a) => !existingIds.has(a.athleteId))
              .map((a) => ({
                id: a.athleteId,
                label: `${a.firstName} ${a.lastName}${a.email ? ` (${a.email})` : ''}`,
              })),
          );
        } else {
          const data = await api.get<{ items: Coach[] }>('/coaches?limit=200');
          setAvailableMembers(
            (data.items ?? [])
              .filter((c) => !existingIds.has(c.coachId))
              .map((c) => ({
                id: c.coachId,
                label: `${c.firstName} ${c.lastName}${c.email ? ` (${c.email})` : ''}`,
              })),
          );
        }
      } catch {
        setAvailableMembers([]);
      } finally {
        setIsFetchingMembers(false);
      }
    },
    [members],
  );

  useEffect(() => {
    if (showAddForm) {
      void fetchAvailableMembers(addForm.memberType);
    }
  }, [showAddForm, addForm.memberType, fetchAvailableMembers]);

  const handleMemberTypeChange = (memberType: 'athlete' | 'coach') => {
    setAddForm((prev) => ({
      ...prev,
      memberType,
      memberId: '',
      role: memberType === 'athlete' ? 'player' : 'assistant_coach',
    }));
  };

  const handleAddMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!addForm.memberId || !addForm.role) return;
    setIsSubmitting(true);
    setError(null);

    try {
      await api.post<TeamMember>(`/teams/${teamId}/members`, {
        memberType: addForm.memberType,
        memberId: addForm.memberId,
        role: addForm.role,
        ...(addForm.jerseyNumber ? { jerseyNumber: addForm.jerseyNumber } : {}),
      });
      setShowAddForm(false);
      setAddForm({
        memberType: 'athlete',
        memberId: '',
        role: 'player',
        jerseyNumber: '',
      });
      await fetchMembers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add member');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemoveMember = async (teamMemberId: string) => {
    setError(null);
    try {
      await api.delete(`/team-members/${teamMemberId}`);
      setMembers((prev) => prev.filter((m) => m.teamMemberId !== teamMemberId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove member');
    }
  };

  const rosterAthletes = useMemo<RosterAthleteOption[]>(
    () =>
      members
        .filter((m) => m.memberType === 'athlete' && m.status === 'active')
        .map((m) => {
          const details = memberDetailsMap[m.memberId];
          return {
            athleteId: m.memberId,
            firstName: details?.firstName ?? 'Unknown',
            lastName: details?.lastName ?? '',
            email: details?.email ?? '',
            dateOfBirth: details?.dateOfBirth ?? null,
            userId: details?.userId ?? null,
          };
        }),
    [members, memberDetailsMap],
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading roster...</div>
      </div>
    );
  }

  const roleOptions =
    addForm.memberType === 'athlete' ? ATHLETE_ROLES : COACH_ROLES;

  return (
    <div>
      <div className="mb-6">
        <Link
          href={`/teams/${teamId}`}
          className="text-sm text-sl-pine hover:underline"
        >
          &larr; Back to Team
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold text-sl-ink">
              {currentTeam ? `${currentTeam.name} Roster` : 'Team Roster'}
            </h1>
            <span className="inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 px-3 py-0.5 text-xs font-semibold">
              Team Roster
            </span>
          </div>
          <p className="text-sm text-sl-ink-muted mt-1">
            Active athletes and coaches assigned to this team.
          </p>
        </div>
        <RoleGuard allowedRoles={TEAM_MANAGER_ROLES} teamId={teamId}>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/teams/${teamId}/coaches#invite-staff`}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2 text-sm font-semibold text-sl-ink hover:bg-sl-surface-subtle transition-colors"
            >
              Invite Staff
            </Link>
            <button
              type="button"
              onClick={() => setShowAddForm(!showAddForm)}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sm text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors"
            >
              {showAddForm ? 'Cancel' : 'Add Existing Member'}
            </button>
          </div>
        </RoleGuard>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 mb-6"
        >
          <p className="text-red-800 dark:text-red-200">{error}</p>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAddMember}
          className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 mb-6 space-y-4"
        >
          <h2 className="text-lg font-semibold text-sl-ink">
            Add Existing Member to Team
          </h2>
          <p className="text-xs text-sl-ink-muted">
            Link an existing organization athlete or coach to this team without
            creating a duplicate profile.
          </p>

          <div>
            <label
              htmlFor="memberType"
              className="block text-sm font-medium text-sl-ink mb-1"
            >
              Member Type *
            </label>
            <select
              id="memberType"
              value={addForm.memberType}
              onChange={(e) =>
                handleMemberTypeChange(e.target.value as 'athlete' | 'coach')
              }
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            >
              <option value="athlete">Athlete</option>
              <option value="coach">Coach</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="memberId"
              className="block text-sm font-medium text-sl-ink mb-1"
            >
              {addForm.memberType === 'athlete' ? 'Athlete' : 'Coach'} *
            </label>
            {isFetchingMembers ? (
              <div className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink-muted">
                Loading{' '}
                {addForm.memberType === 'athlete' ? 'athletes' : 'coaches'}...
              </div>
            ) : availableMembers.length === 0 ? (
              <div className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink-muted">
                No available{' '}
                {addForm.memberType === 'athlete' ? 'athletes' : 'coaches'}{' '}
                found.{' '}
                <Link
                  href={
                    addForm.memberType === 'athlete'
                      ? '/athletes/new'
                      : '/coaches/new'
                  }
                  className="text-sl-pine hover:underline"
                >
                  Create one first
                </Link>
                .
              </div>
            ) : (
              <select
                id="memberId"
                required
                value={addForm.memberId}
                onChange={(e) =>
                  setAddForm((prev) => ({ ...prev, memberId: e.target.value }))
                }
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
              >
                <option value="">
                  Select{' '}
                  {addForm.memberType === 'athlete' ? 'an athlete' : 'a coach'}
                </option>
                {availableMembers.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.label}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label
              htmlFor="role"
              className="block text-sm font-medium text-sl-ink mb-1"
            >
              Team Role *
            </label>
            <select
              id="role"
              required
              value={addForm.role}
              onChange={(e) =>
                setAddForm((prev) => ({ ...prev, role: e.target.value }))
              }
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            >
              {roleOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          {addForm.memberType === 'athlete' && (
            <div>
              <label
                htmlFor="jerseyNumber"
                className="block text-sm font-medium text-sl-ink mb-1"
              >
                Jersey Number
              </label>
              <input
                type="text"
                id="jerseyNumber"
                value={addForm.jerseyNumber}
                onChange={(e) =>
                  setAddForm((prev) => ({
                    ...prev,
                    jerseyNumber: e.target.value,
                  }))
                }
                placeholder="e.g. 10"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={
              isSubmitting || availableMembers.length === 0 || !addForm.memberId
            }
            className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors disabled:opacity-50"
          >
            {isSubmitting ? 'Adding...' : 'Add to Roster'}
          </button>
        </form>
      )}

      <div className="rounded-xl bg-sl-surface shadow-sm border border-sl-border overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-sl-border">
              <th className="px-6 py-3 text-left text-sm font-medium text-sl-ink-muted">
                Name
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-sl-ink-muted">
                Type
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-sl-ink-muted">
                Team Role
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-sl-ink-muted">
                Jersey #
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-sl-ink-muted">
                Status
              </th>
              <th className="px-6 py-3 text-right text-sm font-medium text-sl-ink-muted">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {members.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-6 py-12 text-center text-sm text-sl-ink-muted"
                >
                  No active members on this team yet.
                </td>
              </tr>
            ) : (
              members.map((member) => {
                const details = memberDetailsMap[member.memberId];
                const fullName = details
                  ? `${details.firstName} ${details.lastName}`.trim()
                  : 'Unknown';
                const detailHref =
                  member.memberType === 'athlete'
                    ? `/athletes/${member.memberId}`
                    : `/coaches/${member.memberId}`;

                return (
                  <tr
                    key={member.teamMemberId}
                    className="border-b border-sl-border hover:bg-sl-surface-subtle"
                  >
                    <td className="px-6 py-4 text-sm font-medium text-sl-ink">
                      <Link
                        href={detailHref}
                        className="text-sl-pine hover:underline"
                      >
                        {fullName}
                      </Link>
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          member.memberType === 'athlete'
                            ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200'
                            : 'bg-purple-100 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200'
                        }`}
                      >
                        {member.memberType}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm text-sl-ink">
                      {member.role || '-'}
                    </td>
                    <td className="px-6 py-4 text-sm text-sl-ink">
                      {member.jerseyNumber || '-'}
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200">
                        {member.status}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <RoleGuard
                        allowedRoles={TEAM_MANAGER_ROLES}
                        teamId={teamId}
                      >
                        <button
                          type="button"
                          onClick={() => handleRemoveMember(member.teamMemberId)}
                          className="text-sm text-red-800 dark:text-red-200 hover:underline"
                        >
                          Remove
                        </button>
                      </RoleGuard>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <RoleGuard allowedRoles={TEAM_MANAGER_ROLES} teamId={teamId}>
        <div className="mt-8">
          <FamilyInvitationsPanel teamId={teamId} athletes={rosterAthletes} />
        </div>
      </RoleGuard>
    </div>
  );
}
