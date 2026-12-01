import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const AthleteGoalEntity = new Entity(
  {
    model: {
      entity: 'athleteGoal',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: { type: 'string', required: true },
      seasonYear: { type: 'number', required: true },
      athleteId: { type: 'string', required: true },
      teamId: { type: 'string', required: true, default: '' },
      primaryFocus: {
        type: [
          'fun_and_friends',
          'build_skills',
          'finish_races',
          'move_up_group',
          'podium_state',
        ] as const,
        required: true,
      },
      categoryTier: {
        type: ['devo', 'freshman_jvb', 'jva', 'varsity'] as const,
        required: true,
        default: 'freshman_jvb',
      },
      targetEventName: { type: 'string', required: false },
      targetEventDate: { type: 'string', required: false },
      committedDaysPerWeek: { type: 'number', required: true, default: 3 },
      committedHoursPerWeek: { type: 'number', required: true, default: 4 },
      riderStatement: { type: 'string', required: true },
      skillGoal: { type: 'string', required: false },
      coachNotes: { type: 'string', required: false },
      status: {
        type: ['pending_review', 'active', 'achieved', 'revised'] as const,
        required: true,
        default: 'active',
      },
      submittedBy: {
        type: ['coach', 'athlete'] as const,
        required: true,
        default: 'coach',
      },
      targetWeeklyHours: { type: 'number', required: false },
      targetWeeklyMiles: { type: 'number', required: false },
      targetWeeklyElevationFeet: { type: 'number', required: false },
      targetPeakCtl: { type: 'number', required: false },
      baseline: { type: 'any', required: false },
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
        pk: { field: 'pk', composite: ['organizationId', 'seasonYear'] },
        sk: { field: 'sk', composite: ['athleteId'] },
      },
      byAthlete: {
        index: 'gsi1pk-gsi1sk-index',
        pk: { field: 'gsi1pk', composite: ['organizationId', 'athleteId'] },
        sk: { field: 'gsi1sk', composite: ['seasonYear'] },
      },
      allAthleteGoals: {
        index: 'gsi2pk-gsi2sk-index',
        pk: { field: 'gsi2pk', composite: [] },
        sk: { field: 'gsi2sk', composite: ['organizationId', 'seasonYear', 'athleteId'] },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
