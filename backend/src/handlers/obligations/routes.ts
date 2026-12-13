import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { ObligationDynamoRepository } from '../../adapters/obligation-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { ObligationService } from '../../application/obligation-service.js';
import {
  LogTrailHoursSchema,
  UpsertObligationSchema,
} from '../../domain/obligation.js';
import { requirePermission } from '../../lib/authorize.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  authorizePersonAccess,
  COACH_ROLES,
  loadAllPages,
  loadTeamActiveMemberIds,
  MANAGER_ROLES,
  ORG_ADMIN_ROLES,
  paginateFilteredItems,
  resolveRequestTeamAccess,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createObligationService(): ObligationService {
  const repository = new ObligationDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  const rulesetRepository = new LeagueRulesetDynamoRepository();
  return new ObligationService(repository, eventPublisher, rulesetRepository);
}

function parseSeasonYear(raw: string | undefined): number {
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw new ValidationError('Invalid seasonYear: must be an integer between 2020 and 2100');
  }
  return year;
}

export default async function obligationRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createObligationService();
  const teamMemberRepo = new TeamMemberDynamoRepository();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/obligations',
    async (
      request: FastifyRequest<{
        Querystring: { seasonYear?: string; cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      const seasonYear = parseSeasonYear(
        request.query.seasonYear ?? String(new Date().getUTCFullYear()),
      );
      const parsedLimit = request.query.limit
        ? parseInt(request.query.limit, 10)
        : undefined;
      const access = await resolveRequestTeamAccess(request);

      if (access.isOrgWide) {
        const result = await service.listBySeason(request.organizationId, seasonYear, {
          cursor: request.query.cursor,
          limit: parsedLimit,
        });
        return success(reply, result);
      }

      if (access.authorizedTeamIds.length === 0) {
        return success(reply, { items: [], cursor: undefined });
      }

      const teamSets = await Promise.all(
        access.authorizedTeamIds.map((teamId) =>
          loadTeamActiveMemberIds(teamMemberRepo, request.organizationId, teamId),
        ),
      );
      const allowedAthleteIds = new Set<string>();
      for (const set of teamSets) {
        for (const id of set.athleteIds) {
          allowedAthleteIds.add(id);
        }
      }

      if (allowedAthleteIds.size === 0) {
        return success(reply, { items: [], cursor: undefined });
      }

      const allObligations = await loadAllPages((cursor) =>
        service.listBySeason(request.organizationId, seasonYear, { limit: 200, cursor }),
      );
      const filtered = allObligations.filter((o) =>
        allowedAthleteIds.has(o.athleteId),
      );
      return success(
        reply,
        paginateFilteredItems(filtered, {
          cursor: request.query.cursor,
          limit: parsedLimit,
        }),
      );
    },
  );

  fastify.get(
    '/obligations/:seasonYear/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
      }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      const obligation = await service.getObligation(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
      );
      return success(reply, obligation);
    },
  );

  fastify.put(
    '/obligations/:seasonYear/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: MANAGER_ROLES,
        teamMemberRepo,
        cedarAction: 'Update',
        resourceId: request.params.athleteId,
      });
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      const dto = validate(UpsertObligationSchema, request.body);
      const obligation = await service.upsertObligation(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
        dto,
      );
      return success(reply, obligation);
    },
  );

  fastify.post(
    '/obligations/:seasonYear/:athleteId/trail-hours',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: COACH_ROLES,
        teamMemberRepo,
        cedarAction: 'Update',
        resourceId: request.params.athleteId,
      });
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      const dto = validate(LogTrailHoursSchema, request.body);
      const obligation = await service.logTrailHours(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
        dto,
      );
      return success(reply, obligation);
    },
  );

  fastify.delete(
    '/obligations/:seasonYear/:athleteId',
    async (
      request: FastifyRequest<{
        Params: { seasonYear: string; athleteId: string };
      }>,
      reply,
    ) => {
      await requireRole(...ORG_ADMIN_ROLES)(request);
      await requirePermission(
        'Delete',
        'Resource',
        () => `${request.params.seasonYear}:${request.params.athleteId}`,
      )(request);
      const seasonYear = parseSeasonYear(request.params.seasonYear);
      await service.deleteObligation(
        request.organizationId,
        seasonYear,
        request.params.athleteId,
      );
      return noContent(reply);
    },
  );
}
