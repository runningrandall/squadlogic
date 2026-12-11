import { Entity } from 'electrodb';
import { tableConfig } from '../lib/dynamodb.js';

export const TeamBrandProfileEntity = new Entity(
  {
    model: {
      entity: 'teamBrandProfile',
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
      teamDisplayName: {
        type: 'string',
        required: true,
      },
      tagline: {
        type: 'string',
        required: false,
      },
      logoUrl: {
        type: 'string',
        required: false,
      },
      primaryColor: {
        type: 'string',
        required: true,
        default: '#2563eb',
      },
      accentColor: {
        type: 'string',
        required: true,
        default: '#0f172a',
      },
      tertiaryColor: {
        type: 'string',
        required: true,
        default: '#f8fafc',
      },
      publicSlug: {
        type: 'string',
        required: false,
      },
      publicHubEnabled: {
        type: 'boolean',
        required: true,
        default: false,
      },
      websiteUrl: {
        type: 'string',
        required: false,
      },
      contactEmail: {
        type: 'string',
        required: false,
      },
      raceScheduleNote: {
        type: 'string',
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
        pk: {
          field: 'pk',
          composite: ['organizationId', 'teamId'],
        },
        sk: {
          field: 'sk',
          composite: [],
        },
      },
      byPublicSlug: {
        index: 'gsi1pk-gsi1sk-index',
        pk: {
          field: 'gsi1pk',
          composite: ['publicSlug'],
        },
        sk: {
          field: 'gsi1sk',
          composite: [],
        },
      },
      allTeamBrandProfiles: {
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
