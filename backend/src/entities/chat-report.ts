import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const ChatReportEntity = new Entity(
  {
    model: {
      entity: 'chatReport',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      teamId: {
        type: 'string',
        required: true,
      },
      reportId: {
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
      reporterUserId: {
        type: 'string',
        required: true,
      },
      reason: {
        type: 'string',
        required: true,
      },
      status: {
        type: ['open', 'reviewed', 'dismissed'] as const,
        required: true,
        default: 'open',
      },
      reviewedByUserId: {
        type: 'string',
        required: false,
      },
      reviewedAt: {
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
          composite: ['organizationId', 'teamId'],
        },
        sk: {
          field: 'sk',
          composite: ['reportId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
