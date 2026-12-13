'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { isOrgWideRole, useAuth, type UserRole } from '@/lib/auth-context';
import { useOptionalNav, type Team } from '@/lib/nav-context';
import {
  buildInviteLinkUrl,
  matchCoachToOrgMember,
  matchCoachToPendingInvite,
  type ManageableOrgRole,
  type OrgAccessMember,
  type ResendInvitationResponse,
} from '@/lib/org-access';
import { RoleGuard } from '@/components/role-guard';
import {
  TeamInvitationsPanel,
  type InvitationItem,
  type TeamInvitationPrefill,
} from '@/components/team-invitations-panel';
import {
  ManagePersonTeamsModal,
  TeamMembershipBadges,
  type DirectoryTeamMembership,
} from '@/components/person-team-memberships';

interface Coach {
  coachId: string;
  userId?: string | null;
  firstName: string;
  lastName: string;
  email: string;
  roleType?: 'head_coach' | 'assistant_coach' | 'ride_leader' | 'role_lead';
  nicaLicenseLevel?: 'none' | '1' | '2' | '3';
  licenseExpiresAt?: string | null;
  shadowRidesCompleted?: number;
  shadowCleared?: boolean;
  certifications: string[];
  status: string;
  teamMemberships?: DirectoryTeamMembership[];
}

const ROLE_LABELS: Record<NonNullable<Coach['roleType']>, string> = {
  head_coach: 'Head Coach',
  assistant_coach: 'Assistant Coach',
  ride_leader: 'Ride Leader',
  role_lead: 'Role Lead',
};

const ORG_ASSIGNMENT_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
];

const ORG_ACCESS_ADMIN_ROLES: ('SuperAdmin' | 'OrgAdmin')[] = [
  'SuperAdmin',
  'OrgAdmin',
];

