import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { ObligationDynamoRepository } from '../../adapters/obligation-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { RaceEligibilityService } from '../../application/race-eligibility-service.js';
import { CheckRaceEligibilitySchema } from '../../domain/race-eligibility.js';
import { requirePermission } from '../../lib/authorize.js';
import { ForbiddenError } from '../../lib/errors.js';
import { requireOrgContext, requireTeamRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

const ELIGIBILITY_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
] as const;

function createRaceEligibilityService(): RaceEligibilityService {
  return new RaceEligibilityService(
    new AthleteDynamoRepository(),
    new ObligationDynamoRepository(),
    new LeagueRulesetDynamoRepository(),
    new TeamMemberDynamoRepository(),
  );
}

export default async function raceEligibilityRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createRaceEligibilityService();

  fastify.addHook('preHandler', requireOrgContext());

  // Canonical team-scoped Race Eligibility check
  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/race-eligibility/check',
    {
      preHandler: [
        requireTeamRole(...ELIGIBILITY_ROLES),
        requirePermission(
          'View',
          'Resource',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const dto = validate(CheckRaceEligibilitySchema, request.body);
      if (dto.teamId && dto.teamId !== request.params.teamId) {
        throw new ForbiddenError('Request body teamId does not match route teamId');
      }
      const report = await service.checkEligibility(request.organizationId, {
        ...dto,
        teamId: request.params.teamId,
      });
      return success(reply, report);
    },
  );

  // Legacy org/team Race Eligibility check — guarded by org + authorized team scope
  fastify.post(
    '/race-eligibility/check',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(CheckRaceEligibilitySchema, request.body);
      const access = request.teamAccess ?? (await request.resolveTeamAccess());

      if (dto.teamId) {
        const role = access.resolveRole(dto.teamId);
        if (!role || !ELIGIBILITY_ROLES.includes(role as (typeof ELIGIBILITY_ROLES)[number])) {
          throw new ForbiddenError(
            `One of [${ELIGIBILITY_ROLES.join(', ')}] role required for team ${dto.teamId}`,
          );
        }
        const report = await service.checkEligibility(request.organizationId, dto);
        return success(reply, report);
      }

      if (
        access.orgRole &&
        ELIGIBILITY_ROLES.includes(access.orgRole as (typeof ELIGIBILITY_ROLES)[number])
      ) {
        const report = await service.checkEligibility(request.organizationId, dto);
        return success(reply, report);
      }

      const candidateTeamId =
        request.teamId ??
        (access.authorizedTeamIds.length === 1 ? access.authorizedTeamIds[0] : undefined);
      const role = candidateTeamId ? access.resolveRole(candidateTeamId) : undefined;
      if (
        !candidateTeamId ||
        !role ||
        !ELIGIBILITY_ROLES.includes(role as (typeof ELIGIBILITY_ROLES)[number])
      ) {
        throw new ForbiddenError(
          'Authorized team scope required; use /teams/:teamId/race-eligibility/check',
        );
      }

      const report = await service.checkEligibility(request.organizationId, {
        ...dto,
        teamId: candidateTeamId,
      });
      return success(reply, report);
    },
  );
}
