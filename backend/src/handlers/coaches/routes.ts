import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { UserTeamAccessDynamoRepository } from '../../adapters/user-team-access-dynamo-repository.js';
import { CoachService } from '../../application/coach-service.js';
import {
  CreateCoachSchema,
  UpdateCoachSchema,
  type Coach,
} from '../../domain/coach.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  authorizePersonAccess,
  listScopedDirectoryPeople,
  MANAGER_ROLES,
  ORG_ADMIN_ROLES,
  ORG_EDITOR_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createCoachService(
  teamMemberRepo: TeamMemberDynamoRepository,
): CoachService {
  const repository = new CoachDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  const userTeamAccessRepo = new UserTeamAccessDynamoRepository();
  return new CoachService(
    repository,
    eventPublisher,
    teamMemberRepo,
    userTeamAccessRepo,
  );
}

export default async function coachRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const teamRepo = new TeamDynamoRepository();
  const teamMemberRepo = new TeamMemberDynamoRepository();
  const service = createCoachService(teamMemberRepo);

  // All coach routes require org context
  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/coaches',
    async (
      request: FastifyRequest<{ Body: unknown }>,
      reply,
    ) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      await requirePermission('Create', 'Resource', () => 'coaches')(request);
      const dto = validate(CreateCoachSchema, request.body);
      const coach = await service.createCoach(request.organizationId, dto);
      return created(reply, coach);
    },
  );

  fastify.get(
    '/coaches',
    async (
      request: FastifyRequest<{
        Querystring: { cursor?: string; limit?: string; teamId?: string };
      }>,
      reply,
    ) => {
      const { cursor, limit, teamId } = request.query;
      const result = await listScopedDirectoryPeople<Coach>({
        request,
        memberType: 'coach',
        resourceId: 'coaches',
        teamIdQuery: teamId,
        cursor,
        limit: limit ? parseInt(limit, 10) : undefined,
        getPersonId: (coach) => coach.coachId,
        listPage: (opts) => service.listCoaches(request.organizationId, opts),
        teamRepo,
        teamMemberRepo,
      });
      return success(reply, result);
    },
  );

  fastify.get(
    '/coaches/:coachId',
    async (
      request: FastifyRequest<{ Params: { coachId: string } }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.coachId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.coachId,
      });
      const coach = await service.getCoach(
        request.organizationId,
        request.params.coachId,
      );
      return success(reply, coach);
    },
  );

  fastify.put(
    '/coaches/:coachId',
    async (
      request: FastifyRequest<{
        Params: { coachId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.coachId,
        allowedRoles: MANAGER_ROLES,
        teamMemberRepo,
        cedarAction: 'Update',
        resourceId: request.params.coachId,
      });
      const dto = validate(UpdateCoachSchema, request.body);
      const coach = await service.updateCoach(
        request.organizationId,
        request.params.coachId,
        dto,
      );
      return success(reply, coach);
    },
  );

  fastify.delete(
    '/coaches/:coachId',
    async (
      request: FastifyRequest<{ Params: { coachId: string } }>,
      reply,
    ) => {
      await requireRole(...ORG_ADMIN_ROLES)(request);
      await requirePermission('Delete', 'Resource', () => request.params.coachId)(request);
      await service.deleteCoach(
        request.organizationId,
        request.params.coachId,
        request.userId,
      );
      return noContent(reply);
    },
  );
}
