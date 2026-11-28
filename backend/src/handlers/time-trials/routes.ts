import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { TimeTrialService } from '../../application/time-trial-service.js';
import {
  CreateTimeTrialSchema,
  RecordTimeTrialResultSchema,
} from '../../domain/time-trial.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createTimeTrialService(): TimeTrialService {
  return new TimeTrialService(
    new TimeTrialDynamoRepository(),
    new EventBridgePublisher(),
  );
}

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

export default async function timeTrialRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createTimeTrialService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams/:teamId/time-trials',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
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
      const trial = await service.getTimeTrial(
        request.organizationId,
        request.params.timeTrialId,
      );
      return success(reply, trial);
    },
  );

  fastify.delete(
    '/time-trials/:timeTrialId',
    async (
      request: FastifyRequest<{ Params: { timeTrialId: string } }>,
      reply,
    ) => {
      await requireRole('SuperAdmin', 'OrgAdmin', 'TeamAdmin')(request);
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
      await requireRole(...MANAGER_ROLES, 'RideLeader')(request);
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
      const items = await service.listAthleteHistory(
        request.organizationId,
        request.params.athleteId,
      );
      return success(reply, { items });
    },
  );
}
