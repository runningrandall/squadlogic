import type { FastifyInstance } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { AttendanceDynamoRepository } from '../../adapters/attendance-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { AttendanceService } from '../../application/attendance-service.js';
import { AttendanceBatchSchema } from '../../domain/attendance.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizePersonAccess,
  authorizeTeamAction,
  COACH_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createAttendanceService(
  teamMemberRepo: TeamMemberDynamoRepository,
): AttendanceService {
  return new AttendanceService(
    new AttendanceDynamoRepository(),
    new PracticeEventDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
    new AthleteDynamoRepository(),
    new EventBridgePublisher(),
    teamMemberRepo,
  );
}

export default async function attendanceRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const teamMemberRepo = new TeamMemberDynamoRepository();
  const service = createAttendanceService(teamMemberRepo);

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post<{ Params: { eventId: string }; Body: unknown }>(
    '/events/:eventId/attendance/batch',
    async (request, reply) => {
      await assertHasAnyEligibleRole(request, COACH_ROLES);
      const event = await service.getEvent(
        request.organizationId,
        request.params.eventId,
      );
      await authorizeTeamAction(request, {
        teamId: event.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Create',
        resourceId: request.params.eventId,
      });
      const dto = validate(AttendanceBatchSchema, request.body);
      const result = await service.syncBatch(
        request.organizationId,
        request.params.eventId,
        request.userId,
        dto,
      );
      return success(reply, result);
    },
  );

  fastify.get<{ Params: { eventId: string } }>(
    '/events/:eventId/attendance',
    async (request, reply) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const event = await service.getEvent(
        request.organizationId,
        request.params.eventId,
      );
      await authorizeTeamAction(request, {
        teamId: event.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.eventId,
      });
      const items = await service.listByEvent(
        request.organizationId,
        request.params.eventId,
      );
      return success(reply, { items });
    },
  );

  fastify.get<{ Params: { eventId: string } }>(
    '/events/:eventId/trailhead-pack',
    async (request, reply) => {
      await assertHasAnyEligibleRole(request, COACH_ROLES);
      const event = await service.getEvent(
        request.organizationId,
        request.params.eventId,
      );
      await authorizeTeamAction(request, {
        teamId: event.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'View',
        resourceId: request.params.eventId,
      });
      const pack = await service.getTrailheadPack(
        request.organizationId,
        request.params.eventId,
      );
      return success(reply, pack);
    },
  );

  fastify.get<{ Params: { athleteId: string } }>(
    '/athletes/:athleteId/attendance',
    async (request, reply) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
      const items = await service.listByAthlete(
        request.organizationId,
        request.params.athleteId,
      );
      return success(reply, { items });
    },
  );
}
