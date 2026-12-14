import { randomBytes, randomUUID } from 'node:crypto';
import type { Coach } from '../domain/coach.js';
import {
  isInvitableOrgRole,
  mapStaffRoleToCoachRoleType,
  mapStaffRoleToTeamMemberRole,
  normalizeInvitation,
  type CreateFamilyInvitationDto,
  type CreateInvitationDto,
  type CreateOnboardingOrgDto,
  type InvitableOrgRole,
  type InvitableRole,
  type Invitation,
  type InvitationTeamAssignment,
  type InvitationTeamAssignmentInput,
  type JoinOnboardingDto,
  type NormalizedInvitation,
  type StaffInvitableRole,
} from '../domain/invitation.js';
import type { Organization } from '../domain/organization.js';
import { computeAgeYears } from '../domain/strava-sync.js';
import type { Team } from '../domain/team.js';
import type { TeamMember } from '../domain/team-member.js';
import {
  getHighestOrgRole,
  getHighestRole,
  getTeamCapabilityRank,
  isFamilyTeamRole,
  isOrgWideRole,
  isStaffTeamRole,
  ROLE_PRIORITY,
  type FamilyTeamRole,
  type OrgRole,
  type StaffTeamRole,
  type TeamAccessRole,
  type UserRole,
} from '../domain/auth.js';
import type {
  TeamAccessContext,
  TeamMembershipSummary,
  UserTeamAccess,
} from '../domain/user-team-access.js';
import {
  createTeamAccessContext,
  type TeamAuthorizationService,
} from './team-authorization-service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { CoachRepository } from '../ports/coach-repository.js';
import type { EmailGatewayPort } from '../ports/email-gateway-port.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { IdentityProviderPort } from '../ports/identity-provider.js';
import type {
  AtomicAthleteUserLinkAction,
  AtomicCoachAction,
  AtomicFamilyTeamAccessUpsert,
  AtomicGuardianLinkUpsert,
  AtomicTeamMemberUpsert,
  AtomicUserTeamAccessUpsert,
  InvitationRepository,
} from '../ports/invitation-repository.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { OrganizationRepository } from '../ports/organization-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TeamRepository } from '../ports/team-repository.js';
import type { UserTeamAccessRepository } from '../ports/user-team-access-repository.js';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_INVITE_CODE_ATTEMPTS = 4; // 1 initial attempt + up to 3 retries

const ORG_INVITATION_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
]);

const TEAM_INVITATION_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'TeamAdmin',
  'TeamManager',
]);

const INVITE_AUTHORITY_ROLES: ReadonlySet<string> = new Set([
  ...ORG_INVITATION_ADMIN_ROLES,
  ...TEAM_INVITATION_ADMIN_ROLES,
]);

export const COPPA_MINIMUM_AGE = 13;
export const COPPA_UNDER_13_ERROR_CODE = 'COPPA_UNDER_13';
export const COPPA_UNDER_13_MESSAGE =
  'Athletes under 13 cannot hold direct accounts under COPPA. Invite a Parent/Guardian instead.';

export function assertCoppaAthleteEligible(
  dateOfBirth: string | null | undefined,
  now: Date = new Date(),
): void {
  const age = computeAgeYears(dateOfBirth, now);
  if (age === null || age < COPPA_MINIMUM_AGE) {
    throw new UnprocessableEntityError(
      COPPA_UNDER_13_MESSAGE,
      COPPA_UNDER_13_ERROR_CODE,
    );
  }
}

