import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { PracticeEventService } from '../../application/practice-event-service.js';
import {
  CreatePracticeEventSchema,
  UpdatePracticeEventSchema,
} from '../../domain/practice-event.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createPracticeEventService(): PracticeEventService {
  return new PracticeEventService(
    new PracticeEventDynamoRepository(),
    new EventBridgePublisher(),
    new TeamBrandProfileDynamoRepository(),
    new TeamDynamoRepository(),
  );
}

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

export default async function practiceEventRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createPracticeEventService();

  // Public .ics calendar feed (zero login friction for families & lehimtb.com)
  fastify.get(
    '/public/calendars/:organizationId/:teamId.ics',
    async (
      request: FastifyRequest<{
        Params: { organizationId: string; teamId: string };
      }>,
      reply,
    ) => {
      const ics = await service.buildTeamIcsFeed(
        request.params.organizationId,
        request.params.teamId,
      );
      return reply
        .header('Content-Type', 'text/calendar; charset=utf-8')
        .header('Cache-Control', 'public, max-age=300')
        .send(ics);
    },
  );

  // Authenticated org-scoped routes
  fastify.register(async (authed) => {
    authed.addHook('preHandler', requireOrgContext());

    authed.post(
      '/teams/:teamId/events',
      async (
        request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
        reply,
      ) => {
        await requireRole(...MANAGER_ROLES)(request);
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
        return success(reply, event);
      },
    );

    authed.put(
      '/events/:eventId',
      async (
        request: FastifyRequest<{ Params: { eventId: string }; Body: unknown }>,
        reply,
      ) => {
        await requireRole(...MANAGER_ROLES)(request);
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
        await requireRole('SuperAdmin', 'OrgAdmin', 'TeamAdmin')(request);
        await service.deleteEvent(request.organizationId, request.params.eventId);
        return noContent(reply);
      },
    );
  });
}
