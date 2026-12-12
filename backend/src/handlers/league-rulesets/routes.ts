import type { FastifyInstance } from 'fastify';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { WaveConfigDynamoRepository } from '../../adapters/wave-config-dynamo-repository.js';
import { LeagueRulesetService } from '../../application/league-ruleset-service.js';
import {
  ApplyLeaguePresetSchema,
  ORG_DEFAULT_TEAM_ID,
  UpsertLeagueRulesetSchema,
} from '../../domain/league-ruleset.js';
import { ValidationError } from '../../lib/errors.js';
import { requirePermission } from '../../lib/authorize.js';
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
  fastify.get(
    '/league-rulesets/presets',
    { preHandler: requirePermission('View', 'Resource', () => 'league-rulesets-presets') },
    async (_request, reply) => {
      return success(reply, { presets: service.listPresets() });
    },
  );

  // GET /league-rulesets/effective?teamId=...
  fastify.get<{ Querystring: { teamId?: string } }>(
    '/league-rulesets/effective',
    {
      preHandler: requirePermission(
        'View',
        'Resource',
        (req) => (req.query as { teamId?: string }).teamId ?? 'league-rulesets-effective',
        undefined,
        (req) => (req.query as { teamId?: string }).teamId,
      ),
    },
    async (request, reply) => {
      const result = await service.getEffectiveRuleset(
        request.organizationId,
        request.query.teamId,
      );
      return success(reply, result);
    },
  );

  // GET /league-rulesets
  fastify.get(
    '/league-rulesets',
    { preHandler: requirePermission('View', 'Resource', () => 'league-rulesets') },
    async (request, reply) => {
      const items = await service.listByOrganization(request.organizationId);
      return success(reply, { items });
    },
  );

  // PUT /league-rulesets (org default)
  fastify.put<{ Body: unknown }>(
    '/league-rulesets',
    { preHandler: requirePermission('Update', 'Resource', () => 'league-rulesets') },
    async (request, reply) => {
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
  fastify.put<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/league-ruleset',
    {
      preHandler: requirePermission(
        'Update',
        'Resource',
        (req) => (req.params as { teamId: string }).teamId,
        undefined,
        (req) => (req.params as { teamId: string }).teamId,
      ),
    },
    async (request, reply) => {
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
  fastify.post<{ Body: unknown }>(
    '/league-rulesets/apply-preset',
    { preHandler: requirePermission('Create', 'Resource', () => 'league-rulesets') },
    async (request, reply) => {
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
  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/league-ruleset/apply-preset',
    {
      preHandler: requirePermission(
        'Create',
        'Resource',
        (req) => (req.params as { teamId: string }).teamId,
        undefined,
        (req) => (req.params as { teamId: string }).teamId,
      ),
    },
    async (request, reply) => {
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
  fastify.delete<{ Params: { teamId: string } }>(
    '/teams/:teamId/league-ruleset',
    {
      preHandler: requirePermission(
        'Delete',
        'Resource',
        (req) => (req.params as { teamId: string }).teamId,
        undefined,
        (req) => (req.params as { teamId: string }).teamId,
      ),
    },
    async (request, reply) => {
      await requireRole(...TEAM_EDITOR_ROLES)(request);
      await service.deleteTeamOverride(
        request.organizationId,
        request.params.teamId,
      );
      return noContent(reply);
    },
  );
}