function generateInviteCode(): string {
  const bytes = randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += CODE_ALPHABET[bytes[i]! % CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || 'org';
}

function getRoleRank(role: string): number {
  const idx = ROLE_PRIORITY.indexOf(role as UserRole);
  return idx === -1 ? ROLE_PRIORITY.length : idx;
}

function capitalizeWord(word: string): string {
  if (!word) return '';
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function deriveCoachName(
  email: string,
  username: string,
): { firstName: string; lastName: string } {
  const localPart = email.includes('@') ? email.split('@')[0] ?? '' : '';
  const emailParts = localPart
    .split(/[._+-]+/)
    .map((part) => part.replace(/[^a-zA-Z0-9]/g, ''))
    .filter(Boolean);

  if (emailParts.length >= 2) {
    return {
      firstName: capitalizeWord(emailParts[0]!),
      lastName: emailParts.slice(1).map(capitalizeWord).join(' '),
    };
  }
  if (emailParts.length === 1) {
    return {
      firstName: capitalizeWord(emailParts[0]!),
      lastName: 'Coach',
    };
  }
  const cleanUser = username.trim() || 'Staff';
  return {
    firstName: cleanUser.slice(0, 100),
    lastName: 'Coach',
  };
}

function pickPrimaryRoleForCoach(
  teamAssignments: InvitationTeamAssignment[],
  orgRole: InvitableOrgRole | undefined,
  fallbackRole: InvitableRole,
): StaffInvitableRole {
  if (teamAssignments.length > 0) {
    return getHighestRole(
      teamAssignments.map((assignment) => assignment.role),
    ) as StaffInvitableRole;
  }
  if (orgRole) {
    return orgRole;
  }
  if (isStaffTeamRole(fallbackRole) || isInvitableOrgRole(fallbackRole)) {
    return fallbackRole;
  }
  return 'TeamUser';
}

/**
 * Enforces the strict subset visibility and revocation rule (FR-019-AC-5):
 * - OrgAdmin, OrgManager, SuperAdmin can manage all organization invitations.
 * - TeamAdmin / TeamManager can only see/revoke invitations where `orgRole` is absent
 *   AND every `{ teamId, role }` in `teamAssignments` belongs to a team where the caller
 *   holds TeamAdmin/TeamManager authority with `rank(role) >= rank(callerRoleOnTeam)`.
 */
export function canManageInvitation(
  invitation: Invitation,
  callerAccess: TeamAccessContext,
): boolean {
  if (
    callerAccess.orgRole &&
    ORG_INVITATION_ADMIN_ROLES.has(callerAccess.orgRole)
  ) {
    return true;
  }

  const normalized = normalizeInvitation(invitation);
  if (normalized.orgRole) {
    return false;
  }

  if (normalized.familyRole && normalized.teamId) {
    const callerRoleOnTeam = callerAccess.resolveRole(normalized.teamId);
    return Boolean(
      callerRoleOnTeam && TEAM_INVITATION_ADMIN_ROLES.has(callerRoleOnTeam),
    );
  }

  if (normalized.teamAssignments.length === 0) {
    return false;
  }

  return normalized.teamAssignments.every((assignment) => {
    const callerRoleOnTeam = callerAccess.resolveRole(assignment.teamId);
    if (
      !callerRoleOnTeam ||
      !TEAM_INVITATION_ADMIN_ROLES.has(callerRoleOnTeam)
    ) {
      return false;
    }
    return (
      getTeamCapabilityRank(assignment.role) >=
      getTeamCapabilityRank(callerRoleOnTeam)
    );
  });
}

export interface OnboardingUserContext {
  userId: string;
  username: string;
  email: string;
  organizationId: string;
  teamId?: string;
  role: string;
  userGroups?: string[];
  teamAccess?: TeamAccessContext;
}

export interface OnboardingStatus {
  hasOrganization: boolean;
  organizationId?: string;
  organizationName?: string;
  teamId?: string;
  role: string;
  orgRole?: OrgRole;
  teamMemberships: TeamMembershipSummary[];
  email: string;
  pendingInvitations: Invitation[];
}

export interface CreateOrgResult {
  organization: Organization;
  team: Team;
  role: UserRole;
}

export interface JoinOrgResult {
  organizationId: string;
  organizationName: string;
  orgRole?: InvitableOrgRole;
  teamId?: string;
  teamName?: string;
  role: InvitableRole;
  familyRole?: FamilyTeamRole;
  linkedAthleteIds?: string[];
  teamAssignments: InvitationTeamAssignment[];
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildInvitationEmailContent(
  invitation: NormalizedInvitation,
  appUrl: string,
): { subject: string; html: string; text: string } {
  const baseUrl = appUrl.replace(/\/+$/, '');
  const inviteUrl = `${baseUrl}/login?invite=${encodeURIComponent(invitation.code)}`;
  const subject = `You're invited to join ${invitation.organizationName} on SquadLogic`;

  const assignmentLines: string[] = [];
  if (invitation.orgRole) {
    assignmentLines.push(`Organization role: ${invitation.orgRole}`);
  }
  for (const assignment of invitation.teamAssignments) {
    assignmentLines.push(`Team "${assignment.teamName}": ${assignment.role}`);
  }
  if (invitation.familyRole) {
    const roleLabel =
      invitation.familyRole === 'Parent'
        ? 'Parent / Guardian'
        : 'Athlete (13+)';
    assignmentLines.push(
      invitation.teamName
        ? `Team "${invitation.teamName}": ${roleLabel}`
        : `Role: ${roleLabel}`,
    );
  }
  if (assignmentLines.length === 0) {
    assignmentLines.push(`Role: ${invitation.role}`);
  }

  const safeOrg = escapeHtml(invitation.organizationName);
  const safeCode = escapeHtml(invitation.code);
  const safeUrl = escapeHtml(inviteUrl);
  const safeExpires = escapeHtml(invitation.expiresAt.slice(0, 10));
  const assignmentsHtml = assignmentLines
    .map((line) => `<li style="margin:4px 0;">${escapeHtml(line)}</li>`)
    .join('');

  const html = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    '<div style="background:#1d4ed8;padding:20px 24px;color:#ffffff;">',
    '<div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">SquadLogic Invitation</div>',
    `<h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;">Join ${safeOrg}</h1>`,
    '</div>',
    '<div style="padding:24px;font-size:15px;line-height:1.6;color:#1f2937;">',
    `<p style="margin-top:0;">You have been invited to join <strong>${safeOrg}</strong> on SquadLogic with the following access:</p>`,
    `<ul style="padding-left:20px;margin:12px 0;">${assignmentsHtml}</ul>`,
    `<p style="margin:24px 0;"><a href="${safeUrl}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 20px;border-radius:8px;">Accept Invitation</a></p>`,
    `<p style="margin:12px 0 4px;font-size:13px;color:#4b5563;">Or enter invite code: <strong style="font-family:monospace;">${safeCode}</strong></p>`,
    `<p style="margin:4px 0 0;font-size:13px;color:#4b5563;word-break:break-all;">Direct link: <a href="${safeUrl}" style="color:#1d4ed8;">${safeUrl}</a></p>`,
    `<p style="margin:16px 0 0;font-size:12px;color:#6b7280;">This invitation expires on ${safeExpires}.</p>`,
    '</div>',
    '</div>',
    '</body>',
    '</html>',
  ].join('');

  const text = [
    `You're invited to join ${invitation.organizationName} on SquadLogic.`,
    '',
    'Assigned access:',
    ...assignmentLines.map((line) => `- ${line}`),
    '',
    `Accept invitation: ${inviteUrl}`,
    `Invite code: ${invitation.code}`,
    `Expires: ${invitation.expiresAt.slice(0, 10)}`,
  ].join('\n');

  return { subject, html, text };
}

export interface CreateInvitationResult extends NormalizedInvitation {
  emailSent: boolean;
  emailError?: string;
}

export interface ResendInvitationEmailResult {
  invitationId: string;
  email: string;
  emailSent: boolean;
  messageId?: string;
  emailError?: string;
}

export class OnboardingService {
  constructor(
    private readonly invitationRepository: InvitationRepository,
    private readonly organizationRepository: OrganizationRepository,
    private readonly teamRepository: TeamRepository,
    private readonly identityProvider: IdentityProviderPort,
    private readonly eventPublisher: EventPublisher,
    private readonly teamAuthorizationService?: TeamAuthorizationService,
    private readonly coachRepository?: CoachRepository,
    private readonly teamMemberRepository?: TeamMemberRepository,
    private readonly userTeamAccessRepository?: UserTeamAccessRepository,
    private readonly emailGateway?: EmailGatewayPort,
    private readonly orgSecretsPort?: Pick<OrgSecretsPort, 'getSecrets'>,
    private readonly athleteRepository?: AthleteRepository,
  ) {}

  async getStatus(ctx: OnboardingUserContext): Promise<OnboardingStatus> {
    const nowMs = Date.now();
    const rawInvites = ctx.email
      ? ((await this.invitationRepository.listByEmail(ctx.email)) ?? [])
      : [];

    const activeInvites = rawInvites.filter(
      (inv) =>
        inv.status === 'pending' &&
        inv.useCount < inv.maxUses &&
        new Date(inv.expiresAt).getTime() > nowMs,
    );

    if (ctx.organizationId) {
      const org = await this.organizationRepository.getById(ctx.organizationId);
      const effectiveGroups =
        ctx.userGroups && ctx.userGroups.length > 0
          ? ctx.userGroups
          : ctx.role
            ? [ctx.role]
            : [];

      let teamAccess = ctx.teamAccess;
      if (!teamAccess) {
        if (this.teamAuthorizationService) {
          teamAccess = await this.teamAuthorizationService.resolveTeamAccess({
            organizationId: ctx.organizationId,
            userId: ctx.userId,
            userGroups: effectiveGroups,
            userRole: ctx.role,
            legacyTeamId: ctx.teamId,
          });
        } else {
          const fallbackOrgRole = getHighestOrgRole(effectiveGroups);
          const fallbackTeamRoles: Record<string, UserRole> = {};
          if (!fallbackOrgRole && ctx.teamId) {
            fallbackTeamRoles[ctx.teamId] = getHighestRole(effectiveGroups);
          }
          teamAccess = createTeamAccessContext({
            orgRole: fallbackOrgRole,
            teamRoles: fallbackTeamRoles,
            usedLegacyFallback: Boolean(!fallbackOrgRole && ctx.teamId),
          });
        }
      }

      const teamEntries = Object.entries(teamAccess.teamRoles);
      const teamMemberships: TeamMembershipSummary[] = await Promise.all(
        teamEntries.map(async ([teamId, role]) => {
          const team = await this.teamRepository.getById(ctx.organizationId, teamId);
          return {
            teamId,
            teamName: team?.name ?? teamId,
            role,
          };
        }),
      );

      const sameOrgPendingInvitations = activeInvites.filter(
        (inv) => inv.organizationId === ctx.organizationId,
      );

      return {
        hasOrganization: true,
        organizationId: ctx.organizationId,
        organizationName: org?.name,
        teamId: ctx.teamId,
        role: ctx.role,
        orgRole: teamAccess.orgRole,
        teamMemberships,
        email: ctx.email,
        pendingInvitations: sameOrgPendingInvitations,
      };
    }

    return {
      hasOrganization: false,
      role: ctx.role,
      teamMemberships: [],
      email: ctx.email,
      pendingInvitations: activeInvites,
    };
  }

  async createOrganizationWithTeam(
    ctx: OnboardingUserContext,
    dto: CreateOnboardingOrgDto,
  ): Promise<CreateOrgResult> {
    if (ctx.organizationId) {
      throw new ConflictError('User already belongs to an organization');
    }

    const baseSlug = slugify(dto.organizationName);
    const existingSlug = await this.organizationRepository.getBySlug(baseSlug);
    const slug = existingSlug
      ? `${baseSlug}-${randomBytes(2).toString('hex')}`
      : baseSlug;

    const organizationId = randomUUID();
    const organization = await this.organizationRepository.create({
      organizationId,
      name: dto.organizationName,
      slug,
      ownerUserId: ctx.userId,
      billingEmail: ctx.email || 'admin@squadlogic.io',
      phone: '000-000-0000',
      address: 'TBD',
      city: 'TBD',
      state: 'UT',
      zip: '00000',
      timezone: dto.timezone,
      config: {},
    });

    const teamId = randomUUID();
    const team = await this.teamRepository.create({
      organizationId,
      teamId,
      name: dto.teamName,
      sport: dto.sport,
      season: dto.season,
      description: '',
      maxRosterSize: null,
    });

    await this.identityProvider.assignUserOrganization({
      username: ctx.username,
      organizationId,
      teamId,
      role: 'OrgAdmin',
    });

    await this.eventPublisher.publish('OrganizationCreated', {
      organizationId,
      teamId,
      ownerUserId: ctx.userId,
    });

    return { organization, team, role: 'OrgAdmin' };
  }

  async acceptInvitation(
    ctx: OnboardingUserContext,
    dto: JoinOnboardingDto,
  ): Promise<JoinOrgResult> {
    let invitation: Invitation | null = null;
    if (dto.code) {
      invitation = await this.invitationRepository.getByCode(dto.code);
    } else if (dto.invitationId) {
      if (ctx.email) {
        const emailInvites = await this.invitationRepository.listByEmail(ctx.email);
        invitation =
          emailInvites.find((inv) => inv.invitationId === dto.invitationId) ?? null;
      }
      if (!invitation && ctx.organizationId) {
        invitation = await this.invitationRepository.getById(
          ctx.organizationId,
          dto.invitationId,
        );
      }
    }

    if (!invitation) {
      throw new NotFoundError('Invite code not found or no longer valid');
    }

    const normalizedCallerEmail = ctx.email.trim().toLowerCase();
    if (
      invitation.email &&
      (!normalizedCallerEmail ||
        invitation.email.toLowerCase() !== normalizedCallerEmail)
    ) {
      throw new ForbiddenError(
        'This invitation was issued for a different email address',
      );
    }

    if (ctx.organizationId && ctx.organizationId !== invitation.organizationId) {
      throw new ConflictError('User already belongs to a different organization');
    }

    const normalized = normalizeInvitation(invitation);
    const teamAssignments = normalized.teamAssignments;
    const inviteOrgRole = normalized.orgRole;

    const existingReceipt = this.invitationRepository.getAcceptanceReceipt
      ? await this.invitationRepository.getAcceptanceReceipt(
          invitation.organizationId,
          invitation.invitationId,
          ctx.userId,
        )
      : null;

    const existingAccessRows = this.userTeamAccessRepository
      ? await this.userTeamAccessRepository.listByUser(
          invitation.organizationId,
          ctx.userId,
        )
      : [];

    if (existingReceipt) {
      await this.reconcileCognitoForAcceptance(
        ctx,
        normalized,
        existingAccessRows,
        [],
      );
      return this.buildJoinResult(normalized);
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (invitation.status !== 'pending') {
      throw new ValidationError(`This invitation is ${invitation.status}`);
    }

    if (new Date(invitation.expiresAt).getTime() <= nowMs) {
      throw new ValidationError('This invitation has expired');
    }

    if (invitation.useCount >= invitation.maxUses) {
      throw new ValidationError('This invitation has reached its maximum uses');
    }

    if (isFamilyTeamRole(normalized.familyRole)) {
      return this.acceptFamilyInvitation(
        ctx,
        invitation,
        normalized,
        normalized.familyRole,
        existingAccessRows,
        nowMs,
        nowIso,
      );
    }

    const coachAction = await this.resolveCoachAction(
      invitation.organizationId,
      ctx,
      normalizedCallerEmail,
      teamAssignments,
      inviteOrgRole,
      normalized.role,
    );

    const teamAccesses = this.buildTeamAccessUpserts(
      invitation.organizationId,
      ctx,
      coachAction.coachId,
      teamAssignments,
      existingAccessRows,
    );

    const teamMembers = await this.buildTeamMemberUpserts(
      invitation.organizationId,
      coachAction,
      teamAssignments,
      teamAccesses,
      nowIso,
    );

    const newUseCount = invitation.useCount + 1;
    const newStatus = newUseCount >= invitation.maxUses ? 'accepted' : 'pending';

    if (this.invitationRepository.acceptAtomically) {
      await this.invitationRepository.acceptAtomically({
        organizationId: invitation.organizationId,
        invitationId: invitation.invitationId,
        userId: ctx.userId,
        expectedUseCount: invitation.useCount,
        newUseCount,
        newStatus,
        nowIso,
        coachAction,
        teamMembers,
        teamAccesses,
      });
    } else {
      await this.invitationRepository.recordAcceptance(
        invitation.organizationId,
        invitation.invitationId,
        ctx.userId,
        newUseCount,
        newStatus,
      );
    }

    await this.reconcileCognitoForAcceptance(
      ctx,
      normalized,
      existingAccessRows,
      teamAccesses,
    );

    try {
      await this.eventPublisher.publish('InvitationAccepted', {
        organizationId: invitation.organizationId,
        invitationId: invitation.invitationId,
        userId: ctx.userId,
        coachId: coachAction.coachId,
        role: normalized.role,
        ...(inviteOrgRole ? { orgRole: inviteOrgRole } : {}),
        ...(normalized.teamId ? { teamId: normalized.teamId } : {}),
        teamAssignments,
      });
    } catch (error) {
      logger.error('Failed to publish InvitationAccepted event', {
        error,
        organizationId: invitation.organizationId,
        invitationId: invitation.invitationId,
        userId: ctx.userId,
      });
    }

    return this.buildJoinResult(normalized);
  }

  async createInvitation(
    organizationId: string,
    inviterUserId: string,
    inviterRole: string,
    dto: CreateInvitationDto,
    callerAccess?: TeamAccessContext,
  ): Promise<CreateInvitationResult> {
    const access =
      callerAccess ??
      createTeamAccessContext({
        orgRole: isOrgWideRole(inviterRole) ? inviterRole : undefined,
        teamRoles: {},
        usedLegacyFallback: false,
      });

    const { orgRole, requestedAssignments } =
      this.extractCreateInvitationTargets(dto);

    if (orgRole) {
      if (
        !access.orgRole ||
        !ORG_INVITATION_ADMIN_ROLES.has(access.orgRole)
      ) {
        throw new ForbiddenError(
          'You do not have permission to create organization-wide invitations',
        );
      }
      if (getRoleRank(orgRole) < getRoleRank(access.orgRole)) {
        throw new ForbiddenError(
          `You cannot invite a user with a higher role (${orgRole}) than your own (${access.orgRole})`,
        );
      }
    }

    for (const assignment of requestedAssignments) {
      const callerRoleOnTeam = access.resolveRole(assignment.teamId);
      if (
        !callerRoleOnTeam ||
        !INVITE_AUTHORITY_ROLES.has(callerRoleOnTeam)
      ) {
        throw new ForbiddenError(
          `You do not have permission to invite staff to team ${assignment.teamId}`,
        );
      }
      if (
        getTeamCapabilityRank(assignment.role) <
        getTeamCapabilityRank(callerRoleOnTeam)
      ) {
        throw new ForbiddenError(
          `You cannot invite a user with a higher role (${assignment.role}) than your own (${callerRoleOnTeam}) on team ${assignment.teamId}`,
        );
      }
    }

    const resolvedAssignments: InvitationTeamAssignment[] = [];
    for (const assignment of requestedAssignments) {
      const team = await this.teamRepository.getById(
        organizationId,
        assignment.teamId,
      );
      if (!team) {
        throw new NotFoundError(`Team ${assignment.teamId} not found`);
      }
      resolvedAssignments.push({
        teamId: assignment.teamId,
        teamName: team.name,
        role: assignment.role,
      });
    }

    const org = await this.organizationRepository.getById(organizationId);
    const organizationName = org?.name ?? 'SquadLogic Organization';

    const code = await this.generateUniqueInviteCode();

    const effectiveRoles: string[] = [
      ...(orgRole ? [orgRole] : []),
      ...resolvedAssignments.map((a) => a.role),
    ];
    const highestRole = getHighestRole(effectiveRoles) as StaffInvitableRole;
    const singleTeam =
      !orgRole && resolvedAssignments.length === 1
        ? resolvedAssignments[0]
        : undefined;

    const expiresAt = new Date(
      Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const invitation = await this.invitationRepository.create({
      invitationId: randomUUID(),
      organizationId,
      organizationName,
      teamId: singleTeam?.teamId,
      teamName: singleTeam?.teamName,
      orgRole,
      teamAssignments: resolvedAssignments,
      email: dto.email,
      code,
      role: highestRole,
      status: 'pending',
      maxUses: dto.email ? 1 : dto.maxUses,
      useCount: 0,
      invitedByUserId: inviterUserId,
      expiresAt,
    });

    const normalized = normalizeInvitation(invitation);

    await this.eventPublisher.publish('InvitationCreated', {
      organizationId,
      invitationId: normalized.invitationId,
      role: normalized.role,
      ...(normalized.orgRole ? { orgRole: normalized.orgRole } : {}),
      ...(normalized.teamId ? { teamId: normalized.teamId } : {}),
      teamAssignments: normalized.teamAssignments,
    });

    if (normalized.email) {
      const delivery = await this.trySendInvitationEmail(
        organizationId,
        normalized,
      );
      return {
        ...normalized,
        emailSent: delivery.emailSent,
        ...(delivery.emailError ? { emailError: delivery.emailError } : {}),
      };
    }

    return {
      ...normalized,
      emailSent: false,
    };
  }

  async createFamilyInvitation(
    organizationId: string,
    teamId: string,
    inviterUserId: string,
    dto: CreateFamilyInvitationDto,
    callerAccess: TeamAccessContext,
  ): Promise<CreateInvitationResult> {
    const callerRoleOnTeam = callerAccess.resolveRole(teamId);
    if (!callerRoleOnTeam || !INVITE_AUTHORITY_ROLES.has(callerRoleOnTeam)) {
      throw new ForbiddenError(
        `You do not have permission to create family invitations for team ${teamId}`,
      );
    }

    const team = await this.teamRepository.getById(organizationId, teamId);
    if (!team) {
      throw new NotFoundError(`Team ${teamId} not found`);
    }

    const teamMembers = await this.loadAllTeamMembersForTeam(
      organizationId,
      teamId,
    );
    const activeTeamAthleteIds = new Set(
      teamMembers
        .filter((tm) => tm.memberType === 'athlete' && tm.status === 'active')
        .map((tm) => tm.memberId),
    );

    for (const athleteId of dto.athleteIds) {
      if (!activeTeamAthleteIds.has(athleteId)) {
        throw new ValidationError(
          `Athlete ${athleteId} is not an active member of team ${teamId}`,
        );
      }

      const athlete = this.athleteRepository
        ? await this.athleteRepository.getById(organizationId, athleteId)
        : null;
      if (!athlete) {
        throw new NotFoundError(`Athlete ${athleteId} not found`);
      }

      if (dto.familyRole === 'Athlete') {
        assertCoppaAthleteEligible(athlete.dateOfBirth);
      }
    }

    const org = await this.organizationRepository.getById(organizationId);
    const organizationName = org?.name ?? 'SquadLogic Organization';
    const code = await this.generateUniqueInviteCode();
    const expiresAt = new Date(
      Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const invitation = await this.invitationRepository.create({
      invitationId: randomUUID(),
      organizationId,
      organizationName,
      teamId,
      teamName: team.name,
      familyRole: dto.familyRole,
      linkedAthleteIds: dto.athleteIds,
      email: dto.email,
      code,
      role: dto.familyRole,
      status: 'pending',
      maxUses: 1,
      useCount: 0,
      invitedByUserId: inviterUserId,
      expiresAt,
    });

    const normalized = normalizeInvitation(invitation);

    await this.eventPublisher.publish('InvitationCreated', {
      organizationId,
      invitationId: normalized.invitationId,
      role: normalized.role,
      familyRole: dto.familyRole,
      teamId,
      linkedAthleteIds: dto.athleteIds,
    });

    const delivery = await this.trySendInvitationEmail(
      organizationId,
      normalized,
    );
    return {
      ...normalized,
      emailSent: delivery.emailSent,
      ...(delivery.emailError ? { emailError: delivery.emailError } : {}),
    };
  }

  private async acceptFamilyInvitation(
    ctx: OnboardingUserContext,
    invitation: Invitation,
    normalized: NormalizedInvitation,
    familyRole: FamilyTeamRole,
    existingAccessRows: UserTeamAccess[],
    nowMs: number,
    nowIso: string,
  ): Promise<JoinOrgResult> {
    const teamId = normalized.teamId;
    const linkedAthleteIds = normalized.linkedAthleteIds ?? [];
    if (!teamId || linkedAthleteIds.length === 0) {
      throw new ValidationError(
        'Family invitation is missing team or linked athlete information',
      );
    }

    let guardianLinks: AtomicGuardianLinkUpsert[] | undefined;
    let athleteLink: AtomicAthleteUserLinkAction | undefined;

    if (familyRole === 'Athlete') {
      if (linkedAthleteIds.length !== 1) {
        throw new ValidationError(
          'Athlete invitation must link exactly one athlete',
        );
      }

      const targetAthleteId = linkedAthleteIds[0]!;
      const athlete = this.athleteRepository
        ? await this.athleteRepository.getById(
            invitation.organizationId,
            targetAthleteId,
          )
        : null;

      // Fail-closed COPPA 13+ re-verification at acceptance time (FR-026-AC-3)
      assertCoppaAthleteEligible(athlete?.dateOfBirth, new Date(nowMs));

      if (athlete?.userId && athlete.userId !== ctx.userId) {
        throw new ConflictError(
          'This athlete profile is already linked to another user account',
        );
      }

      athleteLink = {
        organizationId: invitation.organizationId,
        athleteId: targetAthleteId,
        userId: ctx.userId,
      };
    } else {
      guardianLinks = linkedAthleteIds.map((athleteId) => ({
        organizationId: invitation.organizationId,
        parentUserId: ctx.userId,
        athleteId,
        relationship: 'parent' as const,
      }));
    }

    const existingTeamRow = existingAccessRows.find(
      (row) => row.teamId === teamId,
    );
    const effectiveRole: TeamAccessRole =
      existingTeamRow &&
      existingTeamRow.status === 'active' &&
      getTeamCapabilityRank(existingTeamRow.role) <
        getTeamCapabilityRank(familyRole)
        ? existingTeamRow.role
        : familyRole;

    const teamAccess: AtomicFamilyTeamAccessUpsert = {
      organizationId: invitation.organizationId,
      userId: ctx.userId,
      teamId,
      role: effectiveRole,
      ...(existingTeamRow?.linkedCoachId
        ? { linkedCoachId: existingTeamRow.linkedCoachId }
        : {}),
    };

    const newUseCount = invitation.useCount + 1;
    const newStatus = newUseCount >= invitation.maxUses ? 'accepted' : 'pending';

    if (this.invitationRepository.acceptFamilyAtomically) {
      await this.invitationRepository.acceptFamilyAtomically({
        organizationId: invitation.organizationId,
        invitationId: invitation.invitationId,
        userId: ctx.userId,
        expectedUseCount: invitation.useCount,
        newUseCount,
        newStatus,
        nowIso,
        teamAccess,
        guardianLinks,
        athleteLink,
      });
    } else {
      await this.invitationRepository.recordAcceptance(
        invitation.organizationId,
        invitation.invitationId,
        ctx.userId,
        newUseCount,
        newStatus,
      );
    }

    await this.reconcileCognitoForAcceptance(
      ctx,
      normalized,
      existingAccessRows,
      [teamAccess],
    );

    try {
      await this.eventPublisher.publish('InvitationAccepted', {
        organizationId: invitation.organizationId,
        invitationId: invitation.invitationId,
        userId: ctx.userId,
        role: normalized.role,
        familyRole,
        teamId,
        linkedAthleteIds,
        teamAssignments: [],
      });
    } catch (error) {
      logger.error('Failed to publish InvitationAccepted event', {
        error,
        organizationId: invitation.organizationId,
        invitationId: invitation.invitationId,
        userId: ctx.userId,
      });
    }

    return this.buildJoinResult(normalized);
  }

  async resendInvitationEmail(
    organizationId: string,
    invitationId: string,
    callerAccess?: TeamAccessContext,
  ): Promise<ResendInvitationEmailResult> {
    const existing = await this.invitationRepository.getById(
      organizationId,
      invitationId,
    );
    if (!existing) {
      throw new NotFoundError(`Invitation ${invitationId} not found`);
    }

    if (callerAccess && !canManageInvitation(existing, callerAccess)) {
      throw new ForbiddenError(
        'You do not have permission to resend this invitation',
      );
    }

    if (existing.status !== 'pending') {
      throw new ValidationError('Only pending invitations can be resent');
    }

    if (new Date(existing.expiresAt).getTime() <= Date.now()) {
      throw new ValidationError('This invitation has expired');
    }

    if (!existing.email) {
      throw new ValidationError(
        'Only email-bound invitations can be resent by email',
      );
    }

    const normalized = normalizeInvitation(existing);
    const delivery = await this.trySendInvitationEmail(
      organizationId,
      normalized,
      { reportUnconfiguredAsError: true },
    );

    return {
      invitationId: existing.invitationId,
      email: existing.email,
      emailSent: delivery.emailSent,
      ...(delivery.messageId ? { messageId: delivery.messageId } : {}),
      ...(delivery.emailError ? { emailError: delivery.emailError } : {}),
    };
  }

  async listInvitations(
    organizationId: string,
    callerAccess?: TeamAccessContext,
  ): Promise<NormalizedInvitation[]> {
    const items = (
      await this.invitationRepository.listByOrganization(organizationId)
    ).map(normalizeInvitation);

    if (!callerAccess) {
      return items;
    }

    return items.filter((inv) => canManageInvitation(inv, callerAccess));
  }

  async revokeInvitation(
    organizationId: string,
    invitationId: string,
    callerAccess?: TeamAccessContext,
  ): Promise<Invitation> {
    const existing = await this.invitationRepository.getById(
      organizationId,
      invitationId,
    );
    if (!existing) {
      throw new NotFoundError(`Invitation ${invitationId} not found`);
    }

    if (callerAccess && !canManageInvitation(existing, callerAccess)) {
      throw new ForbiddenError(
        'You do not have permission to revoke this invitation',
      );
    }

    return this.invitationRepository.revoke(organizationId, invitationId);
  }

  private extractCreateInvitationTargets(dto: CreateInvitationDto): {
    orgRole?: InvitableOrgRole;
    requestedAssignments: InvitationTeamAssignmentInput[];
  } {
    if (dto.orgRole !== undefined || dto.teamAssignments !== undefined) {
      return {
        orgRole: dto.orgRole,
        requestedAssignments: dto.teamAssignments ?? [],
      };
    }

    if (dto.teamId && dto.role && isStaffTeamRole(dto.role)) {
      return {
        requestedAssignments: [{ teamId: dto.teamId, role: dto.role }],
      };
    }

    if (!dto.teamId && dto.role && isInvitableOrgRole(dto.role)) {
      return {
        orgRole: dto.role,
        requestedAssignments: [],
      };
    }

    throw new ValidationError(
      'Invitation must specify orgRole, teamAssignments, or valid legacy role',
    );
  }

  private async generateUniqueInviteCode(): Promise<string> {
    for (let attempt = 0; attempt < MAX_INVITE_CODE_ATTEMPTS; attempt++) {
      const code = generateInviteCode();
      const existing = await this.invitationRepository.getByCode(code);
      if (!existing) {
        return code;
      }
    }
    throw new ConflictError(
      'Unable to generate a unique invite code; please retry',
    );
  }

  private async loadAllCoaches(organizationId: string): Promise<Coach[]> {
    if (!this.coachRepository) {
      return [];
    }
    const all: Coach[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.coachRepository.listByOrganization(
        organizationId,
        { limit: 100, cursor },
      );
      all.push(...page.items);
      cursor = page.cursor;
    } while (cursor);
    return all;
  }

  private async loadAllTeamMembersForTeam(
    organizationId: string,
    teamId: string,
  ): Promise<TeamMember[]> {
    if (!this.teamMemberRepository) {
      return [];
    }
    const all: TeamMember[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.teamMemberRepository.listByTeam(
        organizationId,
        teamId,
        { limit: 100, cursor },
      );
      all.push(...page.items);
      cursor = page.cursor;
    } while (cursor);
    return all;
  }

  private async loadAllTeamMembersForCoach(
    organizationId: string,
    coachId: string,
  ): Promise<TeamMember[]> {
    if (!this.teamMemberRepository) {
      return [];
    }
    const all: TeamMember[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.teamMemberRepository.listByMember(
        organizationId,
        coachId,
        { limit: 100, cursor },
      );
      all.push(...page.items);
      cursor = page.cursor;
    } while (cursor);
    return all;
  }

  private async resolveCoachAction(
    organizationId: string,
    ctx: OnboardingUserContext,
    normalizedCallerEmail: string,
    teamAssignments: InvitationTeamAssignment[],
    inviteOrgRole: InvitableOrgRole | undefined,
    fallbackRole: InvitableRole,
  ): Promise<AtomicCoachAction> {
    const coaches = await this.loadAllCoaches(organizationId);

    const matchedByUserId = coaches.find(
      (coach) => coach.userId === ctx.userId,
    );
    if (matchedByUserId) {
      return {
        mode: 'existing',
        coachId: matchedByUserId.coachId,
      };
    }

    if (normalizedCallerEmail) {
      const unlinkedEmailMatches = coaches.filter(
        (coach) =>
          !coach.userId &&
          coach.email.trim().toLowerCase() === normalizedCallerEmail,
      );
      if (unlinkedEmailMatches.length === 1) {
        return {
          mode: 'link',
          coachId: unlinkedEmailMatches[0]!.coachId,
          organizationId,
          userId: ctx.userId,
        };
      }
    }

    const { firstName, lastName } = deriveCoachName(
      normalizedCallerEmail,
      ctx.username,
    );
    const primaryRole = pickPrimaryRoleForCoach(
      teamAssignments,
      inviteOrgRole,
      fallbackRole,
    );

    return {
      mode: 'create',
      coachId: randomUUID(),
      organizationId,
      userId: ctx.userId,
      firstName,
      lastName,
      email: normalizedCallerEmail || `${ctx.userId}@squadlogic.local`,
      roleType: mapStaffRoleToCoachRoleType(primaryRole),
    };
  }

  private buildTeamAccessUpserts(
    organizationId: string,
    ctx: OnboardingUserContext,
    coachId: string,
    teamAssignments: InvitationTeamAssignment[],
    existingAccessRows: UserTeamAccess[],
  ): AtomicUserTeamAccessUpsert[] {
    const existingByTeam = new Map(
      existingAccessRows.map((row) => [row.teamId, row]),
    );
    const upserts: AtomicUserTeamAccessUpsert[] = [];

    for (const assignment of teamAssignments) {
      const existing = existingByTeam.get(assignment.teamId);
      const effectiveRole: StaffTeamRole =
        existing &&
        existing.status === 'active' &&
        isStaffTeamRole(existing.role) &&
        getTeamCapabilityRank(existing.role) <
          getTeamCapabilityRank(assignment.role)
          ? existing.role
          : assignment.role;

      upserts.push({
        organizationId,
        userId: ctx.userId,
        teamId: assignment.teamId,
        role: effectiveRole,
        linkedCoachId: coachId,
      });
    }

    // Preserve a legacy single-team membership if a same-org user has zero UserTeamAccess rows yet
    if (
      existingAccessRows.length === 0 &&
      ctx.organizationId === organizationId &&
      ctx.teamId &&
      !teamAssignments.some((a) => a.teamId === ctx.teamId)
    ) {
      const callerGroups =
        ctx.userGroups && ctx.userGroups.length > 0
          ? ctx.userGroups
          : ctx.role
            ? [ctx.role]
            : [];
      const legacyRole = getHighestRole(callerGroups);
      if (isStaffTeamRole(legacyRole)) {
        upserts.push({
          organizationId,
          userId: ctx.userId,
          teamId: ctx.teamId,
          role: legacyRole,
          linkedCoachId: coachId,
        });
      }
    }

    return upserts;
  }

  private async buildTeamMemberUpserts(
    organizationId: string,
    coachAction: AtomicCoachAction,
    teamAssignments: InvitationTeamAssignment[],
    teamAccesses: AtomicUserTeamAccessUpsert[],
    nowIso: string,
  ): Promise<AtomicTeamMemberUpsert[]> {
    const existingTeamMembers =
      coachAction.mode !== 'create'
        ? await this.loadAllTeamMembersForCoach(
            organizationId,
            coachAction.coachId,
          )
        : [];
    const existingByTeam = new Map(
      existingTeamMembers.map((tm) => [tm.teamId, tm]),
    );
    const effectiveRoleByTeam = new Map(
      teamAccesses.map((uta) => [uta.teamId, uta.role]),
    );

    const upserts: AtomicTeamMemberUpsert[] = [];
    for (const assignment of teamAssignments) {
      const effectiveRole =
        effectiveRoleByTeam.get(assignment.teamId) ?? assignment.role;
      const mappedRole = mapStaffRoleToTeamMemberRole(effectiveRole);
      const existing = existingByTeam.get(assignment.teamId);

      if (existing) {
        upserts.push({
          mode: 'update',
          teamMemberId: existing.teamMemberId,
          organizationId,
          teamId: assignment.teamId,
          memberId: coachAction.coachId,
          role: mappedRole,
          joinedAt: existing.joinedAt,
        });
      } else {
        upserts.push({
          mode: 'create',
          teamMemberId: randomUUID(),
          organizationId,
          teamId: assignment.teamId,
          memberId: coachAction.coachId,
          role: mappedRole,
          joinedAt: nowIso,
        });
      }
    }

    return upserts;
  }

  private async reconcileCognitoForAcceptance(
    ctx: OnboardingUserContext,
    normalized: NormalizedInvitation,
    existingAccessRows: UserTeamAccess[],
    newTeamAccesses: ReadonlyArray<{ teamId: string; role: TeamAccessRole }>,
  ): Promise<void> {
    const activeTeams = new Map<string, TeamAccessRole>();
    for (const row of existingAccessRows) {
      if (row.status === 'active') {
        activeTeams.set(row.teamId, row.role);
      }
    }
    for (const uta of newTeamAccesses) {
      activeTeams.set(uta.teamId, uta.role);
    }
    // Fallback when userTeamAccessRepository is not injected (replay path)
    if (activeTeams.size === 0 && normalized.teamAssignments.length > 0) {
      for (const assignment of normalized.teamAssignments) {
        activeTeams.set(assignment.teamId, assignment.role);
      }
    }
    if (activeTeams.size === 0 && normalized.familyRole && normalized.teamId) {
      activeTeams.set(normalized.teamId, normalized.familyRole);
    }

    const callerGroups =
      ctx.userGroups && ctx.userGroups.length > 0
        ? ctx.userGroups
        : ctx.role
          ? [ctx.role]
          : [];
    const existingOrgRole =
      ctx.organizationId === normalized.organizationId
        ? getHighestOrgRole(callerGroups)
        : undefined;
    const orgRoleCandidates = [existingOrgRole, normalized.orgRole].filter(
      (role): role is OrgRole => Boolean(role),
    );
    const finalOrgRole =
      orgRoleCandidates.length > 0
        ? getHighestOrgRole(orgRoleCandidates)
        : undefined;

    const existingSameOrgHighestRole =
      ctx.organizationId === normalized.organizationId &&
      normalized.familyRole &&
      callerGroups.length > 0
        ? getHighestRole(callerGroups)
        : undefined;

    const allEffectiveRoles: string[] = [
      ...(finalOrgRole ? [finalOrgRole] : []),
      ...(existingSameOrgHighestRole ? [existingSameOrgHighestRole] : []),
      ...activeTeams.values(),
    ];
    const highestEffectiveRole: UserRole =
      allEffectiveRoles.length > 0
        ? getHighestRole(allEffectiveRoles)
        : normalized.role;

    const activeTeamIds = [...activeTeams.keys()];
    const shouldRemoveTeamId =
      Boolean(finalOrgRole) || activeTeamIds.length !== 1;
    const singleTeamId = !shouldRemoveTeamId ? activeTeamIds[0] : undefined;

    await this.identityProvider.assignUserOrganization({
      username: ctx.username,
      organizationId: normalized.organizationId,
      teamId: singleTeamId,
      role: highestEffectiveRole,
      removeTeamIdAttribute: shouldRemoveTeamId,
      reconcileGroups: true,
    });
  }

  private async resolveEmailSender(
    organizationId: string,
    invitation: NormalizedInvitation,
  ): Promise<{ fromEmail?: string; fromName: string }> {
    const defaultFromName = invitation.organizationName || 'SquadLogic';

    if (this.orgSecretsPort) {
      try {
        const secrets = await this.orgSecretsPort.getSecrets(organizationId);
        if (secrets) {
          const orgSender = secrets.sesEmail?.senderEmail?.trim();
          if (orgSender) {
            return {
              fromEmail: orgSender,
              fromName: secrets.sesEmail?.senderName?.trim() || defaultFromName,
            };
          }

          if (secrets.teamsById) {
            const targetTeamIds = [
              ...invitation.teamAssignments.map((a) => a.teamId),
              ...(invitation.teamId ? [invitation.teamId] : []),
            ];
            for (const targetTeamId of targetTeamIds) {
              const teamSes = secrets.teamsById[targetTeamId]?.sesEmail;
              const teamSender = teamSes?.senderEmail?.trim();
              if (teamSender) {
                return {
                  fromEmail: teamSender,
                  fromName: teamSes?.senderName?.trim() || defaultFromName,
                };
              }
            }

            for (const teamCfg of Object.values(secrets.teamsById)) {
              const teamSender = teamCfg.sesEmail?.senderEmail?.trim();
              if (teamSender) {
                return {
                  fromEmail: teamSender,
                  fromName: teamCfg.sesEmail?.senderName?.trim() || defaultFromName,
                };
              }
            }
          }
        }
      } catch (error) {
        logger.warn('Failed to load org secrets for invitation email sender', {
          organizationId,
          error,
        });
      }
    }

    const envFromEmail = process.env.SES_FROM_EMAIL?.trim();
    return {
      fromEmail: envFromEmail || undefined,
      fromName: defaultFromName,
    };
  }

  private async trySendInvitationEmail(
    organizationId: string,
    invitation: NormalizedInvitation,
    options?: { reportUnconfiguredAsError?: boolean },
  ): Promise<{ emailSent: boolean; messageId?: string; emailError?: string }> {
    if (!invitation.email || !this.emailGateway?.sendDirectEmail) {
      return {
        emailSent: false,
        ...(options?.reportUnconfiguredAsError
          ? { emailError: 'Email delivery is not configured' }
          : {}),
      };
    }

    const { fromEmail, fromName } = await this.resolveEmailSender(
      organizationId,
      invitation,
    );
    if (!fromEmail) {
      return {
        emailSent: false,
        ...(options?.reportUnconfiguredAsError
          ? { emailError: 'Sender email is not configured' }
          : {}),
      };
    }

    const appUrl = process.env.APP_URL?.trim() || 'https://squadlogic.io';
    const { subject, html, text } = buildInvitationEmailContent(
      invitation,
      appUrl,
    );

    try {
      const result = await this.emailGateway.sendDirectEmail({
        fromEmail,
        fromName,
        toEmail: invitation.email,
        subject,
        html,
        text,
      });
      return {
        emailSent: true,
        ...(result.messageId ? { messageId: result.messageId } : {}),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      logger.warn('Failed to send invitation email via SES', {
        organizationId,
        invitationId: invitation.invitationId,
        error,
      });
      return {
        emailSent: false,
        emailError: message,
      };
    }
  }

  private buildJoinResult(normalized: NormalizedInvitation): JoinOrgResult {
    return {
      organizationId: normalized.organizationId,
      organizationName: normalized.organizationName,
      ...(normalized.orgRole ? { orgRole: normalized.orgRole } : {}),
      ...(normalized.teamId ? { teamId: normalized.teamId } : {}),
      ...(normalized.teamName ? { teamName: normalized.teamName } : {}),
      role: normalized.role,
      ...(normalized.familyRole ? { familyRole: normalized.familyRole } : {}),
      ...(normalized.linkedAthleteIds
        ? { linkedAthleteIds: normalized.linkedAthleteIds }
        : {}),
      teamAssignments: normalized.teamAssignments,
    };
  }
}
