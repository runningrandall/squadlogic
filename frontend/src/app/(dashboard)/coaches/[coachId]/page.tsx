'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  buildInviteLinkUrl,
  matchCoachToOrgMember,
  matchCoachToPendingInvite,
  type ManageableOrgRole,
  type OrgAccessMember,
  type ResendInvitationResponse,
} from '@/lib/org-access';
import { RoleGuard } from '@/components/role-guard';
import { PersonTeamMembershipsManager } from '@/components/person-team-memberships';
import type { InvitationItem } from '@/components/team-invitations-panel';

interface Coach {
  coachId: string;
  userId?: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  certifications: string[];
  specialties: string[];
  status: string;
}

const ORG_ACCESS_VIEWER_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
]);

const INVITE_VIEWER_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
]);

export default function CoachDetailPage() {
  const { coachId } = useParams() as { coachId: string };
  const router = useRouter();
  const { user, orgRole, getEffectiveRole } = useAuth();
  const [coach, setCoach] = useState<Coach | null>(null);
  const [orgMember, setOrgMember] = useState<OrgAccessMember | null>(null);
  const [pendingInvite, setPendingInvite] = useState<InvitationItem | null>(
    null,
  );
  const [selectedOrgRole, setSelectedOrgRole] = useState<
    ManageableOrgRole | ''
  >('');
  const [isUpdatingOrgRole, setIsUpdatingOrgRole] = useState(false);
  const [isResendingInvite, setIsResendingInvite] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [accessNotice, setAccessNotice] = useState<{
    tone: 'success' | 'warning';
    message: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    certifications: '',
    specialties: '',
    status: '',
  });

  const canViewOrgAccess = Boolean(
    orgRole && ORG_ACCESS_VIEWER_ROLES.has(orgRole),
  );
  const effectiveRole = getEffectiveRole();
  const canViewInvitations =
    canViewOrgAccess ||
    Boolean(effectiveRole && INVITE_VIEWER_ROLES.has(effectiveRole));

  const fetchCoach = useCallback(async () => {
    try {
      setIsLoading(true);
      const [coachData, orgAccessRes, invitationsRes] = await Promise.all([
        api.get<Coach>(`/coaches/${coachId}`),
        canViewOrgAccess
          ? api
              .get<{ items: OrgAccessMember[] }>('/org-access')
              .catch(() => ({ items: [] as OrgAccessMember[] }))
          : Promise.resolve({ items: [] as OrgAccessMember[] }),
        canViewInvitations
          ? api
              .get<{ items: InvitationItem[] }>('/invitations')
              .catch(() => ({ items: [] as InvitationItem[] }))
          : Promise.resolve({ items: [] as InvitationItem[] }),
      ]);
      setCoach(coachData);

      const matchedOrgMember =
        matchCoachToOrgMember(coachData, orgAccessRes.items ?? []) ?? null;
      setOrgMember(matchedOrgMember);
      setSelectedOrgRole(matchedOrgMember?.orgRole ?? '');

      const matchedInvite =
        matchCoachToPendingInvite(coachData.email, invitationsRes.items ?? []) ??
        null;
      setPendingInvite(matchedInvite);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load coach');
    } finally {
      setIsLoading(false);
    }
  }, [coachId, canViewOrgAccess, canViewInvitations]);

  useEffect(() => {
    if (user?.userId && coachId) {
      void fetchCoach();
    }
  }, [user?.userId, coachId, fetchCoach]);

  const startEditing = () => {
    if (!coach) return;
    setForm({
      firstName: coach.firstName,
      lastName: coach.lastName,
      email: coach.email || '',
      phone: coach.phone || '',
      certifications: coach.certifications?.join(', ') || '',
      specialties: coach.specialties?.join(', ') || '',
      status: coach.status,
    });
    setSaveError(null);
    setSaveSuccess(false);
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    setSaveError(null);
    setSaveSuccess(false);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!coach) return;

    setSaveError(null);
    setSaveSuccess(false);
    setIsSaving(true);

    try {
      const updates: Record<string, unknown> = {};

      if (form.firstName !== coach.firstName) updates.firstName = form.firstName;
      if (form.lastName !== coach.lastName) updates.lastName = form.lastName;
      if (form.email !== (coach.email || '')) updates.email = form.email || undefined;
      if (form.phone !== (coach.phone || '')) updates.phone = form.phone || undefined;
      if (form.status !== coach.status) updates.status = form.status;

      const newCertifications = form.certifications
        ? form.certifications.split(',').map((c) => c.trim()).filter(Boolean)
        : [];
      const oldCertifications = coach.certifications || [];
      if (JSON.stringify(newCertifications) !== JSON.stringify(oldCertifications)) {
        updates.certifications = newCertifications;
      }

      const newSpecialties = form.specialties
        ? form.specialties.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
      const oldSpecialties = coach.specialties || [];
      if (JSON.stringify(newSpecialties) !== JSON.stringify(oldSpecialties)) {
        updates.specialties = newSpecialties;
      }

      if (Object.keys(updates).length === 0) {
        setIsEditing(false);
        return;
      }

      await api.put(`/coaches/${coachId}`, updates);
      setSaveSuccess(true);
      setIsEditing(false);
      await fetchCoach();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to update coach');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    setSaveError(null);
    setIsDeleting(true);
    try {
      await api.delete(`/coaches/${coachId}`);
      router.push('/coaches');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to delete coach');
      setConfirmingDelete(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleUpdateOrgRole = async (nextOrgRole: ManageableOrgRole | null) => {
    if (!orgMember) return;
    setAccessError(null);
    setAccessNotice(null);
    setIsUpdatingOrgRole(true);
    try {
      const updated = await api.put<OrgAccessMember>(
        `/org-access/${orgMember.userId}`,
        { orgRole: nextOrgRole },
      );
      setOrgMember(updated);
      setSelectedOrgRole(updated.orgRole ?? '');
      setAccessNotice({
        tone: 'success',
        message:
          nextOrgRole === null
            ? 'Organization access revoked. Active team memberships are preserved.'
            : `Organization role updated to ${nextOrgRole}.`,
      });
    } catch (err) {
      setAccessError(
        err instanceof Error
          ? err.message
          : 'Failed to update organization access',
      );
    } finally {
      setIsUpdatingOrgRole(false);
    }
  };

  const handleCopyInviteLink = () => {
    if (!pendingInvite || typeof window === 'undefined') return;
    navigator.clipboard
      ?.writeText(buildInviteLinkUrl(pendingInvite.code))
      .catch(() => undefined);
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 2000);
  };

  const handleResendInviteEmail = async () => {
    if (!pendingInvite) return;
    setAccessError(null);
    setAccessNotice(null);
    setIsResendingInvite(true);
    try {
      const res = await api.post<ResendInvitationResponse>(
        `/invitations/${pendingInvite.invitationId}/resend`,
      );
      if (res.emailSent) {
        setAccessNotice({
          tone: 'success',
          message: `Invite email resent to ${res.email}.`,
        });
      } else {
        setAccessNotice({
          tone: 'warning',
          message: `Could not resend invite email to ${res.email} (${res.emailError || 'SES not configured'}) — copy and share the invite link instead.`,
        });
      }
    } catch (err) {
      setAccessError(
        err instanceof Error
          ? err.message
          : 'Failed to resend invitation email',
      );
    } finally {
      setIsResendingInvite(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading coach...</div>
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

  if (!coach) {
    return (
      <div className="text-center py-12 text-sl-ink-muted">Coach not found.</div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <Link href="/coaches" className="text-sm text-sl-pine hover:underline">
          &larr; Back to Coaches
        </Link>
      </div>

      {saveSuccess && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 mb-6">
          <p className="text-emerald-900 dark:text-emerald-200">Coach updated successfully.</p>
        </div>
      )}

      {saveError && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 mb-6">
          <p className="text-red-800 dark:text-red-200">{saveError}</p>
        </div>
      )}

      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-sl-ink">
            {coach.firstName} {coach.lastName}
          </h1>
          <p className="text-sl-ink-muted mt-1">{coach.email}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`inline-flex items-center rounded-full px-3 py-1 text-sm font-medium ${
            coach.status === 'active'
              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
              : 'bg-sl-surface-subtle text-sl-ink'
          }`}>
            {coach.status}
          </span>
          {!isEditing && (
            <>
              <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager']}>
                <button
                  type="button"
                  onClick={startEditing}
                  className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors"
                >
                  Edit
                </button>
              </RoleGuard>
              <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin']}>
                {confirmingDelete ? (
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={handleDelete}
                      className="rounded-lg bg-red-700 px-3 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                    >
                      {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => setConfirmingDelete(false)}
                      className="rounded-lg border border-sl-border-strong px-3 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(true)}
                    className="rounded-lg border border-red-200 dark:border-red-800 px-4 py-2 text-sm font-semibold text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors"
                  >
                    Delete Coach
                  </button>
                )}
              </RoleGuard>
            </>
          )}
        </div>
      </div>

      {isEditing ? (
        <form onSubmit={handleSave} className="space-y-6 bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 mb-8">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="firstName" className="block text-sm font-medium text-sl-ink mb-1">
                First Name *
              </label>
              <input
                type="text"
                id="firstName"
                name="firstName"
                required
                value={form.firstName}
                onChange={handleChange}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label htmlFor="lastName" className="block text-sm font-medium text-sl-ink mb-1">
                Last Name *
              </label>
              <input
                type="text"
                id="lastName"
                name="lastName"
                required
                value={form.lastName}
                onChange={handleChange}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
              />
            </div>
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-sl-ink mb-1">
              Email
            </label>
            <input
              type="email"
              id="email"
              name="email"
              value={form.email}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="phone" className="block text-sm font-medium text-sl-ink mb-1">
              Phone
            </label>
            <input
              type="tel"
              id="phone"
              name="phone"
              value={form.phone}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="certifications" className="block text-sm font-medium text-sl-ink mb-1">
              Certifications
            </label>
            <input
              type="text"
              id="certifications"
              name="certifications"
              value={form.certifications}
              onChange={handleChange}
              placeholder="e.g. USSF A, NSCAA Advanced"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
            <p className="text-xs text-sl-ink-muted mt-1">Comma-separated list</p>
          </div>

          <div>
            <label htmlFor="specialties" className="block text-sm font-medium text-sl-ink mb-1">
              Specialties
            </label>
            <input
              type="text"
              id="specialties"
              name="specialties"
              value={form.specialties}
              onChange={handleChange}
              placeholder="e.g. Goalkeeping, Youth Development"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
            <p className="text-xs text-sl-ink-muted mt-1">Comma-separated list</p>
          </div>

          <div>
            <label htmlFor="status" className="block text-sm font-medium text-sl-ink mb-1">
              Status
            </label>
            <select
              id="status"
              name="status"
              value={form.status}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={isSaving}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save'}
            </button>
            <button
              type="button"
              onClick={cancelEditing}
              className="rounded-lg border border-sl-border-strong px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle transition-colors"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
          <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
            <h2 className="text-lg font-semibold text-sl-ink mb-4">Details</h2>
            <dl className="space-y-3">
              <div>
                <dt className="text-sm font-medium text-sl-ink-muted">Phone</dt>
                <dd className="text-sm text-sl-ink">{coach.phone || '-'}</dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-sl-ink-muted">Certifications</dt>
                <dd className="text-sm text-sl-ink">
                  {coach.certifications?.length > 0 ? (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {coach.certifications.map((cert) => (
                        <span key={cert} className="inline-flex items-center rounded-full bg-sl-pine-soft px-2.5 py-0.5 text-xs font-medium text-sl-ink">
                          {cert}
                        </span>
                      ))}
                    </div>
                  ) : (
                    '-'
                  )}
                </dd>
              </div>
              <div>
                <dt className="text-sm font-medium text-sl-ink-muted">Specialties</dt>
                <dd className="text-sm text-sl-ink">
                  {coach.specialties?.length > 0 ? (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {coach.specialties.map((spec) => (
                        <span key={spec} className="inline-flex items-center rounded-full bg-purple-100 dark:bg-purple-950/60 px-2.5 py-0.5 text-xs font-medium text-purple-900 dark:text-purple-200">
                          {spec}
                        </span>
                      ))}
                    </div>
                  ) : (
                    '-'
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h2 className="text-lg font-semibold text-sl-ink mb-4">Team Memberships</h2>
          <PersonTeamMembershipsManager
            memberId={coach.coachId}
            memberType="coach"
            personName={`${coach.firstName} ${coach.lastName}`}
          />
        </div>

        <div className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <h2 className="text-lg font-semibold text-sl-ink mb-4">
            Account &amp; Organization Access
          </h2>

          {accessError && (
            <div
              role="alert"
              className="mb-4 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-3 text-sm text-red-800 dark:text-red-200"
            >
              {accessError}
            </div>
          )}

          {accessNotice && (
            <div
              role="status"
              className={`mb-4 rounded-lg border p-3 text-sm ${
                accessNotice.tone === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              }`}
            >
              {accessNotice.message}
            </div>
          )}

          {(() => {
            const isAccountActive = Boolean(orgMember || coach.userId);
            const isSelf = Boolean(
              orgMember && user?.userId && orgMember.userId === user.userId,
            );
            const isSelfOrgAdmin = Boolean(
              isSelf && orgMember?.orgRole === 'OrgAdmin',
            );

            return (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {isAccountActive ? (
                    <span className="inline-flex items-center rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 px-2.5 py-0.5 text-xs font-medium">
                      Account Active
                    </span>
                  ) : pendingInvite ? (
                    <span className="inline-flex items-center rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 px-2.5 py-0.5 text-xs font-medium">
                      Invite Pending
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 px-2.5 py-0.5 text-xs font-medium">
                      Not Invited
                    </span>
                  )}

                  {orgMember && (
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        orgMember.orgRole
                          ? 'bg-purple-100 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-purple-900 dark:text-purple-200'
                          : 'bg-sl-surface-subtle text-sl-ink'
                      }`}
                    >
                      {orgMember.orgRole ?? 'Team-Only'}
                    </span>
                  )}

                  {isSelf && (
                    <span className="text-xs font-medium text-sl-ink-muted">
                      (You)
                    </span>
                  )}
                </div>

                {orgMember && (
                  <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin']}>
                    <div className="space-y-3 pt-2 border-t border-sl-border">
                      <div>
                        <label
                          htmlFor="coach-org-role"
                          className="block text-xs font-medium text-sl-ink mb-1"
                        >
                          Organization Role
                        </label>
                        <select
                          id="coach-org-role"
                          aria-label="Organization Role"
                          value={selectedOrgRole}
                          disabled={isUpdatingOrgRole || isSelfOrgAdmin}
                          onChange={(e) =>
                            setSelectedOrgRole(
                              e.target.value as ManageableOrgRole | '',
                            )
                          }
                          className="w-full rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink disabled:bg-sl-surface-subtle disabled:text-sl-ink-muted"
                        >
                          <option value="OrgAdmin">OrgAdmin</option>
                          <option value="OrgManager">OrgManager</option>
                          <option value="OrgUser">OrgUser</option>
                          <option value="">None (Team-Only)</option>
                        </select>
                      </div>

                      {isSelfOrgAdmin && (
                        <p className="text-xs text-sl-ink-muted">
                          You cannot demote or revoke your own OrgAdmin role.
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isUpdatingOrgRole || isSelfOrgAdmin}
                          onClick={() =>
                            handleUpdateOrgRole(
                              (selectedOrgRole || null) as
                                | ManageableOrgRole
                                | null,
                            )
                          }
                          className="rounded-lg bg-sl-pine px-3.5 py-2 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
                        >
                          {isUpdatingOrgRole
                            ? 'Updating...'
                            : 'Update Org Role'}
                        </button>
                        {orgMember.orgRole !== null && (
                          <button
                            type="button"
                            disabled={isUpdatingOrgRole || isSelfOrgAdmin}
                            onClick={() => handleUpdateOrgRole(null)}
                            className="rounded-lg border border-red-200 dark:border-red-800 px-3.5 py-2 text-xs font-semibold text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/70 disabled:opacity-50"
                          >
                            Revoke Org Access
                          </button>
                        )}
                      </div>
                    </div>
                  </RoleGuard>
                )}

                {!isAccountActive && pendingInvite && (
                  <div className="space-y-3 pt-2 border-t border-sl-border">
                    <div className="text-sm text-sl-ink">
                      Invite Code:{' '}
                      <span className="font-mono font-semibold text-sl-ink">
                        {pendingInvite.code}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopyInviteLink}
                        className="rounded-lg border border-sl-border-strong px-3 py-1.5 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
                      >
                        {copiedInvite ? 'Copied!' : 'Copy Invite Link'}
                      </button>
                      {Boolean(pendingInvite.email) && (
                        <button
                          type="button"
                          disabled={isResendingInvite}
                          onClick={handleResendInviteEmail}
                          className="rounded-lg border border-sl-pine/30 px-3 py-1.5 text-xs font-medium text-sl-pine hover:bg-sl-pine-soft disabled:opacity-50"
                        >
                          {isResendingInvite ? 'Sending...' : 'Resend Email'}
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {!isAccountActive && !pendingInvite && (
                  <p className="text-sm text-sl-ink-muted">
                    This coach has not accepted an invitation yet. Send an
                    invitation from{' '}
                    <Link
                      href="/coaches#invite-staff"
                      className="text-sl-pine hover:underline font-medium"
                    >
                      All Coaches &amp; Invites
                    </Link>
                    .
                  </p>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
