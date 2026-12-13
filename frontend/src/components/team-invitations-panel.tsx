'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { api } from '@/lib/api';
import {
  getTeamCapabilityRank,
  useAuth,
  type UserRole,
} from '@/lib/auth-context';
import { useOptionalNav, type Team } from '@/lib/nav-context';

export type StaffTeamRole =
  | 'TeamAdmin'
  | 'TeamManager'
  | 'RideLeader'
  | 'TeamUser';

export type InvitableOrgRole = 'OrgAdmin' | 'OrgManager' | 'OrgUser';

export interface InvitationTeamAssignment {
  teamId: string;
  teamName: string;
  role: StaffTeamRole;
}

export interface InvitationItem {
  invitationId: string;
  email?: string;
  teamId?: string;
  teamName?: string;
  orgRole?: InvitableOrgRole;
  teamAssignments?: InvitationTeamAssignment[];
  code: string;
  role: string;
  status: string;
  maxUses: number;
  useCount: number;
  expiresAt: string;
}

export interface TeamInvitationsPanelProps {
  defaultTeamId?: string;
}

const MAX_TEAM_ASSIGNMENTS = 25;

const INVITE_AUTHORITY_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
]);

const ORG_INVITATION_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
]);

const STAFF_TEAM_ROLE_OPTIONS: ReadonlyArray<{
  value: StaffTeamRole;
  label: string;
}> = [
  { value: 'TeamAdmin', label: 'Team Admin' },
  { value: 'TeamManager', label: 'Team Manager' },
  { value: 'RideLeader', label: 'Ride Leader' },
  { value: 'TeamUser', label: 'Team Viewer' },
];

const STAFF_TEAM_ROLE_SET: ReadonlySet<string> = new Set(
  STAFF_TEAM_ROLE_OPTIONS.map((option) => option.value),
);

const ORG_ROLE_OPTIONS: ReadonlyArray<{
  value: InvitableOrgRole;
  label: string;
}> = [
  { value: 'OrgAdmin', label: 'Org Admin' },
  { value: 'OrgManager', label: 'Org Manager' },
  { value: 'OrgUser', label: 'Org Viewer' },
];

const INVITABLE_ORG_ROLE_SET: ReadonlySet<string> = new Set(
  ORG_ROLE_OPTIONS.map((option) => option.value),
);

export function getAllowedStaffRolesForTeam(
  callerRoleOnTeam: UserRole | null | undefined,
): Array<{ value: StaffTeamRole; label: string }> {
  if (!callerRoleOnTeam || !INVITE_AUTHORITY_ROLES.has(callerRoleOnTeam)) {
    return [];
  }
  const callerRank = getTeamCapabilityRank(callerRoleOnTeam);
  return STAFF_TEAM_ROLE_OPTIONS.filter(
    (option) => getTeamCapabilityRank(option.value) >= callerRank,
  );
}

export function getAllowedOrgRoles(
  callerOrgRole: UserRole | null | undefined,
): Array<{ value: InvitableOrgRole; label: string }> {
  if (!callerOrgRole || !ORG_INVITATION_ADMIN_ROLES.has(callerOrgRole)) {
    return [];
  }
  if (callerOrgRole === 'SuperAdmin' || callerOrgRole === 'OrgAdmin') {
    return [...ORG_ROLE_OPTIONS];
  }
  // OrgManager can invite OrgManager and OrgUser, never OrgAdmin
  return ORG_ROLE_OPTIONS.filter((option) => option.value !== 'OrgAdmin');
}

function getDefaultStaffRole(
  allowedRoles: Array<{ value: StaffTeamRole; label: string }>,
): StaffTeamRole {
  const rideLeader = allowedRoles.find((r) => r.value === 'RideLeader');
  return rideLeader?.value ?? allowedRoles[0]?.value ?? 'TeamUser';
}

