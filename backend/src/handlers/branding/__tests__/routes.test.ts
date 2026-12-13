import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  getBranding: vi.fn(),
  createOrUpdateBranding: vi.fn(),
  updateLogo: vi.fn(),
  validateLogoFile: vi.fn(),
  getDefaults: vi.fn(() => ({ primaryColor: '#333333', tertiaryColor: '#F5F5F5', logoUrl: null })),
};

const mockLogoStorage = {
  createPresignedUploadUrl: vi.fn().mockResolvedValue({
    uploadUrl: 'https://s3.presigned.url/test',
    logoUrl: 'https://squadlogic-team-logos-dev.s3.amazonaws.com/logos/org-123/test.png',
    key: 'logos/org-123/test.png',
  }),
  uploadLogoDirect: vi.fn(),
  deleteLogoByUrl: vi.fn().mockResolvedValue(undefined),
};

vi.mock('../../../adapters/team-branding-dynamo-repository.js', () => ({
  TeamBrandingDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/s3-logo-storage-adapter.js', () => ({
  S3LogoStorageAdapter: vi.fn(() => mockLogoStorage),
}));
vi.mock('../../../application/team-branding-service.js', () => ({
  TeamBrandingService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(), eventBridgeClient: {},
}));

const { default: brandingRoutes } = await import('../routes.js');

const headers = { 'x-user-role': 'SuperAdmin', 'x-organization-id': 'org-123', 'x-user-id': 'user-1' };

