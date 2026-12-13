import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const InvitationReceiptEntity = new Entity(
  {
    model: {
      entity: 'invitationReceipt',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      invitationId: {
        type: 'string',
        required: true,
      },
      userId: {
        type: 'string',
        required: true,
      },
      coachId: {
        type: 'string',
        required: false,
      },
      acceptedAt: {
        type: 'string',
        required: true,
        default: () => new Date().toISOString(),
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
          composite: ['organizationId', 'invitationId'],
        },
        sk: {
          field: 'sk',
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
