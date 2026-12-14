import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const ChatReadCursorEntity = new Entity(
  {
    model: {
      entity: 'chatReadCursor',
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
      channelId: {
        type: 'string',
        required: true,
      },
      lastReadAt: {
        type: 'string',
        required: true,
        default: () => new Date().toISOString(),
      },
      lastReadMessageId: {
        type: 'string',
        required: true,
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
          composite: ['channelId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