const sampleBranding = {
  brandingId: 'b-1',
  organizationId: 'org-123',
  teamDisplayName: 'Brighton',
  primaryColor: '#1E3A5F',
  tertiaryColor: '#FFFFFF',
  logoUrl: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('Branding routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(brandingRoutes);
  });

  it('requires organization context on /branding routes', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/branding',
      headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': '' },
    });
    expect(res.statusCode).toBe(403);
  });

  describe('GET /branding', () => {
    it('returns defaults when unconfigured', async () => {
      mockService.getBranding.mockResolvedValue(null);
      const res = await app.inject({ method: 'GET', url: '/branding', headers });
      expect(res.statusCode).toBe(200);
      expect(res.json().configured).toBe(false);
      expect(res.json().primaryColor).toBe('#333333');
      expect(mockService.getBranding).toHaveBeenCalledWith('org-123');
    });

    it('returns branding when configured', async () => {
      mockService.getBranding.mockResolvedValue(sampleBranding);
      const res = await app.inject({ method: 'GET', url: '/branding', headers });
      expect(res.statusCode).toBe(200);
      expect(res.json().configured).toBe(true);
      expect(res.json().teamDisplayName).toBe('Brighton');
    });
  });

  describe('PUT /branding', () => {
    it('saves org-scoped branding', async () => {
      mockService.createOrUpdateBranding.mockResolvedValue(sampleBranding);
      const res = await app.inject({
        method: 'PUT', url: '/branding', headers,
        payload: { teamDisplayName: 'Brighton', primaryColor: '#1E3A5F', tertiaryColor: '#FFFFFF' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockService.createOrUpdateBranding).toHaveBeenCalledWith(
        'org-123',
        expect.objectContaining({ teamDisplayName: 'Brighton' }),
      );
    });

    it('rejects invalid hex color', async () => {
      const res = await app.inject({
        method: 'PUT', url: '/branding', headers,
        payload: { teamDisplayName: 'Test', primaryColor: '#ZZZ' },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('POST /branding/logo/upload-url', () => {
    it('returns presigned URL scoped to organizationId for valid file', async () => {
      const res = await app.inject({
        method: 'POST', url: '/branding/logo/upload-url', headers,
        payload: { mimeType: 'image/png', sizeBytes: 1000000, filename: 'logo.png' },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().uploadUrl).toContain('presigned');
      expect(mockLogoStorage.createPresignedUploadUrl).toHaveBeenCalledWith({
        key: expect.stringMatching(/^logos\/org-123\/.+\.png$/),
        mimeType: 'image/png',
      });
    });

    it('rejects oversized file', async () => {
      mockService.validateLogoFile.mockImplementation(() => {
        throw new Error('Logo must be 2 MB or smaller');
      });
      const res = await app.inject({
        method: 'POST', url: '/branding/logo/upload-url', headers,
        payload: { mimeType: 'image/png', sizeBytes: 3145728, filename: 'big.png' },
      });
      expect(res.statusCode).toBe(500);
    });
  });

  describe('POST /branding/logo', () => {
    it('sets logo URL scoped to organizationId', async () => {
      mockService.updateLogo.mockResolvedValue({ ...sampleBranding, logoUrl: 'https://s3/logo.png' });
      const res = await app.inject({
        method: 'POST', url: '/branding/logo', headers,
        payload: { logoUrl: 'https://s3/logo.png' },
      });
      expect(res.statusCode).toBe(200);
      expect(mockService.updateLogo).toHaveBeenCalledWith('org-123', 'https://s3/logo.png');
    });

    it('returns 400 when logoUrl is missing', async () => {
      const res = await app.inject({
        method: 'POST', url: '/branding/logo', headers,
        payload: {},
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('DELETE /branding/logo', () => {
    it('removes logo when branding has no logo URL', async () => {
      mockService.getBranding.mockResolvedValue(sampleBranding);
      mockService.updateLogo.mockResolvedValue({ ...sampleBranding, logoUrl: null });
      const res = await app.inject({ method: 'DELETE', url: '/branding/logo', headers });
      expect(res.statusCode).toBe(200);
      expect(mockLogoStorage.deleteLogoByUrl).not.toHaveBeenCalled();
    });

    it('deletes from logo storage when an existing logo URL is set', async () => {
      const brandingWithLogo = {
        ...sampleBranding,
        logoUrl: 'https://squadlogic-team-logos-dev.s3.amazonaws.com/logos/org-123/abc.png',
      };
      mockService.getBranding.mockResolvedValue(brandingWithLogo);
      mockService.updateLogo.mockResolvedValue({ ...sampleBranding, logoUrl: null });
      const res = await app.inject({ method: 'DELETE', url: '/branding/logo', headers });
      expect(res.statusCode).toBe(200);
      expect(mockLogoStorage.deleteLogoByUrl).toHaveBeenCalledWith(brandingWithLogo.logoUrl);
    });

    it('handles case when no existing branding', async () => {
      mockService.getBranding.mockResolvedValue(null);
      mockService.updateLogo.mockResolvedValue({ ...sampleBranding, logoUrl: null });
      const res = await app.inject({ method: 'DELETE', url: '/branding/logo', headers });
      expect(res.statusCode).toBe(200);
    });
  });

  describe('Org-wide branding RBAC', () => {
    it('rejects TeamAdmin and lower roles on all org-wide /branding write endpoints with 403', async () => {
      trace("FR-017-AC-5");
      const teamAdminHeaders = {
        'x-user-role': 'TeamAdmin',
        'x-organization-id': 'org-123',
        'x-user-id': 'team-admin-1',
        'x-team-id': 'team-a',
      };

      expect(
        (
          await app.inject({
            method: 'PUT',
            url: '/branding',
            headers: teamAdminHeaders,
            payload: { teamDisplayName: 'Hijacked', primaryColor: '#1E3A5F', tertiaryColor: '#FFFFFF' },
          })
        ).statusCode,
      ).toBe(403);

      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/branding/logo/upload-url',
            headers: teamAdminHeaders,
            payload: { mimeType: 'image/png', sizeBytes: 1000, filename: 'logo.png' },
          })
        ).statusCode,
      ).toBe(403);

      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/branding/logo',
            headers: teamAdminHeaders,
            payload: { logoUrl: 'https://s3/logo.png' },
          })
        ).statusCode,
      ).toBe(403);

      expect(
        (
          await app.inject({
            method: 'DELETE',
            url: '/branding/logo',
            headers: teamAdminHeaders,
          })
        ).statusCode,
      ).toBe(403);

      // OrgManager is permitted on org-wide branding writes
      mockService.createOrUpdateBranding.mockResolvedValueOnce(sampleBranding);
      expect(
        (
          await app.inject({
            method: 'PUT',
            url: '/branding',
            headers: { 'x-user-role': 'OrgManager', 'x-organization-id': 'org-123' },
            payload: { teamDisplayName: 'Brighton', primaryColor: '#1E3A5F', tertiaryColor: '#FFFFFF' },
          })
        ).statusCode,
      ).toBe(200);
    });
  });
});
