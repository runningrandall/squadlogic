'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from '@/components/ui';

export type FamilyInviteRole = 'Parent' | 'Athlete';

export interface RosterAthleteOption {
  athleteId: string;
  firstName: string;
  lastName: string;
  email?: string;
  dateOfBirth?: string | null;
  userId?: string | null;
}

export interface FamilyInvitationResponse {
  invitationId: string;
  teamId?: string;
  teamName?: string;
  email?: string;
  code: string;
  role: string;
  familyRole?: FamilyInviteRole;
  linkedAthleteIds?: string[];
  status: string;
  expiresAt: string;
  emailSent?: boolean;
  emailError?: string;
}

export interface FamilyInvitationsPanelProps {
  teamId: string;
  athletes: RosterAthleteOption[];
}

const COPPA_MINIMUM_AGE = 13;
const MAX_PARENT_ATHLETES = 10;

export function computeAgeYearsUtc(
  dateOfBirth: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!dateOfBirth) return null;
  const trimmed = dateOfBirth.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parts = trimmed.split('-').map((n) => parseInt(n, 10));
  const [year, month, day] = parts;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  let age = now.getUTCFullYear() - year;
  const currentMonth = now.getUTCMonth() + 1;
  const currentDay = now.getUTCDate();
  if (currentMonth < month || (currentMonth === month && currentDay < day)) {
    age--;
  }
  return age;
}

export function getAthleteCoppaStatus(
  dateOfBirth: string | null | undefined,
  now: Date = new Date(),
): { eligible: boolean; label: string } {
  const age = computeAgeYearsUtc(dateOfBirth, now);
  if (age === null) {
    return { eligible: false, label: 'DOB required (13+)' };
  }
  if (age < COPPA_MINIMUM_AGE) {
    return { eligible: false, label: `Under 13 (COPPA)` };
  }
  return { eligible: true, label: '13+ Eligible' };
}

