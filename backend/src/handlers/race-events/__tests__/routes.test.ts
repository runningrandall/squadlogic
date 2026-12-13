import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockCallUpListService = {
  importCallUpList: vi.fn(),
  getTeamList: vi.fn(),
};

const mockWaveConfigService = { getConfig: vi.fn(), updateWave: vi.fn(), seedDefaults: vi.fn() };
const mockScheduleService = { generateSchedule: vi.fn() };
const mockLogisticsService = { calculateDefaults: vi.fn(), enrichSchedule: vi.fn() };
const mockPdfService = {
  generatePdf: vi.fn(),
  generateSchedulePdf: vi.fn(),
  generateRosterPdf: vi.fn(),
  generatePocketPdf: vi.fn(),
  generateFilename: vi.fn(),
};
const mockBrandingService = { getBranding: vi.fn(), createOrUpdateBranding: vi.fn(), getDefaults: vi.fn() };
const mockRaceSessionRepo = {
  set: vi.fn().mockResolvedValue(undefined),
  get: vi.fn().mockResolvedValue(null),
};
const mockRateLimiter = {
  enforce: vi.fn().mockResolvedValue(undefined),
};
const mockTeamBrandProfileRepo = {
  getByTeam: vi.fn().mockResolvedValue(null),
  getByPublicSlug: vi.fn().mockResolvedValue(null),
  upsert: vi.fn(),
  updateLogoUrl: vi.fn(),
};
const mockTeamRepo = {
  create: vi.fn(),
  getById: vi.fn(),
  listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
  update: vi.fn(),
  delete: vi.fn(),
};

vi.mock('../../../adapters/callup-list-parser-adapter.js', () => ({ CallUpListParserAdapter: vi.fn() }));
vi.mock('../../../adapters/dynamo-rate-limiter-adapter.js', () => ({
  DynamoRateLimiterAdapter: vi.fn(() => mockRateLimiter),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({ EventBridgePublisher: vi.fn() }));
vi.mock('../../../adapters/pdfkit-export-renderer.js', () => ({ PdfKitExportRenderer: vi.fn() }));
vi.mock('../../../adapters/race-session-dynamo-repository.js', () => ({
  RaceSessionDynamoRepository: vi.fn(() => mockRaceSessionRepo),
}));
vi.mock('../../../adapters/team-brand-profile-dynamo-repository.js', () => ({
  TeamBrandProfileDynamoRepository: vi.fn(() => mockTeamBrandProfileRepo),
}));
vi.mock('../../../adapters/team-branding-dynamo-repository.js', () => ({ TeamBrandingDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/team-dynamo-repository.js', () => ({
  TeamDynamoRepository: vi.fn(() => mockTeamRepo),
}));
vi.mock('../../../adapters/wave-config-dynamo-repository.js', () => ({ WaveConfigDynamoRepository: vi.fn() }));

vi.mock('../../../application/callup-list-service.js', () => ({
  CallUpListService: vi.fn(() => mockCallUpListService),
}));
vi.mock('../../../application/wave-config-service.js', () => ({
  WaveConfigService: vi.fn(() => mockWaveConfigService),
}));
vi.mock('../../../application/wave-schedule-service.js', () => ({
  WaveScheduleService: vi.fn(() => mockScheduleService),
}));
vi.mock('../../../application/logistics-service.js', () => ({
  LogisticsService: vi.fn(() => mockLogisticsService),
}));
vi.mock('../../../application/pdf-export-service.js', () => ({
  PdfExportService: vi.fn(() => mockPdfService),
}));
vi.mock('../../../application/team-branding-service.js', () => ({
  TeamBrandingService: vi.fn(() => mockBrandingService),
}));

vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
  dynamoClient: {},
  TABLE_NAME: 'TestTable',
}));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: raceEventRoutes } = await import('../routes.js');

const headers = { 'x-user-role': 'SuperAdmin', 'x-organization-id': 'org-123' };
const orgBHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-999' };

const sampleParticipants = [
  { firstName: 'J', lastName: 'D', team: 'Team A', category: 'V Boys', bibNumber: '1', callUpNumber: '1' },
];
const sampleCategorySchedule = { 'V Boys': { date: '2026-08-02', stageTime: '08:00', startTime: '08:15' } };
const sampleSchedule = {
  teamName: 'Team A', eventName: 'Test Event', eventDate: '2026-08-02',
  totalAthletes: 1, waves: [],
};

