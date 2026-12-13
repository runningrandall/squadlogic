import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { SkillAssessmentDynamoRepository } from '../../adapters/skill-assessment-dynamo-repository.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { LeagueRulesetService } from '../../application/league-ruleset-service.js';
import { RideGroupBoardService } from '../../application/ride-group-board-service.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

const MoveAthleteSchema = z.object({
  athleteId: z.string().min(1),
  fromGroupId: z.string().min(1).nullable().optional(),
  toGroupId: z.string().min(1).nullable().optional(),
});

const UpdateLeadersSchema = z.object({
  leaderCoachIds: z.array(z.string().min(1)),
  targetRatio: z.number().int().min(2).max(20).optional(),
  minLeaders: z.number().int().min(2).max(6).optional(),
  sortOrder: z.number().int().min(0).max(100).optional(),
});

function createBoardService(): RideGroupBoardService {
  return new RideGroupBoardService(
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
    new AthleteDynamoRepository(),
    new CoachDynamoRepository(),
    new TimeTrialDynamoRepository(),
    new SkillAssessmentDynamoRepository(),
    new EventBridgePublisher(),
    new RiderActivityDynamoRepository(),
    new LeagueRulesetService(new LeagueRulesetDynamoRepository()),
  );
}

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

export default async function rideGroupBoardRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createBoardService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/teams/:teamId/ride-group-board',
    async (
      request: FastifyRequest<{ Params: { teamId: string } }>,
      reply,
    ) => {
      const board = await service.getBoard(
        request.organizationId,
        request.params.teamId,
      );
      return success(reply, board);
    },
  );

  fastify.post(
    '/teams/:teamId/ride-group-board/move-athlete',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(MoveAthleteSchema, request.body);
      const result = await service.moveAthlete(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, result);
    },
  );

  fastify.put(
    '/teams/:teamId/ride-group-board/groups/:groupId/leaders',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; groupId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(UpdateLeadersSchema, request.body);
      const group = await service.updateGroupLeaders(
        request.organizationId,
        request.params.groupId,
        dto,
      );
      return success(reply, group);
    },
  );
}
