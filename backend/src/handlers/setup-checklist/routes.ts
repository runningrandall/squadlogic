import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { InvitationDynamoRepository } from '../../adapters/invitation-dynamo-repository.js';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { SetupChecklistService } from '../../application/setup-checklist-service.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  authorizeTeamAction,
} from '../../lib/team-scoping.js';

function createSetupChecklistService(): SetupChecklistService {
  return new SetupChecklistService(
    new TeamDynamoRepository(),
    new CoachDynamoRepository(),
    new InvitationDynamoRepository(),
    new AthleteDynamoRepository(),
    new GroupDynamoRepository(),
    new PracticeEventDynamoRepository(),
    new SecretsManagerOrgSecretsAdapter(),
    new TeamMemberDynamoRepository(),
  );
}

export default async function setupChecklistRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createSetupChecklistService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/teams/:teamId/setup-checklist',
    async (
      request: FastifyRequest<{ Params: { teamId: string } }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      const checklist = await service.getTeamChecklist(
        request.organizationId,
        request.params.teamId,
      );
      return success(reply, checklist);
    },
  );
}
