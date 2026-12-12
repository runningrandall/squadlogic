import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const PetitionEntity = new Entity(
  {
    model: {
      entity: 'petition',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: { type: 'string', required: true },
      petitionId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      athleteId: { type: 'string', required: true },
      athleteName: { type: 'string', required: true },
      petitionType: {
        type: ['ride_group_move', 'category_upgrade', 'category_downgrade'] as const,
        required: true,
      },
      status: {
        type: ['draft', 'submitted', 'approved', 'denied'] as const,
        required: true,
        default: 'draft',
      },
      currentGroupId: { type: 'string', required: false },
      currentGroupName: { type: 'string', required: false },
      requestedGroupId: { type: 'string', required: false },
      requestedGroupName: { type: 'string', required: false },
      currentCategory: { type: 'string', required: false },
      requestedCategory: { type: 'string', required: false },
      rationale: { type: 'string', required: true },
      evidenceSnapshot: { type: 'any', required: true },
      createdBy: { type: 'string', required: true },
      submittedAt: { type: 'string', required: false },
      submittedBy: { type: 'string', required: false },
      decidedAt: { type: 'string', required: false },
      decidedBy: { type: 'string', required: false },
      decisionNotes: { type: 'string', required: false },
      appliedToGroup: { type: 'boolean', required: false, default: false },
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
        pk: { field: 'pk', composite: ['organizationId', 'petitionId'] },
        sk: { field: 'sk', composite: [] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['createdAt', 'petitionId'] },
      },
      byAthlete: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: ['organizationId', 'athleteId'] },
        sk: { field: 'gsi2sk', composite: ['createdAt', 'petitionId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
