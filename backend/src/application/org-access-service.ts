import { getHighestRole, type TeamAccessRole } from '../domain/auth.js';
import type { Coach } from '../domain/coach.js';
import {
  INVITABLE_ORG_ROLES,
  type InvitableOrgRole,
} from '../domain/invitation.js';
import type { OrgAccessMember, UpdateOrgRoleDto } from '../domain/org-access.js';
import { ConflictError, NotFoundError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { CoachRepository } from '../ports/coach-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type {
  CognitoOrgUser,
  IdentityProviderPort,
} from '../ports/identity-provider.js';
import type { UserTeamAccessRepository } from '../ports/user-team-access-repository.js';

export type OrgAccessIdentityProvider = Required<
  Pick<IdentityProviderPort, 'listOrganizationUsers' | 'updateUserOrgRole'>
>;

function orgRoleRank(role: InvitableOrgRole): number {
  return INVITABLE_ORG_ROLES.indexOf(role);
}

function formatCoachName(coach: Coach): string {
  return `${coach.firstName} ${coach.lastName}`.trim();
}

export class OrgAccessService {
  constructor(
    private readonly identityProvider: OrgAccessIdentityProvider,
    private readonly userTeamAccessRepository: UserTeamAccessRepository,
    private readonly coachRepository: CoachRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async listOrgAccess(organizationId: string): Promise<OrgAccessMember[]> {
    const [users, coaches] = await Promise.all([
      this.identityProvider.listOrganizationUsers(organizationId),
      this.loadAllCoaches(organizationId),
    ]);

    const coachLookup = this.buildCoachLookup(coaches);

    return Promise.all(
      users.map(async (user) => {
        const teamRoles = await this.loadActiveTeamRoles(
          organizationId,
          user.userId,
        );
        const coach = coachLookup(user);
        return this.toMember(user, user.orgRole, teamRoles, coach);
      }),
    );
  }

  async updateOrgRole(
    organizationId: string,
    targetUserId: string,
    actorUserId: string,
    dto: UpdateOrgRoleDto,
  ): Promise<OrgAccessMember> {
    const users = await this.identityProvider.listOrganizationUsers(organizationId);
    const target = users.find((user) => user.userId === targetUserId);
    if (!target) {
      throw new NotFoundError(
        `User ${targetUserId} not found in organization`,
      );
    }

    if (
      targetUserId === actorUserId &&
      target.orgRole === 'OrgAdmin' &&
      dto.orgRole !== 'OrgAdmin'
    ) {
      throw new ConflictError(
        'You cannot demote or revoke your own OrgAdmin role',
      );
    }

    if (target.orgRole === 'OrgAdmin' && dto.orgRole !== 'OrgAdmin') {
      const orgAdminCount = users.filter(
        (user) => user.orgRole === 'OrgAdmin',
      ).length;
      if (orgAdminCount <= 1) {
        throw new ConflictError(
          'Cannot demote or revoke the last OrgAdmin in the organization',
        );
      }
    }

    const isDemotionOrRevocation =
      target.orgRole !== null &&
      (dto.orgRole === null ||
        orgRoleRank(dto.orgRole) > orgRoleRank(target.orgRole));

    const teamRoles = await this.loadActiveTeamRoles(
      organizationId,
      targetUserId,
    );

    let fallbackTeamRole: TeamAccessRole | undefined;
    if (dto.orgRole === null) {
      const activeRoles = Object.values(teamRoles);
      if (activeRoles.length > 0) {
        fallbackTeamRole = getHighestRole(activeRoles) as TeamAccessRole;
      }
    }

    await this.identityProvider.updateUserOrgRole({
      username: target.username,
      orgRole: dto.orgRole,
      ...(fallbackTeamRole ? { fallbackTeamRole } : {}),
      revokeSessions: isDemotionOrRevocation,
    });

    try {
      await this.eventPublisher.publish('OrgAccessUpdated', {
        organizationId,
        targetUserId,
        actorUserId,
        previousOrgRole: target.orgRole,
        orgRole: dto.orgRole,
        sessionsRevoked: isDemotionOrRevocation,
      });
    } catch (error) {
      logger.warn('Failed to publish OrgAccessUpdated event', {
        organizationId,
        targetUserId,
        actorUserId,
        error,
      });
    }

    const coaches = await this.loadAllCoaches(organizationId);
    const coach = this.buildCoachLookup(coaches)(target);
    return this.toMember(target, dto.orgRole, teamRoles, coach);
  }

  private async loadAllCoaches(organizationId: string): Promise<Coach[]> {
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

  private buildCoachLookup(coaches: Coach[]): (user: CognitoOrgUser) => Coach | undefined {
    const byUserId = new Map<string, Coach>();
    const byEmail = new Map<string, Coach>();
    for (const coach of coaches) {
      if (coach.userId) {
        byUserId.set(coach.userId, coach);
      }
      if (coach.email) {
        byEmail.set(coach.email.trim().toLowerCase(), coach);
      }
    }
    return (user: CognitoOrgUser) => {
      const matchedById = byUserId.get(user.userId);
      if (matchedById) return matchedById;
      const normalizedEmail = user.email.trim().toLowerCase();
      return normalizedEmail ? byEmail.get(normalizedEmail) : undefined;
    };
  }

  private async loadActiveTeamRoles(
    organizationId: string,
    userId: string,
  ): Promise<Record<string, TeamAccessRole>> {
    const rows = await this.userTeamAccessRepository.listByUser(
      organizationId,
      userId,
    );
    const teamRoles: Record<string, TeamAccessRole> = {};
    for (const row of rows) {
      if (row.status === 'active') {
        teamRoles[row.teamId] = row.role;
      }
    }
    return teamRoles;
  }

  private toMember(
    user: CognitoOrgUser,
    orgRole: InvitableOrgRole | null,
    teamRoles: Record<string, TeamAccessRole>,
    coach?: Coach,
  ): OrgAccessMember {
    return {
      userId: user.userId,
      username: user.username,
      email: user.email,
      enabled: user.enabled,
      orgRole,
      ...(coach
        ? {
            coachId: coach.coachId,
            coachName: formatCoachName(coach),
          }
        : {}),
      teamRoles,
    };
  }
}
