import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupService } from '../../application/group-service.js';
import {
  CreateGroupSchema,
  UpdateGroupSchema,
} from '../../domain/group.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizeTeamAction,
  MANAGER_ROLES,
  TEAM_ADMIN_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createGroupService(): GroupService {
  const repository = new GroupDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new GroupService(repository, eventPublisher);
}

export default async function groupRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createGroupService();

  // All group routes require org context
  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams/:teamId/groups',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Create',
      });
      const dto = validate(CreateGroupSchema.omit({ teamId: true }), request.body);
      const group = await service.createGroup(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return created(reply, group);
    },
  );

  fastify.get(
    '/teams/:teamId/groups',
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
      const { cursor, limit } = request.query;
      const result = await service.listGroupsByTeam(
        request.organizationId,
        request.params.teamId,
        {
          cursor,
          limit: limit ? parseInt(limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );

  fastify.get(
    '/groups/:groupId',
    async (
      request: FastifyRequest<{ Params: { groupId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const group = await service.getGroup(
        request.organizationId,
        request.params.groupId,
      );
      await authorizeTeamAction(request, {
        teamId: group.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.groupId,
      });
      return success(reply, group);
    },
  );

  fastify.put(
    '/groups/:groupId',
    async (
      request: FastifyRequest<{
        Params: { groupId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, MANAGER_ROLES);
      const existing = await service.getGroup(
        request.organizationId,
        request.params.groupId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.groupId,
      });
      const dto = validate(UpdateGroupSchema, request.body);
      const group = await service.updateGroup(
        request.organizationId,
        request.params.groupId,
        dto,
      );
      return success(reply, group);
    },
  );

  fastify.delete(
    '/groups/:groupId',
    async (
      request: FastifyRequest<{ Params: { groupId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, TEAM_ADMIN_ROLES);
      const existing = await service.getGroup(
        request.organizationId,
        request.params.groupId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: TEAM_ADMIN_ROLES,
        cedarAction: 'Delete',
        resourceId: request.params.groupId,
      });
      await service.deleteGroup(
        request.organizationId,
        request.params.groupId,
      );
      return noContent(reply);
    },
  );
}
