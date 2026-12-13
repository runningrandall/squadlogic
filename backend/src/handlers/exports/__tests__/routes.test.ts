import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockSheetsService = {
  exportSchedule: vi.fn(),
};
const mockRaceSessionRepo = {
  set: vi.fn(),
  get: vi.fn(),
};

vi.mock('../../../adapters/google-sheets-adapter.js', () => ({
  GoogleSheetsAdapter: vi.fn(),
  GoogleSheetsAuthError: class extends Error { statusCode = 401; },
}));

vi.mock('../../../adapters/race-session-dynamo-repository.js', () => ({
  RaceSessionDynamoRepository: vi.fn(() => mockRaceSessionRepo),
}));

vi.mock('../../../application/sheets-export-service.js', () => ({
  SheetsExportService: vi.fn(() => mockSheetsService),
}));

vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(), eventBridgeClient: {},
}));

const { default: exportRoutes } = await import('../routes.js');

const headers = { 'x-user-role': 'SuperAdmin', 'x-organization-id': 'org-123' };

const sampleSchedule = {
  teamName: 'Brighton', eventName: 'Test', eventDate: '2026-08-02',
  totalAthletes: 1, waves: [],
};
const sampleSession = {
  metadata: {
    eventId: '411620',
    eventName: 'Test',
    eventDate: '2026-08-02',
    eventDates: ['2026-08-02'],
    eventLocation: 'UT',
    sourceUrl: '',
    teams: ['Brighton'],
  },
  participants: [],
  categorySchedule: {},
};

describe('Export routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockRaceSessionRepo.get.mockResolvedValue(null);

    const teamAuthService = new TeamAuthorizationService({
      listByUser: vi.fn(async (_orgId: string, userId: string) => {
        if (userId === 'user-a') {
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
        if (userId === 'user-b') {
          return [
            {
              organizationId: 'org-123',
              userId,
              teamId: 'team-b',
              role: 'TeamAdmin' as const,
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
    await app.register(exportRoutes);
  });

  describe('POST /teams/:teamId/race-events/:eventId/export/sheets', () => {
    it('exports when caller is authorized and session belongs to teamId, returns 403 for unauthorized callers and 404 for cross-team session', async () => {
      trace("FR-017-AC-2");
      mockRaceSessionRepo.get.mockImplementation(async (_org: string, teamId: string, eventId: string) =>
        teamId === 'team-a' && eventId === '411620' ? sampleSession : null,
      );
      mockSheetsService.exportSchedule.mockResolvedValue('https://docs.google.com/spreadsheets/d/abc');

      // Authorized team-a caller -> 200
      const ok = await app.inject({
        method: 'POST',
        url: '/teams/team-a/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'user-a', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule },
      });
      expect(ok.statusCode).toBe(200);
      expect(ok.json().spreadsheetUrl).toContain('google.com');

      // Unauthorized team-b caller hitting /teams/team-a/... -> 403
      const forbidden = await app.inject({
        method: 'POST',
        url: '/teams/team-a/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'user-b', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule },
      });
      expect(forbidden.statusCode).toBe(403);

      // Authorized team-b caller hitting /teams/team-b/... for team-a's eventId -> 404
      const notFound = await app.inject({
        method: 'POST',
        url: '/teams/team-b/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'user-b', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule },
      });
      expect(notFound.statusCode).toBe(404);

      // Mismatched body.teamId -> 403
      const mismatched = await app.inject({
        method: 'POST',
        url: '/teams/team-a/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'user-a', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule, teamId: 'team-b' },
      });
      expect(mismatched.statusCode).toBe(403);
    });
  });

  describe('POST /race-events/:eventId/export/sheets', () => {
    it('rejects missing organization context or unauthorized callers with 403', async () => {
      trace("FR-017-AC-2");
      const noOrg = await app.inject({
        method: 'POST',
        url: '/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': '' },
        payload: { schedule: sampleSchedule },
      });
      expect(noOrg.statusCode).toBe(403);

      const noTeam = await app.inject({
        method: 'POST',
        url: '/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'no-teams', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule },
      });
      expect(noTeam.statusCode).toBe(403);

      const wrongExplicitTeam = await app.inject({
        method: 'POST',
        url: '/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'user-a', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule, teamId: 'team-b' },
      });
      expect(wrongExplicitTeam.statusCode).toBe(403);
    });

    it('validates session ownership on legacy route when team-scoped caller or explicit teamId is provided', async () => {
      mockRaceSessionRepo.get.mockResolvedValueOnce(null);
      const missingSession = await app.inject({
        method: 'POST',
        url: '/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'user-a', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule },
      });
      expect(missingSession.statusCode).toBe(404);

      mockRaceSessionRepo.get.mockResolvedValueOnce(sampleSession);
      mockSheetsService.exportSchedule.mockResolvedValueOnce('https://docs.google.com/spreadsheets/d/team-a');
      const okExplicit = await app.inject({
        method: 'POST',
        url: '/race-events/411620/export/sheets',
        headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'user-a', 'x-organization-id': 'org-123' },
        payload: { schedule: sampleSchedule, teamId: 'team-a' },
      });
      expect(okExplicit.statusCode).toBe(200);
    });

    it('returns spreadsheet URL on success', async () => {
      mockSheetsService.exportSchedule.mockResolvedValue('https://docs.google.com/spreadsheets/d/abc');
      const res = await app.inject({
        method: 'POST', url: '/race-events/411620/export/sheets', headers,
        payload: { schedule: sampleSchedule },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().spreadsheetUrl).toContain('google.com');
    });

    it('returns 400 when schedule missing', async () => {
      const res = await app.inject({
        method: 'POST', url: '/race-events/411620/export/sheets', headers,
        payload: {},
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 401 on auth error', async () => {
      const authError = new Error('Auth failed');
      authError.name = 'GoogleSheetsAuthError';
      mockSheetsService.exportSchedule.mockRejectedValue(authError);
      const res = await app.inject({
        method: 'POST', url: '/race-events/411620/export/sheets', headers,
        payload: { schedule: sampleSchedule },
      });
      expect(res.statusCode).toBe(401);
    });

    it('re-throws unexpected errors', async () => {
      mockSheetsService.exportSchedule.mockRejectedValue(new Error('Network timeout'));
      const res = await app.inject({
        method: 'POST', url: '/race-events/411620/export/sheets', headers,
        payload: { schedule: sampleSchedule },
      });
      expect(res.statusCode).toBe(500);
    });
  });
});
