import type { FastifyInstance } from 'fastify';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { WaveConfigDynamoRepository } from '../../adapters/wave-config-dynamo-repository.js';
import { LeagueRulesetService } from '../../application/league-ruleset-service.js';
import {
  ApplyLeaguePresetSchema,
  ORG_DEFAULT_TEAM_ID,
  UpsertLeagueRulesetSchema,
} from '../../domain/league-ruleset.js';
import { requirePermission } from '../../lib/authorize.js';
import { ForbiddenError, ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizeTeamAction,
  MANAGER_ROLES,
  ORG_ADMIN_ROLES,
  ORG_EDITOR_ROLES,
  resolveRequestTeamAccess,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

const RESERVED_ORG_DEFAULT_IDS = new Set([ORG_DEFAULT_TEAM_ID, '__org_default__']);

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
    async (request, reply) => {
      const { representativeTeamId } = await assertHasAnyEligibleRole(
        request,
        ALL_TEAM_READ_ROLES,
      );
      await requirePermission(
        'View',
        'Resource',
        () => 'league-rulesets-presets',
        undefined,
        () => representativeTeamId,
      )(request);
      return success(reply, { presets: service.listPresets() });
    },
  );

  // GET /league-rulesets/effective?teamId=...
  fastify.get<{ Querystring: { teamId?: string } }>(
    '/league-rulesets/effective',
    async (request, reply) => {
      const requestedTeamId = request.query.teamId?.trim() || undefined;
      if (requestedTeamId && !RESERVED_ORG_DEFAULT_IDS.has(requestedTeamId)) {
        await authorizeTeamAction(request, {
          teamId: requestedTeamId,
          allowedRoles: ALL_TEAM_READ_ROLES,
          cedarAction: 'View',
        });
      } else {
        const { representativeTeamId } = await assertHasAnyEligibleRole(
          request,
          ALL_TEAM_READ_ROLES,
        );
        await requirePermission(
          'View',
          'Resource',
          () => 'league-rulesets-effective',
          undefined,
          () => representativeTeamId,
        )(request);
      }
      const result = await service.getEffectiveRuleset(
        request.organizationId,
        requestedTeamId,
      );
      return success(reply, result);
    },
  );

  // GET /league-rulesets
  fastify.get(
    '/league-rulesets',
    async (request, reply) => {
      const { access, representativeTeamId } = await assertHasAnyEligibleRole(
        request,
        ALL_TEAM_READ_ROLES,
      );
      await requirePermission(
        'View',
        'Resource',
        () => 'league-rulesets',
        undefined,
        () => representativeTeamId,
      )(request);
      const items = await service.listByOrganization(request.organizationId);
      if (access.isOrgWide) {
        return success(reply, { items });
      }
      const authorizedSet = new Set(access.authorizedTeamIds);
      return success(reply, {
        items: items.filter(
          (item) =>
            RESERVED_ORG_DEFAULT_IDS.has(item.teamId) ||
            authorizedSet.has(item.teamId),
        ),
      });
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
    async (request, reply) => {
      if (RESERVED_ORG_DEFAULT_IDS.has(request.params.teamId)) {
        const access = await resolveRequestTeamAccess(request);
        if (!access.orgRole || !ORG_EDITOR_ROLES.includes(access.orgRole as (typeof ORG_EDITOR_ROLES)[number])) {
          throw new ForbiddenError(
            'Only OrgAdmin, OrgManager, or SuperAdmin may target the organization default ruleset',
          );
        }
        throw new ValidationError(
          'Use PUT /league-rulesets to update the organization default ruleset',
        );
      }
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
      });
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
    async (request, reply) => {
      if (RESERVED_ORG_DEFAULT_IDS.has(request.params.teamId)) {
        const access = await resolveRequestTeamAccess(request);
        if (!access.orgRole || !ORG_EDITOR_ROLES.includes(access.orgRole as (typeof ORG_EDITOR_ROLES)[number])) {
          throw new ForbiddenError(
            'Only OrgAdmin, OrgManager, or SuperAdmin may target the organization default ruleset',
          );
        }
        throw new ValidationError(
          'Use POST /league-rulesets/apply-preset to apply a preset to the organization default',
        );
      }
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Create',
      });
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
    async (request, reply) => {
      if (RESERVED_ORG_DEFAULT_IDS.has(request.params.teamId)) {
        const access = await resolveRequestTeamAccess(request);
        if (!access.orgRole || !ORG_ADMIN_ROLES.includes(access.orgRole as (typeof ORG_ADMIN_ROLES)[number])) {
          throw new ForbiddenError(
            'Only OrgAdmin or SuperAdmin may target the organization default ruleset',
          );
        }
        throw new ValidationError(
          'Cannot delete organization default ruleset; provide a specific teamId',
        );
      }
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Delete',
      });
      await service.deleteTeamOverride(
        request.organizationId,
        request.params.teamId,
      );
      return noContent(reply);
    },
  );
}
