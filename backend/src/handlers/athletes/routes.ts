import type { FastifyInstance } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { AthleteService } from '../../application/athlete-service.js';
import {
  CreateAthleteSchema,
  UpdateAthleteSchema,
  type Athlete,
} from '../../domain/athlete.js';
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

function createAthleteService(): AthleteService {
  const repository = new AthleteDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new AthleteService(repository, eventPublisher);
}

export default async function athleteRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createAthleteService();
  const teamRepo = new TeamDynamoRepository();
  const teamMemberRepo = new TeamMemberDynamoRepository();

  // All athlete routes require org context
  fastify.addHook('preHandler', requireOrgContext());

  fastify.post<{ Body: unknown }>(
    '/athletes',
    { preHandler: requirePermission('Create', 'Resource', () => 'athletes') },
    async (request, reply) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      const dto = validate(CreateAthleteSchema, request.body);
      const athlete = await service.createAthlete(request.organizationId, dto);
      return created(reply, athlete);
    },
  );

  fastify.get<{ Querystring: { cursor?: string; limit?: string; teamId?: string } }>(
    '/athletes',
    async (request, reply) => {
      const { cursor, limit, teamId } = request.query;
      const result = await listScopedDirectoryPeople<Athlete>({
        request,
        memberType: 'athlete',
        resourceId: 'athletes',
        teamIdQuery: teamId,
        cursor,
        limit: limit ? parseInt(limit, 10) : undefined,
        getPersonId: (athlete) => athlete.athleteId,
        listPage: (opts) => service.listAthletes(request.organizationId, opts),
        teamRepo,
        teamMemberRepo,
      });
      return success(reply, result);
    },
  );

  fastify.get<{ Params: { athleteId: string } }>(
    '/athletes/:athleteId',
    async (request, reply) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
      const athlete = await service.getAthlete(
        request.organizationId,
        request.params.athleteId,
      );
      return success(reply, athlete);
    },
  );

  fastify.put<{ Params: { athleteId: string }; Body: unknown }>(
    '/athletes/:athleteId',
    async (request, reply) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: MANAGER_ROLES,
        teamMemberRepo,
        cedarAction: 'Update',
        resourceId: request.params.athleteId,
      });
      const dto = validate(UpdateAthleteSchema, request.body);
      const athlete = await service.updateAthlete(
        request.organizationId,
        request.params.athleteId,
        dto,
      );
      return success(reply, athlete);
    },
  );

  fastify.delete<{ Params: { athleteId: string } }>(
    '/athletes/:athleteId',
    {
      preHandler: requirePermission(
        'Delete',
        'Resource',
        (req) => (req.params as { athleteId: string }).athleteId,
      ),
    },
    async (request, reply) => {
      await requireRole(...ORG_ADMIN_ROLES)(request);
      await service.deleteAthlete(
        request.organizationId,
        request.params.athleteId,
      );
      return noContent(reply);
    },
  );
}
