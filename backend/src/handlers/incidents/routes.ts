import type { FastifyInstance } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { IncidentDynamoRepository } from '../../adapters/incident-dynamo-repository.js';
import { IncidentService } from '../../application/incident-service.js';
import { CreateIncidentSchema, UpdateIncidentSchema } from '../../domain/incident.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, success } from '../../lib/response.js';
import {
  assertHasAnyEligibleRole,
  authorizeTeamAction,
  COACH_ROLES,
  MANAGER_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createIncidentService(): IncidentService {
  return new IncidentService(
    new IncidentDynamoRepository(),
    new EventBridgePublisher(),
  );
}

export default async function incidentRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createIncidentService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/incidents',
    async (request, reply) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Create',
      });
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
    async (request, reply) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'View',
      });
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
    async (request, reply) => {
      await assertHasAnyEligibleRole(request, MANAGER_ROLES);
      const existing = await service.getIncident(
        request.organizationId,
        request.params.incidentId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.incidentId,
      });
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
