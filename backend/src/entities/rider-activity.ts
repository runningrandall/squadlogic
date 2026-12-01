import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const RiderActivityEntity = new Entity(
  {
    model: {
      entity: 'riderActivity',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: { type: 'string', required: true },
      athleteId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      externalId: { type: 'string', required: true },
      activityDate: { type: 'string', required: true },
      sportType: { type: 'string', required: true },
      distanceMeters: { type: 'number', required: true },
      elevationGainMeters: { type: 'number', required: true },
      movingTimeSeconds: { type: 'number', required: true },
      elapsedTimeSeconds: { type: 'number', required: false },
      averageHeartrate: { type: 'number', required: false },
      maxHeartrate: { type: 'number', required: false },
      averageWatts: { type: 'number', required: false },
      sufferScore: { type: 'number', required: false },
      trainingLoad: { type: 'number', required: false },
      loadSource: {
        type: ['suffer_score', 'heart_rate', 'duration_climbing'] as const,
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
        pk: { field: 'pk', composite: ['organizationId', 'athleteId'] },
        sk: { field: 'sk', composite: ['activityDate', 'externalId'] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['activityDate', 'athleteId'] },
      },
      allRiderActivities: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'athleteId', 'externalId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
