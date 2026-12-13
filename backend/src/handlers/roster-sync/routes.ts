import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { ObligationDynamoRepository } from '../../adapters/obligation-dynamo-repository.js';
import { RosterSyncService } from '../../application/roster-sync-service.js';
import { requirePermission } from '../../lib/authorize.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { ORG_EDITOR_ROLES } from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

const CsvImportBodySchema = z.object({
  csvText: z.string().min(1),
  seasonYear: z.number().int().min(2020).max(2100).default(() => new Date().getUTCFullYear()),
});

function createRosterSyncService(): RosterSyncService {
  return new RosterSyncService(
    new AthleteDynamoRepository(),
    new CoachDynamoRepository(),
    new ObligationDynamoRepository(),
    new EventBridgePublisher(),
  );
}

function parseSeasonYear(raw: string | undefined): number {
  const year = Number(raw ?? new Date().getUTCFullYear());
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    throw new ValidationError('Invalid seasonYear: must be an integer between 2020 and 2100');
  }
  return year;
}

export default async function rosterSyncRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createRosterSyncService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/roster/import/zeffy',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      await requirePermission('Create', 'Resource', () => 'roster-import-zeffy')(request);
      const { csvText, seasonYear } = validate(CsvImportBodySchema, request.body);
      const result = await service.importZeffyCsv(request.organizationId, seasonYear, csvText);
      return success(reply, result);
    },
  );

  fastify.post(
    '/roster/reconcile/pitzone',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      await requirePermission('Create', 'Resource', () => 'roster-reconcile-pitzone')(request);
      const { csvText, seasonYear } = validate(CsvImportBodySchema, request.body);
      const result = await service.reconcilePitzoneCsv(request.organizationId, seasonYear, csvText);
      return success(reply, result);
    },
  );

  fastify.get(
    '/roster/export/csv',
    async (
      request: FastifyRequest<{ Querystring: { seasonYear?: string } }>,
      reply,
    ) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      await requirePermission('View', 'Resource', () => 'roster-export-csv')(request);
      const seasonYear = parseSeasonYear(request.query.seasonYear);
      const csv = await service.exportRosterCsv(request.organizationId, seasonYear);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="roster-${seasonYear}.csv"`)
        .send(csv);
    },
  );

  fastify.get(
    '/roster/export/dietary-csv',
    async (request: FastifyRequest, reply) => {
      await requireRole(...ORG_EDITOR_ROLES)(request);
      await requirePermission('View', 'Resource', () => 'roster-export-dietary-csv')(request);
      const csv = await service.exportDietaryCsv(request.organizationId);
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header('Content-Disposition', 'attachment; filename="dietary-allergies.csv"')
        .send(csv);
    },
  );
}
