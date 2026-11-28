import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const TimeTrialResultEntity = new Entity(
  {
    model: {
      entity: 'timeTrialResult',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: { type: 'string', required: true },
      timeTrialId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      athleteId: { type: 'string', required: true },
      recordedDate: { type: 'string', required: true },
      durationSeconds: { type: 'number', required: true },
      lapsCompleted: { type: 'number', required: true, default: 1 },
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
        sk: { field: 'sk', composite: ['athleteId'] },
      },
      byAthlete: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'athleteId'] },
        sk: { field: 'gsi1sk', composite: ['recordedDate', 'timeTrialId'] },
      },
      allTimeTrialResults: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'timeTrialId', 'athleteId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
