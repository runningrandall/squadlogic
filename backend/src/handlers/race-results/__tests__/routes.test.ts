import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  getTeamSeasonOverview: vi.fn(),
  upsertResult: vi.fn(),
  importResultsCsv: vi.fn(),
  syncLapTapperBatch: vi.fn(),
  deleteResult: vi.fn(),
  getAthleteRaceHistoryWithCorrelation: vi.fn(),
};

const mockTeamMemberRepo = {
  listByMember: vi.fn(),
  listByTeam: vi.fn(),
};

vi.mock('../../../adapters/race-result-dynamo-repository.js', () => ({
  RaceResultDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(() => mockTeamMemberRepo),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/rider-activity-dynamo-repository.js', () => ({
  RiderActivityDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/race-result-service.js', () => ({
  RaceResultService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: raceResultRoutes } = await import('../routes.js');

const managerHeaders = { 'x-user-role': 'TeamManager', 'x-organization-id': 'org-1', 'x-team-id': 't1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-team-id': 't1' };
const athleteHeaders = { 'x-user-role': 'Athlete', 'x-organization-id': 'org-1', 'x-team-id': 't1' };

describe('RaceResult routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockTeamMemberRepo.listByMember.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 't1', organizationId: 'org-1', memberId: 'a1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(raceResultRoutes);
  });

  it('handles GET /teams/:teamId/race-results with optional filters and RBAC', async () => {
    mockService.getTeamSeasonOverview.mockResolvedValueOnce({ teamId: 't1', races: [] });
    const res = await app.inject({
      method: 'GET',
      url: '/teams/t1/race-results?seasonYear=2026&raceId=r1',
      headers: rideLeaderHeaders,
    });
    expect(res.statusCode).toBe(200);
    expect(mockService.getTeamSeasonOverview).toHaveBeenCalledWith('org-1', 't1', {
      seasonYear: 2026,
      raceId: 'r1',
    });

    mockService.getTeamSeasonOverview.mockResolvedValueOnce({ teamId: 't1', races: [] });
    const resNoParams = await app.inject({
      method: 'GET',
      url: '/teams/t1/race-results',
      headers: rideLeaderHeaders,
    });
    expect(resNoParams.statusCode).toBe(200);
    expect(mockService.getTeamSeasonOverview).toHaveBeenCalledWith('org-1', 't1', {
      seasonYear: undefined,
      raceId: undefined,
    });

    const badYear = await app.inject({
      method: 'GET',
      url: '/teams/t1/race-results?seasonYear=abc',
      headers: rideLeaderHeaders,
    });
    expect(badYear.statusCode).toBe(400);

    const forbidden = await app.inject({
      method: 'GET',
      url: '/teams/t1/race-results',
      headers: athleteHeaders,
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('handles POST upsert, CSV import, lap-tapper sync, DELETE, and athlete history', async () => {
    mockService.upsertResult.mockResolvedValueOnce({ raceId: 'r1', athleteId: 'a1' });
    const postRes = await app.inject({
      method: 'POST',
      url: '/teams/t1/race-results',
      headers: managerHeaders,
      payload: {
        raceId: 'r1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        athleteId: 'a1',
        category: 'JV A Girls',
        teamPoints: 525,
      },
    });
    expect(postRes.statusCode).toBe(201);

    const rideLeaderBlocked = await app.inject({
      method: 'POST',
      url: '/teams/t1/race-results',
      headers: rideLeaderHeaders,
      payload: {},
    });
    expect(rideLeaderBlocked.statusCode).toBe(403);

    mockService.importResultsCsv.mockResolvedValueOnce({ imported: 2, unmatchedRows: [], errors: [] });
    const csvRes = await app.inject({
      method: 'POST',
      url: '/teams/t1/race-results/import-csv',
      headers: managerHeaders,
      payload: {
        raceId: 'r1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        csvText: 'athleteName,category\nMaya Jensen,JV A Girls',
      },
    });
    expect(csvRes.statusCode).toBe(200);

    mockService.syncLapTapperBatch.mockResolvedValueOnce({ raceId: 'r1', synced: 1, skipped: 0, results: [] });
    const syncRes = await app.inject({
      method: 'POST',
      url: '/teams/t1/race-results/lap-tapper/sync',
      headers: rideLeaderHeaders,
      payload: {
        raceId: 'r1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        laps: [
          {
            athleteId: 'a1',
            lapSplitsSeconds: [720],
            clientMutationId: 'mut-1',
          },
        ],
      },
    });
    expect(syncRes.statusCode).toBe(200);

    mockService.deleteResult.mockResolvedValueOnce(undefined);
    const delRes = await app.inject({
      method: 'DELETE',
      url: '/teams/t1/race-results/r1/a1',
      headers: managerHeaders,
    });
    expect(delRes.statusCode).toBe(204);

    mockService.getAthleteRaceHistoryWithCorrelation.mockResolvedValueOnce({
      athlete: { athleteId: 'a1' },
      races: [],
    });
    const historyRes = await app.inject({
      method: 'GET',
      url: '/athletes/a1/race-results?seasonYear=2026',
      headers: rideLeaderHeaders,
    });
    expect(historyRes.statusCode).toBe(200);
    expect(mockService.getAthleteRaceHistoryWithCorrelation).toHaveBeenCalledWith('org-1', 'a1', 2026);
  });
});
