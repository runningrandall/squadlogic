import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  listTeamPetitions: vi.fn(),
  createPetition: vi.fn(),
  getPetition: vi.fn(),
  updatePetition: vi.fn(),
  refreshEvidence: vi.fn(),
  submitPetition: vi.fn(),
  decidePetition: vi.fn(),
  reopenPetition: vi.fn(),
  listAthletePetitions: vi.fn(),
};

const mockTeamMemberRepo = {
  listByMember: vi.fn(),
};

vi.mock('../../../adapters/petition-dynamo-repository.js', () => ({
  PetitionDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(() => mockTeamMemberRepo),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-dynamo-repository.js', () => ({
  GroupDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-member-dynamo-repository.js', () => ({
  GroupMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/time-trial-dynamo-repository.js', () => ({
  TimeTrialDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/skill-assessment-dynamo-repository.js', () => ({
  SkillAssessmentDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/rider-activity-dynamo-repository.js', () => ({
  RiderActivityDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../application/petition-service.js', () => ({
  PetitionService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: petitionRoutes } = await import('../routes.js');

const adminHeaders = {
  'x-user-role': 'OrgAdmin',
  'x-organization-id': 'org-1',
  'x-user-id': 'admin-1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-organization-id': 'org-1',
  'x-user-id': 'rl-1',
  'x-team-id': 't1',
};
const athleteHeaders = {
  'x-user-role': 'Athlete',
  'x-organization-id': 'org-1',
  'x-user-id': 'ath-1',
  'x-team-id': 't1',
};

describe('Petition routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockTeamMemberRepo.listByMember.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 't1', organizationId: 'org-1', memberId: 'ath-1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(petitionRoutes);
  });

  it('supports listing, creating, reading, updating, refreshing, submitting, deciding, reopening, and athlete history with RBAC', async () => {
    mockService.listTeamPetitions.mockResolvedValue({ items: [] });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/petitions?status=draft&type=ride_group_move',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/petitions',
          headers: athleteHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.createPetition.mockResolvedValue({ petitionId: 'p1', status: 'draft' });
    // RideLeader can create draft
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions',
          headers: rideLeaderHeaders,
          payload: {
            athleteId: 'ath-1',
            petitionType: 'ride_group_move',
            requestedGroupId: 'grp-1',
            rationale: 'Fast TT',
          },
        })
      ).statusCode,
    ).toBe(201);

    // RideLeader cannot submit immediately
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions',
          headers: rideLeaderHeaders,
          payload: {
            athleteId: 'ath-1',
            petitionType: 'ride_group_move',
            requestedGroupId: 'grp-1',
            rationale: 'Fast TT',
            submitImmediately: true,
          },
        })
      ).statusCode,
    ).toBe(403);

    // Admin can submit immediately
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions',
          headers: adminHeaders,
          payload: {
            athleteId: 'ath-1',
            petitionType: 'category_upgrade',
            requestedCategory: 'JV1 Boys',
            rationale: 'Strong race finishes',
            submitImmediately: true,
          },
        })
      ).statusCode,
    ).toBe(201);

    mockService.getPetition.mockResolvedValue({ petitionId: 'p1' });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/petitions/p1',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.updatePetition.mockResolvedValue({ petitionId: 'p1' });
    expect(
      (
        await app.inject({
          method: 'PATCH',
          url: '/teams/t1/petitions/p1',
          headers: rideLeaderHeaders,
          payload: { rationale: 'Updated rationale', refreshEvidence: true },
        })
      ).statusCode,
    ).toBe(200);

    mockService.refreshEvidence.mockResolvedValue({ petitionId: 'p1' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions/p1/refresh-evidence',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.submitPetition.mockResolvedValue({ petitionId: 'p1', status: 'submitted' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions/p1/submit',
          headers: adminHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions/p1/submit',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.decidePetition.mockResolvedValue({ petitionId: 'p1', status: 'approved' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions/p1/decide',
          headers: adminHeaders,
          payload: { decision: 'approved', decisionNotes: 'Great progress' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions/p1/decide',
          headers: rideLeaderHeaders,
          payload: { decision: 'approved' },
        })
      ).statusCode,
    ).toBe(403);

    mockService.reopenPetition.mockResolvedValue({ petitionId: 'p1', status: 'draft' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions/p1/reopen',
          headers: adminHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/petitions/p1/reopen',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.listAthletePetitions.mockResolvedValue({ items: [] });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/athletes/ath-1/petitions?limit=10&cursor=c1',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/athletes/ath-1/petitions',
          headers: adminHeaders,
        })
      ).statusCode,
    ).toBe(200);
  });
});
