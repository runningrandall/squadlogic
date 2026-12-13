import {
  getHighestOrgRole,
  getHighestRole,
  getTeamCapabilityRank,
  resolveEffectiveTeamRole,
  type OrgRole,
  type UserRole,
} from '../domain/auth.js';
import type {
  TeamAccessContext,
  UpsertTeamAccessDto,
  UserTeamAccess,
} from '../domain/user-team-access.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../lib/errors.js';
import type { IdentityProviderPort } from '../ports/identity-provider.js';
import type { TeamRepository } from '../ports/team-repository.js';
import type { UserTeamAccessRepository } from '../ports/user-team-access-repository.js';

const ACCESS_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
]);

const ORG_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
]);

export interface ResolveTeamAccessInput {
  organizationId: string;
  userId: string;
  userGroups: string[];
  userRole?: string;
  legacyTeamId?: string;
}

export function createTeamAccessContext(params: {
  orgRole?: OrgRole;
  teamRoles: Record<string, UserRole>;
  usedLegacyFallback: boolean;
}): TeamAccessContext {
  const { orgRole, teamRoles, usedLegacyFallback } = params;
  const isOrgWide = orgRole !== undefined;
  const authorizedTeamIds = Object.keys(teamRoles);

  return {
    isOrgWide,
    orgRole,
    teamRoles,
    authorizedTeamIds,
    usedLegacyFallback,
    resolveRole(teamId?: string): UserRole | undefined {
      if (!teamId) {
        return orgRole;
      }
      return resolveEffectiveTeamRole(orgRole, teamRoles[teamId]);
    },
  };
}

export class TeamAuthorizationService {
  constructor(
    private readonly userTeamAccessRepository: UserTeamAccessRepository,
    private readonly teamRepository?: TeamRepository,
    private readonly identityProvider?: IdentityProviderPort,
  ) {}

  async resolveTeamAccess(
    input: ResolveTeamAccessInput,
  ): Promise<TeamAccessContext> {
    const effectiveGroups =
      input.userGroups.length > 0
        ? input.userGroups
        : input.userRole
          ? [input.userRole]
          : [];
    const orgRole = getHighestOrgRole(effectiveGroups);
    const isOrgWide = orgRole !== undefined;

    if (!input.organizationId || !input.userId) {
      return createTeamAccessContext({
        orgRole,
        teamRoles: {},
        usedLegacyFallback: false,
      });
    }

    // Single-partition DynamoDB Query returning ALL rows (both active and revoked)
    const rows = await this.userTeamAccessRepository.listByUser(
      input.organizationId,
      input.userId,
    );

    const teamRoles: Record<string, UserRole> = {};
    for (const row of rows) {
      if (row.status === 'active') {
        teamRoles[row.teamId] = row.role;
      }
    }

    // Apply legacy JWT custom:teamId fallback ONLY when zero UserTeamAccess rows
    // of ANY status (active or revoked) exist for (organizationId, userId).
    let usedLegacyFallback = false;
    if (rows.length === 0 && !isOrgWide && input.legacyTeamId) {
      teamRoles[input.legacyTeamId] = getHighestRole(effectiveGroups);
      usedLegacyFallback = true;
    }

    return createTeamAccessContext({
      orgRole,
      teamRoles,
      usedLegacyFallback,
    });
  }

  async listTeamAccess(
    organizationId: string,
    teamId: string,
    options?: { includeRevoked?: boolean },
  ): Promise<UserTeamAccess[]> {
    const rows = await this.userTeamAccessRepository.listByTeam(
      organizationId,
      teamId,
    );
    if (options?.includeRevoked) {
      return rows;
    }
    return rows.filter((row) => row.status === 'active');
  }

