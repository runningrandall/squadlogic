import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { IncidentDynamoRepository } from '../../adapters/incident-dynamo-repository.js';
import { IncidentService } from '../../application/incident-service.js';
import { CreateIncidentSchema, UpdateIncidentSchema } from '../../domain/incident.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { created, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createIncidentService(): IncidentService {
  return new IncidentService(
    new IncidentDynamoRepository(),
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

export default async function incidentRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createIncidentService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams/:teamId/incidents',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES, 'RideLeader')(request);
      const dto = validate(CreateIncidentSchema, request.body);
      const incident = await service.reportIncident(
        request.organizationId,
        request.params.teamId,
        request.userId,
        dto,
      );
      return created(reply, incident);
    },
  );

  fastify.get(
    '/teams/:teamId/incidents',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      const result = await service.listByTeam(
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

  fastify.put(
    '/incidents/:incidentId',
    async (
      request: FastifyRequest<{ Params: { incidentId: string }; Body: unknown }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(UpdateIncidentSchema, request.body);
      const incident = await service.updateIncident(
        request.organizationId,
        request.params.incidentId,
        dto,
      );
      return success(reply, incident);
    },
  );
}
