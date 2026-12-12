import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const LeagueRulesetEntity = new Entity(
  {
    model: {
      entity: 'leagueRuleset',
      version: '1',
      service: 'squadlogic',
    },
    attributes: {
      organizationId: {
        type: 'string',
        required: true,
      },
      teamId: {
        type: 'string',
        required: true,
      },
      presetId: {
        type: 'string',
        required: false,
      },
      leagueName: {
        type: 'string',
        required: true,
      },
      sportDiscipline: {
        type: ['mtb_nica', 'cyclocross', 'gravel', 'road', 'other'] as const,
        required: true,
        default: 'mtb_nica',
      },
      registrationSystemLabel: {
        type: 'string',
        required: true,
        default: 'PitZone',
      },
      requireRegistrationVerified: {
        type: 'boolean',
        required: true,
        default: true,
      },
      requiredTrailWorkHours: {
        type: 'number',
        required: true,
        default: 3,
      },
      requiredTeamShifts: {
        type: 'number',
        required: true,
        default: 1,
      },
      requiredLeagueShifts: {
        type: 'number',
        required: true,
        default: 1,
      },
      maxRiderToLeaderRatio: {
        type: 'number',
        required: true,
        default: 6,
      },
      minLeadersPerGroup: {
        type: 'number',
        required: true,
        default: 2,
      },
      categoryLadder: {
        type: 'any',
        required: true,
      },
      seriesStages: {
        type: 'any',
        required: true,
      },
      defaultWaveTemplates: {
        type: 'any',
        required: true,
      },
      scoringRules: {
        type: 'any',
        required: true,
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
        pk: {
          field: 'pk',
          composite: ['organizationId'],
        },
        sk: {
          field: 'sk',
          composite: ['teamId'],
        },
      },
      allLeagueRulesets: {
        index: 'gsi2pk-gsi2sk-index',
        pk: {
          field: 'gsi2pk',
          composite: [],
        },
        sk: {
          field: 'gsi2sk',
          composite: ['organizationId', 'teamId'],
        },
      },
    },
  },
  {
    table: tableConfig.table,
    client: tableConfig.client,
  },
);
