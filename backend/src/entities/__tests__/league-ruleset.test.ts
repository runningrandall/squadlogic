import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { LeagueRulesetEntity } = await import('../league-ruleset.js');

describe('LeagueRulesetEntity', () => {
  it('has correct model metadata', () => {
    const model = LeagueRulesetEntity.schema.model;
    expect(model.entity).toBe('leagueRuleset');
    expect(model.service).toBe('squadlogic');
    expect(model.version).toBe('1');
  });

  it('defines all expected attributes and defaults', () => {
    const attrs = LeagueRulesetEntity.schema.attributes;
    for (const key of [
      'organizationId',
      'teamId',
      'presetId',
      'leagueName',
      'sportDiscipline',
      'registrationSystemLabel',
      'requireRegistrationVerified',
      'requiredTrailWorkHours',
      'requiredTeamShifts',
      'requiredLeagueShifts',
      'maxRiderToLeaderRatio',
      'minLeadersPerGroup',
      'categoryLadder',
      'seriesStages',
      'defaultWaveTemplates',
      'scoringRules',
      'createdAt',
      'updatedAt',
    ]) {
      expect(attrs).toHaveProperty(key);
    }

    expect(attrs.sportDiscipline.default).toBe('mtb_nica');
    expect(attrs.registrationSystemLabel.default).toBe('PitZone');
    expect(attrs.requireRegistrationVerified.default).toBe(true);
    expect(attrs.requiredTrailWorkHours.default).toBe(3);
    expect(attrs.requiredTeamShifts.default).toBe(1);
    expect(attrs.requiredLeagueShifts.default).toBe(1);
    expect(attrs.maxRiderToLeaderRatio.default).toBe(6);
    expect(attrs.minLeadersPerGroup.default).toBe(2);
  });

  it('defines primary (pk: organizationId, sk: teamId) and GSI2 indexes without scans', () => {
    expect(LeagueRulesetEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
    ]);
    expect(LeagueRulesetEntity.schema.indexes.primary.sk.composite).toEqual([
      'teamId',
    ]);
    expect(
      LeagueRulesetEntity.schema.indexes.allLeagueRulesets.pk.composite,
    ).toEqual([]);
    expect(
      LeagueRulesetEntity.schema.indexes.allLeagueRulesets.sk.composite,
    ).toEqual(['organizationId', 'teamId']);
  });

  it('generates ISO timestamps for createdAt and updatedAt defaults and setters', () => {
    const { createdAt, updatedAt } = LeagueRulesetEntity.schema.attributes;
    expect((createdAt.default as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((createdAt.set as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((updatedAt.default as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect((updatedAt.set as () => string)()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});
