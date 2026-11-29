import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const TeamsSyncLogEntity = new Entity(
  {
    model: {
      entity: 'teamsSyncLog',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      syncId: { type: 'string', required: true },
      organizationId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      action: {
        type: ['webhook_post', 'roster_sync', 'offboarding', 'channel_sync'] as const,
        required: true,
      },
      status: {
        type: ['success', 'warning', 'error'] as const,
        required: true,
      },
      summary: { type: 'string', required: true },
      details: { type: 'any', required: false },
      ttl: { type: 'number', required: false },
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
        pk: { field: 'pk', composite: ['organizationId', 'syncId'] },
        sk: { field: 'sk', composite: [] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['createdAt', 'syncId'] },
      },
      allTeamsSyncLogs: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'syncId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
