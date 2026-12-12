import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { RaceResultDynamoRepository } from '../../adapters/race-result-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { RaceResultService } from '../../application/race-result-service.js';
import {
  ImportRaceResultsCsvSchema,
  SyncLapTapperBatchSchema,
  UpsertRaceResultSchema,
} from '../../domain/race-result.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createRaceResultService(): RaceResultService {
  return new RaceResultService(
    new RaceResultDynamoRepository(),
    new AthleteDynamoRepository(),
    new RiderActivityDynamoRepository(),
  );
}

const COACH_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
] as const;

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

function parseSeasonYearParam(raw?: string): number | undefined {
  if (!raw) return undefined;
  if (!/^\d{4}$/.test(raw)) {
    throw new ValidationError('seasonYear must be a 4-digit year');
  }
  return parseInt(raw, 10);
}

export default async function raceResultRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createRaceResultService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/teams/:teamId/race-results',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: { seasonYear?: string; raceId?: string };
      }>,
      reply,
    ) => {
      await requireRole(...COACH_ROLES)(request);
      const seasonYear = parseSeasonYearParam(request.query.seasonYear);
      const overview = await service.getTeamSeasonOverview(
        request.organizationId,
        request.params.teamId,
        {
          seasonYear,
          raceId: request.query.raceId || undefined,
        },
      );
      return success(reply, overview);
    },
  );

  fastify.post(
    '/teams/:teamId/race-results',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(UpsertRaceResultSchema, request.body);
      const result = await service.upsertResult(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return created(reply, result);
    },
  );

  fastify.post(
    '/teams/:teamId/race-results/import-csv',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(ImportRaceResultsCsvSchema, request.body);
      const report = await service.importResultsCsv(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );

  fastify.post(
    '/teams/:teamId/race-results/lap-tapper/sync',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await requireRole(...COACH_ROLES)(request);
      const dto = validate(SyncLapTapperBatchSchema, request.body);
      const report = await service.syncLapTapperBatch(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );

  fastify.delete(
    '/teams/:teamId/race-results/:raceId/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; raceId: string; athleteId: string };
      }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      await service.deleteResult(
        request.organizationId,
        request.params.teamId,
        request.params.raceId,
        request.params.athleteId,
      );
      return noContent(reply);
    },
  );

  fastify.get(
    '/athletes/:athleteId/race-results',
    async (
      request: FastifyRequest<{
        Params: { athleteId: string };
        Querystring: { seasonYear?: string };
      }>,
      reply,
    ) => {
      await requireRole(...COACH_ROLES)(request);
      const seasonYear = parseSeasonYearParam(request.query.seasonYear);
      const history = await service.getAthleteRaceHistoryWithCorrelation(
        request.organizationId,
        request.params.athleteId,
        seasonYear,
      );
      return success(reply, history);
    },
  );
}
