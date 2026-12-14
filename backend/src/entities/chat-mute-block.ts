import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const ChatMuteBlockEntity = new Entity(
  {
    model: {
      entity: 'chatMuteBlock',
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
      kind: {
        type: ['mute_channel', 'block_user'] as const,
        required: true,
      },
      targetId: {
        type: 'string',
        required: true,
      },
      createdAt: {
        type: 'string',
        readOnly: true,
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
          composite: ['kind', 'targetId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
