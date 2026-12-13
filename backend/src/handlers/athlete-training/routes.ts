import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { AthleteGoalDynamoRepository } from '../../adapters/athlete-goal-dynamo-repository.js';
import { AttendanceDynamoRepository } from '../../adapters/attendance-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { AthleteTrainingService } from '../../application/athlete-training-service.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import {
  authorizePersonAccess,
  authorizeTeamAction,
  COACH_ROLES,
} from '../../lib/team-scoping.js';

function createAthleteTrainingService(
  teamMemberRepo: TeamMemberDynamoRepository,
): AthleteTrainingService {
  return new AthleteTrainingService(
    new AthleteDynamoRepository(),
    new RiderActivityDynamoRepository(),
    new TimeTrialDynamoRepository(),
    new AttendanceDynamoRepository(),
    new AthleteGoalDynamoRepository(),
    teamMemberRepo,
  );
}

export default async function athleteTrainingRoutes(fastify: FastifyInstance): Promise<void> {
  const teamMemberRepo = new TeamMemberDynamoRepository();
  const service = createAthleteTrainingService(teamMemberRepo);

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
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: COACH_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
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
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'View',
      });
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
