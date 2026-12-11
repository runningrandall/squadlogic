import {
  BrandLogoConfirmSchema,
  BrandLogoDirectUploadSchema,
  BrandLogoUploadUrlSchema,
  DEFAULT_BRAND_ACCENT_COLOR,
  DEFAULT_BRAND_PRIMARY_COLOR,
  DEFAULT_BRAND_TERTIARY_COLOR,
  toPublicTeamBrandSummary,
  UpsertTeamBrandProfileSchema,
} from '../team-brand-profile.js';

describe('team-brand-profile domain schemas', () => {
  it('parses minimal valid input with defaults and converts empty strings to null', () => {
    const parsed = UpsertTeamBrandProfileSchema.parse({
      teamDisplayName: '  Lehi MTB  ',
      tagline: '   ',
      publicSlug: '',
      websiteUrl: '',
      contactEmail: '',
      raceScheduleNote: '',
      logoUrl: '',
    });

    expect(parsed).toEqual({
      teamDisplayName: 'Lehi MTB',
      tagline: null,
      logoUrl: null,
      primaryColor: DEFAULT_BRAND_PRIMARY_COLOR,
      accentColor: DEFAULT_BRAND_ACCENT_COLOR,
      tertiaryColor: DEFAULT_BRAND_TERTIARY_COLOR,
      publicSlug: null,
      publicHubEnabled: false,
      websiteUrl: null,
      contactEmail: null,
      raceScheduleNote: null,
    });
  });

  it('parses full valid white-label payload and lowercases publicSlug', () => {
    const parsed = UpsertTeamBrandProfileSchema.parse({
      teamDisplayName: 'Lehi Composite MTB',
      tagline: 'Ride Fast, Stay Safe',
      logoUrl: 'https://bucket.s3.amazonaws.com/logos/team.png',
      primaryColor: '#1d4ed8',
      accentColor: '#111827',
      tertiaryColor: '#eff6ff',
      publicSlug: 'Lehi-MTB-2027',
      publicHubEnabled: true,
      websiteUrl: 'https://lehimtb.com',
      contactEmail: 'coaches@lehimtb.com',
      raceScheduleNote: 'Meet at the team pit 90 minutes before wave staging.',
    });

    expect(parsed.publicSlug).toBe('lehi-mtb-2027');
    expect(parsed.publicHubEnabled).toBe(true);
    expect(parsed.websiteUrl).toBe('https://lehimtb.com');
    expect(parsed.contactEmail).toBe('coaches@lehimtb.com');
  });

  it('rejects publicHubEnabled without a publicSlug', () => {
    const res = UpsertTeamBrandProfileSchema.safeParse({
      teamDisplayName: 'Lehi MTB',
      publicHubEnabled: true,
    });
    expect(res.success).toBe(false);
  });

  it('rejects invalid slugs, hex colors, URLs, and emails', () => {
    expect(
      UpsertTeamBrandProfileSchema.safeParse({
        teamDisplayName: 'Lehi MTB',
        publicSlug: 'ab', // too short
      }).success,
    ).toBe(false);

    expect(
      UpsertTeamBrandProfileSchema.safeParse({
        teamDisplayName: 'Lehi MTB',
        publicSlug: 'bad--slug',
      }).success,
    ).toBe(false);

    expect(
      UpsertTeamBrandProfileSchema.safeParse({
        teamDisplayName: 'Lehi MTB',
        primaryColor: 'not-a-hex',
      }).success,
    ).toBe(false);

    expect(
      UpsertTeamBrandProfileSchema.safeParse({
        teamDisplayName: 'Lehi MTB',
        websiteUrl: 'javascript:alert(1)',
      }).success,
    ).toBe(false);

    expect(
      UpsertTeamBrandProfileSchema.safeParse({
        teamDisplayName: 'Lehi MTB',
        contactEmail: 'not-an-email',
      }).success,
    ).toBe(false);
  });

  it('validates logo schemas and maps public brand summary', () => {
    expect(
      BrandLogoUploadUrlSchema.parse({
        mimeType: 'image/png',
        sizeBytes: 1024,
        filename: 'logo.png',
      }).filename,
    ).toBe('logo.png');

    expect(
      BrandLogoDirectUploadSchema.parse({
        mimeType: 'image/svg+xml',
        filename: 'crest.svg',
        contentBase64: 'PHN2Zz48L3N2Zz4=',
      }).mimeType,
    ).toBe('image/svg+xml');

    expect(
      BrandLogoConfirmSchema.safeParse({ logoUrl: 'ftp://bad' }).success,
    ).toBe(false);
    expect(
      BrandLogoConfirmSchema.parse({ logoUrl: 'https://s3.amazonaws.com/logo.png' }).logoUrl,
    ).toBe('https://s3.amazonaws.com/logo.png');

    expect(toPublicTeamBrandSummary(null)).toBeNull();
    expect(
      toPublicTeamBrandSummary({
        organizationId: 'org-1',
        teamId: 't-1',
        teamDisplayName: 'Lehi MTB',
        tagline: 'Shred',
        logoUrl: 'https://cdn/logo.png',
        primaryColor: '#2563eb',
        accentColor: '#0f172a',
        tertiaryColor: '#f8fafc',
        publicSlug: 'lehi-mtb',
        publicHubEnabled: true,
        websiteUrl: null,
        contactEmail: null,
        raceScheduleNote: null,
        createdAt: '',
        updatedAt: '',
      }),
    ).toEqual({
      teamDisplayName: 'Lehi MTB',
      logoUrl: 'https://cdn/logo.png',
      primaryColor: '#2563eb',
      accentColor: '#0f172a',
    });
  });
});
