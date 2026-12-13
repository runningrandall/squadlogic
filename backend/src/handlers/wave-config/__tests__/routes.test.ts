import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  getConfig: vi.fn(),
  updateWave: vi.fn(),
  seedDefaults: vi.fn(),
};

vi.mock('../../../adapters/wave-config-dynamo-repository.js', () => ({
  WaveConfigDynamoRepository: vi.fn(),
}));

vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));

vi.mock('../../../application/wave-config-service.js', () => ({
  WaveConfigService: vi.fn(() => mockService),
}));

vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: waveConfigRoutes } = await import('../routes.js');

const sampleConfig = {
  configId: 'w1',
  organizationId: 'org-123',
  teamId: '__org_default__',
  waveName: 'Wave 1 - HS',
  entries: [{ categoryName: 'JV B Boys', stageTime: '07:40', startTime: '08:00', laps: 2 }],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const adminHeaders = { 'x-user-role': 'SuperAdmin', 'x-organization-id': 'org-123' };

describe('Wave config routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    const teamAuthService = new TeamAuthorizationService({
      listByUser: vi.fn(async (_orgId: string, userId: string) => {
        if (userId === 'team-a-admin') {
          return [
            {
              organizationId: 'org-123',
              userId,
              teamId: 'team-a',
              role: 'TeamAdmin' as const,
              status: 'active' as const,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ];
        }
        if (userId === 'team-a-rider') {
          return [
            {
              organizationId: 'org-123',
              userId,
              teamId: 'team-a',
              role: 'RideLeader' as const,
              status: 'active' as const,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ];
        }
        return [];
      }),
      listByTeam: vi.fn(),
      getByUserAndTeam: vi.fn(),
      upsert: vi.fn(),
      softRevoke: vi.fn(),
    });

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });
    await app.register(waveConfigRoutes);
  });

  it('requires organization context on all wave-config routes', async () => {
    trace("FR-008-AC-7");
    const res = await app.inject({
      method: 'GET',
      url: '/wave-config',
      headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': '' },
    });
    expect(res.statusCode).toBe(403);
  });

  describe('GET /wave-config', () => {
    it('returns org-scoped wave configs', async () => {
      mockService.getConfig.mockResolvedValue([sampleConfig]);
      const res = await app.inject({ method: 'GET', url: '/wave-config', headers: adminHeaders });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toHaveLength(1);
      expect(mockService.getConfig).toHaveBeenCalledWith('org-123');
    });

    it('returns empty when none exist', async () => {
      mockService.getConfig.mockResolvedValue([]);
      const res = await app.inject({ method: 'GET', url: '/wave-config', headers: adminHeaders });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual([]);
    });
  });

  describe('PUT /wave-config/:configId', () => {
    it('updates org default with SuperAdmin or OrgAdmin and rejects TeamAdmin/Athlete with 403', async () => {
      trace("FR-008-AC-3", "FR-008-AC-7");
      mockService.updateWave.mockResolvedValue(sampleConfig);
      const res = await app.inject({
        method: 'PUT',
        url: '/wave-config/w1',
        headers: adminHeaders,
        payload: { waveName: 'Updated' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockService.updateWave).toHaveBeenCalledWith('org-123', 'w1', { waveName: 'Updated' });

      const orgAdminRes = await app.inject({
        method: 'PUT',
        url: '/wave-config/w1',
        headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-123' },
        payload: { waveName: 'Test' },
      });
      expect(orgAdminRes.statusCode).toBe(200);

      const teamAdminRes = await app.inject({
        method: 'PUT',
        url: '/wave-config/w1',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'team-a-admin', 'x-organization-id': 'org-123' },
        payload: { waveName: 'Blocked' },
      });
      expect(teamAdminRes.statusCode).toBe(403);

      const athleteRes = await app.inject({
        method: 'PUT',
        url: '/wave-config/w1',
        headers: { 'x-user-role': 'Athlete', 'x-organization-id': 'org-123' },
        payload: { waveName: 'Test' },
      });
      expect(athleteRes.statusCode).toBe(403);
    });
  });

  describe('Team-scoped /teams/:teamId/wave-config routes', () => {
    it('reads team-scoped wave config for authorized members and rejects unauthorized teams with 403', async () => {
      trace("FR-008-AC-7");
      mockService.getConfig.mockResolvedValue([{ ...sampleConfig, teamId: 'team-a' }]);

      const allowed = await app.inject({
        method: 'GET',
        url: '/teams/team-a/wave-config',
        headers: { 'x-user-role': 'RideLeader', 'x-user-id': 'team-a-rider', 'x-organization-id': 'org-123' },
      });
      expect(allowed.statusCode).toBe(200);
      expect(mockService.getConfig).toHaveBeenCalledWith('org-123', 'team-a');

      const crossTeam = await app.inject({
        method: 'GET',
        url: '/teams/team-b/wave-config',
        headers: { 'x-user-role': 'RideLeader', 'x-user-id': 'team-a-rider', 'x-organization-id': 'org-123' },
      });
      expect(crossTeam.statusCode).toBe(403);
    });

    it('allows TeamAdmin on own team to update team wave config, blocks other teams/non-admins, and blocks __org_default__ sentinel', async () => {
      trace("FR-008-AC-7");
      mockService.updateWave.mockResolvedValue({ ...sampleConfig, teamId: 'team-a', waveName: 'Custom' });

      const ok = await app.inject({
        method: 'PUT',
        url: '/teams/team-a/wave-config/w1',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'team-a-admin', 'x-organization-id': 'org-123' },
        payload: { waveName: 'Custom' },
      });
      expect(ok.statusCode).toBe(200);
      expect(mockService.updateWave).toHaveBeenCalledWith(
        'org-123',
        'w1',
        { waveName: 'Custom' },
        'team-a',
      );

      // Cross-team write -> 403
      const crossTeam = await app.inject({
        method: 'PUT',
        url: '/teams/team-b/wave-config/w1',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'team-a-admin', 'x-organization-id': 'org-123' },
        payload: { waveName: 'Hijack' },
      });
      expect(crossTeam.statusCode).toBe(403);

      // Non-admin RideLeader on own team -> 403
      const nonAdmin = await app.inject({
        method: 'PUT',
        url: '/teams/team-a/wave-config/w1',
        headers: { 'x-user-role': 'RideLeader', 'x-user-id': 'team-a-rider', 'x-organization-id': 'org-123' },
        payload: { waveName: 'Nope' },
      });
      expect(nonAdmin.statusCode).toBe(403);

      // OrgAdmin attempting to use sentinel teamId in team route -> 400
      const sentinel = await app.inject({
        method: 'PUT',
        url: '/teams/__org_default__/wave-config/w1',
        headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-123' },
        payload: { waveName: 'Org Default' },
      });
      expect(sentinel.statusCode).toBe(400);
    });
  });
});
