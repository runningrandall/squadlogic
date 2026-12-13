import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { RaceSessionDynamoRepository } from '../../adapters/race-session-dynamo-repository.js';
import type { TeamWaveSchedule } from '../../domain/race-event.js';
import { requirePermission } from '../../lib/authorize.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireTeamRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import type { RaceSessionRepository } from '../../ports/race-session-repository.js';

const EXPORT_OPERATOR_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
] as const;

async function exportToSheets(
  schedule: TeamWaveSchedule | undefined,
  reply: FastifyReply,
) {
  if (!schedule) {
    throw new ValidationError(
      'Request body must include a "schedule" object with the enriched wave schedule.',
    );
  }

  try {
    // Lazy-import to avoid loading googleapis at Lambda cold start
    const { GoogleSheetsAdapter } = await import('../../adapters/google-sheets-adapter.js');
    const { SheetsExportService } = await import('../../application/sheets-export-service.js');

    const adapter = new GoogleSheetsAdapter();
    const sheetsExportService = new SheetsExportService(adapter);

    const spreadsheetUrl = await sheetsExportService.exportSchedule(schedule);

    return success(reply, { spreadsheetUrl });
  } catch (error) {
    // Check by name since the class is lazy-imported
    if (error instanceof Error && error.name === 'GoogleSheetsAuthError') {
      return reply.status(401).send({
        error: 'GoogleSheetsAuthError',
        message:
          'Google Sheets authentication failed. Consider using PDF export as an alternative.',
        statusCode: 401,
      });
    }
    throw error;
  }
}

export default async function exportRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const raceSessionRepo: RaceSessionRepository = new RaceSessionDynamoRepository();

  fastify.addHook('preHandler', requireOrgContext());

  // Canonical team-scoped Sheets export
  fastify.post<{
    Params: { teamId: string; eventId: string };
    Body: { schedule?: TeamWaveSchedule; teamId?: string };
  }>(
    '/teams/:teamId/race-events/:eventId/export/sheets',
    {
      preHandler: [
        requireTeamRole(...EXPORT_OPERATOR_ROLES),
        requirePermission(
          'Create',
          'Resource',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const body = (request.body ?? {}) as {
        schedule?: TeamWaveSchedule;
        teamId?: string;
      };
      if (body.teamId && body.teamId !== request.params.teamId) {
        throw new ForbiddenError('Request body teamId does not match route teamId');
      }

      const session = await raceSessionRepo.get(
        request.organizationId,
        request.params.teamId,
        request.params.eventId,
      );
      if (!session) {
        throw new NotFoundError('Race session not found for this team and event.');
      }

      return exportToSheets(body.schedule, reply);
    },
  );

  // Legacy POST /race-events/:eventId/export/sheets — guarded by org + role/team auth
  fastify.post(
    '/race-events/:eventId/export/sheets',
    async (
      request: FastifyRequest<{
        Params: { eventId: string };
        Body: { schedule?: TeamWaveSchedule; teamId?: string };
      }>,
      reply,
    ) => {
      const body = (request.body ?? {}) as {
        schedule?: TeamWaveSchedule;
        teamId?: string;
      };
      const access = request.teamAccess ?? (await request.resolveTeamAccess());

      let verifiedTeamId: string | undefined;
      if (body.teamId) {
        const role = access.resolveRole(body.teamId);
        if (!role || !EXPORT_OPERATOR_ROLES.includes(role as (typeof EXPORT_OPERATOR_ROLES)[number])) {
          throw new ForbiddenError(
            `One of [${EXPORT_OPERATOR_ROLES.join(', ')}] role required for team ${body.teamId}`,
          );
        }
        verifiedTeamId = body.teamId;
      } else if (
        access.orgRole &&
        EXPORT_OPERATOR_ROLES.includes(access.orgRole as (typeof EXPORT_OPERATOR_ROLES)[number])
      ) {
        verifiedTeamId = undefined;
      } else {
        const candidateTeamId =
          request.teamId ??
          (access.authorizedTeamIds.length === 1 ? access.authorizedTeamIds[0] : undefined);
        const role = candidateTeamId ? access.resolveRole(candidateTeamId) : undefined;
        if (
          !candidateTeamId ||
          !role ||
          !EXPORT_OPERATOR_ROLES.includes(role as (typeof EXPORT_OPERATOR_ROLES)[number])
        ) {
          throw new ForbiddenError(
            'Authorized team scope required; use /teams/:teamId/race-events/:eventId/export/sheets',
          );
        }
        verifiedTeamId = candidateTeamId;
      }

      if (verifiedTeamId) {
        const session = await raceSessionRepo.get(
          request.organizationId,
          verifiedTeamId,
          request.params.eventId,
        );
        if (!session) {
          throw new NotFoundError('Race session not found for this team and event.');
        }
      }

      return exportToSheets(body.schedule, reply);
    },
  );
}
