import type { FastifyInstance, FastifyRequest } from 'fastify';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { WaveConfigDynamoRepository } from '../../adapters/wave-config-dynamo-repository.js';
import { LeagueRulesetService } from '../../application/league-ruleset-service.js';
import {
  ApplyLeaguePresetSchema,
  ORG_DEFAULT_TEAM_ID,
  UpsertLeagueRulesetSchema,
} from '../../domain/league-ruleset.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

const ORG_EDITOR_ROLES = ['SuperAdmin', 'OrgAdmin', 'OrgManager'] as const;
const TEAM_EDITOR_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

function createLeagueRulesetService(): LeagueRulesetService {
  return new LeagueRulesetService(
    new LeagueRulesetDynamoRepository(),
    new WaveConfigDynamoRepository(),
  );
}

export default async function leagueRulesetRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createLeagueRulesetService();

  fastify.addHook('preHandler', requireOrgContext());

  // GET /league-rulesets/presets
  fastify.get('/league-rulesets/presets', async (_request, reply) => {
    return success(reply, { presets: service.listPresets() });
  });

  // GET /league-rulesets/effective?teamId=...
  fastify.get(
    '/league-rulesets/effective',
    async (
      request: FastifyRequest<{ Querystring: { teamId?: string } }>,
      reply,
    ) => {
      const result = await service.getEffectiveRuleset(
        request.organizationId,
        request.query.teamId,
      );
      return success(reply, result);
    },
  );

  // GET /league-rulesets
  fastify.get('/league-rulesets', async (request, reply) => {
    const items = await service.listByOrganization(request.organizationId);
    return success(reply, { items });
  });

  // PUT /league-rulesets (org default)
  fastify.put(
    '/league-rulesets',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      const dto = validate(UpsertLeagueRulesetSchema, request.body);
      const ruleset = await service.upsertRuleset(
        request.organizationId,
        ORG_DEFAULT_TEAM_ID,
        dto,
      );
      return success(reply, { ruleset, source: 'organization' });
    },
  );

  // PUT /teams/:teamId/league-ruleset (team override)
  fastify.put(
    '/teams/:teamId/league-ruleset',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      await requireRole(...TEAM_EDITOR_ROLES)(request);
      if (request.params.teamId === ORG_DEFAULT_TEAM_ID) {
        throw new ValidationError(
          'Use PUT /league-rulesets to update the organization default ruleset',
        );
      }
      const dto = validate(UpsertLeagueRulesetSchema, request.body);
      const ruleset = await service.upsertRuleset(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, { ruleset, source: 'team' });
    },
  );

  // POST /league-rulesets/apply-preset (org default)
  fastify.post(
    '/league-rulesets/apply-preset',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      const dto = validate(ApplyLeaguePresetSchema, request.body);
      const result = await service.applyPreset(
        request.organizationId,
        ORG_DEFAULT_TEAM_ID,
        dto.presetId,
        { seedWaveConfigs: dto.seedWaveConfigs },
      );
      return success(reply, result);
    },
  );

  // POST /teams/:teamId/league-ruleset/apply-preset (team override)
  fastify.post(
    '/teams/:teamId/league-ruleset/apply-preset',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      await requireRole(...TEAM_EDITOR_ROLES)(request);
      if (request.params.teamId === ORG_DEFAULT_TEAM_ID) {
        throw new ValidationError(
          'Use POST /league-rulesets/apply-preset to apply a preset to the organization default',
        );
      }
      const dto = validate(ApplyLeaguePresetSchema, request.body);
      const result = await service.applyPreset(
        request.organizationId,
        request.params.teamId,
        dto.presetId,
        { seedWaveConfigs: dto.seedWaveConfigs },
      );
      return success(reply, result);
    },
  );

  // DELETE /teams/:teamId/league-ruleset (remove team override)
  fastify.delete(
    '/teams/:teamId/league-ruleset',
    async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
      await requireRole(...TEAM_EDITOR_ROLES)(request);
      await service.deleteTeamOverride(
        request.organizationId,
        request.params.teamId,
      );
      return noContent(reply);
    },
  );
}
