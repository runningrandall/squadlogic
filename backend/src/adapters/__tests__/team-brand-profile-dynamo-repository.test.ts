const mockGetGo = vi.fn();
const mockQueryBySlugGo = vi.fn();
const mockPut = vi.fn();
const mockPutGo = vi.fn();
const mockPatchSet = vi.fn();
const mockPatchRemove = vi.fn();
const mockPatchGo = vi.fn();

vi.mock('../../entities/team-brand-profile.js', () => ({
  TeamBrandProfileEntity: {
    get: () => ({ go: mockGetGo }),
    query: {
      byPublicSlug: (...args: unknown[]) => ({ go: () => mockQueryBySlugGo(...args) }),
    },
    put: (...args: unknown[]) => {
      mockPut(...args);
      return { go: mockPutGo };
    },
    patch: () => ({
      set: (...args: unknown[]) => {
        mockPatchSet(...args);
        return { go: mockPatchGo };
      },
      remove: (...args: unknown[]) => {
        mockPatchRemove(...args);
        return { go: mockPatchGo };
      },
    }),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { TeamBrandProfileDynamoRepository } = await import(
  '../team-brand-profile-dynamo-repository.js'
);

const rawRecord = {
  organizationId: 'org-1',
  teamId: 'team-1',
  teamDisplayName: 'Lehi MTB',
  tagline: 'Trail Ready',
  logoUrl: 'https://bucket.s3.amazonaws.com/logo.png',
  primaryColor: '#1d4ed8',
  accentColor: '#0f172a',
  tertiaryColor: '#f8fafc',
  publicSlug: 'lehi-mtb',
  publicHubEnabled: true,
  websiteUrl: 'https://lehimtb.com',
  contactEmail: 'info@lehimtb.com',
  raceScheduleNote: 'Arrive 90m early',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-02T00:00:00.000Z',
};

describe('TeamBrandProfileDynamoRepository', () => {
  let repo: InstanceType<typeof TeamBrandProfileDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new TeamBrandProfileDynamoRepository();
  });

  it('gets profile by team and normalizes missing optional attributes', async () => {
    mockGetGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getByTeam('org-1', 'team-1')).toBeNull();

    mockGetGo.mockResolvedValueOnce({
      data: {
        organizationId: 'org-1',
        teamId: 'team-1',
        teamDisplayName: 'Minimal Team',
      },
    });
    const minimal = await repo.getByTeam('org-1', 'team-1');
    expect(minimal).toEqual({
      organizationId: 'org-1',
      teamId: 'team-1',
      teamDisplayName: 'Minimal Team',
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
      createdAt: '',
      updatedAt: '',
    });
  });

  it('queries by public slug using GSI1 and handles blank/missing slugs', async () => {
    expect(await repo.getByPublicSlug('   ')).toBeNull();

    mockQueryBySlugGo.mockResolvedValueOnce({ data: [] });
    expect(await repo.getByPublicSlug('unknown-team')).toBeNull();

    mockQueryBySlugGo.mockResolvedValueOnce({ data: [rawRecord] });
    const found = await repo.getByPublicSlug('  LEHI-MTB ');
    expect(found?.teamDisplayName).toBe('Lehi MTB');
    expect(mockQueryBySlugGo).toHaveBeenCalledWith({ publicSlug: 'lehi-mtb' });
  });

  it('upserts full and minimal brand profiles cleanly', async () => {
    mockPutGo.mockResolvedValueOnce({ data: rawRecord });
    const full = await repo.upsert({
      organizationId: 'org-1',
      teamId: 'team-1',
      teamDisplayName: 'Lehi MTB',
      tagline: 'Trail Ready',
      logoUrl: 'https://bucket.s3.amazonaws.com/logo.png',
      primaryColor: '#1d4ed8',
      accentColor: '#0f172a',
      tertiaryColor: '#f8fafc',
      publicSlug: 'lehi-mtb',
      publicHubEnabled: true,
      websiteUrl: 'https://lehimtb.com',
      contactEmail: 'info@lehimtb.com',
      raceScheduleNote: 'Arrive 90m early',
      createdAt: '2027-01-01T00:00:00.000Z',
    });
    expect(full.publicSlug).toBe('lehi-mtb');
    expect(mockPut).toHaveBeenCalledWith(
      expect.objectContaining({
        publicSlug: 'lehi-mtb',
        websiteUrl: 'https://lehimtb.com',
        createdAt: '2027-01-01T00:00:00.000Z',
      }),
    );

    mockPutGo.mockResolvedValueOnce({
      data: {
        organizationId: 'org-1',
        teamId: 'team-2',
        teamDisplayName: 'Basic Team',
        primaryColor: '#2563eb',
        accentColor: '#0f172a',
        tertiaryColor: '#f8fafc',
        publicHubEnabled: false,
      },
    });
    await repo.upsert({
      organizationId: 'org-1',
      teamId: 'team-2',
      teamDisplayName: 'Basic Team',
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
    const secondPutArg = mockPut.mock.calls[1][0] as Record<string, unknown>;
    expect(secondPutArg).not.toHaveProperty('publicSlug');
    expect(secondPutArg).not.toHaveProperty('logoUrl');
  });

  it('updates or removes logoUrl via patch', async () => {
    mockPatchGo.mockResolvedValueOnce({ data: rawRecord });
    const withLogo = await repo.updateLogoUrl('org-1', 'team-1', 'https://cdn/logo.png');
    expect(mockPatchSet).toHaveBeenCalledWith({ logoUrl: 'https://cdn/logo.png' });
    expect(withLogo.logoUrl).toBe('https://bucket.s3.amazonaws.com/logo.png');

    mockPatchGo.mockResolvedValueOnce({ data: { ...rawRecord, logoUrl: undefined } });
    const cleared = await repo.updateLogoUrl('org-1', 'team-1', null);
    expect(mockPatchRemove).toHaveBeenCalledWith(['logoUrl']);
    expect(cleared.logoUrl).toBeNull();
  });
});
