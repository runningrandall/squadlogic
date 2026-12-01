import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const SkillAssessmentEntity = new Entity(
  {
    model: {
      entity: 'skillAssessment',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      assessmentId: { type: 'string', required: true },
      organizationId: { type: 'string', required: true },
      teamId: { type: 'string', required: true },
      athleteId: { type: 'string', required: true },
      assessedAt: { type: 'string', required: true },
      label: { type: 'string', required: true },
      scores: { type: 'any', required: true },
      averageScore: { type: 'number', required: true },
      assessedBy: { type: 'string', required: true },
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
        pk: { field: 'pk', composite: ['organizationId', 'athleteId'] },
        sk: { field: 'sk', composite: ['assessedAt', 'assessmentId'] },
      },
      byTeam: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'teamId'] },
        sk: { field: 'gsi1sk', composite: ['assessedAt', 'athleteId'] },
      },
      allSkillAssessments: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'assessmentId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