function getNormalizedAssignments(
  inv: InvitationItem,
): InvitationTeamAssignment[] {
  if (Array.isArray(inv.teamAssignments) && inv.teamAssignments.length > 0) {
    return inv.teamAssignments;
  }
  if (inv.teamId && inv.role && STAFF_TEAM_ROLE_SET.has(inv.role)) {
    return [
      {
        teamId: inv.teamId,
        teamName: inv.teamName ?? inv.teamId,
        role: inv.role as StaffTeamRole,
      },
    ];
  }
  return [];
}

function getNormalizedOrgRole(
  inv: InvitationItem,
): InvitableOrgRole | undefined {
  if (inv.orgRole && INVITABLE_ORG_ROLE_SET.has(inv.orgRole)) {
    return inv.orgRole;
  }
  const hasTeams =
    (Array.isArray(inv.teamAssignments) && inv.teamAssignments.length > 0) ||
    Boolean(inv.teamId);
  if (!hasTeams && inv.role && INVITABLE_ORG_ROLE_SET.has(inv.role)) {
    return inv.role as InvitableOrgRole;
  }
  return undefined;
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'pending':
      return 'bg-blue-50 text-blue-700';
    case 'accepted':
      return 'bg-emerald-50 text-emerald-700';
    case 'revoked':
      return 'bg-gray-100 text-gray-600';
    case 'expired':
      return 'bg-amber-50 text-amber-700';
    default:
      return 'bg-gray-100 text-gray-700';
  }
}

