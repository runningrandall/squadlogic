import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const CalendarTokenEntity = new Entity(
  {
    model: {
      entity: 'calendarToken',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      calendarToken: {
        type: 'string',
        required: true,
      },
      organizationId: {
        type: 'string',
        required: true,
      },
      teamId: {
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
          composite: ['calendarToken'],
        },
        sk: {
          field: 'sk',
          composite: [],
        },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: {
          field: 'gsi1pk',
          composite: ['organizationId', 'teamId'],
        },
        sk: {
          field: 'gsi1sk',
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
