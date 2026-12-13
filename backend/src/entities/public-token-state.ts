import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const PublicTokenStateEntity = new Entity(
  {
    model: {
      entity: 'publicTokenState',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      stateKey: {
        type: 'string',
        required: true,
      },
      tokenKind: {
        type: ['strava_connect', 'goal_intake'] as const,
        required: true,
      },
      status: {
        type: ['consumed', 'revoked'] as const,
        required: true,
      },
      athleteId: {
        type: 'string',
        required: false,
      },
      revokedBefore: {
        type: 'number',
        required: false,
      },
      ttl: {
        type: 'number',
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
          composite: ['organizationId'],
        },
        sk: {
          field: 'sk',
          composite: ['stateKey'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
