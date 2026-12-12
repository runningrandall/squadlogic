import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  checkEligibility: vi.fn(),
};

vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/obligation-dynamo-repository.js', () => ({
  ObligationDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/league-ruleset-dynamo-repository.js', () => ({
  LeagueRulesetDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/race-eligibility-service.js', () => ({
  RaceEligibilityService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: raceEligibilityRoutes } = await import('../routes.js');

describe('RaceEligibility routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(raceEligibilityRoutes);
  });

  it('checks race eligibility for org-scoped requests', async () => {
    mockService.checkEligibility.mockResolvedValueOnce({
      seasonYear: 2027,
      summary: { total: 1, eligible: 1, actionNeeded: 0, unmatched: 0 },
      results: {},
    });

    const res = await app.inject({
      method: 'POST',
      url: '/race-eligibility/check',
      headers: { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1' },
      payload: {
        seasonYear: 2027,
        athletes: [{ firstName: 'John', lastName: 'Adams' }],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(mockService.checkEligibility).toHaveBeenCalledWith('org-1', {
      seasonYear: 2027,
      athletes: [{ firstName: 'John', lastName: 'Adams' }],
    });
  });
});