export function TeamInvitationsPanel({
  defaultTeamId,
}: TeamInvitationsPanelProps = {}) {
  const nav = useOptionalNav();
  const { orgRole, getEffectiveRole } = useAuth();

  const [fallbackTeams, setFallbackTeams] = useState<Team[]>([]);
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [selectedOrgRole, setSelectedOrgRole] = useState<InvitableOrgRole | ''>(
    '',
  );
  const [maxUses, setMaxUses] = useState(10);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reinvitingId, setReinvitingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const allTeams = nav ? nav.teams : fallbackTeams;

  const authorizedTeams = useMemo(() => {
    return allTeams
      .map((team) => {
        const effectiveRole = getEffectiveRole(team.teamId);
        const allowedRoles = getAllowedStaffRolesForTeam(effectiveRole);
        return { team, effectiveRole, allowedRoles };
      })
      .filter((entry) => entry.allowedRoles.length > 0);
  }, [allTeams, getEffectiveRole]);

  const initialDefaultEntry = defaultTeamId
    ? authorizedTeams.find((entry) => entry.team.teamId === defaultTeamId)
    : undefined;

  const [selectedTeamRoles, setSelectedTeamRoles] = useState<
    Record<string, StaffTeamRole>
  >(() =>
    initialDefaultEntry && defaultTeamId
      ? {
          [defaultTeamId]: getDefaultStaffRole(
            initialDefaultEntry.allowedRoles,
          ),
        }
      : {},
  );

  const initializedDefaultRef = useRef<string | undefined>(
    initialDefaultEntry ? defaultTeamId : undefined,
  );

  // If rendered outside NavProvider, load authorized teams directly
  useEffect(() => {
    if (nav) return;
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
  }, [nav]);

  const allowedOrgRoles = useMemo(
    () => getAllowedOrgRoles(orgRole),
    [orgRole],
  );

  // Pre-select defaultTeamId once authorized teams contain it
  useEffect(() => {
    if (!defaultTeamId) {
      initializedDefaultRef.current = undefined;
      return;
    }
    if (initializedDefaultRef.current === defaultTeamId) return;
    const target = authorizedTeams.find(
      (entry) => entry.team.teamId === defaultTeamId,
    );
    if (!target) return;

    initializedDefaultRef.current = defaultTeamId;
    setSelectedTeamRoles((prev) => {
      if (prev[defaultTeamId]) return prev;
      return {
        ...prev,
        [defaultTeamId]: getDefaultStaffRole(target.allowedRoles),
      };
    });
  }, [authorizedTeams, defaultTeamId]);

  const loadInvitations = useCallback(async () => {
    try {
      const res = await api.get<{ items: InvitationItem[] }>('/invitations');
      setInvitations(res.items ?? []);
    } catch {
      // Silently ignore if user lacks permission
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInvitations();
  }, [loadInvitations]);

  function handleToggleTeam(
    teamId: string,
    allowedRoles: Array<{ value: StaffTeamRole; label: string }>,
    checked: boolean,
  ) {
    setError('');
    setSelectedTeamRoles((prev) => {
      if (checked) {
        if (prev[teamId]) return prev;
        return {
          ...prev,
          [teamId]: getDefaultStaffRole(allowedRoles),
        };
      }
      const next = { ...prev };
      delete next[teamId];
      return next;
    });
  }

  function handleTeamRoleChange(teamId: string, role: StaffTeamRole) {
    setError('');
    setSelectedTeamRoles((prev) => ({
      ...prev,
      [teamId]: role,
    }));
  }

  const orderedSelectedAssignments = useMemo(() => {
    return authorizedTeams
      .filter((entry) => Boolean(selectedTeamRoles[entry.team.teamId]))
      .map((entry) => ({
        teamId: entry.team.teamId,
        role: selectedTeamRoles[entry.team.teamId]!,
      }));
  }, [authorizedTeams, selectedTeamRoles]);

  const canSubmit =
    !isSubmitting &&
    (orderedSelectedAssignments.length > 0 || Boolean(selectedOrgRole)) &&
    orderedSelectedAssignments.length <= MAX_TEAM_ASSIGNMENTS;

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (orderedSelectedAssignments.length === 0 && !selectedOrgRole) {
      setError('Select at least one team or an organization role.');
      return;
    }

    if (orderedSelectedAssignments.length > MAX_TEAM_ASSIGNMENTS) {
      setError(
        `You can assign at most ${MAX_TEAM_ASSIGNMENTS} teams per invitation.`,
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const trimmedEmail = email.trim();
      const payload: Record<string, unknown> = {
        maxUses: trimmedEmail ? 1 : maxUses,
      };
      if (trimmedEmail) {
        payload.email = trimmedEmail;
      }
      if (selectedOrgRole) {
        payload.orgRole = selectedOrgRole;
      }
      if (orderedSelectedAssignments.length > 0) {
        payload.teamAssignments = orderedSelectedAssignments;
      }

      const created = await api.post<InvitationItem>('/invitations', payload);
      setInvitations((prev) => [created, ...prev]);
      setEmail('');
      setSelectedOrgRole('');
      if (defaultTeamId) {
        const defaultEntry = authorizedTeams.find(
          (entry) => entry.team.teamId === defaultTeamId,
        );
        setSelectedTeamRoles(
          defaultEntry
            ? {
                [defaultTeamId]: getDefaultStaffRole(defaultEntry.allowedRoles),
              }
            : {},
        );
      } else {
        setSelectedTeamRoles({});
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create invitation',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRevoke(invitationId: string) {
    setError('');
    try {
      await api.delete(`/invitations/${invitationId}`);
      setInvitations((prev) =>
        prev.map((inv) =>
          inv.invitationId === invitationId
            ? { ...inv, status: 'revoked' }
            : inv,
        ),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to revoke invitation',
      );
    }
  }

  async function handleReinvite(inv: InvitationItem) {
    setError('');
    const normalizedOrgRole = getNormalizedOrgRole(inv);
    const allowedOrgRole =
      normalizedOrgRole &&
      allowedOrgRoles.some((option) => option.value === normalizedOrgRole)
        ? normalizedOrgRole
        : undefined;

    const authorizedByTeamId = new Map(
      authorizedTeams.map((entry) => [entry.team.teamId, entry]),
    );
    const normalizedAssignments = getNormalizedAssignments(inv)
      .filter((assignment) => {
        const entry = authorizedByTeamId.get(assignment.teamId);
        return (
          entry &&
          entry.allowedRoles.some((option) => option.value === assignment.role)
        );
      })
      .map((assignment) => ({
        teamId: assignment.teamId,
        role: assignment.role,
      }));

    if (normalizedAssignments.length === 0 && !allowedOrgRole) {
      setError(
        'You do not have permission to re-issue this invitation with its previous assignments.',
      );
      return;
    }

    setReinvitingId(inv.invitationId);
    try {
      const payload: Record<string, unknown> = {
        maxUses: inv.email ? 1 : Math.max(1, inv.maxUses || 1),
      };
      if (inv.email) {
        payload.email = inv.email;
      }
      if (allowedOrgRole) {
        payload.orgRole = allowedOrgRole;
      }
      if (normalizedAssignments.length > 0) {
        payload.teamAssignments = normalizedAssignments;
      }

      const created = await api.post<InvitationItem>('/invitations', payload);
      setInvitations((prev) => [created, ...prev]);
      handleCopyLink(created);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to re-invite staff member',
      );
    } finally {
      setReinvitingId(null);
    }
  }

  function handleCopyLink(inv: InvitationItem) {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/login?invite=${encodeURIComponent(inv.code)}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedId(inv.invitationId);
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  return (
    <section
      id="invite-staff"
      className="mt-8 rounded-xl bg-white shadow-sm border border-gray-200 p-6"
    >
      <div className="mb-4">
        <h2 className="text-lg font-bold text-gray-900">
          Invite Coaches &amp; Staff
        </h2>
        <p className="text-sm text-gray-500">
          Assign one or more teams with per-team staff roles. Invited staff sign
          in with Google or email and receive access automatically.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm"
        >
          {error}
        </div>
      )}

      <form onSubmit={handleCreate} className="space-y-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="invite-email"
              className="block text-xs font-medium text-gray-700 mb-1"
            >
              Staff Email (optional — leave blank for shareable code)
            </label>
            <input
              id="invite-email"
              type="email"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="coach@example.com"
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
            />
          </div>

          {allowedOrgRoles.length > 0 && (
            <div className="md:col-span-4">
              <label
                htmlFor="invite-org-role"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Organization Role (optional)
              </label>
              <select
                id="invite-org-role"
                aria-label="Organization Role"
                value={selectedOrgRole}
                onChange={(e) =>
                  setSelectedOrgRole(e.target.value as InvitableOrgRole | '')
                }
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
              >
                <option value="">None (team assignments only)</option>
                {allowedOrgRoles.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!email.trim() && (
            <div className="md:col-span-3">
              <label
                htmlFor="invite-max-uses"
                className="block text-xs font-medium text-gray-700 mb-1"
              >
                Max Uses
              </label>
              <input
                id="invite-max-uses"
                type="number"
                min={1}
                max={100}
                value={maxUses}
                onChange={(e) => setMaxUses(Number(e.target.value) || 1)}
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg"
              />
            </div>
          )}
        </div>

        {/* Multi-team per-team role assignment builder */}
        <fieldset className="rounded-lg border border-gray-200 p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-gray-600">
            Team Assignments
          </legend>
          {authorizedTeams.length === 0 ? (
            <p className="text-sm text-gray-500">
              {allowedOrgRoles.length > 0
                ? 'No teams available yet. You can still create an organization-level invitation above.'
                : 'You do not have Team Manager or higher authority on any teams.'}
            </p>
          ) : (
            <div className="space-y-2.5 mt-1">
              {authorizedTeams.map(({ team, allowedRoles }) => {
                const isChecked = Boolean(selectedTeamRoles[team.teamId]);
                const currentRole =
                  selectedTeamRoles[team.teamId] ??
                  getDefaultStaffRole(allowedRoles);
                const checkboxId = `invite-team-check-${team.teamId}`;
                const selectId = `invite-team-role-${team.teamId}`;

                return (
                  <div
                    key={team.teamId}
                    className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                      isChecked
                        ? 'border-blue-300 bg-blue-50/40'
                        : 'border-gray-200 bg-white'
                    }`}
                  >
                    <label
                      htmlFor={checkboxId}
                      className="flex items-center gap-2.5 text-sm font-medium text-gray-900 cursor-pointer"
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) =>
                          handleToggleTeam(
                            team.teamId,
                            allowedRoles,
                            e.target.checked,
                          )
                        }
                        className="h-4 w-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>{team.name}</span>
                    </label>

                    {isChecked && (
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={selectId}
                          className="text-xs font-medium text-gray-600"
                        >
                          Role
                        </label>
                        <select
                          id={selectId}
                          aria-label={`Role for ${team.name}`}
                          value={currentRole}
                          onChange={(e) =>
                            handleTeamRoleChange(
                              team.teamId,
                              e.target.value as StaffTeamRole,
                            )
                          }
                          className="rounded-lg border border-gray-300 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-800 focus:ring-2 focus:ring-blue-500"
                        >
                          {allowedRoles.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </fieldset>

        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-gray-500">
            {orderedSelectedAssignments.length > 0
              ? `${orderedSelectedAssignments.length} team${orderedSelectedAssignments.length === 1 ? '' : 's'} selected`
              : selectedOrgRole
                ? `Organization-wide ${selectedOrgRole} invite`
                : 'Select at least one team or an organization role'}
          </p>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isSubmitting ? 'Creating...' : 'Create Invitation'}
          </button>
        </div>
      </form>

      {isLoading ? (
        <div className="text-sm text-gray-400">Loading invitations...</div>
      ) : invitations.length === 0 ? (
        <div className="text-sm text-gray-500">No invite links yet.</div>
      ) : (
        <div className="overflow-x-auto border border-gray-200 rounded-lg">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-semibold uppercase text-gray-500">
                <th className="px-4 py-2.5">Code / Recipient</th>
                <th className="px-4 py-2.5">Assignments</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Uses</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {invitations.map((inv) => {
                const assignments = getNormalizedAssignments(inv);
                const normalizedOrgRole = getNormalizedOrgRole(inv);
                const isPending = inv.status === 'pending';

                return (
                  <tr key={inv.invitationId} className="hover:bg-gray-50">
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono font-semibold text-gray-900">
                        {inv.code}
                      </div>
                      {inv.email && (
                        <div className="text-xs text-gray-500">
                          For {inv.email}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {normalizedOrgRole && (
                          <span className="inline-flex items-center rounded-full bg-purple-50 border border-purple-200 text-purple-800 px-2.5 py-0.5 text-xs font-medium">
                            Org · {normalizedOrgRole}
                          </span>
                        )}
                        {assignments.map((assignment) => (
                          <span
                            key={`${inv.invitationId}-${assignment.teamId}`}
                            className="inline-flex items-center rounded-full bg-blue-50 border border-blue-200 text-blue-800 px-2.5 py-0.5 text-xs font-medium"
                          >
                            {assignment.teamName} · {assignment.role}
                          </span>
                        ))}
                        {!normalizedOrgRole && assignments.length === 0 && (
                          <span className="inline-flex items-center rounded-full bg-gray-100 text-gray-700 px-2.5 py-0.5 text-xs font-medium">
                            {inv.role}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(inv.status)}`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-gray-600">
                      {inv.useCount}/{inv.maxUses}
                    </td>
                    <td className="px-4 py-3 align-top text-right">
                      {isPending ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(inv)}
                            className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                          >
                            {copiedId === inv.invitationId
                              ? 'Copied!'
                              : 'Copy Invite Link'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRevoke(inv.invitationId)}
                            className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            Revoke
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={reinvitingId === inv.invitationId}
                          onClick={() => handleReinvite(inv)}
                          className="rounded-md border border-blue-200 px-2.5 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
                        >
                          {reinvitingId === inv.invitationId
                            ? 'Re-inviting...'
                            : 'Re-invite'}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
