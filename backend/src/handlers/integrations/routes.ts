import type { FastifyInstance } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { MsTeamsGraphAdapter } from '../../adapters/ms-teams-graph-adapter.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { SesEmailAdapter } from '../../adapters/ses-email-adapter.js';
import { SlackGatewayAdapter } from '../../adapters/slack-gateway-adapter.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { TeamsSyncLogDynamoRepository } from '../../adapters/teams-sync-log-dynamo-repository.js';
import { IntegrationsHubService } from '../../application/integrations-hub-service.js';
import {
  DispatchAnnouncementSchema,
  SaveTeamIntegrationsConfigSchema,
  SendTestIntegrationSchema,
  SyncSlackChannelsSchema,
} from '../../domain/integrations.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createIntegrationsHubService(): IntegrationsHubService {
  return new IntegrationsHubService(
    new SecretsManagerOrgSecretsAdapter(),
    new MsTeamsGraphAdapter(),
    new SlackGatewayAdapter(),
    new SesEmailAdapter(),
    new TeamsSyncLogDynamoRepository(),
    new TeamMemberDynamoRepository(),
    new AthleteDynamoRepository(),
    new CoachDynamoRepository(),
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

const ADMIN_ROLES = ['SuperAdmin', 'OrgAdmin', 'TeamAdmin'] as const;

export default async function integrationsRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createIntegrationsHubService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get<{ Params: { teamId: string } }>(
    '/teams/:teamId/integrations',
    {
      preHandler: requirePermission(
        'View',
        'Resource',
        (req) => (req.params as { teamId: string }).teamId,
        undefined,
        (req) => (req.params as { teamId: string }).teamId,
      ),
    },
    async (request, reply) => {
      await requireRole(...MANAGER_ROLES)(request);
      const config = await service.getConfig(request.organizationId, request.params.teamId);
      return success(reply, config);
    },
  );

  fastify.put<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/integrations',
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
      await requireRole(...ADMIN_ROLES)(request);
      const dto = validate(SaveTeamIntegrationsConfigSchema, request.body);
      const config = await service.saveConfig(request.organizationId, request.params.teamId, dto);
      return success(reply, config);
    },
  );

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/integrations/test',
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
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(SendTestIntegrationSchema, request.body);
      const result = await service.sendTestMessage(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, result);
    },
  );

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/integrations/announce',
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
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(DispatchAnnouncementSchema, request.body);
      const report = await service.dispatchAnnouncement(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/integrations/slack/sync-channels',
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
      await requireRole(...MANAGER_ROLES)(request);
      const dto = validate(SyncSlackChannelsSchema, request.body ?? {});
      const report = await service.syncSlackChannels(
        request.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, report);
    },
  );
}
