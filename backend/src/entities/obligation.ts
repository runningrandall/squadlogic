import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const ObligationEntity = new Entity(
  {
    model: {
      entity: 'obligation',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      seasonYear: {
        type: 'number',
        required: true,
      },
      athleteId: {
        type: 'string',
        required: true,
      },
      teamId: {
        type: 'string',
        required: false,
        default: '',
      },
      pitzoneVerified: {
        type: 'boolean',
        required: true,
        default: false,
      },
      trailWorkHours: {
        type: 'number',
        required: true,
        default: 0,
      },
      teamShiftsCompleted: {
        type: 'number',
        required: true,
        default: 0,
      },
      leagueShiftsCompleted: {
        type: 'number',
        required: true,
        default: 0,
      },
      notes: {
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
          composite: ['organizationId', 'seasonYear'],
        },
        sk: {
          field: 'sk',
          composite: ['athleteId'],
        },
      },
      byAthlete: {
        index: 'gsi1pk-gsi1sk-index',
        pk: {
          field: 'gsi1pk',
          composite: ['organizationId', 'athleteId'],
        },
        sk: {
          field: 'gsi1sk',
          composite: ['seasonYear'],
        },
      },
      allObligations: {
        index: 'gsi2pk-gsi2sk-index',
        pk: {
          field: 'gsi2pk',
          composite: [],
        },
        sk: {
          field: 'gsi2sk',
          composite: ['organizationId', 'seasonYear', 'athleteId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