  async upsertTeamAccess(
    organizationId: string,
    teamId: string,
    targetUserId: string,
    callerUserId: string,
    callerAccess: TeamAccessContext,
    dto: UpsertTeamAccessDto,
  ): Promise<UserTeamAccess> {
    const callerRole = callerAccess.resolveRole(teamId);
    if (!callerRole || !ACCESS_ADMIN_ROLES.has(callerRole)) {
      throw new ForbiddenError(
        `You do not have permission to manage access for team ${teamId}`,
      );
    }

    if (getTeamCapabilityRank(dto.role) < getTeamCapabilityRank(callerRole)) {
      throw new ForbiddenError(
        `You cannot grant a role (${dto.role}) higher than your own (${callerRole}) on team ${teamId}`,
      );
    }

    const existing = await this.userTeamAccessRepository.getByUserAndTeam(
      organizationId,
      targetUserId,
      teamId,
    );

    if (
      existing &&
      existing.status === 'active' &&
      getTeamCapabilityRank(existing.role) < getTeamCapabilityRank(callerRole)
    ) {
      throw new ForbiddenError(
        `You cannot modify access for a user holding a higher role (${existing.role}) than your own (${callerRole})`,
      );
    }

    if (
      targetUserId === callerUserId &&
      existing?.status === 'active' &&
      existing.role === 'TeamAdmin' &&
      dto.role !== 'TeamAdmin' &&
      !ORG_ADMIN_ROLES.has(callerAccess.orgRole ?? '')
    ) {
      await this.assertAnotherActiveTeamAdminExists(
        organizationId,
        teamId,
        callerUserId,
      );
    }

    if (this.teamRepository) {
      const team = await this.teamRepository.getById(organizationId, teamId);
      if (!team) {
        throw new NotFoundError(`Team ${teamId} not found`);
      }
    }

    const saved = await this.userTeamAccessRepository.upsert({
      organizationId,
      userId: targetUserId,
      teamId,
      role: dto.role,
      linkedCoachId: dto.linkedCoachId ?? existing?.linkedCoachId,
    });

    await this.syncCognitoAfterMutation(
      organizationId,
      targetUserId,
      dto.cognitoUsername,
    );

    return saved;
  }

  async revokeTeamAccess(
    organizationId: string,
    teamId: string,
    targetUserId: string,
    callerUserId: string,
    callerAccess: TeamAccessContext,
    options?: { cognitoUsername?: string },
  ): Promise<UserTeamAccess> {
    const callerRole = callerAccess.resolveRole(teamId);
    if (!callerRole || !ACCESS_ADMIN_ROLES.has(callerRole)) {
      throw new ForbiddenError(
        `You do not have permission to revoke access for team ${teamId}`,
      );
    }

    const existing = await this.userTeamAccessRepository.getByUserAndTeam(
      organizationId,
      targetUserId,
      teamId,
    );
    if (!existing) {
      throw new NotFoundError(
        `Team access record for user ${targetUserId} on team ${teamId} not found`,
      );
    }

    if (
      existing.status === 'active' &&
      getTeamCapabilityRank(existing.role) < getTeamCapabilityRank(callerRole)
    ) {
      throw new ForbiddenError(
        `You cannot revoke access for a user holding a higher role (${existing.role}) than your own (${callerRole})`,
      );
    }

    if (
      targetUserId === callerUserId &&
      existing.status === 'active' &&
      existing.role === 'TeamAdmin' &&
      !ORG_ADMIN_ROLES.has(callerAccess.orgRole ?? '')
    ) {
      await this.assertAnotherActiveTeamAdminExists(
        organizationId,
        teamId,
        callerUserId,
      );
    }

    const revoked = await this.userTeamAccessRepository.softRevoke(
      organizationId,
      targetUserId,
      teamId,
      callerUserId,
    );
    if (!revoked) {
      throw new NotFoundError(
        `Team access record for user ${targetUserId} on team ${teamId} not found`,
      );
    }

    await this.syncCognitoAfterMutation(
      organizationId,
      targetUserId,
      options?.cognitoUsername,
    );

    return revoked;
  }

  private async assertAnotherActiveTeamAdminExists(
    organizationId: string,
    teamId: string,
    callerUserId: string,
  ): Promise<void> {
    const teamRows = await this.userTeamAccessRepository.listByTeam(
      organizationId,
      teamId,
    );
    const otherAdmins = teamRows.filter(
      (row) =>
        row.status === 'active' &&
        row.role === 'TeamAdmin' &&
        row.userId !== callerUserId,
    );
    if (otherAdmins.length === 0) {
      throw new ConflictError(
        'Cannot remove or demote your own sole TeamAdmin access on this team',
      );
    }
  }

  private async syncCognitoAfterMutation(
    organizationId: string,
    targetUserId: string,
    cognitoUsername?: string,
  ): Promise<void> {
    if (!this.identityProvider?.reconcileUserGroups) {
      return;
    }

    const allRows = await this.userTeamAccessRepository.listByUser(
      organizationId,
      targetUserId,
    );
    const activeRows = allRows.filter((row) => row.status === 'active');
    const highestActiveRole =
      activeRows.length > 0
        ? getHighestRole(activeRows.map((row) => row.role))
        : undefined;

    await this.identityProvider.reconcileUserGroups({
      username: cognitoUsername ?? targetUserId,
      organizationId,
      role: highestActiveRole,
      removeTeamIdAttribute: activeRows.length !== 1,
      teamId: activeRows.length === 1 ? activeRows[0]!.teamId : undefined,
    });
  }
}