export function FamilyInvitationsPanel({
  teamId,
  athletes,
}: FamilyInvitationsPanelProps) {
  const [familyRole, setFamilyRole] = useState<FamilyInviteRole>('Parent');
  const [email, setEmail] = useState('');
  const [selectedAthleteIds, setSelectedAthleteIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState<{
    variant: 'success' | 'warning';
    message: string;
  } | null>(null);
  const [createdInvitations, setCreatedInvitations] = useState<
    FamilyInvitationResponse[]
  >([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const athleteOptions = useMemo(
    () =>
      athletes.map((athlete) => ({
        athlete,
        fullName: `${athlete.firstName} ${athlete.lastName}`.trim() || athlete.athleteId,
        coppa: getAthleteCoppaStatus(athlete.dateOfBirth),
      })),
    [athletes],
  );

  const athleteNameById = useMemo(
    () =>
      new Map(
        athleteOptions.map((option) => [option.athlete.athleteId, option.fullName]),
      ),
    [athleteOptions],
  );

  function handleRoleChange(nextRole: FamilyInviteRole) {
    setFamilyRole(nextRole);
    setError('');
    if (nextRole === 'Athlete') {
      const eligibleIds = new Set(
        athleteOptions
          .filter((option) => option.coppa.eligible)
          .map((option) => option.athlete.athleteId),
      );
      setSelectedAthleteIds((prev) => {
        const firstEligible = prev.find((id) => eligibleIds.has(id));
        return firstEligible ? [firstEligible] : [];
      });
    }
  }

  function handleToggleAthlete(athleteId: string, checked: boolean) {
    setError('');
    if (familyRole === 'Athlete') {
      setSelectedAthleteIds(checked ? [athleteId] : []);
      return;
    }

    setSelectedAthleteIds((prev) => {
      if (checked) {
        if (prev.includes(athleteId)) return prev;
        if (prev.length >= MAX_PARENT_ATHLETES) return prev;
        return [...prev, athleteId];
      }
      return prev.filter((id) => id !== athleteId);
    });
  }

  function handleCopyLink(inv: FamilyInvitationResponse) {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/login?invite=${encodeURIComponent(inv.code)}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedId(inv.invitationId);
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter a recipient email address.');
      return;
    }
    if (selectedAthleteIds.length === 0) {
      setError(
        familyRole === 'Athlete'
          ? 'Select an eligible 13+ athlete to invite.'
          : 'Select at least one team athlete to link to this parent/guardian.',
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await api.post<FamilyInvitationResponse>(
        `/teams/${teamId}/family-invitations`,
        {
          email: trimmedEmail,
          familyRole,
          athleteIds: selectedAthleteIds,
        },
      );
      setCreatedInvitations((prev) => [created, ...prev]);
      if (created.emailSent === true) {
        setNotice({
          variant: 'success',
          message: `Invitation created and email sent to ${created.email ?? trimmedEmail}.`,
        });
      } else {
        setNotice({
          variant: 'warning',
          message: `Invitation created. Email was not delivered (${created.emailError || 'SES not configured'}) — copy and share the invite link below.`,
        });
      }
      setEmail('');
      setSelectedAthleteIds([]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to create family invitation',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  const canSubmit =
    !isSubmitting &&
    email.trim().length > 0 &&
    selectedAthleteIds.length > 0 &&
    athletes.length > 0;

  return (
    <section id="invite-family" aria-labelledby="invite-family-heading">
      <Card>
        <CardHeader>
          <div className="space-y-1">
            <CardTitle id="invite-family-heading">
              Invite Parent / 13+ Athlete
            </CardTitle>
            <CardDescription>
              Invite parents/guardians linked to one or more roster riders, or
              invite an eligible 13+ athlete to claim their own COPPA-compliant
              account.
            </CardDescription>
          </div>
          <Badge tone="pine">COPPA 13+ Enforced</Badge>
        </CardHeader>

        <CardContent className="space-y-5">
          {error && (
            <Alert variant="danger" title="Could not create invitation">
              {error}
            </Alert>
          )}

          {notice && (
            <Alert variant={notice.variant}>{notice.message}</Alert>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Select
                id="family-invite-role"
                label="Account Role"
                value={familyRole}
                onChange={(e) =>
                  handleRoleChange(e.target.value as FamilyInviteRole)
                }
                helperText={
                  familyRole === 'Athlete'
                    ? 'Direct athlete accounts require a verified date of birth (age 13+ under COPPA).'
                    : 'Parents can be linked to one or more athletes on this team.'
                }
              >
                <option value="Parent">Parent / Guardian</option>
                <option value="Athlete">Athlete (13+)</option>
              </Select>

              <Input
                id="family-invite-email"
                label="Recipient Email"
                type="email"
                required
                spellCheck={false}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={
                  familyRole === 'Athlete'
                    ? 'rider@example.com'
                    : 'parent@example.com'
                }
                helperText="The invitation is bound to this email address."
              />
            </div>

            <fieldset className="rounded-xl border border-[var(--sl-border)] p-4">
              <legend className="px-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--sl-ink-muted)]">
                {familyRole === 'Athlete'
                  ? 'Select Eligible 13+ Athlete (1 required)'
                  : 'Link Team Athletes (1 or more)'}
              </legend>

              {athleteOptions.length === 0 ? (
                <p className="text-sm text-[var(--sl-ink-muted)]">
                  Add active athletes to this team roster before sending family
                  invitations.
                </p>
              ) : (
                <div className="space-y-2 mt-1">
                  {athleteOptions.map(({ athlete, fullName, coppa }) => {
                    const isAthleteMode = familyRole === 'Athlete';
                    const isDisabled = isAthleteMode && !coppa.eligible;
                    const isChecked = selectedAthleteIds.includes(
                      athlete.athleteId,
                    );
                    const controlId = `family-invite-athlete-${athlete.athleteId}`;

                    return (
                      <label
                        key={athlete.athleteId}
                        htmlFor={controlId}
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                          isDisabled
                            ? 'border-[var(--sl-border)] bg-[var(--sl-surface-subtle)] opacity-70 cursor-not-allowed'
                            : isChecked
                              ? 'border-[var(--sl-pine)] bg-[var(--sl-pine-soft)]/50 cursor-pointer'
                              : 'border-[var(--sl-border)] bg-[var(--sl-surface)] hover:bg-[var(--sl-surface-subtle)]/50 cursor-pointer'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            id={controlId}
                            name={
                              isAthleteMode
                                ? 'family-invite-athlete'
                                : `family-invite-athlete-${athlete.athleteId}`
                            }
                            type={isAthleteMode ? 'radio' : 'checkbox'}
                            checked={isChecked}
                            disabled={isDisabled}
                            onChange={(e) =>
                              handleToggleAthlete(
                                athlete.athleteId,
                                e.target.checked,
                              )
                            }
                            className="h-4 w-4 accent-[var(--sl-pine)]"
                          />
                          <span className="font-medium text-[var(--sl-ink)] truncate">
                            {fullName}
                          </span>
                        </span>

                        <span className="flex items-center gap-1.5 shrink-0">
                          {isAthleteMode ? (
                            <Badge tone={coppa.eligible ? 'pine' : 'warning'}>
                              {coppa.label}
                            </Badge>
                          ) : !coppa.eligible ? (
                            <Badge tone="neutral">{coppa.label}</Badge>
                          ) : null}
                          {athlete.userId && (
                            <Badge tone="success">Account Linked</Badge>
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </fieldset>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--sl-ink-muted)]">
                {selectedAthleteIds.length > 0
                  ? `${selectedAthleteIds.length} athlete${selectedAthleteIds.length === 1 ? '' : 's'} selected`
                  : familyRole === 'Athlete'
                    ? 'Select one 13+ athlete to invite'
                    : 'Select one or more athletes to link'}
              </p>

              <Button type="submit" variant="primary" disabled={!canSubmit}>
                {isSubmitting
                  ? 'Sending Invitation...'
                  : familyRole === 'Athlete'
                    ? 'Send 13+ Athlete Invitation'
                    : 'Send Parent Invitation'}
              </Button>
            </div>
          </form>

          {createdInvitations.length > 0 && (
            <div className="pt-4 border-t border-[var(--sl-border)] space-y-3">
              <h3 className="text-sm font-semibold text-[var(--sl-ink)]">
                Generated Family Invitations
              </h3>
              <ul className="space-y-2.5">
                {createdInvitations.map((inv) => {
                  const roleLabel =
                    inv.familyRole === 'Athlete'
                      ? 'Athlete (13+)'
                      : 'Parent / Guardian';
                  const linkedNames = (inv.linkedAthleteIds ?? [])
                    .map((id) => athleteNameById.get(id) ?? id)
                    .join(', ');

                  return (
                    <li
                      key={inv.invitationId}
                      className="rounded-xl border border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/40 p-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            tone={
                              inv.familyRole === 'Athlete'
                                ? 'sandstone'
                                : 'pine'
                            }
                          >
                            {roleLabel}
                          </Badge>
                          <span className="text-sm font-medium text-[var(--sl-ink)] truncate">
                            {inv.email}
                          </span>
                          <Badge tone={inv.emailSent ? 'success' : 'warning'}>
                            {inv.emailSent ? 'Email Sent' : 'Share Link Manually'}
                          </Badge>
                        </div>
                        <div className="text-xs text-[var(--sl-ink-muted)] flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>
                            Invite Code:{' '}
                            <code className="font-mono font-semibold text-[var(--sl-ink)]">
                              {inv.code}
                            </code>
                          </span>
                          {linkedNames && <span>Athletes: {linkedNames}</span>}
                        </div>
                      </div>

                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => handleCopyLink(inv)}
                      >
                        {copiedId === inv.invitationId
                          ? 'Copied!'
                          : 'Copy Invite Link'}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
