import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { TimeTrialService } from '../../application/time-trial-service.js';
import {
  CreateTimeTrialSchema,
  RecordTimeTrialResultSchema,
} from '../../domain/time-trial.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizePersonAccess,
  authorizeTeamAction,
  COACH_ROLES,
  MANAGER_ROLES,
  TEAM_ADMIN_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createTimeTrialService(): TimeTrialService {
  return new TimeTrialService(
    new TimeTrialDynamoRepository(),
    new EventBridgePublisher(),
  );
}

export default async function timeTrialRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createTimeTrialService();
  const teamMemberRepo = new TeamMemberDynamoRepository();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams/:teamId/time-trials',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Create',
      });
      const dto = validate(CreateTimeTrialSchema, request.body);
      const trial = await service.createTimeTrial(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return created(reply, trial);
    },
  );

  fastify.get(
    '/teams/:teamId/time-trials',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      const result = await service.listTimeTrialsByTeam(
        request.organizationId,
        request.params.teamId,
        {
          cursor: request.query.cursor,
          limit: request.query.limit ? parseInt(request.query.limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );

  fastify.get(
    '/time-trials/:timeTrialId',
    async (
      request: FastifyRequest<{ Params: { timeTrialId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const trial = await service.getTimeTrial(
        request.organizationId,
        request.params.timeTrialId,
      );
      await authorizeTeamAction(request, {
        teamId: trial.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.timeTrialId,
      });
      return success(reply, trial);
    },
  );

  fastify.delete(
    '/time-trials/:timeTrialId',
    async (
      request: FastifyRequest<{ Params: { timeTrialId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, TEAM_ADMIN_ROLES);
      const trial = await service.getTimeTrial(
        request.organizationId,
        request.params.timeTrialId,
      );
      await authorizeTeamAction(request, {
        teamId: trial.teamId,
        allowedRoles: TEAM_ADMIN_ROLES,
        cedarAction: 'Delete',
        resourceId: request.params.timeTrialId,
      });
      await service.deleteTimeTrial(
        request.organizationId,
        request.params.timeTrialId,
      );
      return noContent(reply);
    },
  );

  fastify.put(
    '/time-trials/:timeTrialId/results/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { timeTrialId: string; athleteId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, COACH_ROLES);
      const trial = await service.getTimeTrial(
        request.organizationId,
        request.params.timeTrialId,
      );
      await authorizeTeamAction(request, {
        teamId: trial.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.timeTrialId,
      });
      const dto = validate(RecordTimeTrialResultSchema, request.body);
      const result = await service.recordResult(
        request.organizationId,
        request.params.timeTrialId,
        request.params.athleteId,
        dto,
      );
      return success(reply, result);
    },
  );

  fastify.get(
    '/time-trials/:timeTrialId/results',
    async (
      request: FastifyRequest<{ Params: { timeTrialId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const trial = await service.getTimeTrial(
        request.organizationId,
        request.params.timeTrialId,
      );
      await authorizeTeamAction(request, {
        teamId: trial.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.timeTrialId,
      });
      const items = await service.listRankedResults(
        request.organizationId,
        request.params.timeTrialId,
      );
      return success(reply, { items });
    },
  );

  fastify.get(
    '/athletes/:athleteId/time-trials',
    async (
      request: FastifyRequest<{ Params: { athleteId: string } }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
      const items = await service.listAthleteHistory(
        request.organizationId,
        request.params.athleteId,
      );
      return success(reply, { items });
    },
  );
}
