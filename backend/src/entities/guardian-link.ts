import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const GuardianLinkEntity = new Entity(
  {
    model: {
      entity: 'guardianLink',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      parentUserId: {
        type: 'string',
        required: true,
      },
      athleteId: {
        type: 'string',
        required: true,
      },
      relationship: {
        type: ['parent', 'guardian'] as const,
        required: true,
        default: 'parent',
      },
      status: {
        type: ['active', 'revoked'] as const,
        required: true,
        default: 'active',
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
          composite: ['organizationId', 'parentUserId'],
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
          composite: ['parentUserId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
