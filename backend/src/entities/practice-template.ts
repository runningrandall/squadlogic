import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const PracticeTemplateEntity = new Entity(
  {
    model: {
      entity: 'practiceTemplate',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: { type: 'string', required: true },
      templateId: { type: 'string', required: true },
      title: { type: 'string', required: true },
      category: {
        type: [
          'skills_fundamentals',
          'climbing_shifting',
          'descending_braking',
          'cornering_switchbacks',
          'race_prep',
          'endurance_trail',
          'trail_work',
        ] as const,
        required: true,
      },
      skillLevel: {
        type: ['all', 'beginner', 'intermediate', 'advanced'] as const,
        required: true,
        default: 'all',
      },
      durationMinutes: { type: 'number', required: true },
      summary: { type: 'string', required: true },
      equipmentNeeded: {
        type: 'list',
        items: { type: 'string' },
        required: true,
        default: () => [],
      },
      drills: { type: 'any', required: true },
      safetyNotes: { type: 'string', required: false },
      createdBy: { type: 'string', required: true },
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
        pk: { field: 'pk', composite: ['organizationId', 'templateId'] },
        sk: { field: 'sk', composite: [] },
      },
      byOrganization: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId'] },
        sk: { field: 'gsi1sk', composite: ['category', 'templateId'] },
      },
      allPracticeTemplates: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'templateId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
