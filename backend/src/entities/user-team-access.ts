import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const UserTeamAccessEntity = new Entity(
  {
    model: {
      entity: 'userTeamAccess',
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
      teamId: {
        type: 'string',
        required: true,
      },
      role: {
        type: [
          'TeamAdmin',
          'TeamManager',
          'RideLeader',
          'TeamUser',
          'Parent',
          'Athlete',
        ] as const,
        required: true,
      },
      status: {
        type: ['active', 'revoked'] as const,
        required: true,
        default: 'active',
      },
      linkedCoachId: {
        type: 'string',
        required: false,
      },
      revokedAt: {
        type: 'string',
        required: false,
      },
      revokedByUserId: {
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
          composite: ['organizationId'],
        },
        sk: {
          field: 'sk',
          composite: ['userId', 'teamId'],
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
          composite: ['userId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
