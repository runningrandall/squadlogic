import type { FastifyInstance } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { MsTeamsGraphAdapter } from '../../adapters/ms-teams-graph-adapter.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { TeamsSyncLogDynamoRepository } from '../../adapters/teams-sync-log-dynamo-repository.js';
import { TeamsSyncService } from '../../application/teams-sync-service.js';
import {
  PostTeamsAnnouncementSchema,
  SaveTeamsConfigSchema,
  TeamsSyncActionSchema,
} from '../../domain/teams-sync.js';
import { requirePermission } from '../../lib/authorize.js';
import {
  requireOrgContext,
  requireRole,
  requireTeamRole,
} from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createTeamsSyncService(): TeamsSyncService {
  return new TeamsSyncService(
    new SecretsManagerOrgSecretsAdapter(),
    new MsTeamsGraphAdapter(),
    new TeamsSyncLogDynamoRepository(),
    new AthleteDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
    new TeamMemberDynamoRepository(),
  );
}

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

const ORG_SECRET_ADMIN_ROLES = ['SuperAdmin', 'OrgAdmin'] as const;

export default async function teamsSyncRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createTeamsSyncService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get<{ Params: { teamId: string } }>(
    '/teams/:teamId/teams-sync/config',
    {
      preHandler: [
        requireTeamRole(...MANAGER_ROLES),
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
      const config = await service.getPublicConfig(request.organizationId);
      return success(reply, config);
    },
  );

  // Org-level Microsoft Graph credentials live in org Secrets Manager — strictly SuperAdmin / OrgAdmin
  fastify.put<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/teams-sync/config',
    {
      preHandler: [
        requireRole(...ORG_SECRET_ADMIN_ROLES),
        requireTeamRole(...ORG_SECRET_ADMIN_ROLES),
        requirePermission(
          'Update',
          'Resource',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const dto = validate(SaveTeamsConfigSchema, request.body);
      const config = await service.saveConfig(request.organizationId, dto);
      return success(reply, config);
    },
  );

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/teams-sync/announce',
    {
      preHandler: [
        requireTeamRole(...MANAGER_ROLES),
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
      const dto = validate(PostTeamsAnnouncementSchema, request.body);
      const result = await service.postAnnouncement(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, result);
    },
  );

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/teams-sync/sync-roster',
    {
      preHandler: [
        requireTeamRole(...MANAGER_ROLES),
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
      const dto = validate(TeamsSyncActionSchema, request.body ?? {});
      const report = await service.syncTeamGuestsAndChannels(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/teams-sync/offboard',
    {
      preHandler: [
        requireRole(...ORG_SECRET_ADMIN_ROLES),
        requireTeamRole(...ORG_SECRET_ADMIN_ROLES),
        requirePermission(
          'Update',
          'Resource',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const dto = validate(TeamsSyncActionSchema, request.body ?? {});
      const report = await service.offboardInactiveGuests(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );

  fastify.get<{
    Params: { teamId: string };
    Querystring: { cursor?: string; limit?: string };
  }>(
    '/teams/:teamId/teams-sync/logs',
    {
      preHandler: [
        requireTeamRole(...MANAGER_ROLES),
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
      const result = await service.listLogs(request.organizationId, request.params.teamId, {
        cursor: request.query.cursor,
        limit: request.query.limit ? parseInt(request.query.limit, 10) : undefined,
      });
      return success(reply, result);
    },
  );
}
