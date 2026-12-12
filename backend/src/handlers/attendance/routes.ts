import type { FastifyInstance } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { AttendanceDynamoRepository } from '../../adapters/attendance-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { AttendanceService } from '../../application/attendance-service.js';
import { AttendanceBatchSchema } from '../../domain/attendance.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createAttendanceService(): AttendanceService {
  return new AttendanceService(
    new AttendanceDynamoRepository(),
    new PracticeEventDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
    new AthleteDynamoRepository(),
    new EventBridgePublisher(),
  );
}

const TRAILHEAD_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
] as const;

export default async function attendanceRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createAttendanceService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post<{ Params: { eventId: string }; Body: unknown }>(
    '/events/:eventId/attendance/batch',
    {
      preHandler: requirePermission(
        'Create',
        'Resource',
        (req) => (req.params as { eventId: string }).eventId,
      ),
    },
    async (request, reply) => {
      await requireRole(...TRAILHEAD_ROLES)(request);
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
    {
      preHandler: requirePermission(
        'View',
        'Resource',
        (req) => (req.params as { eventId: string }).eventId,
      ),
    },
    async (request, reply) => {
      const items = await service.listByEvent(
        request.organizationId,
        request.params.eventId,
      );
      return success(reply, { items });
    },
  );

  fastify.get<{ Params: { eventId: string } }>(
    '/events/:eventId/trailhead-pack',
    {
      preHandler: requirePermission(
        'View',
        'Resource',
        (req) => (req.params as { eventId: string }).eventId,
      ),
    },
    async (request, reply) => {
      await requireRole(...TRAILHEAD_ROLES)(request);
      const pack = await service.getTrailheadPack(
        request.organizationId,
        request.params.eventId,
      );
      return success(reply, pack);
    },
  );

  fastify.get<{ Params: { athleteId: string } }>(
    '/athletes/:athleteId/attendance',
    {
      preHandler: requirePermission(
        'View',
        'Resource',
        (req) => (req.params as { athleteId: string }).athleteId,
      ),
    },
    async (request, reply) => {
      const items = await service.listByAthlete(
        request.organizationId,
        request.params.athleteId,
      );
      return success(reply, { items });
    },
  );
}
