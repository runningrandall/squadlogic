import type { PracticeEvent } from '../../domain/practice-event.js';
import type { TeamBrandProfile } from '../../domain/team-brand-profile.js';
import { ConflictError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { trace } from '../../test-utils/trace.js';
import { TeamBrandProfileService } from '../team-brand-profile-service.js';

function makeProfile(overrides: Partial<TeamBrandProfile> = {}): TeamBrandProfile {
  return {
    organizationId: 'org-1',
    teamId: 'team-1',
    teamDisplayName: 'Lehi Composite MTB',
    tagline: 'Ride Together, Race Strong',
    logoUrl: 'https://logos.s3.amazonaws.com/lehi.png',
    primaryColor: '#1d4ed8',
    accentColor: '#0f172a',
    tertiaryColor: '#eff6ff',
    publicSlug: 'lehi-mtb',
    publicHubEnabled: true,
    websiteUrl: 'https://lehimtb.com',
    contactEmail: 'info@lehimtb.com',
    raceScheduleNote: 'Staging starts 30 min prior.',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeEvent(overrides: Partial<PracticeEvent> = {}): PracticeEvent {
  return {
    eventId: 'ev-1',
    organizationId: 'org-1',
    teamId: 'team-1',
    type: 'practice',
    title: 'Tuesday Trail Practice',
    startsAt: '2027-06-05T23:30:00.000Z',
    endsAt: '2027-06-06T01:30:00.000Z',
    locationName: 'Corner Canyon',
    trailheadUrl: 'https://maps.google.com/corner',
    trailSyncBooked: true,
    weatherStatus: 'scheduled',
    weatherNote: null,
    sessionPlan: {
      warmup: 'Easy spin',
      skillFocus: 'Switchbacks',
      mainSet: 'Climb repeats',
      coachNotes: 'PRIVATE: Athlete Alex has asthma inhaler',
    },
    createdAt: '2027-05-01T00:00:00.000Z',
    updatedAt: '2027-05-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('TeamBrandProfileService', () => {
  const brandRepo = {
    getByTeam: vi.fn(),
    getByPublicSlug: vi.fn(),
    upsert: vi.fn(),
    updateLogoUrl: vi.fn(),
  };
  const practiceEventRepo = {
    listByTeam: vi.fn(),
  };
  const teamRepo = {
    getById: vi.fn(),
  };
  const calendarTokenRepo = {
    getOrCreateForTeam: vi.fn(),
  };

  let service: TeamBrandProfileService;

  beforeEach(() => {
    vi.clearAllMocks();
    calendarTokenRepo.getOrCreateForTeam.mockResolvedValue({
      calendarToken: 'opaque-cal-token-12345',
      organizationId: 'org-1',
      teamId: 'team-1',
      createdAt: '2027-06-01T00:00:00.000Z',
    });
    service = new TeamBrandProfileService(
      brandRepo,
      practiceEventRepo,
      teamRepo,
      calendarTokenRepo,
    );
  });

  it('gets profile and builds defaults using team name fallback', async () => {
    brandRepo.getByTeam.mockResolvedValueOnce(makeProfile());
    expect((await service.getBrandProfile('org-1', 'team-1'))?.teamDisplayName).toBe(
      'Lehi Composite MTB',
    );

    teamRepo.getById.mockResolvedValueOnce({ name: 'Alpine Trailblazers' });
    const defaults = await service.getDefaults('org-1', 'team-2');
    expect(defaults.teamDisplayName).toBe('Alpine Trailblazers');
    expect(defaults.primaryColor).toBe('#2563eb');

    const serviceNoTeamRepo = new TeamBrandProfileService(brandRepo, practiceEventRepo);
    const emptyDefaults = await serviceNoTeamRepo.getDefaults('org-1', 'team-2');
    expect(emptyDefaults.teamDisplayName).toBe('');
  });

  it('upserts profile, enforces unique publicSlug, and preserves existing logo & createdAt', async () => {
    brandRepo.getByTeam.mockResolvedValueOnce(null);
    await expect(
      service.upsertBrandProfile('org-1', 'team-1', {
        teamDisplayName: 'Lehi MTB',
        tagline: null,
        logoUrl: null,
        primaryColor: '#2563eb',
        accentColor: '#0f172a',
        tertiaryColor: '#f8fafc',
        publicSlug: null,
        publicHubEnabled: true,
        websiteUrl: null,
        contactEmail: null,
        raceScheduleNote: null,
      }),
    ).rejects.toThrow(ValidationError);

    // Rejects slug owned by another team
    brandRepo.getByTeam.mockResolvedValueOnce(null);
    brandRepo.getByPublicSlug.mockResolvedValueOnce(
      makeProfile({ organizationId: 'org-2', teamId: 'team-99' }),
    );
    await expect(
      service.upsertBrandProfile('org-1', 'team-1', {
        teamDisplayName: 'Lehi MTB',
        tagline: null,
        logoUrl: null,
        primaryColor: '#2563eb',
        accentColor: '#0f172a',
        tertiaryColor: '#f8fafc',
        publicSlug: 'lehi-mtb',
        publicHubEnabled: true,
        websiteUrl: null,
        contactEmail: null,
        raceScheduleNote: null,
      }),
    ).rejects.toThrow(ConflictError);

    // Allows same team to re-save its own slug and preserves createdAt + logoUrl when omitted
    const existing = makeProfile();
    brandRepo.getByTeam.mockResolvedValueOnce(existing);
    brandRepo.getByPublicSlug.mockResolvedValueOnce(existing);
    brandRepo.upsert.mockImplementationOnce(async (input) => ({
      ...input,
      createdAt: input.createdAt ?? '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-03T00:00:00.000Z',
    }));

    const updated = await service.upsertBrandProfile('org-1', 'team-1', {
      teamDisplayName: 'Lehi MTB Updated',
      tagline: 'New Tagline',
      logoUrl: undefined as unknown as null,
      primaryColor: '#1d4ed8',
      accentColor: '#0f172a',
      tertiaryColor: '#eff6ff',
      publicSlug: 'lehi-mtb',
      publicHubEnabled: true,
      websiteUrl: null,
      contactEmail: null,
      raceScheduleNote: null,
    });
    expect(updated.logoUrl).toBe('https://logos.s3.amazonaws.com/lehi.png');
    expect(updated.createdAt).toBe('2027-01-01T00:00:00.000Z');
  });

  it('updates logo for existing profile or auto-creates profile on first logo upload', async () => {
    brandRepo.getByTeam.mockResolvedValueOnce(makeProfile());
    brandRepo.updateLogoUrl.mockResolvedValueOnce(makeProfile({ logoUrl: 'https://cdn/new.png' }));
    const res1 = await service.updateLogo('org-1', 'team-1', 'https://cdn/new.png');
    expect(res1.logoUrl).toBe('https://cdn/new.png');

    brandRepo.getByTeam.mockResolvedValueOnce(null);
    await expect(service.updateLogo('org-1', 'team-2', null)).rejects.toThrow(NotFoundError);

    brandRepo.getByTeam.mockResolvedValueOnce(null);
    teamRepo.getById.mockResolvedValueOnce({ name: 'Eagle Riders' });
    brandRepo.upsert.mockImplementationOnce(async (input) => ({
      ...input,
      createdAt: '',
      updatedAt: '',
    }));
    const res2 = await service.updateLogo('org-1', 'team-2', 'https://cdn/eagle.png');
    expect(res2.teamDisplayName).toBe('Eagle Riders');
    expect(res2.logoUrl).toBe('https://cdn/eagle.png');

    // Fallback team name when teamRepo returns null
    brandRepo.getByTeam.mockResolvedValueOnce(null);
    teamRepo.getById.mockResolvedValueOnce(null);
    brandRepo.upsert.mockImplementationOnce(async (input) => ({
      ...input,
      createdAt: '',
      updatedAt: '',
    }));
    const res3 = await service.updateLogo('org-1', 'team-3', 'https://cdn/default.png');
    expect(res3.teamDisplayName).toBe('Team');
  });

  it('validates logo MIME type and file size limits', () => {
    expect(() => service.validateLogoFile('image/png', 1024)).not.toThrow();
    expect(() => service.validateLogoFile('image/jpeg', 2 * 1024 * 1024)).not.toThrow();
    expect(() => service.validateLogoFile('image/svg+xml', 512)).not.toThrow();

    expect(() => service.validateLogoFile('image/gif', 1024)).toThrow(ValidationError);
    expect(() => service.validateLogoFile('image/png', 0)).toThrow(ValidationError);
    expect(() => service.validateLogoFile('image/png', 2 * 1024 * 1024 + 1)).toThrow(
      ValidationError,
    );
  });

  it('returns public brand summary or null for missing org/team/profile', async () => {
    expect(await service.getPublicBrandSummary('', 't1')).toBeNull();
    expect(await service.getPublicBrandSummary('org-1', '')).toBeNull();

    brandRepo.getByTeam.mockResolvedValueOnce(null);
    expect(await service.getPublicBrandSummary('org-1', 't1')).toBeNull();

    brandRepo.getByTeam.mockResolvedValueOnce(makeProfile());
    expect(await service.getPublicBrandSummary('org-1', 't1')).toEqual({
      teamDisplayName: 'Lehi Composite MTB',
      logoUrl: 'https://logos.s3.amazonaws.com/lehi.png',
      primaryColor: '#1d4ed8',
      accentColor: '#0f172a',
    });
  });

  it('serves Public Team Hub only when enabled, emits opaque calendarFeedPath, and strips private fields', async () => {
    trace("FR-023-AC-6");
    // Invalid slug
    await expect(service.getPublicTeamHub('x')).rejects.toThrow(NotFoundError);
    await expect(service.getPublicTeamHub('bad--slug')).rejects.toThrow(NotFoundError);

    // Not found or disabled
    brandRepo.getByPublicSlug.mockResolvedValueOnce(null);
    await expect(service.getPublicTeamHub('missing-team')).rejects.toThrow(NotFoundError);

    brandRepo.getByPublicSlug.mockResolvedValueOnce(makeProfile({ publicHubEnabled: false }));
    await expect(service.getPublicTeamHub('lehi-mtb')).rejects.toThrow(NotFoundError);

    // Enabled hub with paginated events (past, upcoming within 60d, beyond 60d, invalid date)
    brandRepo.getByPublicSlug.mockResolvedValueOnce(makeProfile());
    const now = new Date('2027-06-01T12:00:00.000Z');
    practiceEventRepo.listByTeam
      .mockResolvedValueOnce({
        items: [
          makeEvent({
            eventId: 'ev-past',
            startsAt: '2027-05-20T12:00:00.000Z',
            endsAt: '2027-05-20T14:00:00.000Z',
          }),
          makeEvent({
            eventId: 'ev-later',
            type: 'race',
            title: 'Region Race 1',
            startsAt: '2027-06-20T14:00:00.000Z',
            endsAt: '2027-06-20T18:00:00.000Z',
            weatherStatus: 'modified',
            weatherNote: 'Dusty course — bring extra water',
          }),
          makeEvent({
            eventId: 'ev-invalid',
            startsAt: 'not-a-date',
            endsAt: 'not-a-date',
          }),
        ],
        cursor: 'page-2',
      })
      .mockResolvedValueOnce({
        items: [
          makeEvent({
            eventId: 'ev-sooner',
            title: 'Thursday Skills',
            startsAt: '2027-06-03T23:00:00.000Z',
            endsAt: 'not-a-date',
          }),
          makeEvent({
            eventId: 'ev-far-future',
            startsAt: '2027-09-15T12:00:00.000Z',
            endsAt: '2027-09-15T14:00:00.000Z',
          }),
        ],
        cursor: undefined,
      });

    const hub = await service.getPublicTeamHub('LEHI-MTB', now);
    expect(hub.calendarFeedPath).toBe('/public/calendars/opaque-cal-token-12345.ics');
    expect(hub.calendarFeedPath).not.toContain('org-1');
    expect(hub.calendarFeedPath).not.toContain('team-1');
    expect(hub.branding.teamDisplayName).toBe('Lehi Composite MTB');
    expect(hub.branding.publicSlug).toBe('lehi-mtb');
    expect(hub.upcomingEvents).toHaveLength(2);
    expect(hub.upcomingEvents[0].eventId).toBe('ev-sooner');
    expect(hub.upcomingEvents[1].eventId).toBe('ev-later');
    expect(hub.upcomingEvents[1]).toEqual({
      eventId: 'ev-later',
      title: 'Region Race 1',
      eventType: 'race',
      startsAt: '2027-06-20T14:00:00.000Z',
      endsAt: '2027-06-20T18:00:00.000Z',
      location: 'Corner Canyon',
      weatherStatus: 'modified',
      weatherNote: 'Dusty course — bring extra water',
    });
    // Ensure private fields (sessionPlan / coachNotes) are strictly excluded
    expect(hub.upcomingEvents[0]).not.toHaveProperty('sessionPlan');
    expect(hub.upcomingEvents[0]).not.toHaveProperty('organizationId');
  });
});
