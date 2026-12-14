import type { FastifyInstance, FastifyRequest } from 'fastify';
import { DeviceTokenDynamoRepository } from '../../adapters/device-token-dynamo-repository.js';
import { ExpoPushAdapter } from '../../adapters/expo-push-adapter.js';
import { UserTeamAccessDynamoRepository } from '../../adapters/user-team-access-dynamo-repository.js';
import { PushNotificationService } from '../../application/push-notification-service.js';
import {
  RegisterDeviceSchema,
  UpdateNotificationPreferencesSchema,
} from '../../domain/push-notification.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

export interface DeviceRoutesOptions {
  service?: PushNotificationService;
}

function createPushNotificationService(): PushNotificationService {
  return new PushNotificationService(
    new DeviceTokenDynamoRepository(),
    new UserTeamAccessDynamoRepository(),
    new ExpoPushAdapter(),
  );
}

export default async function deviceRoutes(
  fastify: FastifyInstance,
  options: DeviceRoutesOptions = {},
): Promise<void> {
  const service = options.service ?? createPushNotificationService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get('/me/devices', async (request: FastifyRequest, reply) => {
    const items = await service.listDevices(request.organizationId, request.userId);
    return success(reply, { items });
  });

  fastify.post(
    '/me/devices',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(RegisterDeviceSchema, request.body);
      const device = await service.registerDevice(
        request.organizationId,
        request.userId,
        dto,
      );
      return created(reply, device);
    },
  );

  fastify.delete(
    '/me/devices/:deviceId',
    async (
      request: FastifyRequest<{ Params: { deviceId: string } }>,
      reply,
    ) => {
      const deviceId = request.params.deviceId.trim();
      if (!deviceId) {
        throw new ValidationError('deviceId is required');
      }
      await service.deleteDevice(request.organizationId, request.userId, deviceId);
      return noContent(reply);
    },
  );

  fastify.get(
    '/me/notification-preferences',
    async (request: FastifyRequest, reply) => {
      const preferences = await service.getPreferences(
        request.organizationId,
        request.userId,
      );
      return success(reply, preferences);
    },
  );

  fastify.put(
    '/me/notification-preferences',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(UpdateNotificationPreferencesSchema, request.body);
      const preferences = await service.updatePreferences(
        request.organizationId,
        request.userId,
        dto,
      );
      return success(reply, preferences);
    },
  );
}
