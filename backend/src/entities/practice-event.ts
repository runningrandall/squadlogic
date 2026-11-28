import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const PracticeEventEntity = new Entity(
  {
    model: {
      entity: 'practiceEvent',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      eventId: { type: 'string', required: true },
      organizationId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      type: {
        type: ['practice', 'skills', 'time_trial', 'trail_work', 'race', 'social'] as const,
        required: true,
        default: 'practice',
      },
      title: { type: 'string', required: true },
      startsAt: { type: 'string', required: true },
      endsAt: { type: 'string', required: true },
      locationName: { type: 'string', required: true },
      trailheadUrl: { type: 'string', required: false },
      trailSyncBooked: { type: 'boolean', required: true, default: false },
      weatherStatus: {
        type: ['scheduled', 'modified', 'cancelled'] as const,
        required: true,
        default: 'scheduled',
      },
      weatherNote: { type: 'string', required: false },
      sessionPlan: { type: 'any', required: false },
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
        pk: { field: 'pk', composite: ['organizationId', 'eventId'] },
        sk: { field: 'sk', composite: [] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['startsAt', 'eventId'] },
      },
      allPracticeEvents: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'eventId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
