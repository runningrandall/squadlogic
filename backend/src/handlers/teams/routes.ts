import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { TeamService } from '../../application/team-service.js';
import {
  CreateTeamSchema,
  UpdateTeamSchema,
} from '../../domain/team.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  authorizeTeamAction,
  loadAllPages,
  ORG_ADMIN_ROLES,
  ORG_EDITOR_ROLES,
  paginateFilteredItems,
  resolveRequestTeamAccess,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createTeamService(): TeamService {
  const repository = new TeamDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new TeamService(repository, eventPublisher);
}

const TEAM_UPDATE_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
] as const;

export default async function teamRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createTeamService();

  // All team routes require org context
  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams',
    async (
      request: FastifyRequest<{ Body: unknown }>,
      reply,
    ) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      await requirePermission('Create', 'Resource', () => 'teams')(request);
      const dto = validate(CreateTeamSchema, request.body);
      const team = await service.createTeam(request.organizationId, dto);
      return created(reply, team);
    },
  );

  fastify.get(
    '/teams',
    async (
      request: FastifyRequest<{
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      const { cursor, limit } = request.query;
      const parsedLimit = limit ? parseInt(limit, 10) : undefined;
      const access = await resolveRequestTeamAccess(request);

      if (access.isOrgWide) {
        const result = await service.listTeams(request.organizationId, {
          cursor,
          limit: parsedLimit,
        });
        return success(reply, result);
      }

      if (access.authorizedTeamIds.length === 0) {
        return success(reply, { items: [], cursor: undefined });
      }

      const authorizedSet = new Set(access.authorizedTeamIds);
      const allTeams = await loadAllPages((c) =>
        service.listTeams(request.organizationId, { limit: 100, cursor: c }),
      );
      const filtered = allTeams.filter((team) => authorizedSet.has(team.teamId));
      return success(
        reply,
        paginateFilteredItems(filtered, { cursor, limit: parsedLimit }),
      );
    },
  );

  fastify.get(
    '/teams/:teamId',
    async (
      request: FastifyRequest<{ Params: { teamId: string } }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      const team = await service.getTeam(
        request.organizationId,
        request.params.teamId,
      );
      return success(reply, team);
    },
  );

  fastify.put(
    '/teams/:teamId',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: TEAM_UPDATE_ROLES,
        cedarAction: 'Update',
      });
      const dto = validate(UpdateTeamSchema, request.body);
      const team = await service.updateTeam(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, team);
    },
  );

  fastify.delete(
    '/teams/:teamId',
    async (
      request: FastifyRequest<{ Params: { teamId: string } }>,
      reply,
    ) => {
      await requireRole(...ORG_ADMIN_ROLES)(request);
      await requirePermission(
        'Delete',
        'Resource',
        () => request.params.teamId,
        undefined,
        () => request.params.teamId,
      )(request);
      await service.deleteTeam(
        request.organizationId,
        request.params.teamId,
      );
      return noContent(reply);
    },
  );
}
