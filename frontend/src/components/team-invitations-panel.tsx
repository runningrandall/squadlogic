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
  emailSent?: boolean;
  emailError?: string;
}

export interface TeamInvitationPrefill {
  email?: string;
  teamIds?: string[];
  nonce: number;
}

export interface TeamInvitationsPanelProps {
  defaultTeamId?: string;
  prefill?: TeamInvitationPrefill | null;
  onInvitationsChange?: (invitations: InvitationItem[]) => void;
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
      return 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200';
    case 'accepted':
      return 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200';
    case 'revoked':
      return 'bg-sl-surface-subtle text-sl-ink-muted';
    case 'expired':
      return 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200';
    default:
      return 'bg-sl-surface-subtle text-sl-ink';
  }
}

export function TeamInvitationsPanel({
  defaultTeamId,
  prefill,
  onInvitationsChange,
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
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{
    tone: 'success' | 'warning';
    message: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const sectionRef = useRef<HTMLElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const lastPrefillNonceRef = useRef<number | null>(null);
  const hasLoadedInvitationsRef = useRef(false);
  const onInvitationsChangeRef = useRef(onInvitationsChange);
  onInvitationsChangeRef.current = onInvitationsChange;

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
      hasLoadedInvitationsRef.current = true;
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

  useEffect(() => {
    if (!hasLoadedInvitationsRef.current) return;
    onInvitationsChangeRef.current?.(invitations);
  }, [invitations]);

  // Apply external prefill request (e.g. from coach directory "Invite" button)
  useEffect(() => {
    if (!prefill || prefill.nonce === lastPrefillNonceRef.current) return;
    lastPrefillNonceRef.current = prefill.nonce;

    setEmail(prefill.email ?? '');
    setError('');
    setNotice(null);

    const requestedTeamIds =
      prefill.teamIds && prefill.teamIds.length > 0
        ? prefill.teamIds
        : defaultTeamId
          ? [defaultTeamId]
          : [];
    if (prefill.teamIds !== undefined || defaultTeamId) {
      const nextTeamRoles: Record<string, StaffTeamRole> = {};
      for (const teamId of requestedTeamIds) {
        const entry = authorizedTeams.find((e) => e.team.teamId === teamId);
        if (entry) {
          nextTeamRoles[teamId] = getDefaultStaffRole(entry.allowedRoles);
        }
      }
      setSelectedTeamRoles(nextTeamRoles);
    }

    emailInputRef.current?.focus();
    sectionRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }, [authorizedTeams, defaultTeamId, prefill]);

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
    setNotice(null);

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
      hasLoadedInvitationsRef.current = true;
      setInvitations((prev) => [created, ...prev]);
      if (created.email && created.emailSent === true) {
        setNotice({
          tone: 'success',
          message: `Invitation created and email sent to ${created.email}.`,
        });
      } else if (created.email && created.emailSent === false) {
        setNotice({
          tone: 'warning',
          message: `Invitation created. Email was not delivered (${created.emailError || 'SES not configured'}) — copy and share the link below.`,
        });
      }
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
    setNotice(null);
    try {
      await api.delete(`/invitations/${invitationId}`);
      hasLoadedInvitationsRef.current = true;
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

  async function handleResendEmail(inv: InvitationItem) {
    setError('');
    setNotice(null);
    setResendingId(inv.invitationId);
    try {
      const res = await api.post<{
        invitationId: string;
        email: string;
        emailSent: boolean;
        messageId?: string;
        emailError?: string;
      }>(`/invitations/${inv.invitationId}/resend`);
      if (res.emailSent) {
        setNotice({
          tone: 'success',
          message: `Invite email resent to ${res.email}.`,
        });
      } else {
        setNotice({
          tone: 'warning',
          message: `Could not resend invite email to ${res.email} (${res.emailError || 'SES not configured'}) — copy and share the link below.`,
        });
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to resend invitation email',
      );
    } finally {
      setResendingId(null);
    }
  }

  async function handleReinvite(inv: InvitationItem) {
    setError('');
    setNotice(null);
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
      hasLoadedInvitationsRef.current = true;
      setInvitations((prev) => [created, ...prev]);
      if (created.email && created.emailSent === true) {
        setNotice({
          tone: 'success',
          message: `Invitation created and email sent to ${created.email}.`,
        });
      } else if (created.email && created.emailSent === false) {
        setNotice({
          tone: 'warning',
          message: `Invitation created. Email was not delivered (${created.emailError || 'SES not configured'}) — copy and share the link below.`,
        });
      }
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
      ref={sectionRef}
      id="invite-staff"
      className="mt-8 rounded-xl bg-sl-surface shadow-sm border border-sl-border p-6"
    >
      <div className="mb-4">
        <h2 className="text-lg font-bold text-sl-ink">
          Invite Coaches &amp; Staff
        </h2>
        <p className="text-sm text-sl-ink-muted">
          Assign one or more teams with per-team staff roles. Invited staff sign
          in with Google or email and receive access automatically.
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-lg text-sm"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className={`mb-4 p-3 rounded-lg text-sm border ${
            notice.tone === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
          }`}
        >
          {notice.message}
        </div>
      )}

      <form onSubmit={handleCreate} className="space-y-4 mb-6">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="invite-email"
              className="block text-xs font-medium text-sl-ink mb-1"
            >
              Staff Email (optional — leave blank for shareable code)
            </label>
            <input
              ref={emailInputRef}
              id="invite-email"
              type="email"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="coach@example.com"
              className="w-full px-3 py-2 text-sm border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine"
            />
          </div>

          {allowedOrgRoles.length > 0 && (
            <div className="md:col-span-4">
              <label
                htmlFor="invite-org-role"
                className="block text-xs font-medium text-sl-ink mb-1"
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
                className="w-full px-3 py-2 text-sm border border-sl-border-strong rounded-lg bg-sl-surface text-sl-ink"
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
                className="block text-xs font-medium text-sl-ink mb-1"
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
                className="w-full px-3 py-2 text-sm border border-sl-border-strong bg-sl-surface text-sl-ink rounded-lg"
              />
            </div>
          )}
        </div>

        {/* Multi-team per-team role assignment builder */}
        <fieldset className="rounded-lg border border-sl-border p-4">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-sl-ink-muted">
            Team Assignments
          </legend>
          {authorizedTeams.length === 0 ? (
            <p className="text-sm text-sl-ink-muted">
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
                        ? 'border-sl-pine bg-sl-pine-soft'
                        : 'border-sl-border bg-sl-surface'
                    }`}
                  >
                    <label
                      htmlFor={checkboxId}
                      className="flex items-center gap-2.5 text-sm font-medium text-sl-ink cursor-pointer"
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
                        className="h-4 w-4 rounded border-sl-border-strong text-sl-pine focus:ring-sl-pine"
                      />
                      <span>{team.name}</span>
                    </label>

                    {isChecked && (
                      <div className="flex items-center gap-2">
                        <label
                          htmlFor={selectId}
                          className="text-xs font-medium text-sl-ink-muted"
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
                          className="rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-xs font-medium text-sl-ink focus:ring-2 focus:ring-sl-pine"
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
          <p className="text-xs text-sl-ink-muted">
            {orderedSelectedAssignments.length > 0
              ? `${orderedSelectedAssignments.length} team${orderedSelectedAssignments.length === 1 ? '' : 's'} selected`
              : selectedOrgRole
                ? `Organization-wide ${selectedOrgRole} invite`
                : 'Select at least one team or an organization role'}
          </p>
          <button
            type="submit"
            disabled={!canSubmit}
            className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
          >
            {isSubmitting ? 'Creating...' : 'Create Invitation'}
          </button>
        </div>
      </form>

      {isLoading ? (
        <div className="text-sm text-sl-ink-muted">Loading invitations...</div>
      ) : invitations.length === 0 ? (
        <div className="text-sm text-sl-ink-muted">No invite links yet.</div>
      ) : (
        <div className="overflow-x-auto border border-sl-border rounded-lg">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-sl-border bg-sl-surface-subtle text-left text-xs font-semibold uppercase text-sl-ink-muted">
                <th className="px-4 py-2.5">Code / Recipient</th>
                <th className="px-4 py-2.5">Assignments</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Uses</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-sl-border">
              {invitations.map((inv) => {
                const assignments = getNormalizedAssignments(inv);
                const normalizedOrgRole = getNormalizedOrgRole(inv);
                const isPending = inv.status === 'pending';

                return (
                  <tr key={inv.invitationId} className="hover:bg-sl-surface-subtle">
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono font-semibold text-sl-ink">
                        {inv.code}
                      </div>
                      {inv.email && (
                        <div className="text-xs text-sl-ink-muted">
                          For {inv.email}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap gap-1.5">
                        {normalizedOrgRole && (
                          <span className="inline-flex items-center rounded-full bg-purple-100 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200 px-2.5 py-0.5 text-xs font-medium">
                            Org · {normalizedOrgRole}
                          </span>
                        )}
                        {assignments.map((assignment) => (
                          <span
                            key={`${inv.invitationId}-${assignment.teamId}`}
                            className="inline-flex items-center rounded-full bg-sl-pine-soft border border-sl-pine/30 text-sl-pine px-2.5 py-0.5 text-xs font-medium"
                          >
                            {assignment.teamName} · {assignment.role}
                          </span>
                        ))}
                        {!normalizedOrgRole && assignments.length === 0 && (
                          <span className="inline-flex items-center rounded-full bg-sl-surface-subtle text-sl-ink px-2.5 py-0.5 text-xs font-medium">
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
                    <td className="px-4 py-3 align-top text-xs text-sl-ink-muted">
                      {inv.useCount}/{inv.maxUses}
                    </td>
                    <td className="px-4 py-3 align-top text-right">
                      {isPending ? (
                        <div className="inline-flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(inv)}
                            className="rounded-md border border-sl-border-strong bg-sl-surface px-2.5 py-1 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
                          >
                            {copiedId === inv.invitationId
                              ? 'Copied!'
                              : 'Copy Invite Link'}
                          </button>
                          {Boolean(inv.email) && (
                            <button
                              type="button"
                              disabled={resendingId === inv.invitationId}
                              onClick={() => handleResendEmail(inv)}
                              className="rounded-md border border-sl-pine/40 px-2.5 py-1 text-xs font-medium text-sl-pine hover:bg-sl-pine-soft disabled:opacity-50"
                            >
                              {resendingId === inv.invitationId
                                ? 'Sending...'
                                : 'Resend Email'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRevoke(inv.invitationId)}
                            className="rounded-md border border-red-200 dark:border-red-800 px-2.5 py-1 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-950/50"
                          >
                            Revoke
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={reinvitingId === inv.invitationId}
                          onClick={() => handleReinvite(inv)}
                          className="rounded-md border border-sl-pine/40 px-2.5 py-1 text-xs font-medium text-sl-pine hover:bg-sl-pine-soft disabled:opacity-50"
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
