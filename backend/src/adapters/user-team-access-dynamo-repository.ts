import type { UserTeamAccess } from '../domain/user-team-access.js';
import { UserTeamAccessEntity } from '../entities/user-team-access.js';
import type {
  UpsertUserTeamAccessInput,
  UserTeamAccessRepository,
} from '../ports/user-team-access-repository.js';

export class UserTeamAccessDynamoRepository implements UserTeamAccessRepository {
  async listByUser(
    organizationId: string,
    userId: string,
  ): Promise<UserTeamAccess[]> {
    const result = await UserTeamAccessEntity.query
      .primary({ organizationId, userId })
      .go({ pages: 'all' });

    return result.data as unknown as UserTeamAccess[];
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
  ): Promise<UserTeamAccess[]> {
    const result = await UserTeamAccessEntity.query
      .byTeam({ organizationId, teamId })
      .go({ pages: 'all' });

    return result.data as unknown as UserTeamAccess[];
  }

  async getByUserAndTeam(
    organizationId: string,
    userId: string,
    teamId: string,
  ): Promise<UserTeamAccess | null> {
    const result = await UserTeamAccessEntity.get({
      organizationId,
      userId,
      teamId,
    }).go();

    return (result.data as unknown as UserTeamAccess) ?? null;
  }

  async upsert(input: UpsertUserTeamAccessInput): Promise<UserTeamAccess> {
    const result = await UserTeamAccessEntity.put({
      organizationId: input.organizationId,
      userId: input.userId,
      teamId: input.teamId,
      role: input.role,
      status: 'active',
      ...(input.linkedCoachId ? { linkedCoachId: input.linkedCoachId } : {}),
    }).go();

    return result.data as unknown as UserTeamAccess;
  }

  async softRevoke(
    organizationId: string,
    userId: string,
    teamId: string,
    revokedByUserId: string,
  ): Promise<UserTeamAccess | null> {
    const existing = await this.getByUserAndTeam(organizationId, userId, teamId);
    if (!existing) {
      return null;
    }

    const revokedAt = new Date().toISOString();
    const result = await UserTeamAccessEntity.patch({
      organizationId,
      userId,
      teamId,
    })
      .set({
        status: 'revoked',
        revokedAt,
        revokedByUserId,
      })
      .go({ response: 'all_new' });

    return (result.data as unknown as UserTeamAccess) ?? null;
  }
}
