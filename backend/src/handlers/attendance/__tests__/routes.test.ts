import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  getEvent: vi.fn(),
  syncBatch: vi.fn(),
  listByEvent: vi.fn(),
  getTrailheadPack: vi.fn(),
  listByAthlete: vi.fn(),
};
const mockTeamMemberRepo = {
  listByMember: vi.fn(),
  listByTeam: vi.fn(),
};

vi.mock('../../../adapters/attendance-dynamo-repository.js', () => ({ AttendanceDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/practice-event-dynamo-repository.js', () => ({ PracticeEventDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/group-dynamo-repository.js', () => ({ GroupDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/group-member-dynamo-repository.js', () => ({ GroupMemberDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({ AthleteDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(() => mockTeamMemberRepo),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({ EventBridgePublisher: vi.fn() }));
vi.mock('../../../application/attendance-service.js', () => ({
  AttendanceService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: attendanceRoutes } = await import('../routes.js');

const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-user-id': 'rl-1', 'x-team-id': 'team-1' };
const athleteHeaders = { 'x-user-role': 'Athlete', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };

describe('Attendance routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockService.getEvent.mockResolvedValue({ eventId: 'ev-1', teamId: 'team-1' });
    mockTeamMemberRepo.listByMember.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 'team-1', organizationId: 'org-1', memberId: 'a1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(attendanceRoutes);
  });

  it('allows RideLeader to sync batch and fetch trailhead-pack, blocks Athlete', async () => {
    mockService.syncBatch.mockResolvedValue({ synced: 1, skipped: 0, items: [] });
    expect(
      (await app.inject({
        method: 'POST',
        url: '/events/ev-1/attendance/batch',
        headers: rideLeaderHeaders,
        payload: { records: [{ athleteId: 'a1', abcdePassed: true, clientMutationId: 'm1' }] },
      })).statusCode,
    ).toBe(200);

    expect(
      (await app.inject({
        method: 'POST',
        url: '/events/ev-1/attendance/batch',
        headers: athleteHeaders,
        payload: { records: [{ athleteId: 'a1', abcdePassed: true, clientMutationId: 'm1' }] },
      })).statusCode,
    ).toBe(403);

    mockService.getTrailheadPack.mockResolvedValue({ event: { eventId: 'ev-1' }, riders: [] });
    expect((await app.inject({ method: 'GET', url: '/events/ev-1/trailhead-pack', headers: rideLeaderHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/events/ev-1/trailhead-pack', headers: athleteHeaders })).statusCode).toBe(403);

    mockService.listByEvent.mockResolvedValue([]);
    expect((await app.inject({ method: 'GET', url: '/events/ev-1/attendance', headers: athleteHeaders })).statusCode).toBe(200);

    mockService.listByAthlete.mockResolvedValue([]);
    expect((await app.inject({ method: 'GET', url: '/athletes/a1/attendance', headers: athleteHeaders })).statusCode).toBe(200);
  });
});
