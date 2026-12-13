import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { AthleteGoalDynamoRepository } from '../../adapters/athlete-goal-dynamo-repository.js';
import { DynamoRateLimiterAdapter } from '../../adapters/dynamo-rate-limiter-adapter.js';
import { PublicTokenStateDynamoRepository } from '../../adapters/public-token-state-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { SkillAssessmentDynamoRepository } from '../../adapters/skill-assessment-dynamo-repository.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { AthleteGoalService } from '../../application/athlete-goal-service.js';
import {
  CreateGoalIntakeLinkSchema,
  CreateLegacyGoalIntakeLinkSchema,
  PublicGoalIntakeSubmitSchema,
  RevokeGoalIntakeLinkSchema,
  SaveAthleteGoalSchema,
} from '../../domain/athlete-goal.js';
import { requireOrgContext, requireRole, requireTeamRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';
import type { RateLimiterPort } from '../../ports/rate-limiter.js';

function createAthleteGoalService(): AthleteGoalService {
  return new AthleteGoalService(
    new AthleteGoalDynamoRepository(),
    new AthleteDynamoRepository(),
    new RiderActivityDynamoRepository(),
    new TimeTrialDynamoRepository(),
    new SkillAssessmentDynamoRepository(),
    new SecretsManagerOrgSecretsAdapter(),
    new TeamBrandProfileDynamoRepository(),
    new TeamMemberDynamoRepository(),
    new PublicTokenStateDynamoRepository(),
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

const PUBLIC_READ_LIMIT = 30;
const PUBLIC_WRITE_LIMIT = 10;
const RATE_LIMIT_WINDOW_SECONDS = 60;

export default async function athleteGoalRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createAthleteGoalService();
  const rateLimiter: RateLimiterPort = new DynamoRateLimiterAdapter();

  // Public zero-login athlete goal check-in endpoints
  fastify.register(async (pub) => {
    pub.addHook('onSend', async (_request, reply, payload) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('Referrer-Policy', 'no-referrer');
      return payload;
    });

    pub.get(
      '/public/goals/intake-info',
      async (
        request: FastifyRequest<{ Querystring: { orgId?: string; token?: string } }>,
        reply,
      ) => {
        await rateLimiter.enforce(
          `public:goals:intake-info:${request.ip}`,
          PUBLIC_READ_LIMIT,
          RATE_LIMIT_WINDOW_SECONDS,
        );
        const info = await service.inspectIntakeToken(
          request.query.orgId ?? '',
          request.query.token ?? '',
        );
        return success(reply, info);
      },
    );

    pub.post(
      '/public/goals/intake-submit',
      async (request: FastifyRequest<{ Body: unknown }>, reply) => {
        await rateLimiter.enforce(
          `public:goals:intake-submit:${request.ip}`,
          PUBLIC_WRITE_LIMIT,
          RATE_LIMIT_WINDOW_SECONDS,
        );
        const dto = validate(PublicGoalIntakeSubmitSchema, request.body);
        const result = await service.submitPublicGoalIntake(dto);
        return success(reply, result);
      },
    );
  });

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

    // Canonical team-scoped goal intake link generation & revocation
    authed.post(
      '/teams/:teamId/athletes/:athleteId/goal-intake-link',
      async (
        request: FastifyRequest<{
          Params: { teamId: string; athleteId: string };
          Body?: unknown;
        }>,
        reply,
      ) => {
        await requireTeamRole(...MANAGER_ROLES)(request);
        const dto = validate(CreateGoalIntakeLinkSchema, request.body ?? {});
        const year = dto.seasonYear ?? new Date().getUTCFullYear();
        const link = await service.generateIntakeLink(
          request.organizationId,
          request.params.athleteId,
          request.params.teamId,
          year,
          dto.baseUrl,
        );
        return success(reply, link);
      },
    );

    authed.post(
      '/teams/:teamId/athletes/:athleteId/goal-intake-link/revoke',
      async (
        request: FastifyRequest<{
          Params: { teamId: string; athleteId: string };
          Body?: unknown;
        }>,
        reply,
      ) => {
        await requireTeamRole(...MANAGER_ROLES)(request);
        const dto = validate(RevokeGoalIntakeLinkSchema, request.body ?? {});
        const result = await service.revokeIntakeLink(
          request.organizationId,
          request.params.teamId,
          request.params.athleteId,
          dto.jti,
        );
        return success(reply, result);
      },
    );

    // Legacy goal intake link generation (requires teamId + team-role + membership validation)
    authed.post(
      '/athletes/:athleteId/goals/intake-link',
      async (
        request: FastifyRequest<{ Params: { athleteId: string }; Body?: unknown }>,
        reply,
      ) => {
        const dto = validate(CreateLegacyGoalIntakeLinkSchema, request.body ?? {});
        await requireTeamRole(MANAGER_ROLES, () => dto.teamId)(request);
        const year = dto.seasonYear ?? new Date().getUTCFullYear();
        const link = await service.generateIntakeLink(
          request.organizationId,
          request.params.athleteId,
          dto.teamId,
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
        await requireTeamRole(...COACH_ROLES)(request);
        const year = request.query.seasonYear
          ? parseInt(request.query.seasonYear, 10)
          : new Date().getUTCFullYear();
        const items = await service.listSeasonGoals(
          request.organizationId,
          year,
          request.params.teamId,
        );
        return success(reply, { seasonYear: year, items });
      },
    );
  });
}
