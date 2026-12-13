import { randomBytes, randomUUID } from 'node:crypto';
import type {
  CreateInvitationDto,
  CreateOnboardingOrgDto,
  InvitableRole,
  Invitation,
  JoinOnboardingDto,
} from '../domain/invitation.js';
import type { Organization } from '../domain/organization.js';
import type { Team } from '../domain/team.js';
import {
  getHighestOrgRole,
  getHighestRole,
  ROLE_PRIORITY,
  type OrgRole,
  type UserRole,
} from '../domain/auth.js';
import type {
  TeamAccessContext,
  TeamMembershipSummary,
} from '../domain/user-team-access.js';
import {
  createTeamAccessContext,
  type TeamAuthorizationService,
} from './team-authorization-service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../lib/errors.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { IdentityProviderPort } from '../ports/identity-provider.js';
import type { InvitationRepository } from '../ports/invitation-repository.js';
import type { OrganizationRepository } from '../ports/organization-repository.js';
import type { TeamRepository } from '../ports/team-repository.js';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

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
  teamId?: string;
  teamName?: string;
  role: InvitableRole;
}

export class OnboardingService {
  constructor(
    private readonly invitationRepository: InvitationRepository,
    private readonly organizationRepository: OrganizationRepository,
    private readonly teamRepository: TeamRepository,
    private readonly identityProvider: IdentityProviderPort,
    private readonly eventPublisher: EventPublisher,
    private readonly teamAuthorizationService?: TeamAuthorizationService,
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
    if (ctx.organizationId) {
      throw new ConflictError('User already belongs to an organization');
    }

    let invitation: Invitation | null = null;
    if (dto.code) {
      invitation = await this.invitationRepository.getByCode(dto.code);
    } else if (dto.invitationId && ctx.email) {
      const emailInvites = await this.invitationRepository.listByEmail(ctx.email);
      invitation =
        emailInvites.find((inv) => inv.invitationId === dto.invitationId) ?? null;
    }

    if (!invitation) {
      throw new NotFoundError('Invite code not found or no longer valid');
    }

    if (invitation.status !== 'pending') {
      throw new ValidationError(`This invitation is ${invitation.status}`);
    }

    if (new Date(invitation.expiresAt).getTime() <= Date.now()) {
      throw new ValidationError('This invitation has expired');
    }

    if (invitation.useCount >= invitation.maxUses) {
      throw new ValidationError('This invitation has reached its maximum uses');
    }

    if (
      invitation.email &&
      invitation.email.toLowerCase() !== ctx.email.trim().toLowerCase()
    ) {
      throw new ForbiddenError(
        'This invitation was issued for a different email address',
      );
    }

    const newUseCount = invitation.useCount + 1;
    const newStatus = newUseCount >= invitation.maxUses ? 'accepted' : 'pending';

    await this.invitationRepository.recordAcceptance(
      invitation.organizationId,
      invitation.invitationId,
      ctx.userId,
      newUseCount,
      newStatus,
    );

    await this.identityProvider.assignUserOrganization({
      username: ctx.username,
      organizationId: invitation.organizationId,
      teamId: invitation.teamId,
      role: invitation.role,
    });

    await this.eventPublisher.publish('InvitationAccepted', {
      organizationId: invitation.organizationId,
      invitationId: invitation.invitationId,
      userId: ctx.userId,
      role: invitation.role,
      teamId: invitation.teamId,
    });

    return {
      organizationId: invitation.organizationId,
      organizationName: invitation.organizationName,
      teamId: invitation.teamId,
      teamName: invitation.teamName,
      role: invitation.role,
    };
  }

  async createInvitation(
    organizationId: string,
    inviterUserId: string,
    inviterRole: string,
    dto: CreateInvitationDto,
  ): Promise<Invitation> {
    if (getRoleRank(dto.role) < getRoleRank(inviterRole)) {
      throw new ForbiddenError(
        `You cannot invite a user with a higher role (${dto.role}) than your own (${inviterRole})`,
      );
    }

    const org = await this.organizationRepository.getById(organizationId);
    const organizationName = org?.name ?? 'SquadLogic Organization';

    let teamName: string | undefined;
    if (dto.teamId) {
      const team = await this.teamRepository.getById(organizationId, dto.teamId);
      if (!team) {
        throw new NotFoundError(`Team ${dto.teamId} not found`);
      }
      teamName = team.name;
    }

    const expiresAt = new Date(
      Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000,
    ).toISOString();

    const invitation = await this.invitationRepository.create({
      invitationId: randomUUID(),
      organizationId,
      organizationName,
      teamId: dto.teamId,
      teamName,
      email: dto.email,
      code: generateInviteCode(),
      role: dto.role,
      status: 'pending',
      maxUses: dto.email ? 1 : dto.maxUses,
      useCount: 0,
      invitedByUserId: inviterUserId,
      expiresAt,
    });

    await this.eventPublisher.publish('InvitationCreated', {
      organizationId,
      invitationId: invitation.invitationId,
      role: invitation.role,
      teamId: invitation.teamId,
    });

    return invitation;
  }

  async listInvitations(organizationId: string): Promise<Invitation[]> {
    return this.invitationRepository.listByOrganization(organizationId);
  }

  async revokeInvitation(
    organizationId: string,
    invitationId: string,
  ): Promise<Invitation> {
    const existing = await this.invitationRepository.getById(
      organizationId,
      invitationId,
    );
    if (!existing) {
      throw new NotFoundError(`Invitation ${invitationId} not found`);
    }
    return this.invitationRepository.revoke(organizationId, invitationId);
  }
}
