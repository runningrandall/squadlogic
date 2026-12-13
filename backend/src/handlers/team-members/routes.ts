import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { UserTeamAccessDynamoRepository } from '../../adapters/user-team-access-dynamo-repository.js';
import { TeamMemberService } from '../../application/team-member-service.js';
import {
  AddTeamMemberSchema,
  UpdateTeamMemberSchema,
} from '../../domain/team-member.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizeTeamAction,
  MANAGER_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createTeamMemberService(): TeamMemberService {
  const repository = new TeamMemberDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  const coachRepository = new CoachDynamoRepository();
  const userTeamAccessRepository = new UserTeamAccessDynamoRepository();
  return new TeamMemberService(
    repository,
    eventPublisher,
    coachRepository,
    userTeamAccessRepository,
  );
}

export default async function teamMemberRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createTeamMemberService();

  // All team member routes require org context
  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams/:teamId/members',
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
      const dto = validate(AddTeamMemberSchema, request.body);
      const member = await service.addMember(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return created(reply, member);
    },
  );

  fastify.get(
    '/teams/:teamId/members',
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
      const result = await service.listTeamMembers(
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
    '/team-members/:teamMemberId',
    async (
      request: FastifyRequest<{ Params: { teamMemberId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const member = await service.getMember(
        request.organizationId,
        request.params.teamMemberId,
      );
      await authorizeTeamAction(request, {
        teamId: member.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.teamMemberId,
      });
      return success(reply, member);
    },
  );

  fastify.put(
    '/team-members/:teamMemberId',
    async (
      request: FastifyRequest<{
        Params: { teamMemberId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, MANAGER_ROLES);
      const existing = await service.getMember(
        request.organizationId,
        request.params.teamMemberId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.teamMemberId,
      });
      const dto = validate(UpdateTeamMemberSchema, request.body);
      const member = await service.updateMember(
        request.organizationId,
        request.params.teamMemberId,
        dto,
      );
      return success(reply, member);
    },
  );

  fastify.delete(
    '/team-members/:teamMemberId',
    async (
      request: FastifyRequest<{ Params: { teamMemberId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, MANAGER_ROLES);
      const existing = await service.getMember(
        request.organizationId,
        request.params.teamMemberId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.teamMemberId,
      });
      await service.removeMember(
        request.organizationId,
        request.params.teamMemberId,
        request.userId,
      );
      return noContent(reply);
    },
  );
}
