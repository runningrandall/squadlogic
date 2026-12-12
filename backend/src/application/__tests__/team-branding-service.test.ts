import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TeamBrandingService } from '../team-branding-service.js';
import type { TeamBrandingRepository } from '../../ports/team-branding-repository.js';
import type { TeamBranding } from '../../domain/team-branding.js';

function createMockRepo(): TeamBrandingRepository {
  return {
    create: vi.fn(),
    getByOrganization: vi.fn(),
    update: vi.fn(),
  };
}

const sampleBranding: TeamBranding = {
  brandingId: 'b-123',
  organizationId: 'org-1',
  teamDisplayName: 'Brighton Blazers',
  logoUrl: null,
  primaryColor: '#1E3A5F',
  tertiaryColor: '#FFFFFF',
  createdAt: '2026-07-19T00:00:00Z',
  updatedAt: '2026-07-19T00:00:00Z',
};

describe('TeamBrandingService', () => {
  let repo: TeamBrandingRepository;
  let service: TeamBrandingService;

  beforeEach(() => {
    repo = createMockRepo();
    service = new TeamBrandingService(repo);
  });

  it('retrieves branding by organizationId', async () => {
    vi.mocked(repo.getByOrganization).mockResolvedValue(sampleBranding);
    const result = await service.getBranding('org-1');
    expect(result).toEqual(sampleBranding);
    expect(repo.getByOrganization).toHaveBeenCalledWith('org-1');
  });

  it('TC-077: persists org-scoped branding and returns on subsequent reads', async () => {
    vi.mocked(repo.getByOrganization).mockResolvedValue(null);
    vi.mocked(repo.create).mockResolvedValue(sampleBranding);

    const result = await service.createOrUpdateBranding('org-1', {
      teamDisplayName: 'Brighton Blazers',
      primaryColor: '#1E3A5F',
      tertiaryColor: '#FFFFFF',
    });

    expect(result.teamDisplayName).toBe('Brighton Blazers');
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1' }),
    );
  });

  it('updates existing org branding instead of creating duplicate', async () => {
    vi.mocked(repo.getByOrganization).mockResolvedValue(sampleBranding);
    vi.mocked(repo.update).mockResolvedValue({ ...sampleBranding, primaryColor: '#FF0000' });

    const result = await service.createOrUpdateBranding('org-1', {
      teamDisplayName: 'Brighton Blazers',
      primaryColor: '#FF0000',
      tertiaryColor: '#FFFFFF',
    });

    expect(result.primaryColor).toBe('#FF0000');
    expect(repo.update).toHaveBeenCalledWith('org-1', 'b-123', {
      teamDisplayName: 'Brighton Blazers',
      primaryColor: '#FF0000',
      tertiaryColor: '#FFFFFF',
    });
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('updates logo when org branding exists and throws otherwise', async () => {
    vi.mocked(repo.getByOrganization).mockResolvedValueOnce(sampleBranding);
    vi.mocked(repo.update).mockResolvedValueOnce({
      ...sampleBranding,
      logoUrl: 'https://s3/logo.png',
    });

    const updated = await service.updateLogo('org-1', 'https://s3/logo.png');
    expect(updated.logoUrl).toBe('https://s3/logo.png');

    vi.mocked(repo.getByOrganization).mockResolvedValueOnce(null);
    await expect(service.updateLogo('org-1', 'https://s3/logo.png')).rejects.toThrow(
      'Configure branding before uploading a logo.',
    );
  });

  it('TC-082: returns default colors when unconfigured', () => {
    const defaults = service.getDefaults();
    expect(defaults.primaryColor).toBe('#333333');
    expect(defaults.tertiaryColor).toBe('#F5F5F5');
    expect(defaults.logoUrl).toBeNull();
  });

  describe('validateLogoFile', () => {
    it('TC-078: accepts 1MB PNG', () => {
      expect(() =>
        service.validateLogoFile('image/png', 1 * 1024 * 1024),
      ).not.toThrow();
    });

    it('TC-079: rejects 3MB logo', () => {
      expect(() =>
        service.validateLogoFile('image/png', 3 * 1024 * 1024),
      ).toThrow('2 MB or smaller');
    });

    it('TC-080: rejects .gif format', () => {
      expect(() =>
        service.validateLogoFile('image/gif', 500000),
      ).toThrow('PNG, JPG, or SVG');
    });

    it('accepts SVG format', () => {
      expect(() =>
        service.validateLogoFile('image/svg+xml', 100000),
      ).not.toThrow();
    });

    it('accepts JPEG format', () => {
      expect(() =>
        service.validateLogoFile('image/jpeg', 500000),
      ).not.toThrow();
    });
  });
});
