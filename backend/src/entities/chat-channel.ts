import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const ChatChannelEntity = new Entity(
  {
    model: {
      entity: 'chatChannel',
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
      channelId: {
        type: 'string',
        required: true,
      },
      type: {
        type: ['announcements', 'general', 'ride_group', 'supervised'] as const,
        required: true,
      },
      name: {
        type: 'string',
        required: true,
      },
      description: {
        type: 'string',
        required: false,
      },
      groupId: {
        type: 'string',
        required: false,
      },
      athleteId: {
        type: 'string',
        required: false,
      },
      participantUserIds: {
        type: 'list',
        items: {
          type: 'string',
        },
        required: false,
      },
      lastMessageAt: {
        type: 'string',
        required: false,
      },
      createdByUserId: {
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
