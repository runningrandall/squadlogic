import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const InvitationEntity = new Entity(
  {
    model: {
      entity: 'invitation',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      invitationId: {
        type: 'string',
        required: true,
      },
      organizationId: {
        type: 'string',
        required: true,
      },
      organizationName: {
        type: 'string',
        required: true,
      },
      teamId: {
        type: 'string',
        required: false,
      },
      teamName: {
        type: 'string',
        required: false,
      },
      orgRole: {
        type: ['OrgAdmin', 'OrgManager', 'OrgUser'] as const,
        required: false,
      },
      teamAssignments: {
        type: 'list',
        items: {
          type: 'map',
          properties: {
            teamId: {
              type: 'string',
              required: true,
            },
            teamName: {
              type: 'string',
              required: true,
            },
            role: {
              type: ['TeamAdmin', 'TeamManager', 'RideLeader', 'TeamUser'] as const,
              required: true,
            },
          },
        },
        required: false,
      },
      familyRole: {
        type: ['Parent', 'Athlete'] as const,
        required: false,
      },
      linkedAthleteIds: {
        type: 'list',
        items: {
          type: 'string',
        },
        required: false,
      },
      email: {
        type: 'string',
        required: false,
      },
      code: {
        type: 'string',
        required: true,
      },
      role: {
        type: [
          'OrgAdmin',
          'OrgManager',
          'OrgUser',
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
        type: ['pending', 'accepted', 'revoked', 'expired'] as const,
        required: true,
        default: 'pending',
      },
      maxUses: {
        type: 'number',
        required: true,
        default: 1,
      },
      useCount: {
        type: 'number',
        required: true,
        default: 0,
      },
      invitedByUserId: {
        type: 'string',
        required: true,
      },
      expiresAt: {
        type: 'string',
        required: true,
      },
      acceptedByUserId: {
        type: 'string',
        required: false,
      },
      acceptedAt: {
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
          composite: ['invitationId'],
        },
      },
      byCode: {
        index: 'gsi1pk-gsi1sk-index',
        pk: {
          field: 'gsi1pk',
          composite: ['code'],
        },
        sk: {
          field: 'gsi1sk',
          composite: ['invitationId'],
        },
      },
      byEmail: {
        index: 'gsi2pk-gsi2sk-index',
        pk: {
          field: 'gsi2pk',
          composite: ['email'],
        },
        sk: {
          field: 'gsi2sk',
          composite: ['invitationId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
