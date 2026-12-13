import Fastify from 'fastify';
import {
  BUILT_IN_LEAGUE_PRESETS,
  ORG_DEFAULT_TEAM_ID,
  getBuiltInLeaguePreset,
} from '../../../domain/league-ruleset.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  listPresets: vi.fn(),
  getEffectiveRuleset: vi.fn(),
  listByOrganization: vi.fn(),
  upsertRuleset: vi.fn(),
  applyPreset: vi.fn(),
  deleteTeamOverride: vi.fn(),
};

vi.mock('../../../adapters/league-ruleset-dynamo-repository.js', () => ({
  LeagueRulesetDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/wave-config-dynamo-repository.js', () => ({
  WaveConfigDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/league-ruleset-service.js', () => ({
  LeagueRulesetService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { default: leagueRulesetRoutes } = await import('../routes.js');

const orgAdminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const teamAdminHeaders = { 'x-user-role': 'TeamAdmin', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };

const samplePreset = getBuiltInLeaguePreset('junior-cx')!;
const sampleRuleset = {
  organizationId: 'org-1',
  teamId: 'team-1',
  ...samplePreset,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('LeagueRuleset routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(leagueRulesetRoutes);
  });

  it('GET /league-rulesets/presets returns curated presets', async () => {
    mockService.listPresets.mockReturnValueOnce([...BUILT_IN_LEAGUE_PRESETS]);
    const res = await app.inject({
      method: 'GET',
      url: '/league-rulesets/presets',
      headers: rideLeaderHeaders,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().presets).toHaveLength(5);
  });

  it('GET /league-rulesets/effective resolves org or team ruleset', async () => {
    mockService.getEffectiveRuleset.mockResolvedValueOnce({
      ruleset: sampleRuleset,
      source: 'team',
    });

    const res = await app.inject({
      method: 'GET',
      url: '/league-rulesets/effective?teamId=team-1',
      headers: rideLeaderHeaders,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().source).toBe('team');
    expect(mockService.getEffectiveRuleset).toHaveBeenCalledWith('org-1', 'team-1');
  });

  it('GET /league-rulesets lists all saved rulesets for the org', async () => {
    mockService.listByOrganization.mockResolvedValueOnce([sampleRuleset]);
    const res = await app.inject({
      method: 'GET',
      url: '/league-rulesets',
      headers: orgAdminHeaders,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().items).toHaveLength(1);
  });

  it('PUT /league-rulesets updates org default for OrgAdmin and blocks TeamAdmin', async () => {
    mockService.upsertRuleset.mockResolvedValueOnce({
      ...sampleRuleset,
      teamId: ORG_DEFAULT_TEAM_ID,
    });

    const ok = await app.inject({
      method: 'PUT',
      url: '/league-rulesets',
      headers: orgAdminHeaders,
      payload: samplePreset,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().source).toBe('organization');

    const forbidden = await app.inject({
      method: 'PUT',
      url: '/league-rulesets',
      headers: teamAdminHeaders,
      payload: samplePreset,
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('PUT /teams/:teamId/league-ruleset updates team override, enforces RBAC and rejects ORG_DEFAULT or <2 leaders', async () => {
    mockService.upsertRuleset.mockResolvedValueOnce(sampleRuleset);

    const ok = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/league-ruleset',
      headers: teamAdminHeaders,
      payload: samplePreset,
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().source).toBe('team');

    const badTeamId = await app.inject({
      method: 'PUT',
      url: `/teams/${ORG_DEFAULT_TEAM_ID}/league-ruleset`,
      headers: orgAdminHeaders,
      payload: samplePreset,
    });
    expect(badTeamId.statusCode).toBe(400);

    const badSafety = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/league-ruleset',
      headers: teamAdminHeaders,
      payload: { ...samplePreset, minLeadersPerGroup: 1 },
    });
    expect(badSafety.statusCode).toBe(400);

    const forbidden = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/league-ruleset',
      headers: rideLeaderHeaders,
      payload: samplePreset,
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('POST apply-preset endpoints work for org and team scopes', async () => {
    mockService.applyPreset.mockResolvedValueOnce({
      ruleset: { ...sampleRuleset, teamId: ORG_DEFAULT_TEAM_ID },
      source: 'organization',
      seededWaveConfigsCount: 2,
    });
    const orgRes = await app.inject({
      method: 'POST',
      url: '/league-rulesets/apply-preset',
      headers: orgAdminHeaders,
      payload: { presetId: 'junior-cx', seedWaveConfigs: true },
    });
    expect(orgRes.statusCode).toBe(200);
    expect(orgRes.json().seededWaveConfigsCount).toBe(2);

    mockService.applyPreset.mockResolvedValueOnce({
      ruleset: sampleRuleset,
      source: 'team',
      seededWaveConfigsCount: 0,
    });
    const teamRes = await app.inject({
      method: 'POST',
      url: '/teams/team-1/league-ruleset/apply-preset',
      headers: teamAdminHeaders,
      payload: { presetId: 'junior-cx' },
    });
    expect(teamRes.statusCode).toBe(200);
    expect(teamRes.json().source).toBe('team');

    const badTeamRes = await app.inject({
      method: 'POST',
      url: `/teams/${ORG_DEFAULT_TEAM_ID}/league-ruleset/apply-preset`,
      headers: orgAdminHeaders,
      payload: { presetId: 'junior-cx' },
    });
    expect(badTeamRes.statusCode).toBe(400);
  });

  it('DELETE /teams/:teamId/league-ruleset removes team override for TeamAdmin and blocks RideLeader', async () => {
    mockService.deleteTeamOverride.mockResolvedValueOnce(undefined);
    const ok = await app.inject({
      method: 'DELETE',
      url: '/teams/team-1/league-ruleset',
      headers: teamAdminHeaders,
    });
    expect(ok.statusCode).toBe(204);
    expect(mockService.deleteTeamOverride).toHaveBeenCalledWith('org-1', 'team-1');

    const forbidden = await app.inject({
      method: 'DELETE',
      url: '/teams/team-1/league-ruleset',
      headers: rideLeaderHeaders,
    });
    expect(forbidden.statusCode).toBe(403);

    // Non-org admins targeting __org_default__ or ORG_DEFAULT get 403; OrgAdmin gets 400
    const teamAdminOrgDefault = await app.inject({
      method: 'DELETE',
      url: '/teams/__org_default__/league-ruleset',
      headers: teamAdminHeaders,
    });
    expect(teamAdminOrgDefault.statusCode).toBe(403);

    const teamAdminOrgDefaultConst = await app.inject({
      method: 'DELETE',
      url: `/teams/${ORG_DEFAULT_TEAM_ID}/league-ruleset`,
      headers: teamAdminHeaders,
    });
    expect(teamAdminOrgDefaultConst.statusCode).toBe(403);

    const orgAdminOrgDefault = await app.inject({
      method: 'DELETE',
      url: '/teams/__org_default__/league-ruleset',
      headers: orgAdminHeaders,
    });
    expect(orgAdminOrgDefault.statusCode).toBe(400);
  });

  it('enforces maxRiderToLeaderRatio [2, 20] and minLeadersPerGroup [2, 6] boundaries', async () => {
    trace("FR-022-AC-4");
    mockService.upsertRuleset.mockResolvedValue(sampleRuleset);

    for (const valid of [
      { ...samplePreset, maxRiderToLeaderRatio: 2, minLeadersPerGroup: 2 },
      { ...samplePreset, maxRiderToLeaderRatio: 20, minLeadersPerGroup: 6 },
    ]) {
      const ok = await app.inject({
        method: 'PUT',
        url: '/teams/team-1/league-ruleset',
        headers: teamAdminHeaders,
        payload: valid,
      });
      expect(ok.statusCode).toBe(200);
    }

    for (const invalid of [
      { ...samplePreset, maxRiderToLeaderRatio: 1 },
      { ...samplePreset, maxRiderToLeaderRatio: 21 },
      { ...samplePreset, maxRiderToLeaderRatio: 4.5 },
      { ...samplePreset, minLeadersPerGroup: 1 },
      { ...samplePreset, minLeadersPerGroup: 7 },
    ]) {
      const bad = await app.inject({
        method: 'PUT',
        url: '/teams/team-1/league-ruleset',
        headers: teamAdminHeaders,
        payload: invalid,
      });
      expect(bad.statusCode).toBe(400);
    }
  });
});
