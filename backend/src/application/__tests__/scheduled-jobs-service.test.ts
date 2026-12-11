import type { Organization } from '../../domain/organization.js';
import type { PracticeEvent } from '../../domain/practice-event.js';
import type { StravaOrgConfig } from '../../domain/strava-sync.js';
import type { Team } from '../../domain/team.js';
import type { TeamsSyncConfig } from '../../domain/teams-sync.js';
import type { TeamTrainingWatchlist, TeamWatchlistRow } from '../athlete-training-service.js';
import { ScheduledJobsService } from '../scheduled-jobs-service.js';
import type { TeamStravaSummary } from '../strava-sync-service.js';

function makeOrg(overrides: Partial<Organization> = {}): Organization {
  return {
    organizationId: 'org-1',
    name: 'Front Range MTB',
    slug: 'front-range-mtb',
    status: 'active',
    ownerUserId: 'user-1',
    billingEmail: 'admin@frontrange.org',
    phone: '555-0100',
    address: '123 Trail Way',
    city: 'Boulder',
    state: 'CO',
    zip: '80302',
    timezone: 'America/Denver',
    config: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTeam(overrides: Partial<Team> = {}): Team {
  return {
    teamId: 'team-1',
    organizationId: 'org-1',
    name: 'Varsity Composite',
    sport: 'Mountain Biking',
    season: 'Fall 2026',
    status: 'active',
    description: '',
    maxRosterSize: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeStravaConfig(overrides: Partial<StravaOrgConfig> = {}): StravaOrgConfig {
  return {
    enabled: true,
    clientId: 'client-123',
    clientSecret: 'secret-456',
    signingSecret: 'signing-789',
    riderTokens: {
      'ath-1': {
        stravaAthleteId: '1001',
        accessToken: 'acc-1',
        refreshToken: 'ref-1',
        expiresAt: 9999999999,
      },
    },
    ...overrides,
  };
}

function makeTeamsConfig(overrides: Partial<TeamsSyncConfig> = {}): TeamsSyncConfig {
  return {
    enabled: true,
    inviteMode: 'guardians_and_riders',
    webhooks: {
      coaches: 'https://hooks.test/coaches',
    },
    ...overrides,
  };
}

function makeSummary(overrides: Partial<TeamStravaSummary> = {}): TeamStravaSummary {
  return {
    teamId: 'team-1',
    connectedRiders: 2,
    totalMiles7d: 54.3,
    totalElevationFeet7d: 4200,
    totalMiles30d: 195.8,
    totalElevationFeet30d: 14500,
    riders: [
      {
        athleteId: 'ath-1',
        firstName: 'Alex',
        lastName: 'Rider',
        connected: true,
        stravaConsentBy: 'Pat',
        stravaConsentAt: '2026-01-01T00:00:00.000Z',
        rides7d: 3,
        miles7d: 32.1,
        elevationFeet7d: 2600,
        hours7d: 3.1,
        rides30d: 10,
        miles30d: 110.4,
        elevationFeet30d: 8900,
        hours30d: 11.2,
      },
      {
        athleteId: 'ath-2',
        firstName: 'Sam',
        lastName: 'Climber',
        connected: true,
        stravaConsentBy: 'Jordan',
        stravaConsentAt: '2026-01-01T00:00:00.000Z',
        rides7d: 2,
        miles7d: 22.2,
        elevationFeet7d: 1600,
        hours7d: 2.2,
        rides30d: 8,
        miles30d: 85.4,
        elevationFeet30d: 5600,
        hours30d: 8.5,
      },
    ],
    ...overrides,
  };
}

function makeWatchlistRow(overrides: Partial<TeamWatchlistRow> = {}): TeamWatchlistRow {
  return {
    athleteId: 'ath-1',
    firstName: 'Alex',
    lastName: 'Rider',
    connected: true,
    status: 'overtraining_risk',
    fitnessCtl: 40,
    fatigueAtl: 65,
    formTsb: -25,
    acwr: 1.62,
    ctlRamp7d: 8.5,
    consecutiveActiveDays: 7,
    daysSinceLastRide: 0,
    miles7d: 32.1,
    miles30d: 110.4,
    seasonMiles: 400,
    seasonElevationFeet: 30000,
    alerts: [],
    ...overrides,
  };
}

function makeWatchlist(overrides: Partial<TeamTrainingWatchlist> = {}): TeamTrainingWatchlist {
  return {
    teamId: 'team-1',
    seasonStart: '2026-01-01',
    seasonEnd: '2026-12-31',
    flaggedCount: 0,
    connectedCount: 2,
    flaggedRiders: [],
    riders: [],
    ...overrides,
  };
}

function makePracticeEvent(overrides: Partial<PracticeEvent> = {}): PracticeEvent {
  return {
    eventId: 'ev-1',
    organizationId: 'org-1',
    teamId: 'team-1',
    type: 'practice',
    title: 'Tuesday Trail Ride',
    startsAt: '2026-12-15T23:00:00.000Z',
    endsAt: '2026-12-16T01:00:00.000Z',
    locationName: 'Betasso Preserve',
    trailSyncBooked: true,
    weatherStatus: 'scheduled',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('ScheduledJobsService', () => {
  const organizationRepo = { list: vi.fn() };
  const teamRepo = { listByOrganization: vi.fn() };
  const orgSecrets = { getStravaConfig: vi.fn(), getTeamsConfig: vi.fn() };
  const stravaSyncService = { syncTeamActivities: vi.fn(), getTeamVolumeSummary: vi.fn() };
  const athleteTrainingService = { getTeamWatchlist: vi.fn() };
  const practiceEventRepo = { listByTeam: vi.fn() };
  const eventPublisher = { publish: vi.fn() };

  let service: ScheduledJobsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ScheduledJobsService({
      organizationRepo,
      teamRepo,
      orgSecrets,
      stravaSyncService,
      athleteTrainingService,
      practiceEventRepo,
      eventPublisher,
    });
  });

  describe('runDailyStravaSync', () => {
    it('paginates active organizations and teams, skips disabled/empty Strava configs, and aggregates sync totals', async () => {
      organizationRepo.list
        .mockResolvedValueOnce({
          items: [
            makeOrg({ organizationId: 'org-1', status: 'active' }),
            makeOrg({ organizationId: 'org-inactive', status: 'inactive' }),
            makeOrg({ organizationId: 'org-disabled', status: 'active' }),
          ],
          cursor: 'page-2',
        })
        .mockResolvedValueOnce({
          items: [makeOrg({ organizationId: 'org-empty-riders', status: 'active' })],
          cursor: undefined,
        });

      orgSecrets.getStravaConfig
        .mockResolvedValueOnce(makeStravaConfig())
        .mockResolvedValueOnce({ enabled: false })
        .mockResolvedValueOnce(makeStravaConfig({ riderTokens: {} }));

      teamRepo.listByOrganization
        .mockResolvedValueOnce({
          items: [
            makeTeam({ teamId: 'team-1', status: 'active' }),
            makeTeam({ teamId: 'team-archived', status: 'archived' }),
          ],
          cursor: 't-page-2',
        })
        .mockResolvedValueOnce({
          items: [makeTeam({ teamId: 'team-2', status: 'active' })],
          cursor: undefined,
        });

      stravaSyncService.syncTeamActivities
        .mockResolvedValueOnce({
          syncedRiders: 3,
          activitiesUpserted: 7,
          errors: [{ athleteId: 'ath-9', message: 'Token expired' }],
        })
        .mockResolvedValueOnce({
          syncedRiders: 2,
          activitiesUpserted: 4,
          errors: [],
        });

      const result = await service.runDailyStravaSync(7);

      expect(result).toEqual({
        jobType: 'daily_strava_sync',
        organizationsProcessed: 3,
        teamsProcessed: 2,
        syncedAthletes: 5,
        activitiesUpserted: 11,
        errors: [
          {
            organizationId: 'org-1',
            teamId: 'team-1',
            athleteId: 'ath-9',
            message: 'Token expired',
          },
        ],
      });
      expect(stravaSyncService.syncTeamActivities).toHaveBeenCalledWith('org-1', 'team-1', 7);
      expect(stravaSyncService.syncTeamActivities).toHaveBeenCalledWith('org-1', 'team-2', 7);
    });

    it('isolates per-org and per-team errors so other orgs/teams still complete', async () => {
      organizationRepo.list.mockResolvedValueOnce({
        items: [
          makeOrg({ organizationId: 'org-err' }),
          makeOrg({ organizationId: 'org-partial' }),
        ],
      });

      orgSecrets.getStravaConfig
        .mockRejectedValueOnce(new Error('SecretsManager throttle'))
        .mockResolvedValueOnce(makeStravaConfig());

      teamRepo.listByOrganization.mockResolvedValueOnce({
        items: [
          makeTeam({ organizationId: 'org-partial', teamId: 'team-bad' }),
          makeTeam({ organizationId: 'org-partial', teamId: 'team-good' }),
        ],
      });

      stravaSyncService.syncTeamActivities
        .mockRejectedValueOnce('non-Error failure')
        .mockResolvedValueOnce({
          syncedRiders: 4,
          activitiesUpserted: 12,
          errors: [],
        });

      const result = await service.runDailyStravaSync();

      expect(result).toEqual({
        jobType: 'daily_strava_sync',
        organizationsProcessed: 2,
        teamsProcessed: 2,
        syncedAthletes: 4,
        activitiesUpserted: 12,
        errors: [
          {
            organizationId: 'org-err',
            message: 'SecretsManager throttle',
          },
          {
            organizationId: 'org-partial',
            teamId: 'team-bad',
            message: 'Unknown scheduled job error',
          },
        ],
      });
    });

    it('skips organizations with undefined riderTokens cleanly', async () => {
      organizationRepo.list.mockResolvedValueOnce({
        items: [makeOrg({ organizationId: 'org-1' })],
      });
      orgSecrets.getStravaConfig.mockResolvedValueOnce({
        enabled: true,
        clientId: 'cid',
        clientSecret: 'csec',
      });

      const result = await service.runDailyStravaSync();
      expect(result.organizationsProcessed).toBe(1);
      expect(result.teamsProcessed).toBe(0);
      expect(result.errors).toEqual([]);
    });
  });

  describe('runWeeklyCoachesBrief', () => {
    const fixedNow = new Date('2026-12-11T14:00:00.000Z'); // Friday 7:00 AM MT

    it('publishes enriched Friday #Coaches briefings with Strava volume, watchlist alerts, and next-7-day practice readiness', async () => {
      organizationRepo.list.mockResolvedValueOnce({
        items: [makeOrg({ organizationId: 'org-1' })],
      });
      orgSecrets.getTeamsConfig.mockResolvedValueOnce(makeTeamsConfig());
      orgSecrets.getStravaConfig.mockResolvedValueOnce(makeStravaConfig());
      teamRepo.listByOrganization.mockResolvedValueOnce({
        items: [makeTeam({ teamId: 'team-1', name: 'Varsity MTB' })],
      });
      stravaSyncService.getTeamVolumeSummary.mockResolvedValueOnce(makeSummary());

      const sixFlagged: TeamWatchlistRow[] = [
        makeWatchlistRow({ athleteId: 'a1', firstName: 'Alex', lastName: 'One', status: 'overtraining_risk' }),
        makeWatchlistRow({ athleteId: 'a2', firstName: 'Bri', lastName: 'Two', status: 'rest_needed' }),
        makeWatchlistRow({ athleteId: 'a3', firstName: 'Cam', lastName: 'Three', status: 'caution' }),
        makeWatchlistRow({ athleteId: 'a4', firstName: 'Dan', lastName: 'Four', status: 'inactive' }),
        makeWatchlistRow({ athleteId: 'a5', firstName: 'Eli', lastName: 'Five', status: 'caution' }),
        makeWatchlistRow({ athleteId: 'a6', firstName: 'Fay', lastName: 'Six', status: 'inactive' }),
      ];
      athleteTrainingService.getTeamWatchlist.mockResolvedValueOnce(
        makeWatchlist({ flaggedCount: 6, connectedCount: 10, flaggedRiders: sixFlagged }),
      );

      practiceEventRepo.listByTeam.mockResolvedValueOnce({
        items: [
          // Past event (ignored)
          makePracticeEvent({ eventId: 'past', startsAt: '2026-12-10T10:00:00.000Z' }),
          // Far future event > 7 days (ignored)
          makePracticeEvent({ eventId: 'far', startsAt: '2026-12-25T10:00:00.000Z' }),
          // Upcoming events within 7 days (unsorted to verify sorting)
          makePracticeEvent({
            eventId: 'ev-2',
            title: 'Thursday Skills',
            startsAt: '2026-12-17T23:00:00.000Z',
            weatherStatus: 'modified',
            trailSyncBooked: false,
          }),
          makePracticeEvent({
            eventId: 'ev-1',
            title: 'Tuesday Trail Ride',
            startsAt: '2026-12-15T23:00:00.000Z',
            weatherStatus: 'scheduled',
            trailSyncBooked: true,
          }),
        ],
      });

      const result = await service.runWeeklyCoachesBrief(fixedNow);

      expect(result).toEqual({
        jobType: 'weekly_coaches_brief',
        organizationsProcessed: 1,
        teamsProcessed: 1,
        briefsSent: 1,
        skipped: 0,
        errors: [],
      });

      expect(eventPublisher.publish).toHaveBeenCalledWith('WeeklySummaryGenerated', {
        organizationId: 'org-1',
        teamId: 'team-1',
        teamName: 'Varsity MTB',
        connectedRiders: 2,
        totalMiles7d: 54.3,
        totalElevationFeet7d: 4200,
        totalMiles30d: 195.8,
        topRiders: 'Alex Rider (32.1 mi), Sam Climber (22.2 mi)',
        flaggedWatchlistCount: 6,
        flaggedWatchlistSummary:
          'Alex One (overtraining risk), Bri Two (rest needed), Cam Three (caution), Dan Four (inactive), Eli Five (caution) +1 more',
        upcomingPracticesCount: 2,
        upcomingPracticesSummary:
          '2 event(s) — Next: Tuesday Trail Ride (2026-12-15); 1 weather alert(s); 1 pending TrailSync',
      });
    });

    it('handles optimal watchlist, zero connected riders, zero upcoming events, and skips unconfigured teams', async () => {
      organizationRepo.list.mockResolvedValueOnce({
        items: [
          makeOrg({ organizationId: 'org-no-teams' }),
          makeOrg({ organizationId: 'org-active' }),
        ],
      });

      // org-no-teams: Teams webhook disabled -> skips both active teams
      orgSecrets.getTeamsConfig
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(makeTeamsConfig());
      orgSecrets.getStravaConfig
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ enabled: false });

      teamRepo.listByOrganization
        .mockResolvedValueOnce({
          items: [makeTeam({ organizationId: 'org-no-teams', teamId: 't-skip-1' })],
        })
        .mockResolvedValueOnce({
          items: [
            makeTeam({ organizationId: 'org-active', teamId: 't-empty' }),
            makeTeam({ organizationId: 'org-active', teamId: 't-practice-only' }),
            makeTeam({ organizationId: 'org-active', teamId: 't-optimal' }),
          ],
        });

      // t-empty: Strava disabled, 0 connected, 0 flagged, 0 upcoming -> skipped
      stravaSyncService.getTeamVolumeSummary
        .mockResolvedValueOnce(makeSummary({ connectedRiders: 0, riders: [] }))
        .mockResolvedValueOnce(makeSummary({ connectedRiders: 0, riders: [] }))
        .mockResolvedValueOnce(
          makeSummary({
            connectedRiders: 1,
            totalMiles7d: 0,
            riders: [
              {
                athleteId: 'ath-1',
                firstName: 'Alex',
                lastName: 'Rider',
                connected: true,
                stravaConsentBy: null,
                stravaConsentAt: null,
                rides7d: 0,
                miles7d: 0,
                elevationFeet7d: 0,
                hours7d: 0,
                rides30d: 0,
                miles30d: 0,
                elevationFeet30d: 0,
                hours30d: 0,
              },
            ],
          }),
        );

      athleteTrainingService.getTeamWatchlist
        .mockResolvedValueOnce(makeWatchlist({ connectedCount: 0, flaggedCount: 0 }))
        .mockResolvedValueOnce(makeWatchlist({ connectedCount: 0, flaggedCount: 0 }))
        .mockResolvedValueOnce(makeWatchlist({ connectedCount: 1, flaggedCount: 0 }));

      practiceEventRepo.listByTeam
        .mockResolvedValueOnce({ items: [] })
        .mockResolvedValueOnce({
          items: [
            makePracticeEvent({
              eventId: 'ev-cancelled',
              title: 'Saturday Ride',
              startsAt: '2026-12-12T16:00:00.000Z',
              weatherStatus: 'cancelled',
              trailSyncBooked: false,
            }),
          ],
        })
        .mockResolvedValueOnce({ items: [] });

      const result = await service.runWeeklyCoachesBrief(fixedNow);

      expect(result).toEqual({
        jobType: 'weekly_coaches_brief',
        organizationsProcessed: 2,
        teamsProcessed: 4,
        briefsSent: 2,
        skipped: 2,
        errors: [],
      });

      expect(eventPublisher.publish).toHaveBeenNthCalledWith(
        1,
        'WeeklySummaryGenerated',
        expect.objectContaining({
          teamId: 't-practice-only',
          topRiders: 'No Strava rides logged in the last 7 days',
          flaggedWatchlistSummary: 'No Strava-connected riders',
          upcomingPracticesSummary: '1 event(s) — Next: Saturday Ride (2026-12-12); 1 weather alert(s)',
        }),
      );

      expect(eventPublisher.publish).toHaveBeenNthCalledWith(
        2,
        'WeeklySummaryGenerated',
        expect.objectContaining({
          teamId: 't-optimal',
          flaggedWatchlistSummary: 'All connected riders in optimal/fresh range',
          upcomingPracticesSummary: 'No practices scheduled in the next 7 days',
        }),
      );
    });

    it('isolates org and team failures during weekly coaches briefing', async () => {
      organizationRepo.list.mockResolvedValueOnce({
        items: [
          makeOrg({ organizationId: 'org-boom' }),
          makeOrg({ organizationId: 'org-mixed' }),
        ],
      });

      orgSecrets.getTeamsConfig
        .mockRejectedValueOnce(new Error('Org secrets failed'))
        .mockResolvedValueOnce(makeTeamsConfig());
      orgSecrets.getStravaConfig
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(makeStravaConfig());

      teamRepo.listByOrganization
        .mockResolvedValueOnce({ items: [] })
        .mockResolvedValueOnce({
          items: [
            makeTeam({ organizationId: 'org-mixed', teamId: 'team-fail' }),
            makeTeam({ organizationId: 'org-mixed', teamId: 'team-ok' }),
          ],
        });

      stravaSyncService.getTeamVolumeSummary
        .mockRejectedValueOnce(new Error('Dynamo timeout'))
        .mockResolvedValueOnce(makeSummary());
      athleteTrainingService.getTeamWatchlist
        .mockResolvedValueOnce(makeWatchlist())
        .mockResolvedValueOnce(
          makeWatchlist({
            flaggedCount: 1,
            connectedCount: 2,
            flaggedRiders: [makeWatchlistRow()],
          }),
        );
      practiceEventRepo.listByTeam
        .mockResolvedValueOnce({ items: [] })
        .mockResolvedValueOnce({ items: [] });

      const result = await service.runWeeklyCoachesBrief();

      expect(result).toEqual({
        jobType: 'weekly_coaches_brief',
        organizationsProcessed: 2,
        teamsProcessed: 2,
        briefsSent: 1,
        skipped: 0,
        errors: [
          { organizationId: 'org-boom', message: 'Org secrets failed' },
          { organizationId: 'org-mixed', teamId: 'team-fail', message: 'Dynamo timeout' },
        ],
      });
    });
  });
});
