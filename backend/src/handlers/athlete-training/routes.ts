import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { AthleteGoalDynamoRepository } from '../../adapters/athlete-goal-dynamo-repository.js';
import { AttendanceDynamoRepository } from '../../adapters/attendance-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { AthleteTrainingService } from '../../application/athlete-training-service.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';

function createAthleteTrainingService(): AthleteTrainingService {
  return new AthleteTrainingService(
    new AthleteDynamoRepository(),
    new RiderActivityDynamoRepository(),
    new TimeTrialDynamoRepository(),
    new AttendanceDynamoRepository(),
    new AthleteGoalDynamoRepository(),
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

export default async function athleteTrainingRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createAthleteTrainingService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/athletes/:athleteId/training-dashboard',
    async (
      request: FastifyRequest<{
        Params: { athleteId: string };
        Querystring: { seasonStart?: string; seasonEnd?: string };
      }>,
      reply,
    ) => {
      await requireRole(...COACH_ROLES)(request);
      const dashboard = await service.getAthleteDashboard(
        request.organizationId,
        request.params.athleteId,
        {
          seasonStart: request.query.seasonStart,
          seasonEnd: request.query.seasonEnd,
        },
      );
      return success(reply, dashboard);
    },
  );

  fastify.get(
    '/teams/:teamId/strava/watchlist',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: { seasonStart?: string; seasonEnd?: string };
      }>,
      reply,
    ) => {
      await requireRole(...COACH_ROLES)(request);
      const watchlist = await service.getTeamWatchlist(
        request.organizationId,
        request.params.teamId,
        {
          seasonStart: request.query.seasonStart,
          seasonEnd: request.query.seasonEnd,
        },
      );
      return success(reply, watchlist);
    },
  );
}
