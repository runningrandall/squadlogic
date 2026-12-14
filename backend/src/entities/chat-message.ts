import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const ChatMessageEntity = new Entity(
  {
    model: {
      entity: 'chatMessage',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      channelId: {
        type: 'string',
        required: true,
      },
      messageId: {
        type: 'string',
        required: true,
      },
      teamId: {
        type: 'string',
        required: true,
      },
      parentMessageId: {
        type: 'string',
        required: false,
      },
      authorUserId: {
        type: 'string',
        required: true,
      },
      authorName: {
        type: 'string',
        required: true,
      },
      authorRole: {
        type: 'string',
        required: true,
      },
      body: {
        type: 'string',
        required: true,
      },
      originalBody: {
        type: 'string',
        readOnly: true,
        required: true,
      },
      replyCount: {
        type: 'number',
        required: true,
        default: 0,
      },
      reportedCount: {
        type: 'number',
        required: true,
        default: 0,
      },
      deletedAt: {
        type: 'string',
        required: false,
      },
      deletedByUserId: {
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
          composite: ['organizationId', 'channelId'],
        },
        sk: {
          field: 'sk',
          composite: ['messageId'],
        },
      },
      byParent: {
        index: 'gsi1pk-gsi1sk-index',
        pk: {
          field: 'gsi1pk',
          composite: ['organizationId', 'channelId', 'parentMessageId'],
        },
        sk: {
          field: 'gsi1sk',
          composite: ['messageId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