const INVITE_MANAGER_ROLES: UserRole[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const INVITE_MANAGER_ROLE_SET: ReadonlySet<string> = new Set(
  INVITE_MANAGER_ROLES,
);

const ORG_ACCESS_VIEWER_ROLE_SET: ReadonlySet<string> = new Set(
  ORG_ASSIGNMENT_ROLES,
);

function isExpiringSoon(dateStr?: string | null): boolean {
  if (!dateStr) return false;
  const expires = new Date(dateStr).getTime();
  const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
  return expires - Date.now() <= sixtyDaysMs;
}

export default function CoachesPage() {
  const { user, orgRole, getEffectiveRole } = useAuth();
  const nav = useOptionalNav();
  const router = useRouter();
  const [teamFilter, setTeamFilter] = useState('all');
  const [fallbackTeams, setFallbackTeams] = useState<Team[]>([]);
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [orgAccessMembers, setOrgAccessMembers] = useState<OrgAccessMember[]>(
    [],
  );
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [invitePrefill, setInvitePrefill] =
    useState<TeamInvitationPrefill | null>(null);
  const [updatingOrgUserId, setUpdatingOrgUserId] = useState<string | null>(
    null,
  );
  const [resendingInviteId, setResendingInviteId] = useState<string | null>(
    null,
  );
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    tone: 'success' | 'warning';
    message: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [managingCoach, setManagingCoach] = useState<Coach | null>(null);

  const navTeams = nav?.teams;
  const authorizedTeams = navTeams ?? fallbackTeams;
  const canFilterUnassigned = isOrgWideRole(orgRole);
  const canViewOrgAccess = Boolean(
    orgRole && ORG_ACCESS_VIEWER_ROLE_SET.has(orgRole),
  );
  const effectiveOrgOrTopRole = getEffectiveRole();
  const canLoadInvitations =
    canViewOrgAccess ||
    Boolean(
      effectiveOrgOrTopRole &&
        INVITE_MANAGER_ROLE_SET.has(effectiveOrgOrTopRole),
    );

  useEffect(() => {
    if (nav || !user) return;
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
  }, [nav, user]);

  const fetchCoaches = useCallback(
    async (options?: { silent?: boolean }) => {
      try {
        if (!options?.silent) {
          setIsLoading(true);
        }
        setError(null);
        const query = new URLSearchParams({ limit: '100' });
        if (teamFilter !== 'all') {
          query.set('teamId', teamFilter);
        }

        const [coachesRes, orgAccessRes, invitationsRes] = await Promise.all([
          api.get<{ items: Coach[] }>(`/coaches?${query.toString()}`),
          canViewOrgAccess
            ? api
                .get<{ items: OrgAccessMember[] }>('/org-access')
                .catch(() => ({ items: [] as OrgAccessMember[] }))
            : Promise.resolve({ items: [] as OrgAccessMember[] }),
          canLoadInvitations
            ? api
                .get<{ items: InvitationItem[] }>('/invitations')
                .catch(() => ({ items: [] as InvitationItem[] }))
            : Promise.resolve({ items: [] as InvitationItem[] }),
        ]);

        setCoaches(coachesRes.items ?? []);
        if (canViewOrgAccess) {
          setOrgAccessMembers(orgAccessRes.items ?? []);
        }
        if (canLoadInvitations) {
          setInvitations(invitationsRes.items ?? []);
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load coaches',
        );
      } finally {
        if (!options?.silent) {
          setIsLoading(false);
        }
      }
    },
    [teamFilter, canViewOrgAccess, canLoadInvitations],
  );

  useEffect(() => {
    if (user?.userId) {
      void fetchCoaches();
    }
  }, [user?.userId, fetchCoaches]);

  const coachMatches = useMemo(() => {
    const matchedMemberIds = new Set<string>();
    const byCoachId = new Map<
      string,
      { orgMember?: OrgAccessMember; pendingInvite?: InvitationItem }
    >();

    for (const coach of coaches) {
      const orgMember = matchCoachToOrgMember(coach, orgAccessMembers);
      if (orgMember) {
        matchedMemberIds.add(orgMember.userId);
      }
      const pendingInvite = matchCoachToPendingInvite(coach.email, invitations);
      byCoachId.set(coach.coachId, { orgMember, pendingInvite });
    }

    const unmatchedOrgMembers = orgAccessMembers.filter(
      (member) => !matchedMemberIds.has(member.userId),
    );

    return { byCoachId, unmatchedOrgMembers };
  }, [coaches, orgAccessMembers, invitations]);

  async function handleUpdateOrgRole(
    member: OrgAccessMember,
    nextOrgRole: ManageableOrgRole | null,
    displayName: string,
  ) {
    setActionError(null);
    setActionNotice(null);
    setUpdatingOrgUserId(member.userId);
    try {
      const updated = await api.put<OrgAccessMember>(
        `/org-access/${member.userId}`,
        { orgRole: nextOrgRole },
      );
      setOrgAccessMembers((prev) =>
        prev.map((m) => (m.userId === member.userId ? updated : m)),
      );
      setActionNotice({
        tone: 'success',
        message:
          nextOrgRole === null
            ? `Revoked organization role for ${displayName}.`
            : `Updated organization role for ${displayName} to ${nextOrgRole}.`,
      });
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Failed to update organization access',
      );
    } finally {
      setUpdatingOrgUserId(null);
    }
  }

  function handleCopyInviteLink(inv: InvitationItem) {
    if (typeof window === 'undefined') return;
    const url = buildInviteLinkUrl(inv.code);
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedInviteId(inv.invitationId);
    window.setTimeout(() => setCopiedInviteId(null), 2000);
  }

  async function handleResendInvite(inv: InvitationItem) {
    setActionError(null);
    setActionNotice(null);
    setResendingInviteId(inv.invitationId);
    try {
      const res = await api.post<ResendInvitationResponse>(
        `/invitations/${inv.invitationId}/resend`,
      );
      if (res.emailSent) {
        setActionNotice({
          tone: 'success',
          message: `Invite email resent to ${res.email}.`,
        });
      } else {
        setActionNotice({
          tone: 'warning',
          message: `Could not resend invite email to ${res.email} (${res.emailError || 'SES not configured'}) — copy and share the invite link instead.`,
        });
      }
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Failed to resend invitation email',
      );
    } finally {
      setResendingInviteId(null);
    }
  }

  function handleQuickInviteCoach(coach: Coach) {
    const activeTeamIds = (coach.teamMemberships ?? [])
      .filter((tm) => tm.status === 'active')
      .map((tm) => tm.teamId);
    setInvitePrefill({
      email: coach.email,
      teamIds: activeTeamIds,
      nonce: Date.now(),
    });
    document
      .getElementById('invite-staff')
      ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-gray-500">Loading coaches...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 p-4">
        <p className="text-red-800">{error}</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold text-gray-900">
              All Coaches &amp; Invites
            </h1>
            <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 px-3 py-0.5 text-xs font-semibold">
              Organization Directory
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Organization-wide coach directory, team assignments, NICA license
            levels, and staff invitations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by team"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
          >
            <option value="all">All Authorized Teams</option>
            {authorizedTeams.map((team) => (
              <option key={team.teamId} value={team.teamId}>
                {team.name}
              </option>
            ))}
            {canFilterUnassigned && (
              <option value="unassigned">Unassigned</option>
            )}
          </select>
          <RoleGuard
            allowedRoles={[
              'SuperAdmin',
              'OrgAdmin',
              'OrgManager',
              'TeamAdmin',
              'TeamManager',
            ]}
          >
            <button
              type="button"
              onClick={() => router.push('/coaches/new')}
              className="rounded-lg bg-blue-600 px-4 py-2 text-white font-semibold hover:bg-blue-700 transition-colors"
            >
              Add Coach
            </button>
          </RoleGuard>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="mb-6 rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}

      {actionNotice && (
        <div
          role="status"
          className={`mb-6 rounded-lg border p-4 text-sm ${
            actionNotice.tone === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          {actionNotice.message}
        </div>
      )}

      <div className="rounded-xl bg-white shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Name
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Teams
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Account &amp; Org Access
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Role
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                NICA License
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                License Expiry
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Shadow Clearance
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {coaches.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-6 py-12 text-center text-sm text-gray-500"
                >
                  {teamFilter === 'all'
                    ? 'No coaches yet. Click "Add Coach" to get started.'
                    : 'No coaches match the selected team filter.'}
                </td>
              </tr>
            ) : (
              coaches.map((coach) => {
                const expiring = isExpiringSoon(coach.licenseExpiresAt);
                const matched = coachMatches.byCoachId.get(coach.coachId);
                const orgMember = matched?.orgMember;
                const pendingInvite = matched?.pendingInvite;
                const isAccountActive = Boolean(orgMember || coach.userId);
                const isSelf = Boolean(
                  orgMember && user?.userId && orgMember.userId === user.userId,
                );
                const isSelfOrgAdmin = Boolean(
                  isSelf && orgMember?.orgRole === 'OrgAdmin',
                );
                const isUpdatingMember = Boolean(
                  orgMember && updatingOrgUserId === orgMember.userId,
                );
                const coachDisplayName = `${coach.firstName} ${coach.lastName}`;

                return (
                  <tr
                    key={coach.coachId}
                    className="border-b border-gray-100 hover:bg-gray-50"
                  >
                    <td className="px-6 py-4">
                      <Link
                        href={`/coaches/${coach.coachId}`}
                        className="text-blue-600 hover:underline font-medium"
                      >
                        {coachDisplayName}
                      </Link>
                      <div className="text-xs text-gray-500">{coach.email}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <TeamMembershipBadges
                          memberships={coach.teamMemberships}
                        />
                        <RoleGuard allowedRoles={ORG_ASSIGNMENT_ROLES}>
                          <button
                            type="button"
                            onClick={() => setManagingCoach(coach)}
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            Manage Teams
                          </button>
                        </RoleGuard>
                      </div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isAccountActive ? (
                            <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-xs font-medium">
                              Account Active
                            </span>
                          ) : pendingInvite ? (
                            <span className="inline-flex items-center rounded-full bg-blue-100 text-blue-800 px-2.5 py-0.5 text-xs font-medium">
                              Invite Pending
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-amber-100 text-amber-800 px-2.5 py-0.5 text-xs font-medium">
                              Not Invited
                            </span>
                          )}

                          {orgMember && (
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                orgMember.orgRole
                                  ? 'bg-purple-50 border border-purple-200 text-purple-800'
                                  : 'bg-gray-100 text-gray-700'
                              }`}
                            >
                              {orgMember.orgRole ?? 'Team-Only'}
                            </span>
                          )}

                          {isSelf && (
                            <span className="text-xs font-medium text-gray-500">
                              (You)
                            </span>
                          )}
                        </div>

                        {orgMember && (
                          <RoleGuard allowedRoles={ORG_ACCESS_ADMIN_ROLES}>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <select
                                aria-label={`Org role for ${coachDisplayName}`}
                                value={orgMember.orgRole ?? ''}
                                disabled={isUpdatingMember || isSelfOrgAdmin}
                                onChange={(e) =>
                                  handleUpdateOrgRole(
                                    orgMember,
                                    (e.target.value || null) as
                                      | ManageableOrgRole
                                      | null,
                                    coachDisplayName,
                                  )
                                }
                                className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 disabled:bg-gray-50 disabled:text-gray-500"
                              >
                                <option value="OrgAdmin">OrgAdmin</option>
                                <option value="OrgManager">OrgManager</option>
                                <option value="OrgUser">OrgUser</option>
                                <option value="">
                                  Team-Only (No Org Role)
                                </option>
                              </select>
                              {orgMember.orgRole !== null && (
                                <button
                                  type="button"
                                  disabled={isUpdatingMember || isSelfOrgAdmin}
                                  onClick={() =>
                                    handleUpdateOrgRole(
                                      orgMember,
                                      null,
                                      coachDisplayName,
                                    )
                                  }
                                  className="rounded-md border border-red-200 px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                                >
                                  {isUpdatingMember
                                    ? 'Updating...'
                                    : 'Revoke Org'}
                                </button>
                              )}
                            </div>
                          </RoleGuard>
                        )}

                        {!isAccountActive && pendingInvite && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleCopyInviteLink(pendingInvite)
                              }
                              className="rounded-md border border-gray-300 px-2 py-0.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                            >
                              {copiedInviteId === pendingInvite.invitationId
                                ? 'Copied!'
                                : 'Copy Link'}
                            </button>
                            {Boolean(pendingInvite.email) && (
                              <button
                                type="button"
                                disabled={
                                  resendingInviteId ===
                                  pendingInvite.invitationId
                                }
                                onClick={() =>
                                  handleResendInvite(pendingInvite)
                                }
                                className="rounded-md border border-blue-200 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                              >
                                {resendingInviteId ===
                                pendingInvite.invitationId
                                  ? 'Sending...'
                                  : 'Resend Email'}
                              </button>
                            )}
                          </div>
                        )}

                        {!isAccountActive && !pendingInvite && (
                          <RoleGuard allowedRoles={INVITE_MANAGER_ROLES}>
                            <div>
                              <button
                                type="button"
                                onClick={() => handleQuickInviteCoach(coach)}
                                className="rounded-md border border-blue-200 px-2.5 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-50"
                              >
                                Invite
                              </button>
                            </div>
                          </RoleGuard>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-700">
                      {coach.roleType ? ROLE_LABELS[coach.roleType] : 'Coach'}
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {coach.nicaLicenseLevel &&
                      coach.nicaLicenseLevel !== 'none' ? (
                        <span className="inline-flex items-center rounded-full bg-blue-100 text-blue-800 px-2.5 py-0.5 text-xs font-medium">
                          Level {coach.nicaLicenseLevel}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">
                          Unlicensed
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-xs">
                      {coach.licenseExpiresAt ? (
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium ${
                            expiring
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {coach.licenseExpiresAt}
                        </span>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-xs">
                      {coach.shadowCleared ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 font-medium">
                          Cleared
                        </span>
                      ) : (
                        <span className="text-gray-600">
                          {coach.shadowRidesCompleted ?? 0} shadow ride(s)
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          coach.status === 'active'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-gray-100 text-gray-800'
                        }`}
                      >
                        {coach.status}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {canViewOrgAccess && coachMatches.unmatchedOrgMembers.length > 0 && (
        <section className="mt-8 rounded-xl bg-white shadow-sm border border-gray-200 p-6">
          <div className="mb-4">
            <h2 className="text-lg font-bold text-gray-900">
              Other Organization Accounts
            </h2>
            <p className="text-sm text-gray-500">
              Signed-in organization accounts without a matching coach profile
              in this directory view.
            </p>
          </div>
          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500">
                  <th className="px-4 py-2.5">Account</th>
                  <th className="px-4 py-2.5">Org Role</th>
                  <th className="px-4 py-2.5 text-right">Access Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {coachMatches.unmatchedOrgMembers.map((member) => {
                  const displayName =
                    member.coachName || member.email || member.username;
                  const isSelf = Boolean(
                    user?.userId && member.userId === user.userId,
                  );
                  const isSelfOrgAdmin = Boolean(
                    isSelf && member.orgRole === 'OrgAdmin',
                  );
                  const isUpdatingMember = updatingOrgUserId === member.userId;

                  return (
                    <tr key={member.userId} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900">
                          {displayName}{' '}
                          {isSelf && (
                            <span className="text-xs font-normal text-gray-500">
                              (You)
                            </span>
                          )}
                        </div>
                        {member.email && member.email !== displayName && (
                          <div className="text-xs text-gray-500">
                            {member.email}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            member.orgRole
                              ? 'bg-purple-50 border border-purple-200 text-purple-800'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {member.orgRole ?? 'Team-Only'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <RoleGuard allowedRoles={ORG_ACCESS_ADMIN_ROLES}>
                          <div className="inline-flex flex-wrap items-center justify-end gap-2">
                            <select
                              aria-label={`Org role for ${displayName}`}
                              value={member.orgRole ?? ''}
                              disabled={isUpdatingMember || isSelfOrgAdmin}
                              onChange={(e) =>
                                handleUpdateOrgRole(
                                  member,
                                  (e.target.value || null) as
                                    | ManageableOrgRole
                                    | null,
                                  displayName,
                                )
                              }
                              className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-800 disabled:bg-gray-50 disabled:text-gray-500"
                            >
                              <option value="OrgAdmin">OrgAdmin</option>
                              <option value="OrgManager">OrgManager</option>
                              <option value="OrgUser">OrgUser</option>
                              <option value="">Team-Only (No Org Role)</option>
                            </select>
                            {member.orgRole !== null && (
                              <button
                                type="button"
                                disabled={isUpdatingMember || isSelfOrgAdmin}
                                onClick={() =>
                                  handleUpdateOrgRole(member, null, displayName)
                                }
                                className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                              >
                                {isUpdatingMember
                                  ? 'Updating...'
                                  : 'Revoke Org'}
                              </button>
                            )}
                          </div>
                        </RoleGuard>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <RoleGuard allowedRoles={INVITE_MANAGER_ROLES}>
        <TeamInvitationsPanel
          prefill={invitePrefill}
          onInvitationsChange={setInvitations}
        />
      </RoleGuard>

      {managingCoach && (
        <ManagePersonTeamsModal
          memberId={managingCoach.coachId}
          memberType="coach"
          personName={`${managingCoach.firstName} ${managingCoach.lastName}`}
          onClose={() => setManagingCoach(null)}
          onUpdated={() => fetchCoaches({ silent: true })}
        />
      )}
    </div>
  );
}
