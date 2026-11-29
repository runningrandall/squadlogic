import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { MsTeamsGraphAdapter } from '../../adapters/ms-teams-graph-adapter.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { TeamsSyncLogDynamoRepository } from '../../adapters/teams-sync-log-dynamo-repository.js';
import { TeamsSyncService } from '../../application/teams-sync-service.js';
import {
  PostTeamsAnnouncementSchema,
  SaveTeamsConfigSchema,
  TeamsSyncActionSchema,
} from '../../domain/teams-sync.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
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
  );
}

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

export default async function teamsSyncRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createTeamsSyncService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/teams/:teamId/teams-sync/config',
    async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
      await requireRole(...MANAGER_ROLES)(request);
      const config = await service.getPublicConfig(request.organizationId);
      return success(reply, config);
    },
  );

  fastify.put(
    '/teams/:teamId/teams-sync/config',
    async (request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>, reply) => {
      await requireRole('SuperAdmin', 'OrgAdmin', 'TeamAdmin')(request);
      const dto = validate(SaveTeamsConfigSchema, request.body);
      const config = await service.saveConfig(request.organizationId, dto);
      return success(reply, config);
    },
  );

  fastify.post(
    '/teams/:teamId/teams-sync/announce',
    async (request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>, reply) => {
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(PostTeamsAnnouncementSchema, request.body);
      const result = await service.postAnnouncement(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, result);
    },
  );

  fastify.post(
    '/teams/:teamId/teams-sync/sync-roster',
    async (request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>, reply) => {
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(TeamsSyncActionSchema, request.body ?? {});
      const report = await service.syncTeamGuestsAndChannels(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );

  fastify.post(
    '/teams/:teamId/teams-sync/offboard',
    async (request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>, reply) => {
      await requireRole('SuperAdmin', 'OrgAdmin')(request);
      const dto = validate(TeamsSyncActionSchema, request.body ?? {});
      const report = await service.offboardInactiveGuests(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );

  fastify.get(
    '/teams/:teamId/teams-sync/logs',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await requireRole(...MANAGER_ROLES)(request);
      const result = await service.listLogs(request.organizationId, request.params.teamId, {
        cursor: request.query.cursor,
        limit: request.query.limit ? parseInt(request.query.limit, 10) : undefined,
      });
      return success(reply, result);
    },
  );
}
