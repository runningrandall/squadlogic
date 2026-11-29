import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const TimeTrialEntity = new Entity(
  {
    model: {
      entity: 'timeTrial',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      timeTrialId: { type: 'string', required: true },
      organizationId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      name: { type: 'string', required: true },
      courseName: { type: 'string', required: true },
      date: { type: 'string', required: true },
      laps: { type: 'number', required: true, default: 1 },
      distanceMiles: { type: 'number', required: false },
      notes: { type: 'string', required: false },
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
        pk: { field: 'pk', composite: ['organizationId', 'timeTrialId'] },
        sk: { field: 'sk', composite: [] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['date', 'timeTrialId'] },
      },
      allTimeTrials: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'timeTrialId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
