import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CalendarTokenDynamoRepository } from '../../adapters/calendar-token-dynamo-repository.js';
import { DynamoRateLimiterAdapter } from '../../adapters/dynamo-rate-limiter-adapter.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { PracticeEventService } from '../../application/practice-event-service.js';
import {
  CreatePracticeEventSchema,
  UpdatePracticeEventSchema,
} from '../../domain/practice-event.js';
import { NotFoundError } from '../../lib/errors.js';
import { requireOrgContext, requireTeamRole } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';
import type { CalendarTokenRepository } from '../../ports/calendar-token-repository.js';
import type { RateLimiterPort } from '../../ports/rate-limiter.js';

function createPracticeEventService(): PracticeEventService {
  return new PracticeEventService(
    new PracticeEventDynamoRepository(),
    new EventBridgePublisher(),
    new TeamBrandProfileDynamoRepository(),
    new TeamDynamoRepository(),
  );
}

const ADMIN_ROLES = ['SuperAdmin', 'OrgAdmin', 'TeamAdmin'] as const;

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

const READ_ROLES = [
  ...MANAGER_ROLES,
  'OrgUser',
  'RideLeader',
  'TeamUser',
] as const;

const PUBLIC_CALENDAR_READ_LIMIT = 30;
const RATE_LIMIT_WINDOW_SECONDS = 60;

export default async function practiceEventRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createPracticeEventService();
  const calendarTokenRepo: CalendarTokenRepository = new CalendarTokenDynamoRepository();
  const rateLimiter: RateLimiterPort = new DynamoRateLimiterAdapter();

  // Scan-free opaque .ics calendar feed (O(1) GetItem via CalendarTokenEntity)
  fastify.get(
    '/public/calendars/:calendarToken.ics',
    async (
      request: FastifyRequest<{
        Params: { calendarToken: string };
      }>,
      reply,
    ) => {
      await rateLimiter.enforce(
        `public:calendars:${request.ip}`,
        PUBLIC_CALENDAR_READ_LIMIT,
        RATE_LIMIT_WINDOW_SECONDS,
      );
      const tokenRecord = await calendarTokenRepo.getByToken(request.params.calendarToken);
      if (!tokenRecord) {
        throw new NotFoundError('Calendar feed not found');
      }
      const ics = await service.buildTeamIcsFeed(
        tokenRecord.organizationId,
        tokenRecord.teamId,
      );
      return reply
        .header('Content-Type', 'text/calendar; charset=utf-8')
        .header('Cache-Control', 'public, max-age=300')
        .send(ics);
    },
  );

  // Retired legacy raw-ID calendar feed URL
  fastify.get(
    '/public/calendars/:organizationId/:teamId.ics',
    async (request, reply) => {
      await rateLimiter.enforce(
        `public:calendars:${request.ip}`,
        PUBLIC_CALENDAR_READ_LIMIT,
        RATE_LIMIT_WINDOW_SECONDS,
      );
      return reply.status(410).send({
        error: 'Gone',
        message: 'Legacy raw-ID calendar URLs have been retired. Use the opaque team calendar token URL.',
        statusCode: 410,
      });
    },
  );

  // Authenticated org-scoped routes
  fastify.register(async (authed) => {
    authed.addHook('preHandler', requireOrgContext());

    authed.get(
      '/teams/:teamId/calendar-token',
      async (
        request: FastifyRequest<{ Params: { teamId: string } }>,
        reply,
      ) => {
        await requireTeamRole(...READ_ROLES)(request);
        const record = await calendarTokenRepo.getOrCreateForTeam(
          request.organizationId,
          request.params.teamId,
        );
        return success(reply, {
          calendarToken: record.calendarToken,
          calendarFeedPath: `/public/calendars/${record.calendarToken}.ics`,
          createdAt: record.createdAt,
        });
      },
    );

    authed.post(
      '/teams/:teamId/calendar-token/rotate',
      async (
        request: FastifyRequest<{ Params: { teamId: string } }>,
        reply,
      ) => {
        await requireTeamRole(...ADMIN_ROLES)(request);
        const record = await calendarTokenRepo.rotateToken(
          request.organizationId,
          request.params.teamId,
        );
        return success(reply, {
          calendarToken: record.calendarToken,
          calendarFeedPath: `/public/calendars/${record.calendarToken}.ics`,
          createdAt: record.createdAt,
        });
      },
    );

    authed.post(
      '/teams/:teamId/events',
      async (
        request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
        reply,
      ) => {
        await requireTeamRole(...MANAGER_ROLES)(request);
        const dto = validate(CreatePracticeEventSchema, request.body);
        const event = await service.createEvent(
          request.organizationId,
          request.params.teamId,
          dto,
        );
        return created(reply, event);
      },
    );

    authed.get(
      '/teams/:teamId/events',
      async (
        request: FastifyRequest<{
          Params: { teamId: string };
          Querystring: { cursor?: string; limit?: string };
        }>,
        reply,
      ) => {
        await requireTeamRole(...READ_ROLES)(request);
        const result = await service.listEventsByTeam(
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

    authed.get(
      '/events/:eventId',
      async (
        request: FastifyRequest<{ Params: { eventId: string } }>,
        reply,
      ) => {
        const event = await service.getEvent(
          request.organizationId,
          request.params.eventId,
        );
        await requireTeamRole(READ_ROLES, () => event.teamId)(request);
        return success(reply, event);
      },
    );

    authed.put(
      '/events/:eventId',
      async (
        request: FastifyRequest<{ Params: { eventId: string }; Body: unknown }>,
        reply,
      ) => {
        const existing = await service.getEvent(
          request.organizationId,
          request.params.eventId,
        );
        await requireTeamRole(MANAGER_ROLES, () => existing.teamId)(request);
        const dto = validate(UpdatePracticeEventSchema, request.body);
        const event = await service.updateEvent(
          request.organizationId,
          request.params.eventId,
          dto,
        );
        return success(reply, event);
      },
    );

    authed.delete(
      '/events/:eventId',
      async (
        request: FastifyRequest<{ Params: { eventId: string } }>,
        reply,
      ) => {
        const existing = await service.getEvent(
          request.organizationId,
          request.params.eventId,
        );
        await requireTeamRole(ADMIN_ROLES, () => existing.teamId)(request);
        await service.deleteEvent(request.organizationId, request.params.eventId);
        return noContent(reply);
      },
    );
  });
}
