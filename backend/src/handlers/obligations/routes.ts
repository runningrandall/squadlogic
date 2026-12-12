import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { ObligationDynamoRepository } from '../../adapters/obligation-dynamo-repository.js';
import { ObligationService } from '../../application/obligation-service.js';
import {
  LogTrailHoursSchema,
  UpsertObligationSchema,
} from '../../domain/obligation.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createObligationService(): ObligationService {
  const repository = new ObligationDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  const rulesetRepository = new LeagueRulesetDynamoRepository();
  return new ObligationService(repository, eventPublisher, rulesetRepository);
}

function parseSeasonYear(raw: string | undefined): number {
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw new ValidationError('Invalid seasonYear: must be an integer between 2020 and 2100');
  }
  return year;
}

export default async function obligationRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createObligationService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/obligations',
    async (
      request: FastifyRequest<{
        Querystring: { seasonYear?: string; cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      const seasonYear = parseSeasonYear(
        request.query.seasonYear ?? String(new Date().getUTCFullYear()),
      );
      const result = await service.listBySeason(request.organizationId, seasonYear, {
        cursor: request.query.cursor,
        limit: request.query.limit ? parseInt(request.query.limit, 10) : undefined,
      });
      return success(reply, result);
    },
  );

  fastify.get(
    '/obligations/:seasonYear/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
      }>,
      reply,
    ) => {
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      const obligation = await service.getObligation(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
      );
      return success(reply, obligation);
    },
  );

  fastify.put(
    '/obligations/:seasonYear/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await requireRole('SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager')(request);
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      const dto = validate(UpsertObligationSchema, request.body);
      const obligation = await service.upsertObligation(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
        dto,
      );
      return success(reply, obligation);
    },
  );

  fastify.post(
    '/obligations/:seasonYear/:athleteId/trail-hours',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await requireRole(
        'SuperAdmin',
        'OrgAdmin',
        'OrgManager',
        'TeamAdmin',
        'TeamManager',
        'RideLeader',
      )(request);
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      const dto = validate(LogTrailHoursSchema, request.body);
      const obligation = await service.logTrailHours(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
        dto,
      );
      return success(reply, obligation);
    },
  );

  fastify.delete(
    '/obligations/:seasonYear/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
      }>,
      reply,
    ) => {
      await requireRole('SuperAdmin', 'OrgAdmin')(request);
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      await service.deleteObligation(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
      );
      return noContent(reply);
    },
  );
}
