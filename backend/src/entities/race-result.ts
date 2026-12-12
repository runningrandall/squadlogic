import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const RaceResultEntity = new Entity(
  {
    model: {
      entity: 'raceResult',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      raceId: { type: 'string', required: true },
      raceName: { type: 'string', required: true },
      raceDate: { type: 'string', required: true },
      seasonYear: { type: 'number', required: true },
      seriesStage: {
        type: ['region_1', 'region_2', 'region_3', 'region_4', 'state', 'other'] as const,
        required: true,
      },
      athleteId: { type: 'string', required: true },
      athleteName: { type: 'string', required: true },
      category: { type: 'string', required: true },
      status: {
        type: ['finished', 'dns', 'dnf'] as const,
        required: true,
        default: 'finished',
      },
      finishPlace: { type: 'number', required: false },
      categorySize: { type: 'number', required: false },
      callUpPosition: { type: 'number', required: false },
      teamPoints: { type: 'number', required: true, default: 0 },
      totalTimeSeconds: { type: 'number', required: false },
      lapSplitsSeconds: {
        type: 'list',
        items: { type: 'number' },
        required: true,
        default: [],
      },
      source: {
        type: ['manual', 'csv_import', 'lap_tapper'] as const,
        required: true,
        default: 'manual',
      },
      clientMutationId: { type: 'string', required: false },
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
        pk: { field: 'pk', composite: ['organizationId', 'raceId'] },
        sk: { field: 'sk', composite: ['athleteId'] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['raceDate', 'raceId', 'athleteId'] },
      },
      byAthlete: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: ['organizationId', 'athleteId'] },
        sk: { field: 'gsi2sk', composite: ['raceDate', 'raceId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
