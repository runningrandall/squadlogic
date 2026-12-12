import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { ObligationDynamoRepository } from '../../adapters/obligation-dynamo-repository.js';
import { RaceEligibilityService } from '../../application/race-eligibility-service.js';
import { CheckRaceEligibilitySchema } from '../../domain/race-eligibility.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createRaceEligibilityService(): RaceEligibilityService {
  return new RaceEligibilityService(
    new AthleteDynamoRepository(),
    new ObligationDynamoRepository(),
    new LeagueRulesetDynamoRepository(),
  );
}

export default async function raceEligibilityRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createRaceEligibilityService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/race-eligibility/check',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(CheckRaceEligibilitySchema, request.body);
      const report = await service.checkEligibility(request.organizationId, dto);
      return success(reply, report);
    },
  );
}
