import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { RaceResultDynamoRepository } from '../../adapters/race-result-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { RaceResultService } from '../../application/race-result-service.js';
import {
  ImportRaceResultsCsvSchema,
  SyncLapTapperBatchSchema,
  UpsertRaceResultSchema,
} from '../../domain/race-result.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  authorizePersonAccess,
  authorizeTeamAction,
  COACH_ROLES,
  MANAGER_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createRaceResultService(
  teamMemberRepo: TeamMemberDynamoRepository,
): RaceResultService {
  return new RaceResultService(
    new RaceResultDynamoRepository(),
    new AthleteDynamoRepository(),
    new RiderActivityDynamoRepository(),
    teamMemberRepo,
  );
}

function parseSeasonYearParam(raw?: string): number | undefined {
  if (!raw) return undefined;
  if (!/^\d{4}$/.test(raw)) {
    throw new ValidationError('seasonYear must be a 4-digit year');
  }
  return parseInt(raw, 10);
}

export default async function raceResultRoutes(fastify: FastifyInstance): Promise<void> {
  const teamMemberRepo = new TeamMemberDynamoRepository();
  const service = createRaceResultService(teamMemberRepo);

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
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'View',
      });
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
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Create',
      });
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
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Create',
      });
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
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Create',
      });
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
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: `${request.params.raceId}:${request.params.athleteId}`,
      });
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
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: COACH_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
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
