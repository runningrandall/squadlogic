import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, {
  ConflictError,
  NotFoundError,
  RateLimitExceededError,
  ValidationError,
} from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  getBrandProfile: vi.fn(),
  getDefaults: vi.fn(),
  upsertBrandProfile: vi.fn(),
  updateLogo: vi.fn(),
  validateLogoFile: vi.fn(),
  getPublicTeamHub: vi.fn(),
};

const mockLogoStorage = {
  createPresignedUploadUrl: vi.fn(async ({ key }: { key: string }) => ({
    uploadUrl: 'https://s3.presigned.url/team-logo',
    logoUrl: `https://squadlogic-team-logos-dev.s3.amazonaws.com/${key}`,
    key,
  })),
  uploadLogoDirect: vi.fn(async ({ key }: { key: string }) => ({
    logoUrl: `https://squadlogic-team-logos-dev.s3.amazonaws.com/${key}`,
    key,
  })),
  deleteLogoByUrl: vi.fn().mockResolvedValue(undefined),
};

const mockRateLimiter = {
  enforce: vi.fn(),
};

vi.mock('../../../adapters/team-brand-profile-dynamo-repository.js', () => ({
  TeamBrandProfileDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/practice-event-dynamo-repository.js', () => ({
  PracticeEventDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-dynamo-repository.js', () => ({
  TeamDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/calendar-token-dynamo-repository.js', () => ({
  CalendarTokenDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/dynamo-rate-limiter-adapter.js', () => ({
  DynamoRateLimiterAdapter: vi.fn(() => mockRateLimiter),
}));
vi.mock('../../../adapters/s3-logo-storage-adapter.js', () => ({
  S3LogoStorageAdapter: vi.fn(() => mockLogoStorage),
}));
vi.mock('../../../application/team-brand-profile-service.js', () => ({
  TeamBrandProfileService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { default: teamBrandRoutes } = await import('../team-brand-routes.js');

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const managerHeaders = {
  'x-user-role': 'TeamManager',
  'x-user-id': 'manager-team-1',
  'x-organization-id': 'org-1',
};
const teamAdminHeaders = {
  'x-user-role': 'TeamAdmin',
  'x-user-id': 'admin-team-1',
  'x-organization-id': 'org-1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-user-id': 'rl-team-1',
  'x-organization-id': 'org-1',
};

const sampleProfile = {
  organizationId: 'org-1',
  teamId: 'team-1',
  teamDisplayName: 'Lehi MTB',
  tagline: 'Trail Strong',
  logoUrl: 'https://squadlogic-team-logos-dev.s3.amazonaws.com/logos/teams/org-1/team-1/logo.png',
  primaryColor: '#1d4ed8',
  accentColor: '#0f172a',
  tertiaryColor: '#f8fafc',
  publicSlug: 'lehi-mtb',
  publicHubEnabled: true,
  websiteUrl: 'https://lehimtb.com',
  contactEmail: 'info@lehimtb.com',
  raceScheduleNote: 'Meet early',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
};

describe('Team brand profile routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockRateLimiter.enforce.mockResolvedValue(undefined);
    const teamAuthService = new TeamAuthorizationService({
      listByUser: vi.fn(async (_orgId: string, userId: string) => {
        if (userId === 'manager-team-1') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 'team-1',
              role: 'TeamManager' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
            },
          ];
        }
        if (userId === 'admin-team-1') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 'team-1',
              role: 'TeamAdmin' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
            },
          ];
        }
        if (userId === 'rl-team-1') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 'team-1',
              role: 'RideLeader' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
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
    await app.register(teamBrandRoutes);
  });

  it('serves GET /public/teams/:slug without auth headers, enforces 30/min rate limit, and returns 404 when disabled/missing', async () => {
    trace("FR-023-AC-5");
    mockService.getPublicTeamHub.mockResolvedValueOnce({
      branding: {
        teamDisplayName: 'Lehi MTB',
        tagline: 'Trail Strong',
        logoUrl: null,
        primaryColor: '#1d4ed8',
        accentColor: '#0f172a',
        tertiaryColor: '#f8fafc',
        publicSlug: 'lehi-mtb',
        websiteUrl: null,
        contactEmail: null,
        raceScheduleNote: null,
      },
      calendarFeedPath: '/public/calendars/opaque-tok.ics',
      upcomingEvents: [],
    });

    const ok = await app.inject({ method: 'GET', url: '/public/teams/lehi-mtb' });
    expect(ok.statusCode).toBe(200);
    expect(ok.headers['cache-control']).toContain('public');
    expect(ok.json().branding.teamDisplayName).toBe('Lehi MTB');
    expect(mockRateLimiter.enforce).toHaveBeenCalledWith(
      expect.stringMatching(/^public:teams:/),
      30,
      60,
    );

    mockService.getPublicTeamHub.mockRejectedValueOnce(new NotFoundError('Team hub not found'));
    const missing = await app.inject({ method: 'GET', url: '/public/teams/unknown' });
    expect(missing.statusCode).toBe(404);

    mockRateLimiter.enforce.mockRejectedValueOnce(new RateLimitExceededError('Rate limit', 30));
    const limited = await app.inject({ method: 'GET', url: '/public/teams/lehi-mtb' });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('30');
  });

  it('handles GET /teams/:teamId/brand-profile for configured and unconfigured teams', async () => {
    mockService.getBrandProfile.mockResolvedValueOnce(null);
    mockService.getDefaults.mockResolvedValueOnce({
      organizationId: 'org-1',
      teamId: 'team-1',
      teamDisplayName: 'Default Team',
      tagline: null,
      logoUrl: null,
      primaryColor: '#2563eb',
      accentColor: '#0f172a',
      tertiaryColor: '#f8fafc',
      publicSlug: null,
      publicHubEnabled: false,
      websiteUrl: null,
      contactEmail: null,
      raceScheduleNote: null,
    });

    const unconfigured = await app.inject({
      method: 'GET',
      url: '/teams/team-1/brand-profile',
      headers: rideLeaderHeaders,
    });
    expect(unconfigured.statusCode).toBe(200);
    expect(unconfigured.json().configured).toBe(false);

    mockService.getBrandProfile.mockResolvedValueOnce(sampleProfile);
    const configured = await app.inject({
      method: 'GET',
      url: '/teams/team-1/brand-profile',
      headers: rideLeaderHeaders,
    });
    expect(configured.statusCode).toBe(200);
    expect(configured.json().configured).toBe(true);
    expect(configured.json().teamDisplayName).toBe('Lehi MTB');
  });

  it('enforces RBAC, Zod validation, and slug conflict handling on PUT /teams/:teamId/brand-profile', async () => {
    const forbidden = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/brand-profile',
      headers: rideLeaderHeaders,
      payload: { teamDisplayName: 'Lehi MTB' },
    });
    expect(forbidden.statusCode).toBe(403);

    const invalid = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/brand-profile',
      headers: managerHeaders,
      payload: { teamDisplayName: 'Lehi MTB', primaryColor: 'bad' },
    });
    expect(invalid.statusCode).toBe(400);

    mockService.upsertBrandProfile.mockRejectedValueOnce(new ConflictError('Slug taken'));
    const conflict = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/brand-profile',
      headers: adminHeaders,
      payload: { teamDisplayName: 'Lehi MTB', publicSlug: 'lehi-mtb', publicHubEnabled: true },
    });
    expect(conflict.statusCode).toBe(409);

    mockService.upsertBrandProfile.mockResolvedValueOnce(sampleProfile);
    const saved = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/brand-profile',
      headers: managerHeaders,
      payload: { teamDisplayName: 'Lehi MTB', publicSlug: 'lehi-mtb', publicHubEnabled: true },
    });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().configured).toBe(true);
  });

  it('handles presigned logo upload URL, direct base64 logo upload, logoUrl confirmation, and logo deletion', async () => {
    const presignedPng = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo/upload-url',
      headers: adminHeaders,
      payload: { mimeType: 'image/png', sizeBytes: 5000, filename: 'crest.png' },
    });
    expect(presignedPng.statusCode).toBe(200);
    expect(presignedPng.json().uploadUrl).toContain('presigned');

    const presignedJpg = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo/upload-url',
      headers: adminHeaders,
      payload: { mimeType: 'image/jpeg', sizeBytes: 5000, filename: 'crest' },
    });
    expect(presignedJpg.statusCode).toBe(200);
    expect(presignedJpg.json().key).toMatch(/\.jpg$/);

    const presignedSvg = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo/upload-url',
      headers: adminHeaders,
      payload: { mimeType: 'image/svg+xml', sizeBytes: 5000, filename: 'crest.unknown' },
    });
    expect(presignedSvg.statusCode).toBe(200);
    expect(presignedSvg.json().key).toMatch(/\.svg$/);

    const presignedFallbackPng = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo/upload-url',
      headers: adminHeaders,
      payload: { mimeType: 'image/png', sizeBytes: 5000, filename: 'crest.bin' },
    });
    expect(presignedFallbackPng.statusCode).toBe(200);
    expect(presignedFallbackPng.json().key).toMatch(/\.png$/);

    // Direct base64 upload via POST /teams/:teamId/brand-profile/logo
    mockService.updateLogo.mockResolvedValueOnce(sampleProfile);
    const directRes = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo',
      headers: managerHeaders,
      payload: {
        mimeType: 'image/png',
        filename: 'team.png',
        contentBase64: 'data:image/png;base64,iVBORw0KGgo=',
      },
    });
    expect(directRes.statusCode).toBe(200);
    expect(mockLogoStorage.uploadLogoDirect).toHaveBeenCalledTimes(1);

    // Confirm logoUrl via POST /teams/:teamId/brand-profile/logo
    mockService.updateLogo.mockResolvedValueOnce(sampleProfile);
    const confirmRes = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo',
      headers: managerHeaders,
      payload: { logoUrl: 'https://squadlogic-team-logos-dev.s3.amazonaws.com/logos/team.png' },
    });
    expect(confirmRes.statusCode).toBe(200);

    // Invalid body on POST /logo
    const invalidLogo = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo',
      headers: managerHeaders,
      payload: {},
    });
    expect(invalidLogo.statusCode).toBe(400);

    // Invalid mime on direct upload
    mockService.validateLogoFile.mockImplementationOnce(() => {
      throw new ValidationError('Invalid type');
    });
    const invalidMime = await app.inject({
      method: 'POST',
      url: '/teams/team-1/brand-profile/logo',
      headers: managerHeaders,
      payload: { mimeType: 'image/gif', filename: 'a.gif', contentBase64: 'R0lG' },
    });
    expect(invalidMime.statusCode).toBe(400);

    // Delete logo when existing logo is present
    mockService.getBrandProfile.mockResolvedValueOnce(sampleProfile);
    mockService.updateLogo.mockResolvedValueOnce({ ...sampleProfile, logoUrl: null });
    const delWithLogo = await app.inject({
      method: 'DELETE',
      url: '/teams/team-1/brand-profile/logo',
      headers: adminHeaders,
    });
    expect(delWithLogo.statusCode).toBe(200);
    expect(mockLogoStorage.deleteLogoByUrl).toHaveBeenCalledWith(sampleProfile.logoUrl);

    // Delete logo when no existing logo
    mockService.getBrandProfile.mockResolvedValueOnce({ ...sampleProfile, logoUrl: null });
    mockService.updateLogo.mockResolvedValueOnce({ ...sampleProfile, logoUrl: null });
    const delWithoutLogo = await app.inject({
      method: 'DELETE',
      url: '/teams/team-1/brand-profile/logo',
      headers: adminHeaders,
    });
    expect(delWithoutLogo.statusCode).toBe(200);
  });

  it('enforces per-team isolation so team-1 TeamAdmin can update team-1 brand profile but gets 403 on team-2', async () => {
    trace("FR-017-AC-5");
    mockService.upsertBrandProfile.mockResolvedValueOnce(sampleProfile);
    const ownTeam = await app.inject({
      method: 'PUT',
      url: '/teams/team-1/brand-profile',
      headers: teamAdminHeaders,
      payload: { teamDisplayName: 'Lehi MTB', primaryColor: '#1d4ed8' },
    });
    expect(ownTeam.statusCode).toBe(200);

    const otherTeamPut = await app.inject({
      method: 'PUT',
      url: '/teams/team-2/brand-profile',
      headers: teamAdminHeaders,
      payload: { teamDisplayName: 'Hijacked', primaryColor: '#1d4ed8' },
    });
    expect(otherTeamPut.statusCode).toBe(403);

    const otherTeamUploadUrl = await app.inject({
      method: 'POST',
      url: '/teams/team-2/brand-profile/logo/upload-url',
      headers: teamAdminHeaders,
      payload: { mimeType: 'image/png', sizeBytes: 5000, filename: 'crest.png' },
    });
    expect(otherTeamUploadUrl.statusCode).toBe(403);

    const otherTeamLogo = await app.inject({
      method: 'POST',
      url: '/teams/team-2/brand-profile/logo',
      headers: teamAdminHeaders,
      payload: { logoUrl: 'https://s3/other.png' },
    });
    expect(otherTeamLogo.statusCode).toBe(403);

    const otherTeamDeleteLogo = await app.inject({
      method: 'DELETE',
      url: '/teams/team-2/brand-profile/logo',
      headers: teamAdminHeaders,
    });
    expect(otherTeamDeleteLogo.statusCode).toBe(403);

    const otherTeamRead = await app.inject({
      method: 'GET',
      url: '/teams/team-2/brand-profile',
      headers: rideLeaderHeaders,
    });
    expect(otherTeamRead.statusCode).toBe(403);
  });
});