function sampleImportResult(eventId: string) {
  return {
    metadata: {
      eventName: 'Test Event', eventDate: '2026-08-02', eventDates: ['2026-08-02'], eventLocation: 'Test, UT',
      eventId, sourceUrl: '', teams: ['Team A'],
    },
    participants: sampleParticipants,
    categorySchedule: sampleCategorySchedule,
  };
}

describe('Race event routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockRaceSessionRepo.set.mockResolvedValue(undefined);
    mockRaceSessionRepo.get.mockResolvedValue(null);
    mockRateLimiter.enforce.mockResolvedValue(undefined);
    mockTeamBrandProfileRepo.getByTeam.mockResolvedValue(null);
    mockTeamRepo.listByOrganization.mockResolvedValue({ items: [] });

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(raceEventRoutes);
  });

  describe('Organization context & cross-tenant isolation', () => {
    it('rejects requests without organization context with 403', async () => {
      trace("FR-015-AC-1");
      const res = await app.inject({
        method: 'GET',
        url: '/race-events/evt-1/teams',
        headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': '' },
      });
      expect(res.statusCode).toBe(403);
    });

    it('prevents Org B from reading Org A imported race session', async () => {
      trace("FR-015-AC-1");
      mockCallUpListService.importCallUpList.mockResolvedValue(sampleImportResult('shared-evt'));

      const importRes = await app.inject({
        method: 'POST',
        url: '/race-events/import/callup',
        headers,
        payload: { fileData: Buffer.from('fake xlsx').toString('base64') },
      });
      expect(importRes.statusCode).toBe(200);
      expect(mockRaceSessionRepo.set).toHaveBeenCalledWith(
        'org-123',
        '__org__',
        'shared-evt',
        expect.objectContaining({ participants: sampleParticipants }),
      );

      // Org B attempts to read Org A's eventId — must not hit Org A's in-memory cache or DynamoDB session
      const teamsRes = await app.inject({
        method: 'GET',
        url: '/race-events/shared-evt/teams',
        headers: orgBHeaders,
      });
      expect(teamsRes.statusCode).toBe(400);
      expect(mockRaceSessionRepo.get).toHaveBeenCalledWith('org-999', '__org__', 'shared-evt');

      const scheduleRes = await app.inject({
        method: 'POST',
        url: '/race-events/shared-evt/schedule',
        headers: orgBHeaders,
        payload: { teamName: 'Team A' },
      });
      expect(scheduleRes.statusCode).toBe(400);

      const exportRes = await app.inject({
        method: 'POST',
        url: '/race-events/shared-evt/export/pdf',
        headers: orgBHeaders,
        payload: { teamName: 'Team A' },
      });
      expect(exportRes.statusCode).toBe(400);
    });

    it('falls back to org-scoped RaceSession repository on cold cache', async () => {
      mockRaceSessionRepo.get.mockResolvedValueOnce(sampleImportResult('cold-evt'));
      mockCallUpListService.getTeamList.mockReturnValue([{ name: 'Team A', count: 1 }]);

      const res = await app.inject({
        method: 'GET',
        url: '/race-events/cold-evt/teams',
        headers,
      });
      expect(res.statusCode).toBe(200);
      expect(mockRaceSessionRepo.get).toHaveBeenCalledWith('org-123', '__org__', 'cold-evt');
      expect(res.json().teams).toEqual([{ name: 'Team A', count: 1 }]);
    });
  });

  describe('POST /race-events/import/callup', () => {
    it('imports a call-up list upload and returns metadata', async () => {
      mockCallUpListService.importCallUpList.mockResolvedValue(sampleImportResult('evt-1'));

      const res = await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: { fileData: Buffer.from('fake xlsx').toString('base64') },
      });

      expect(res.statusCode).toBe(200);
      expect(res.json().eventId).toBe('evt-1');
      expect(res.json().teams).toEqual(['Team A']);
      expect(res.json().participantCount).toBe(1);
    });

    it('passes decoded buffer and overrides through to the service', async () => {
      mockCallUpListService.importCallUpList.mockResolvedValue(sampleImportResult('evt-2'));

      await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: {
          fileData: Buffer.from('fake xlsx').toString('base64'),
          eventName: 'UTAH HS MTB', eventLocation: 'Beaver County, UT',
        },
      });

      expect(mockCallUpListService.importCallUpList).toHaveBeenCalledWith(
        expect.any(Buffer),
        { eventName: 'UTAH HS MTB', eventLocation: 'Beaver County, UT' },
      );
    });

    it('returns 400 when fileData is missing', async () => {
      const res = await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers, payload: {},
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when fileData is empty', async () => {
      const res = await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: { fileData: '' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('propagates parser errors (e.g. malformed workbook) as an error response', async () => {
      mockCallUpListService.importCallUpList.mockRejectedValue(
        new Error('No categories found in the call-up list. Check the file format.'),
      );

      const res = await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: { fileData: Buffer.from('garbage').toString('base64') },
      });
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
    });

    it('checks the rate limit keyed by request IP before importing', async () => {
      mockCallUpListService.importCallUpList.mockResolvedValue(sampleImportResult('evt-3'));

      await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: { fileData: Buffer.from('fake xlsx').toString('base64') },
      });

      expect(mockRateLimiter.enforce).toHaveBeenCalledWith(
        expect.any(String),
        100,
        300,
      );
    });

    it('returns 429 and skips the import when the rate limit is exceeded', async () => {
      const { TooManyRequestsError } = await import('../../../lib/errors.js');
      mockRateLimiter.enforce.mockRejectedValueOnce(new TooManyRequestsError());

      const res = await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: { fileData: Buffer.from('fake xlsx').toString('base64') },
      });

      expect(res.statusCode).toBe(429);
      expect(mockCallUpListService.importCallUpList).not.toHaveBeenCalled();
    });
  });

  async function importAndGetEventId(eventId = '2') {
    mockCallUpListService.importCallUpList.mockResolvedValue(sampleImportResult(eventId));
    await app.inject({
      method: 'POST', url: '/race-events/import/callup', headers,
      payload: { fileData: Buffer.from('fake xlsx').toString('base64') },
    });
    return eventId;
  }

  describe('GET /race-events/:eventId/teams', () => {
    it('returns 400 when event not imported', async () => {
      const res = await app.inject({
        method: 'GET', url: '/race-events/999/teams', headers,
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns teams when event is imported', async () => {
      const eventId = await importAndGetEventId();
      mockCallUpListService.getTeamList.mockReturnValue([{ name: 'Team A', count: 1 }]);
      const res = await app.inject({
        method: 'GET', url: `/race-events/${eventId}/teams`, headers,
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().teams).toHaveLength(1);
    });
  });

  describe('POST /race-events/:eventId/schedule', () => {
    it('returns 400 when event not imported', async () => {
      const res = await app.inject({
        method: 'POST', url: '/race-events/999/schedule', headers,
        payload: { teamName: 'Test' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when teamName missing', async () => {
      const eventId = await importAndGetEventId('1');
      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/schedule`, headers, payload: {},
      });
      expect(res.statusCode).toBe(400);
    });

    it('generates and returns enriched schedule, using categorySchedule from the import', async () => {
      const eventId = await importAndGetEventId('3');
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/schedule`, headers,
        payload: { teamName: 'Team A' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockScheduleService.generateSchedule).toHaveBeenCalledWith(
        'Team A', sampleParticipants, [], sampleCategorySchedule, 'Test Event', '2026-08-02', ['2026-08-02'],
      );
    });

    it('passes the whole race field to generateSchedule, not just the requested team\'s riders', async () => {
      const multiTeamImport = sampleImportResult('multi-1');
      multiTeamImport.participants = [
        ...sampleParticipants,
        { firstName: 'K', lastName: 'M', team: 'Team B', category: 'V Boys', bibNumber: '2', callUpNumber: '2' },
      ];
      multiTeamImport.metadata.teams = ['Team A', 'Team B'];
      mockCallUpListService.importCallUpList.mockResolvedValue(multiTeamImport);
      await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: { fileData: Buffer.from('fake xlsx').toString('base64') },
      });

      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);

      await app.inject({
        method: 'POST', url: '/race-events/multi-1/schedule', headers,
        payload: { teamName: 'Team A' },
      });

      expect(mockScheduleService.generateSchedule).toHaveBeenCalledWith(
        'Team A', multiTeamImport.participants, [], sampleCategorySchedule, 'Test Event', '2026-08-02', ['2026-08-02'],
      );
    });
  });

  describe('POST /race-events/:eventId/export/pdf', () => {
    it('returns 400 when event not imported', async () => {
      const res = await app.inject({
        method: 'POST', url: '/race-events/999/export/pdf', headers,
        payload: { teamName: 'Test' },
      });
      expect(res.statusCode).toBe(400);
    });

    it('prefers TeamBrandProfile when explicit teamId is provided', async () => {
      const eventId = await importAndGetEventId('brand-explicit');
      mockTeamBrandProfileRepo.getByTeam.mockResolvedValueOnce({
        organizationId: 'org-123',
        teamId: 'team-42',
        teamDisplayName: 'Lehi MTB White Label',
        primaryColor: '#1d4ed8',
        tertiaryColor: '#f8fafc',
        logoUrl: 'https://s3/lehi.png',
      });
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 test'));
      mockPdfService.generateFilename.mockReturnValue('Lehi_MTB_White_Label_2026-08-02_schedule.pdf');

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
        payload: { teamName: 'Team A', teamId: 'team-42' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockTeamBrandProfileRepo.getByTeam).toHaveBeenCalledWith('org-123', 'team-42');
      expect(mockBrandingService.getBranding).not.toHaveBeenCalled();
      expect(mockPdfService.generateSchedulePdf).toHaveBeenCalledWith(
        sampleSchedule,
        {
          teamDisplayName: 'Lehi MTB White Label',
          primaryColor: '#1d4ed8',
          tertiaryColor: '#f8fafc',
          logoUrl: 'https://s3/lehi.png',
        },
        'Test, UT',
      );
    });

    it('resolves TeamBrandProfile by matching org team name when teamId is omitted', async () => {
      const eventId = await importAndGetEventId('brand-matched');
      mockTeamRepo.listByOrganization.mockResolvedValueOnce({
        items: [{ teamId: 'team-7', name: 'team a' }],
      });
      mockTeamBrandProfileRepo.getByTeam.mockResolvedValueOnce({
        organizationId: 'org-123',
        teamId: 'team-7',
        teamDisplayName: 'Matched Team Brand',
        primaryColor: '#112233',
        tertiaryColor: '#ddeeff',
        logoUrl: null,
      });
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 test'));
      mockPdfService.generateFilename.mockReturnValue('Matched_Team_Brand_2026-08-02_schedule.pdf');

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
        payload: { teamName: 'Team A' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockTeamBrandProfileRepo.getByTeam).toHaveBeenCalledWith('org-123', 'team-7');
      expect(mockPdfService.generateSchedulePdf).toHaveBeenCalledWith(
        sampleSchedule,
        expect.objectContaining({ teamDisplayName: 'Matched Team Brand' }),
        'Test, UT',
      );
    });

    it('falls back to org-scoped TeamBranding when no TeamBrandProfile matches', async () => {
      const eventId = await importAndGetEventId('5');
      mockBrandingService.getBranding.mockResolvedValue({
        teamDisplayName: 'Team A', primaryColor: '#000', tertiaryColor: '#FFF', logoUrl: null,
      });
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 test'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_2026-08-02_schedule.pdf');

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
        payload: { teamName: 'Team A' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('application/pdf');
      expect(mockBrandingService.getBranding).toHaveBeenCalledWith('org-123');
    });

    it('generates PDF without branding (uses teamName as filename fallback)', async () => {
      const eventId = await importAndGetEventId('6');
      mockBrandingService.getBranding.mockResolvedValue(null);
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 test'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_2026-08-02_schedule.pdf');

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
        payload: { teamName: 'Team A' },
      });
      expect(res.statusCode).toBe(200);
    });

    it('generates a schedule on the fly when no cached schedule exists (skips the /schedule step)', async () => {
      const eventId = await importAndGetEventId('7');
      mockBrandingService.getBranding.mockResolvedValue(null);
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 test'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_schedule.pdf');

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
        payload: { teamName: 'Team A' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockScheduleService.generateSchedule).toHaveBeenCalledWith(
        'Team A', sampleParticipants, [], sampleCategorySchedule, 'Test Event', '2026-08-02', ['2026-08-02'],
      );
    });

    it('passes the whole race field to generateSchedule on the on-the-fly path too', async () => {
      const multiTeamImport = sampleImportResult('multi-2');
      multiTeamImport.participants = [
        ...sampleParticipants,
        { firstName: 'K', lastName: 'M', team: 'Team B', category: 'V Boys', bibNumber: '2', callUpNumber: '2' },
      ];
      multiTeamImport.metadata.teams = ['Team A', 'Team B'];
      mockCallUpListService.importCallUpList.mockResolvedValue(multiTeamImport);
      await app.inject({
        method: 'POST', url: '/race-events/import/callup', headers,
        payload: { fileData: Buffer.from('fake xlsx').toString('base64') },
      });

      mockBrandingService.getBranding.mockResolvedValue(null);
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 test'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_schedule.pdf');

      await app.inject({
        method: 'POST', url: '/race-events/multi-2/export/pdf', headers,
        payload: { teamName: 'Team A' },
      });

      expect(mockScheduleService.generateSchedule).toHaveBeenCalledWith(
        'Team A', multiTeamImport.participants, [], sampleCategorySchedule, 'Test Event', '2026-08-02', ['2026-08-02'],
      );
    });

    it('re-reads WaveConfig instead of reusing an expired cached schedule', async () => {
      const eventId = await importAndGetEventId('10');
      mockBrandingService.getBranding.mockResolvedValue(null);
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 test'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_schedule.pdf');

      const realNow = Date.now();
      try {
        await app.inject({
          method: 'POST', url: `/race-events/${eventId}/schedule`, headers,
          payload: { teamName: 'Team A' },
        });
        expect(mockScheduleService.generateSchedule).toHaveBeenCalledTimes(1);

        vi.setSystemTime(realNow + 6 * 60 * 1000);

        const res = await app.inject({
          method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
          payload: { teamName: 'Team A' },
        });
        expect(res.statusCode).toBe(200);
        expect(mockScheduleService.generateSchedule).toHaveBeenCalledTimes(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it('dispatches to generateRosterPdf when variant is "roster"', async () => {
      const eventId = await importAndGetEventId('8');
      mockBrandingService.getBranding.mockResolvedValue(null);
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateRosterPdf.mockResolvedValue(Buffer.from('%PDF-1.4 roster'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_2026-08-02_roster.pdf');

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
        payload: { teamName: 'Team A', variant: 'roster' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockPdfService.generateRosterPdf).toHaveBeenCalled();
      expect(mockPdfService.generateSchedulePdf).not.toHaveBeenCalled();
      expect(mockPdfService.generateFilename).toHaveBeenCalledWith('Team A', '2026-08-02', 'roster');
    });

    it('dispatches to generatePocketPdf when variant is "pocket"', async () => {
      const eventId = await importAndGetEventId('9');
      mockBrandingService.getBranding.mockResolvedValue(null);
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generatePocketPdf.mockResolvedValue(Buffer.from('%PDF-1.4 pocket'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_2026-08-02_pocket.pdf');

      const res = await app.inject({
        method: 'POST', url: `/race-events/${eventId}/export/pdf`, headers,
        payload: { teamName: 'Team A', variant: 'pocket' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockPdfService.generatePocketPdf).toHaveBeenCalled();
      expect(mockPdfService.generateSchedulePdf).not.toHaveBeenCalled();
      expect(mockPdfService.generateFilename).toHaveBeenCalledWith('Team A', '2026-08-02', 'pocket');
    });
  });

  describe('Team-scoped Race Day endpoints (/teams/:teamId/race-events/*)', () => {
    let teamApp: ReturnType<typeof Fastify>;

    const teamAHeaders = {
      'x-user-role': 'TeamAdmin',
      'x-user-id': 'user-a',
      'x-organization-id': 'org-123',
    };
    const teamBHeaders = {
      'x-user-role': 'TeamAdmin',
      'x-user-id': 'user-b',
      'x-organization-id': 'org-123',
    };
    const athleteHeaders = {
      'x-user-role': 'Athlete',
      'x-user-id': 'athlete-a',
      'x-organization-id': 'org-123',
    };

    beforeEach(async () => {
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
          if (userId === 'athlete-a') {
            return [
              {
                organizationId: 'org-123',
                userId,
                teamId: 'team-a',
                role: 'RideLeader' as const,
                status: 'revoked' as const,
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

      teamApp = Fastify();
      await teamApp.register(errorHandlerPlugin);
      await teamApp.register(authPlugin, { teamAuthorizationService: teamAuthService });
      await teamApp.register(raceEventRoutes);
    });

    it('returns 403 for unauthorized callers and 404 when authorized team-b requests team-a session', async () => {
      trace("FR-017-AC-2");
      mockCallUpListService.importCallUpList.mockResolvedValueOnce(sampleImportResult('evt-isolated'));

      const importA = await teamApp.inject({
        method: 'POST',
        url: '/teams/team-a/race-events/import/callup',
        headers: teamAHeaders,
        payload: { fileData: Buffer.from('xlsx-a').toString('base64') },
      });
      expect(importA.statusCode).toBe(200);
      expect(mockRaceSessionRepo.set).toHaveBeenCalledWith(
        'org-123',
        'team-a',
        'evt-isolated',
        expect.anything(),
      );

      // Unauthorized team-b caller trying to access /teams/team-a/* -> 403 Forbidden
      expect(
        (
          await teamApp.inject({
            method: 'GET',
            url: '/teams/team-a/race-events/evt-isolated/teams',
            headers: teamBHeaders,
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await teamApp.inject({
            method: 'POST',
            url: '/teams/team-a/race-events/evt-isolated/schedule',
            headers: teamBHeaders,
            payload: { teamName: 'Team A' },
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (
          await teamApp.inject({
            method: 'POST',
            url: '/teams/team-a/race-events/evt-isolated/export/pdf',
            headers: teamBHeaders,
            payload: { teamName: 'Team A' },
          })
        ).statusCode,
      ).toBe(403);

      // Authorized team-b caller querying team-a's eventId under /teams/team-b/* -> 404 Not Found
      expect(
        (
          await teamApp.inject({
            method: 'GET',
            url: '/teams/team-b/race-events/evt-isolated/teams',
            headers: teamBHeaders,
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await teamApp.inject({
            method: 'POST',
            url: '/teams/team-b/race-events/evt-isolated/schedule',
            headers: teamBHeaders,
            payload: { teamName: 'Team A' },
          })
        ).statusCode,
      ).toBe(404);
      expect(
        (
          await teamApp.inject({
            method: 'POST',
            url: '/teams/team-b/race-events/evt-isolated/export/pdf',
            headers: teamBHeaders,
            payload: { teamName: 'Team A' },
          })
        ).statusCode,
      ).toBe(404);

      // Mismatched body.teamId on team-a export/pdf -> 403 Forbidden
      expect(
        (
          await teamApp.inject({
            method: 'POST',
            url: '/teams/team-a/race-events/evt-isolated/export/pdf',
            headers: teamAHeaders,
            payload: { teamName: 'Team A', teamId: 'team-b' },
          })
        ).statusCode,
      ).toBe(403);
    });

    it('isolates concurrent multi-team imports of the identical call-up list and enforces importCache TTL', async () => {
      trace("FR-017-AC-3");
      const importA = {
        ...sampleImportResult('shared-league-evt'),
        metadata: { ...sampleImportResult('shared-league-evt').metadata, eventName: 'Team A Custom Name', teams: ['Team A'] },
      };
      const importB = {
        ...sampleImportResult('shared-league-evt'),
        metadata: { ...sampleImportResult('shared-league-evt').metadata, eventName: 'Team B Custom Name', teams: ['Team B'] },
      };

      mockCallUpListService.importCallUpList
        .mockResolvedValueOnce(importA)
        .mockResolvedValueOnce(importB);

      const resA = await teamApp.inject({
        method: 'POST',
        url: '/teams/team-a/race-events/import/callup',
        headers: teamAHeaders,
        payload: { fileData: Buffer.from('same-xlsx').toString('base64') },
      });
      const resB = await teamApp.inject({
        method: 'POST',
        url: '/teams/team-b/race-events/import/callup',
        headers: teamBHeaders,
        payload: { fileData: Buffer.from('same-xlsx').toString('base64') },
      });
      expect(resA.statusCode).toBe(200);
      expect(resB.statusCode).toBe(200);

      // Verify both sessions coexist independently in importCache without overwriting
      mockCallUpListService.getTeamList.mockImplementation((teams: string[]) =>
        teams.map((name) => ({ name, count: 1 })),
      );
      const teamsA = await teamApp.inject({
        method: 'GET',
        url: '/teams/team-a/race-events/shared-league-evt/teams',
        headers: teamAHeaders,
      });
      const teamsB = await teamApp.inject({
        method: 'GET',
        url: '/teams/team-b/race-events/shared-league-evt/teams',
        headers: teamBHeaders,
      });
      expect(teamsA.statusCode).toBe(200);
      expect(teamsB.statusCode).toBe(200);
      expect(teamsA.json().teams).toEqual([{ name: 'Team A', count: 1 }]);
      expect(teamsB.json().teams).toEqual([{ name: 'Team B', count: 1 }]);

      // Generate schedule and export PDF for team-a using team-a waveConfig & branding
      mockWaveConfigService.getConfig.mockResolvedValue([]);
      mockScheduleService.generateSchedule.mockReturnValue(sampleSchedule);
      mockLogisticsService.enrichSchedule.mockReturnValue(sampleSchedule);
      mockPdfService.generateSchedulePdf.mockResolvedValue(Buffer.from('%PDF-1.4 team-a'));
      mockPdfService.generateFilename.mockReturnValue('Team_A_schedule.pdf');

      const schedA = await teamApp.inject({
        method: 'POST',
        url: '/teams/team-a/race-events/shared-league-evt/schedule',
        headers: teamAHeaders,
        payload: { teamName: 'Team A' },
      });
      expect(schedA.statusCode).toBe(200);
      expect(mockWaveConfigService.getConfig).toHaveBeenCalledWith('org-123', 'team-a');

      const pdfA = await teamApp.inject({
        method: 'POST',
        url: '/teams/team-a/race-events/shared-league-evt/export/pdf',
        headers: teamAHeaders,
        payload: { teamName: 'Team A' },
      });
      expect(pdfA.statusCode).toBe(200);

      // Advance past 2-hour importCache TTL -> must re-query DynamoDB (which returns null -> 404)
      const realNow = Date.now();
      try {
        vi.setSystemTime(realNow + 2 * 60 * 60 * 1000 + 5000);
        const expired = await teamApp.inject({
          method: 'GET',
          url: '/teams/team-a/race-events/shared-league-evt/teams',
          headers: teamAHeaders,
        });
        expect(expired.statusCode).toBe(404);
        expect(mockRaceSessionRepo.get).toHaveBeenCalledWith(
          'org-123',
          'team-a',
          'shared-league-evt',
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('guards legacy /race-events/* routes against revoked or unauthorized team callers', async () => {
      // Revoked user with no active teams -> 403
      expect(
        (
          await teamApp.inject({
            method: 'POST',
            url: '/race-events/import/callup',
            headers: athleteHeaders,
            payload: { fileData: Buffer.from('x').toString('base64') },
          })
        ).statusCode,
      ).toBe(403);

      // Single-team user on legacy route -> scoped to their team
      mockCallUpListService.importCallUpList.mockResolvedValueOnce(sampleImportResult('legacy-team-a'));
      const legacyImport = await teamApp.inject({
        method: 'POST',
        url: '/race-events/import/callup',
        headers: teamAHeaders,
        payload: { fileData: Buffer.from('x').toString('base64') },
      });
      expect(legacyImport.statusCode).toBe(200);
      expect(mockRaceSessionRepo.set).toHaveBeenCalledWith(
        'org-123',
        'team-a',
        'legacy-team-a',
        expect.anything(),
      );

      // Team A caller passing body.teamId = team-b on legacy /export/pdf -> 403
      expect(
        (
          await teamApp.inject({
            method: 'POST',
            url: '/race-events/legacy-team-a/export/pdf',
            headers: teamAHeaders,
            payload: { teamName: 'Team B', teamId: 'team-b' },
          })
        ).statusCode,
      ).toBe(403);
    });
  });
});
