import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { AthleteGoalDynamoRepository } from '../../adapters/athlete-goal-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { SkillAssessmentDynamoRepository } from '../../adapters/skill-assessment-dynamo-repository.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { AthleteGoalService } from '../../application/athlete-goal-service.js';
import {
  CreateGoalIntakeLinkSchema,
  PublicGoalIntakeSubmitSchema,
  SaveAthleteGoalSchema,
} from '../../domain/athlete-goal.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createAthleteGoalService(): AthleteGoalService {
  return new AthleteGoalService(
    new AthleteGoalDynamoRepository(),
    new AthleteDynamoRepository(),
    new RiderActivityDynamoRepository(),
    new TimeTrialDynamoRepository(),
    new SkillAssessmentDynamoRepository(),
    new SecretsManagerOrgSecretsAdapter(),
    new TeamBrandProfileDynamoRepository(),
  );
}

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

const COACH_ROLES = [...MANAGER_ROLES, 'RideLeader'] as const;

export default async function athleteGoalRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createAthleteGoalService();

  // Public zero-login athlete goal check-in endpoints
  fastify.get(
    '/public/goals/intake-info',
    async (
      request: FastifyRequest<{ Querystring: { orgId?: string; token?: string } }>,
      reply,
    ) => {
      const info = await service.inspectIntakeToken(
        request.query.orgId ?? '',
        request.query.token ?? '',
      );
      return success(reply, info);
    },
  );

  fastify.post(
    '/public/goals/intake-submit',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(PublicGoalIntakeSubmitSchema, request.body);
      const result = await service.submitPublicGoalIntake(dto);
      return success(reply, result);
    },
  );

  // Authenticated org-scoped routes
  fastify.register(async (authed) => {
    authed.addHook('preHandler', requireOrgContext());

    authed.get(
      '/athletes/:athleteId/goals',
      async (
        request: FastifyRequest<{
          Params: { athleteId: string };
          Querystring: { seasonYear?: string };
        }>,
        reply,
      ) => {
        await requireRole(...COACH_ROLES)(request);
        const year = request.query.seasonYear
          ? parseInt(request.query.seasonYear, 10)
          : new Date().getUTCFullYear();
        const result = await service.getAthleteGoal(
          request.organizationId,
          request.params.athleteId,
          year,
        );
        return success(reply, { item: result });
      },
    );

    authed.put(
      '/athletes/:athleteId/goals',
      async (
        request: FastifyRequest<{ Params: { athleteId: string }; Body: unknown }>,
        reply,
      ) => {
        await requireRole(...MANAGER_ROLES)(request);
        const dto = validate(SaveAthleteGoalSchema, request.body);
        const result = await service.saveAthleteGoal(
          request.organizationId,
          request.params.athleteId,
          dto,
        );
        return success(reply, result);
      },
    );

    authed.post(
      '/athletes/:athleteId/goals/intake-link',
      async (
        request: FastifyRequest<{ Params: { athleteId: string }; Body?: unknown }>,
        reply,
      ) => {
        await requireRole(...MANAGER_ROLES)(request);
        const dto = validate(CreateGoalIntakeLinkSchema, request.body ?? {});
        const year = dto.seasonYear ?? new Date().getUTCFullYear();
        const link = await service.generateIntakeLink(
          request.organizationId,
          request.params.athleteId,
          dto.teamId ?? '',
          year,
          dto.baseUrl,
        );
        return success(reply, link);
      },
    );

    authed.get(
      '/teams/:teamId/goals',
      async (
        request: FastifyRequest<{
          Params: { teamId: string };
          Querystring: { seasonYear?: string };
        }>,
        reply,
      ) => {
        await requireRole(...COACH_ROLES)(request);
        const year = request.query.seasonYear
          ? parseInt(request.query.seasonYear, 10)
          : new Date().getUTCFullYear();
        const items = await service.listSeasonGoals(request.organizationId, year);
        return success(reply, { seasonYear: year, items });
      },
    );
  });
}
