import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const AttendanceEntity = new Entity(
  {
    model: {
      entity: 'attendance',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: { type: 'string', required: true },
      eventId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      athleteId: { type: 'string', required: true },
      eventDate: { type: 'string', required: true },
      groupId: { type: 'string', required: false },
      abcdePassed: { type: 'boolean', required: true, default: false },
      checkedInAt: { type: 'string', required: false },
      checkedOutAt: { type: 'string', required: false },
      checkedInBy: { type: 'string', required: true },
      clientMutationId: { type: 'string', required: true },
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
        pk: { field: 'pk', composite: ['organizationId', 'eventId'] },
        sk: { field: 'sk', composite: ['athleteId'] },
      },
      byAthlete: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'athleteId'] },
        sk: { field: 'gsi1sk', composite: ['eventDate', 'eventId'] },
      },
      allAttendance: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'eventId', 'athleteId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
