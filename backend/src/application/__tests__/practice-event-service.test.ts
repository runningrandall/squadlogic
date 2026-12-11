import { PracticeEventService } from '../practice-event-service.js';
import { NotFoundError } from '../../lib/errors.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { PracticeEventRepository } from '../../ports/practice-event-repository.js';

const repo: vi.Mocked<PracticeEventRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByTeam: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};
const publisher: vi.Mocked<EventPublisher> = { publish: vi.fn() };

const baseEvent = {
  eventId: 'ev-1',
  organizationId: 'org-1',
  teamId: 'team-1',
  type: 'practice' as const,
  title: 'Tuesday Practice',
  startsAt: '2027-06-01T23:30:00.000Z',
  endsAt: '2027-06-02T01:30:00.000Z',
  locationName: 'Corner Canyon',
  trailheadUrl: 'https://maps.google.com',
  trailSyncBooked: true,
  weatherStatus: 'scheduled' as const,
  weatherNote: null,
  sessionPlan: { warmup: '10m', skillFocus: 'Corners', mainSet: 'Z2', coachNotes: '' },
  createdAt: '',
  updatedAt: '',
};

describe('PracticeEventService', () => {
  let service: PracticeEventService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PracticeEventService(repo, publisher);
  });

  it('creates events and publishes WeatherAlertIssued when created non-scheduled', async () => {
    repo.create.mockResolvedValueOnce(baseEvent);
    await service.createEvent('org-1', 'team-1', {
      type: 'practice',
      title: 'Tuesday Practice',
      startsAt: baseEvent.startsAt,
      endsAt: baseEvent.endsAt,
      locationName: 'Corner Canyon',
      trailSyncBooked: true,
      weatherStatus: 'scheduled',
    });
    expect(publisher.publish).toHaveBeenCalledTimes(1);

    repo.create.mockResolvedValueOnce({ ...baseEvent, weatherStatus: 'cancelled', weatherNote: null });
    await service.createEvent('org-1', 'team-1', {
      type: 'practice',
      title: 'Rain Out',
      startsAt: baseEvent.startsAt,
      endsAt: baseEvent.endsAt,
      locationName: 'Corner Canyon',
      trailSyncBooked: false,
      weatherStatus: 'cancelled',
    });
    expect(publisher.publish).toHaveBeenCalledWith('WeatherAlertIssued', expect.any(Object));
  });

  it('gets, lists, updates (with weather alert), and deletes events', async () => {
    repo.getById.mockResolvedValueOnce(null);
    await expect(service.getEvent('org-1', 'missing')).rejects.toThrow(NotFoundError);

    repo.listByTeam.mockResolvedValueOnce({ items: [baseEvent], cursor: undefined });
    expect((await service.listEventsByTeam('org-1', 'team-1')).items).toHaveLength(1);

    repo.getById.mockResolvedValueOnce(baseEvent);
    repo.update.mockResolvedValueOnce({ ...baseEvent, weatherStatus: 'cancelled', weatherNote: 'Lightning' });
    await service.updateEvent('org-1', 'ev-1', { weatherStatus: 'cancelled', weatherNote: 'Lightning' });
    expect(publisher.publish).toHaveBeenCalledWith(
      'WeatherAlertIssued',
      expect.objectContaining({ weatherStatus: 'cancelled' }),
    );

    repo.getById.mockResolvedValueOnce(baseEvent);
    await service.deleteEvent('org-1', 'ev-1');
    expect(repo.delete).toHaveBeenCalledWith('org-1', 'ev-1');
  });

  it('builds .ics feed across paginated events including cancelled events', async () => {
    repo.listByTeam
      .mockResolvedValueOnce({ items: [baseEvent], cursor: 'p2' })
      .mockResolvedValueOnce({
        items: [
          {
            ...baseEvent,
            eventId: 'ev-2',
            title: 'Storm Day',
            weatherStatus: 'cancelled',
            weatherNote: 'Muddy trails',
            trailheadUrl: null,
            sessionPlan: null,
          },
        ],
        cursor: undefined,
      });

    const ics = await service.buildTeamIcsFeed('org-1', 'team-1', 'Lehi MTB');
    expect(ics).toContain('SUMMARY:Tuesday Practice');
    expect(ics).toContain('SUMMARY:[CANCELLED] Storm Day');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).toContain('Trailhead Map: https://maps.google.com');
  });

  it('uses TeamBrandProfile display name and tagline in .ics feed with team name fallback', async () => {
    const brandProfileRepo = { getByTeam: vi.fn() };
    const teamRepo = { getById: vi.fn() };
    const brandedService = new PracticeEventService(repo, publisher, brandProfileRepo, teamRepo);

    repo.listByTeam.mockResolvedValue({ items: [baseEvent], cursor: undefined });

    brandProfileRepo.getByTeam.mockResolvedValueOnce({
      organizationId: 'org-1',
      teamId: 'team-1',
      teamDisplayName: 'Lehi Composite MTB',
      tagline: 'Trail Strong, Race Ready',
      logoUrl: null,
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
    });
    const brandedIcs = await brandedService.buildTeamIcsFeed('org-1', 'team-1');
    expect(brandedIcs).toContain('X-WR-CALNAME:Lehi Composite MTB');
    expect(brandedIcs).toContain('X-WR-CALDESC:Trail Strong\\, Race Ready');

    brandProfileRepo.getByTeam.mockResolvedValueOnce(null);
    teamRepo.getById.mockResolvedValueOnce({ name: 'Lehi Varsity' });
    const teamFallbackIcs = await brandedService.buildTeamIcsFeed('org-1', 'team-1');
    expect(teamFallbackIcs).toContain('X-WR-CALNAME:Lehi Varsity');
    expect(teamFallbackIcs).not.toContain('X-WR-CALDESC:');

    brandProfileRepo.getByTeam.mockResolvedValueOnce(null);
    teamRepo.getById.mockResolvedValueOnce(null);
    const defaultFallbackIcs = await brandedService.buildTeamIcsFeed('org-1', 'team-1');
    expect(defaultFallbackIcs).toContain('X-WR-CALNAME:SquadLogic Team Schedule');
  });
});
