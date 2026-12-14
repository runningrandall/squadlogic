import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const DeviceTokenEntity = new Entity(
  {
    model: {
      entity: 'deviceToken',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      userId: {
        type: 'string',
        required: true,
      },
      deviceId: {
        type: 'string',
        required: true,
      },
      platform: {
        type: ['ios', 'android', 'web'] as const,
        required: true,
      },
      provider: {
        type: ['expo', 'apns', 'fcm'] as const,
        required: true,
      },
      pushToken: {
        type: 'string',
        required: true,
      },
      enabled: {
        type: 'boolean',
        required: true,
        default: true,
      },
      disabledReason: {
        type: 'string',
        required: false,
      },
      createdAt: {
        type: 'string',
        readOnly: true,
        required: true,
        default: () => new Date().toISOString(),
        set: () => new Date().toISOString(),
      },
      updatedAt: {
        type: 'string',
        watch: '*',
        required: true,
        default: () => new Date().toISOString(),
        set: () => new Date().toISOString(),
      },
    },
    indexes: {
      primary: {
        pk: {
          field: 'pk',
          composite: ['organizationId', 'userId'],
        },
        sk: {
          field: 'sk',
          composite: ['deviceId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
