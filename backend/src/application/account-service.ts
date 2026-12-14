import type {
  DeleteAccountContext,
  DeleteAccountResult,
} from '../domain/account.js';
import type { Coach } from '../domain/coach.js';
import { ConflictError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import type { CoachRepository } from '../ports/coach-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { IdentityProviderPort } from '../ports/identity-provider.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { UserTeamAccessRepository } from '../ports/user-team-access-repository.js';

export class AccountService {
  constructor(
    private readonly identityProvider: IdentityProviderPort,
    private readonly userTeamAccessRepository: Pick<
      UserTeamAccessRepository,
      'listByUser' | 'softRevoke'
    >,
    private readonly coachRepository: Pick<
      CoachRepository,
      'listByOrganization' | 'update'
    >,
    private readonly teamMemberRepository: Pick<
      TeamMemberRepository,
      'listByMember' | 'update'
    >,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async deleteOwnAccount(
    ctx: DeleteAccountContext,
  ): Promise<DeleteAccountResult> {
    const organizationId = ctx.organizationId?.trim() || '';

    // 1. Last-OrgAdmin guard — reject before any mutations
    if (organizationId && this.identityProvider.listOrganizationUsers) {
      const orgUsers =
        await this.identityProvider.listOrganizationUsers(organizationId);
      const caller = orgUsers.find((user) => user.userId === ctx.userId);
      if (caller?.orgRole === 'OrgAdmin') {
        const orgAdminCount = orgUsers.filter(
          (user) => user.orgRole === 'OrgAdmin',
        ).length;
        if (orgAdminCount <= 1) {
          throw new ConflictError(
            'You are the last OrgAdmin in this organization. Promote another OrgAdmin before deleting your account.',
          );
        }
      }
    }

    let revokedTeamAccessCount = 0;
    let deactivatedTeamMemberCount = 0;
    const unlinkedCoachIds: string[] = [];

    // 2. Organization-scoped cleanup (soft-revoke team access, deactivate & unlink coach)
    if (organizationId) {
      const accessRows = await this.userTeamAccessRepository.listByUser(
        organizationId,
        ctx.userId,
      );
      for (const row of accessRows) {
        if (row.status === 'active') {
          await this.userTeamAccessRepository.softRevoke(
            organizationId,
            ctx.userId,
            row.teamId,
            ctx.userId,
          );
          revokedTeamAccessCount += 1;
        }
      }

      const coaches = await this.loadAllCoaches(organizationId);
      const linkedCoaches = coaches.filter(
        (coach) => coach.userId === ctx.userId,
      );

      for (const coach of linkedCoaches) {
        deactivatedTeamMemberCount += await this.deactivateCoachMemberships(
          organizationId,
          coach.coachId,
        );
        await this.coachRepository.update(organizationId, coach.coachId, {
          userId: null,
          status: 'inactive',
        });
        unlinkedCoachIds.push(coach.coachId);
      }
    }

    // 3. Delete user in Cognito (AdminUserGlobalSignOut + AdminDeleteUser)
    await this.identityProvider.deleteUser?.(ctx.username);

    // 4. Publish best-effort AccountDeleted domain event
    try {
      await this.eventPublisher.publish('AccountDeleted', {
        userId: ctx.userId,
        username: ctx.username,
        ...(organizationId ? { organizationId } : {}),
        ...(ctx.email ? { email: ctx.email } : {}),
        revokedTeamAccessCount,
        unlinkedCoachIds,
        deactivatedTeamMemberCount,
      });
    } catch (error) {
      logger.warn('Failed to publish AccountDeleted event', {
        userId: ctx.userId,
        organizationId: organizationId || undefined,
        error,
      });
    }

    return { deleted: true };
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

  private async deactivateCoachMemberships(
    organizationId: string,
    coachId: string,
  ): Promise<number> {
    let deactivated = 0;
    let cursor: string | undefined;
    do {
      const page = await this.teamMemberRepository.listByMember(
        organizationId,
        coachId,
        { limit: 100, cursor },
      );
      for (const tm of page.items) {
        if (tm.memberType === 'coach' && tm.status === 'active') {
          await this.teamMemberRepository.update(
            organizationId,
            tm.teamMemberId,
            { status: 'inactive' },
          );
          deactivated += 1;
        }
      }
      cursor = page.cursor;
    } while (cursor);
    return deactivated;
  }
}
