import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { StravaApiAdapter } from '../../adapters/strava-api-adapter.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { StravaSyncService } from '../../application/strava-sync-service.js';
import {
  CompleteStravaConnectSchema,
  CreateConnectLinkSchema,
  SaveStravaConfigSchema,
  StravaWebhookEventSchema,
  SyncStravaActivitiesSchema,
} from '../../domain/strava-sync.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

function createStravaSyncService(): StravaSyncService {
  return new StravaSyncService(
    new SecretsManagerOrgSecretsAdapter(),
    new StravaApiAdapter(),
    new RiderActivityDynamoRepository(),
    new AthleteDynamoRepository(),
    new EventBridgePublisher(),
    new TeamBrandProfileDynamoRepository(),
  );
}

const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

export default async function stravaSyncRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createStravaSyncService();

  // Public zero-login endpoints (bypass Cognito JWT via /public/ prefix)
  fastify.get(
    '/public/strava/connect-info',
    async (
      request: FastifyRequest<{ Querystring: { orgId?: string; token?: string } }>,
      reply,
    ) => {
      const info = await service.inspectConnectToken(
        request.query.orgId ?? '',
        request.query.token ?? '',
      );
      return success(reply, info);
    },
  );

  fastify.post(
    '/public/strava/connect-complete',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(CompleteStravaConnectSchema, request.body);
      const result = await service.completeOAuthConnect(dto);
      return success(reply, result);
    },
  );

  fastify.get(
    '/public/strava/webhook/:organizationId',
    async (
      request: FastifyRequest<{
        Params: { organizationId: string };
        Querystring: {
          'hub.mode'?: string;
          'hub.verify_token'?: string;
          'hub.challenge'?: string;
        };
      }>,
      reply,
    ) => {
      const response = await service.verifyWebhookChallenge(
        request.params.organizationId,
        request.query['hub.mode'],
        request.query['hub.verify_token'],
        request.query['hub.challenge'],
      );
      return reply.status(200).send(response);
    },
  );

  fastify.post(
    '/public/strava/webhook/:organizationId/:teamId',
    async (
      request: FastifyRequest<{
        Params: { organizationId: string; teamId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      const dto = validate(StravaWebhookEventSchema, request.body);
      const result = await service.handleWebhookEvent(
        request.params.organizationId,
        request.params.teamId,
        dto,
      );
      return success(reply, result);
    },
  );

  // Authenticated org-scoped routes
  fastify.register(async (authed) => {
    authed.addHook('preHandler', requireOrgContext());

    authed.get(
      '/teams/:teamId/strava/config',
      async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
        await requireRole(...MANAGER_ROLES)(request);
        const config = await service.getPublicConfig(request.organizationId);
        return success(reply, config);
      },
    );

    authed.put(
      '/teams/:teamId/strava/config',
      async (request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>, reply) => {
        await requireRole('SuperAdmin', 'OrgAdmin', 'TeamAdmin')(request);
        const dto = validate(SaveStravaConfigSchema, request.body);
        const config = await service.saveConfig(request.organizationId, dto);
        return success(reply, config);
      },
    );

    authed.post(
      '/teams/:teamId/strava/connect-link',
      async (request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>, reply) => {
        await requireRole(...MANAGER_ROLES)(request);
        const dto = validate(CreateConnectLinkSchema, request.body);
        const link = await service.generateConnectLink(
          request.organizationId,
          request.params.teamId,
          dto.athleteId,
          dto.baseUrl,
        );
        return success(reply, link);
      },
    );

    authed.post(
      '/teams/:teamId/strava/sync',
      async (request: FastifyRequest<{ Params: { teamId: string }; Body?: unknown }>, reply) => {
        await requireRole(...MANAGER_ROLES)(request);
        const dto = validate(SyncStravaActivitiesSchema, request.body ?? {});
        const result = await service.syncTeamActivities(
          request.organizationId,
          request.params.teamId,
          dto.days,
        );
        return success(reply, result);
      },
    );

    authed.post(
      '/teams/:teamId/strava/athletes/:athleteId/sync',
      async (
        request: FastifyRequest<{ Params: { teamId: string; athleteId: string }; Body?: unknown }>,
        reply,
      ) => {
        await requireRole(...MANAGER_ROLES)(request);
        const dto = validate(SyncStravaActivitiesSchema, request.body ?? { days: 365 });
        const result = await service.syncRiderHistory(
          request.organizationId,
          request.params.teamId,
          request.params.athleteId,
          dto.days,
        );
        return success(reply, result);
      },
    );

    authed.get(
      '/teams/:teamId/strava/summary',
      async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
        await requireRole(...MANAGER_ROLES, 'RideLeader')(request);
        const summary = await service.getTeamVolumeSummary(
          request.organizationId,
          request.params.teamId,
        );
        return success(reply, summary);
      },
    );

    authed.delete(
      '/teams/:teamId/strava/athletes/:athleteId',
      async (
        request: FastifyRequest<{ Params: { teamId: string; athleteId: string } }>,
        reply,
      ) => {
        await requireRole('SuperAdmin', 'OrgAdmin', 'TeamAdmin')(request);
        const result = await service.revokeRiderConnection(
          request.organizationId,
          request.params.athleteId,
        );
        return success(reply, result);
      },
    );

    authed.post(
      '/teams/:teamId/strava/weekly-brief',
      async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
        await requireRole(...MANAGER_ROLES)(request);
        const result = await service.publishWeeklyCoachesBrief(
          request.organizationId,
          request.params.teamId,
        );
        return success(reply, result);
      },
    );
  });
}
