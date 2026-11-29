import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const IncidentEntity = new Entity(
  {
    model: {
      entity: 'incident',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      incidentId: { type: 'string', required: true },
      organizationId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      eventId: { type: 'string', required: false },
      athleteId: { type: 'string', required: true },
      occurredAt: { type: 'string', required: true },
      severity: {
        type: ['minor', 'moderate', 'severe'] as const,
        required: true,
      },
      description: { type: 'string', required: true },
      actionTaken: { type: 'string', required: true },
      pitzoneFiled: { type: 'boolean', required: true, default: false },
      reportedBy: { type: 'string', required: true },
      clientMutationId: { type: 'string', required: false },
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
        pk: { field: 'pk', composite: ['organizationId', 'incidentId'] },
        sk: { field: 'sk', composite: [] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['occurredAt', 'incidentId'] },
      },
      allIncidents: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'incidentId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
