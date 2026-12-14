import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const NotificationPreferenceEntity = new Entity(
  {
    model: {
      entity: 'notificationPreference',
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
      weatherAlerts: {
        type: 'boolean',
        required: true,
        default: true,
      },
      practiceChanges: {
        type: 'boolean',
        required: true,
        default: true,
      },
      urgentAnnouncements: {
        type: 'boolean',
        required: true,
        default: true,
      },
      chatMessages: {
        type: 'boolean',
        required: true,
        default: true,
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
          composite: [],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
