import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { GroupMemberService } from '../../application/group-member-service.js';
import { GroupService } from '../../application/group-service.js';
import {
  AddGroupMemberSchema,
  UpdateGroupMemberSchema,
} from '../../domain/group-member.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizeTeamAction,
  TEAM_ADMIN_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createGroupMemberService(): GroupMemberService {
  const repository = new GroupMemberDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new GroupMemberService(repository, eventPublisher);
}

function createGroupService(): GroupService {
  const repository = new GroupDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new GroupService(repository, eventPublisher);
}

const GROUP_MEMBER_WRITE_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
  'TeamManager',
] as const;

export default async function groupMemberRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createGroupMemberService();
  const groupService = createGroupService();

  // All group member routes require org context
  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/groups/:groupId/members',
    async (
      request: FastifyRequest<{
        Params: { groupId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, GROUP_MEMBER_WRITE_ROLES);
      const group = await groupService.getGroup(
        request.organizationId,
        request.params.groupId,
      );
      await authorizeTeamAction(request, {
        teamId: group.teamId,
        allowedRoles: GROUP_MEMBER_WRITE_ROLES,
        cedarAction: 'Create',
        resourceId: request.params.groupId,
      });
      const dto = validate(AddGroupMemberSchema, request.body);
      const member = await service.addMember(
        request.organizationId,
        request.params.groupId,
        group.teamId,
        dto,
      );
      return created(reply, member);
    },
  );

  fastify.get(
    '/groups/:groupId/members',
    async (
      request: FastifyRequest<{
        Params: { groupId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const group = await groupService.getGroup(
        request.organizationId,
        request.params.groupId,
      );
      await authorizeTeamAction(request, {
        teamId: group.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.groupId,
      });
      const { cursor, limit } = request.query;
      const result = await service.listGroupMembers(
        request.organizationId,
        request.params.groupId,
        {
          cursor,
          limit: limit ? parseInt(limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );

  fastify.put(
    '/group-members/:groupMemberId',
    async (
      request: FastifyRequest<{
        Params: { groupMemberId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, GROUP_MEMBER_WRITE_ROLES);
      const existing = await service.getMember(
        request.organizationId,
        request.params.groupMemberId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: GROUP_MEMBER_WRITE_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.groupMemberId,
      });
      const dto = validate(UpdateGroupMemberSchema, request.body);
      const member = await service.updateMember(
        request.organizationId,
        request.params.groupMemberId,
        dto,
      );
      return success(reply, member);
    },
  );

  fastify.delete(
    '/group-members/:groupMemberId',
    async (
      request: FastifyRequest<{ Params: { groupMemberId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, TEAM_ADMIN_ROLES);
      const existing = await service.getMember(
        request.organizationId,
        request.params.groupMemberId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: TEAM_ADMIN_ROLES,
        cedarAction: 'Delete',
        resourceId: request.params.groupMemberId,
      });
      await service.removeMember(
        request.organizationId,
        request.params.groupMemberId,
      );
      return noContent(reply);
    },
  );
}
