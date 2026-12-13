'use client';

import { useEffect, useState, useCallback, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useOptionalNav } from '@/lib/nav-context';
import { matchCoachToPendingInvite } from '@/lib/org-access';
import { RoleGuard } from '@/components/role-guard';
import {
  TeamInvitationsPanel,
  type InvitationItem,
  type TeamInvitationPrefill,
} from '@/components/team-invitations-panel';

interface TeamMember {
  teamMemberId: string;
  teamId?: string;
  memberId: string;
  memberType: 'athlete' | 'coach';
  role: string;
  status: string;
}

interface CoachInfo {
  coachId: string;
  userId?: string | null;
  firstName: string;
  lastName: string;
  email: string;
  certifications?: string[];
  specialties?: string[];
}

const TEAM_MANAGER_ROLES: Array<
  'SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager'
> = ['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager'];

export default function TeamCoachesPage() {
  const { teamId } = useParams() as { teamId: string };
  const { user } = useAuth();
  const nav = useOptionalNav();
  const [coaches, setCoaches] = useState<
    Array<TeamMember & { details: CoachInfo }>
  >([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [invitePrefill, setInvitePrefill] =
    useState<TeamInvitationPrefill | null>(null);
  const [availableCoaches, setAvailableCoaches] = useState<CoachInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [selectedCoachId, setSelectedCoachId] = useState('');
  const [selectedRole, setSelectedRole] = useState('assistant_coach');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const currentTeam = nav?.teams.find((t) => t.teamId === teamId) ?? null;

  const fetchCoaches = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const [{ items: members }, invitationsRes] = await Promise.all([
        api.get<{ items: TeamMember[] }>(`/teams/${teamId}/members`),
        api
          .get<{ items: InvitationItem[] }>('/invitations')
          .catch(() => ({ items: [] as InvitationItem[] })),
      ]);
      setInvitations(invitationsRes.items ?? []);
      const coachMembers = (members ?? []).filter(
        (m) => m.memberType === 'coach' && m.status === 'active',
      );

      // Batch fetch team coaches first, with individual fallback
      const batchCoaches =
        coachMembers.length > 0
          ? await api
              .get<{ items: CoachInfo[] }>(
                `/coaches?teamId=${encodeURIComponent(teamId)}&limit=200`,
              )
              .then((res) => res.items ?? [])
              .catch(() => [] as CoachInfo[])
          : [];
      const coachMap = new Map(batchCoaches.map((c) => [c.coachId, c]));

      const withDetails = await Promise.all(
        coachMembers.map(async (member) => {
          const cached = coachMap.get(member.memberId);
          if (cached) {
            return { ...member, details: cached };
          }
          try {
            const details = await api.get<CoachInfo>(
              `/coaches/${member.memberId}`,
            );
            return { ...member, details };
          } catch {
            return {
              ...member,
              details: {
                coachId: member.memberId,
                firstName: 'Unknown',
                lastName: '',
                email: '',
                certifications: [],
                specialties: [],
              },
            };
          }
        }),
      );
      setCoaches(withDetails);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load coaches');
    } finally {
      setIsLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    if (user?.userId && teamId) {
      void fetchCoaches();
    }
  }, [user?.userId, teamId, fetchCoaches]);

  // Load available coaches when add form opens
  useEffect(() => {
    if (!showAddForm) return;

    async function loadAvailable() {
      try {
        const { items: allCoaches } = await api.get<{ items: CoachInfo[] }>(
          '/coaches?limit=200',
        );
        const existingIds = new Set(coaches.map((c) => c.memberId));
        setAvailableCoaches(
          (allCoaches ?? []).filter((c) => !existingIds.has(c.coachId)),
        );
      } catch {
        setAvailableCoaches([]);
      }
    }

    void loadAvailable();
  }, [showAddForm, coaches]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCoachId) return;
    setIsSubmitting(true);
    setError(null);

    try {
      await api.post(`/teams/${teamId}/members`, {
        memberId: selectedCoachId,
        memberType: 'coach',
        role: selectedRole,
      });
      setShowAddForm(false);
      setSelectedCoachId('');
      await fetchCoaches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add coach');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRemove = async (teamMemberId: string) => {
    setError(null);
    try {
      await api.delete(`/team-members/${teamMemberId}`);
      setCoaches((prev) => prev.filter((c) => c.teamMemberId !== teamMemberId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove coach');
    }
  };

  function handleScrollToInvites() {
    const el = document.getElementById('invite-staff');
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  function handleQuickInviteCoach(coach: CoachInfo) {
    setInvitePrefill({
      email: coach.email,
      teamIds: [teamId],
      nonce: Date.now(),
    });
    handleScrollToInvites();
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-gray-500">Loading coaches...</div>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <Link
          href={`/teams/${teamId}`}
          className="text-sm text-blue-600 hover:underline"
        >
          &larr; Back to Team
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold text-gray-900">
              {currentTeam ? `${currentTeam.name} Coaches` : 'Team Coaches'}
            </h1>
            <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-3 py-0.5 text-xs font-semibold">
              Team Roster
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Active coaches and ride leaders assigned to this team.
          </p>
        </div>
        <RoleGuard allowedRoles={TEAM_MANAGER_ROLES} teamId={teamId}>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleScrollToInvites}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 transition-colors"
            >
              Invite Staff
            </button>
            <button
              type="button"
              onClick={() => setShowAddForm(!showAddForm)}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white font-semibold hover:bg-blue-700 transition-colors"
            >
              {showAddForm ? 'Cancel' : 'Add Existing Member'}
            </button>
          </div>
        </RoleGuard>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 border border-red-200 p-4 mb-6"
        >
          <p className="text-red-800">{error}</p>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleAdd}
          className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 mb-6 space-y-4"
        >
          <h2 className="text-lg font-semibold text-gray-900">
            Add Existing Coach to Team
          </h2>
          <p className="text-xs text-gray-500">
            Link an existing organization coach to this team without creating a
            duplicate profile.
          </p>
          {availableCoaches.length === 0 ? (
            <div className="text-sm text-gray-500">
              No available coaches.{' '}
              <Link href="/coaches/new" className="text-blue-600 hover:underline">
                Create a new coach
              </Link>{' '}
              first.
            </div>
          ) : (
            <>
              <div>
                <label
                  htmlFor="select-existing-coach"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Select Coach *
                </label>
                <select
                  id="select-existing-coach"
                  required
                  value={selectedCoachId}
                  onChange={(e) => setSelectedCoachId(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Choose a coach...</option>
                  {availableCoaches.map((c) => (
                    <option key={c.coachId} value={c.coachId}>
                      {c.firstName} {c.lastName}
                      {c.email ? ` (${c.email})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="select-coach-role"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
                  Team Role
                </label>
                <select
                  id="select-coach-role"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="head_coach">Head Coach</option>
                  <option value="assistant_coach">Assistant Coach</option>
                  <option value="manager">Manager</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={isSubmitting || !selectedCoachId}
                className="rounded-lg bg-blue-600 px-4 py-2 text-white font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors"
              >
                {isSubmitting ? 'Adding...' : 'Add to Team'}
              </button>
            </>
          )}
        </form>
      )}

      <div className="rounded-xl bg-white shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">
                Name
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">
                Email
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">
                Team Role
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">
                Account / Invite
              </th>
              <th className="px-6 py-3 text-left text-sm font-medium text-gray-500">
                Certifications
              </th>
              <th className="px-6 py-3 text-right text-sm font-medium text-gray-500">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {coaches.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-6 py-12 text-center text-sm text-gray-500"
                >
                  No active coaches assigned to this team yet.
                </td>
              </tr>
            ) : (
              coaches.map((coach) => {
                const pendingInvite = matchCoachToPendingInvite(
                  coach.details.email,
                  invitations,
                );
                const isAccountActive = Boolean(coach.details.userId);

                return (
                  <tr
                    key={coach.teamMemberId}
                    className="border-b border-gray-100 hover:bg-gray-50"
                  >
                    <td className="px-6 py-4 text-sm font-medium text-gray-900">
                      <Link
                        href={`/coaches/${coach.memberId}`}
                        className="text-blue-600 hover:underline"
                      >
                        {coach.details.firstName} {coach.details.lastName}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-600">
                      {coach.details.email || '—'}
                    </td>
                    <td className="px-6 py-4">
                      <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium bg-purple-100 text-purple-800">
                        {coach.role}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {isAccountActive ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-xs font-medium">
                            Account Active
                          </span>
                        ) : pendingInvite ? (
                          <span className="inline-flex items-center rounded-full bg-blue-100 text-blue-800 px-2.5 py-0.5 text-xs font-medium">
                            Invite Pending
                          </span>
                        ) : (
                          <>
                            <span className="inline-flex items-center rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-xs font-medium">
                              Not Invited
                            </span>
                            <RoleGuard
                              allowedRoles={TEAM_MANAGER_ROLES}
                              teamId={teamId}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  handleQuickInviteCoach(coach.details)
                                }
                                className="rounded-md border border-blue-200 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                              >
                                Invite
                              </button>
                            </RoleGuard>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-1">
                        {(coach.details.certifications || []).map((cert) => (
                          <span
                            key={cert}
                            className="inline-flex items-center rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-600"
                          >
                            {cert}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right">
                      <RoleGuard
                        allowedRoles={TEAM_MANAGER_ROLES}
                        teamId={teamId}
                      >
                        <button
                          type="button"
                          onClick={() => handleRemove(coach.teamMemberId)}
                          className="text-sm text-red-600 hover:underline"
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
        <TeamInvitationsPanel
          defaultTeamId={teamId}
          prefill={invitePrefill}
          onInvitationsChange={setInvitations}
        />
      </RoleGuard>
    </div>
  );
}
