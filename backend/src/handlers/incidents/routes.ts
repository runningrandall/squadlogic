import type { FastifyInstance } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { IncidentDynamoRepository } from '../../adapters/incident-dynamo-repository.js';
import { IncidentService } from '../../application/incident-service.js';
import { CreateIncidentSchema, UpdateIncidentSchema } from '../../domain/incident.js';
import { requirePermission } from '../../lib/authorize.js';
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

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/incidents',
    {
      preHandler: requirePermission(
        'Create',
        'Resource',
        (req) => (req.params as { teamId: string }).teamId,
        undefined,
        (req) => (req.params as { teamId: string }).teamId,
      ),
    },
    async (request, reply) => {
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

  fastify.get<{
    Params: { teamId: string };
    Querystring: { cursor?: string; limit?: string };
  }>(
    '/teams/:teamId/incidents',
    {
      preHandler: requirePermission(
        'View',
        'Resource',
        (req) => (req.params as { teamId: string }).teamId,
        undefined,
        (req) => (req.params as { teamId: string }).teamId,
      ),
    },
    async (request, reply) => {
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

  fastify.put<{ Params: { incidentId: string }; Body: unknown }>(
    '/incidents/:incidentId',
    {
      preHandler: requirePermission(
        'Update',
        'Resource',
        (req) => (req.params as { incidentId: string }).incidentId,
      ),
    },
    async (request, reply) => {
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
