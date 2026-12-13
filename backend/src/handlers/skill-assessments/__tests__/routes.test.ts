import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  recordAssessment: vi.fn(),
  listByTeam: vi.fn(),
  listByAthlete: vi.fn(),
  deleteAssessment: vi.fn(),
};

const mockTeamMemberRepo = {
  listByMember: vi.fn(),
};

vi.mock('../../../adapters/skill-assessment-dynamo-repository.js', () => ({
  SkillAssessmentDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(() => mockTeamMemberRepo),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../application/skill-assessment-service.js', () => ({
  SkillAssessmentService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: skillAssessmentRoutes } = await import('../routes.js');

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1', 'x-user-id': 'u1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-user-id': 'rl1', 'x-team-id': 'team-1' };
const athleteHeaders = { 'x-user-role': 'Athlete', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };

describe('SkillAssessment routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockTeamMemberRepo.listByMember.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 'team-1', organizationId: 'org-1', memberId: 'ath-1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(skillAssessmentRoutes);
  });

  it('records assessment for RideLeader+ and blocks Athlete', async () => {
    mockService.recordAssessment.mockResolvedValue({ assessmentId: 'sa-1', averageScore: 3 });

    const ok = await app.inject({
      method: 'POST',
      url: '/teams/team-1/skill-assessments',
      headers: rideLeaderHeaders,
      payload: {
        athleteId: 'ath-1',
        assessedAt: '2027-04-20',
        label: 'Baseline',
        scores: { cornering: 3 },
      },
    });
    expect(ok.statusCode).toBe(201);

    const blocked = await app.inject({
      method: 'POST',
      url: '/teams/team-1/skill-assessments',
      headers: athleteHeaders,
      payload: {
        athleteId: 'ath-1',
        assessedAt: '2027-04-20',
        label: 'Baseline',
        scores: { cornering: 3 },
      },
    });
    expect(blocked.statusCode).toBe(403);
  });

  it('lists assessments by team and athlete and deletes for admin only', async () => {
    mockService.listByTeam.mockResolvedValue({ items: [], cursor: undefined });
    expect((await app.inject({ method: 'GET', url: '/teams/team-1/skill-assessments?limit=5&cursor=x', headers: adminHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/teams/team-1/skill-assessments', headers: adminHeaders })).statusCode).toBe(200);

    mockService.listByAthlete.mockResolvedValue({ items: [], cursor: undefined });
    expect((await app.inject({ method: 'GET', url: '/athletes/ath-1/skill-assessments?limit=5&cursor=x', headers: adminHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/athletes/ath-1/skill-assessments', headers: adminHeaders })).statusCode).toBe(200);

    mockService.deleteAssessment.mockResolvedValue(undefined);
    expect((await app.inject({ method: 'DELETE', url: '/athletes/ath-1/skill-assessments/2027-04-20/sa-1', headers: adminHeaders })).statusCode).toBe(204);
    expect((await app.inject({ method: 'DELETE', url: '/athletes/ath-1/skill-assessments/2027-04-20/sa-1', headers: rideLeaderHeaders })).statusCode).toBe(403);
  });
});
