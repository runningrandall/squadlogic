import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { TeamBrandProfileEntity } = await import('../team-brand-profile.js');

describe('TeamBrandProfileEntity', () => {
  it('has correct model metadata', () => {
    const model = TeamBrandProfileEntity.schema.model;
    expect(model.entity).toBe('teamBrandProfile');
    expect(model.service).toBe('squadlogic');
    expect(model.version).toBe('1');
  });

  it('defines all expected attributes and defaults', () => {
    const attrs = TeamBrandProfileEntity.schema.attributes;
    for (const key of [
      'organizationId',
      'teamId',
      'teamDisplayName',
      'tagline',
      'logoUrl',
      'primaryColor',
      'accentColor',
      'tertiaryColor',
      'publicSlug',
      'publicHubEnabled',
      'websiteUrl',
      'contactEmail',
      'raceScheduleNote',
      'createdAt',
      'updatedAt',
    ]) {
      expect(attrs).toHaveProperty(key);
    }

    expect(attrs.primaryColor.default).toBe('#2563eb');
    expect(attrs.accentColor.default).toBe('#0f172a');
    expect(attrs.tertiaryColor.default).toBe('#f8fafc');
    expect(attrs.publicHubEnabled.default).toBe(false);
  });

  it('defines primary, byPublicSlug (gsi1), and allTeamBrandProfiles (gsi2) indexes', () => {
    expect(TeamBrandProfileEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    expect(TeamBrandProfileEntity.schema.indexes.primary.sk.composite).toEqual([]);
    expect(TeamBrandProfileEntity.schema.indexes.byPublicSlug.pk.composite).toEqual([
      'publicSlug',
    ]);
    expect(TeamBrandProfileEntity.schema.indexes.byPublicSlug.sk.composite).toEqual([]);
    expect(TeamBrandProfileEntity.schema.indexes.allTeamBrandProfiles.sk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
  });

  it('generates ISO timestamps for createdAt and updatedAt defaults and setters', () => {
    const { createdAt, updatedAt } = TeamBrandProfileEntity.schema.attributes;
    expect((createdAt.default as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((createdAt.set as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((updatedAt.default as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((updatedAt.set as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
