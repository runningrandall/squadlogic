import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { WaveConfigDynamoRepository } from '../../adapters/wave-config-dynamo-repository.js';
import { WaveConfigService } from '../../application/wave-config-service.js';
import {
  ORG_DEFAULT_WAVE_TEAM_ID,
  UpdateWaveConfigSchema,
} from '../../domain/wave-config.js';
import { requirePermission } from '../../lib/authorize.js';
import { ValidationError } from '../../lib/errors.js';
import {
  requireOrgContext,
  requireRole,
  requireTeamRole,
} from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

const WAVE_READ_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Athlete',
] as const;

const TEAM_WAVE_ADMIN_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
] as const;

function createWaveConfigService(): WaveConfigService {
  const repository = new WaveConfigDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new WaveConfigService(repository, eventPublisher);
}

export default async function waveConfigRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createWaveConfigService();

  fastify.addHook('preHandler', requireOrgContext());

  // Legacy / org-default wave config read
  fastify.get(
    '/wave-config',
    async (request: FastifyRequest, reply) => {
      const configs = await service.getConfig(request.organizationId);
      return success(reply, configs);
    },
  );

  // Legacy / org-default wave config write (strictly OrgAdmin / SuperAdmin)
  fastify.put(
    '/wave-config/:configId',
    async (
      request: FastifyRequest<{
        Params: { configId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await requireRole('SuperAdmin', 'OrgAdmin')(request);
      const dto = validate(UpdateWaveConfigSchema, request.body);
      const config = await service.updateWave(
        request.organizationId,
        request.params.configId,
        dto,
      );
      return success(reply, config);
    },
  );

  // Canonical team-scoped wave config read (falls back to org default)
  fastify.get<{ Params: { teamId: string } }>(
    '/teams/:teamId/wave-config',
    {
      preHandler: [
        requireTeamRole(...WAVE_READ_ROLES),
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
      const configs = await service.getConfig(
        request.organizationId,
        request.params.teamId,
      );
      return success(reply, configs);
    },
  );

  // Canonical team-scoped wave config write (copy-on-write per-team partition)
  fastify.put<{ Params: { teamId: string; configId: string }; Body: unknown }>(
    '/teams/:teamId/wave-config/:configId',
    {
      preHandler: [
        requireTeamRole(...TEAM_WAVE_ADMIN_ROLES),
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
      if (request.params.teamId === ORG_DEFAULT_WAVE_TEAM_ID) {
        throw new ValidationError(
          'Use PUT /wave-config/:configId to update the organization default wave configuration',
        );
      }
      const dto = validate(UpdateWaveConfigSchema, request.body);
      const config = await service.updateWave(
        request.organizationId,
        request.params.configId,
        dto,
        request.params.teamId,
      );
      return success(reply, config);
    },
  );
}
