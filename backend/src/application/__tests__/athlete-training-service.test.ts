import type { Athlete } from '../../domain/athlete.js';
import type { RiderActivity } from '../../domain/strava-sync.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { AthleteTrainingService } from '../athlete-training-service.js';

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '',
    dateOfBirth: '2011-01-01',
    grade: 10,
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    stravaAthleteId: '999',
    stravaConsentBy: 'Pat Rider',
    stravaConsentAt: '2027-04-01T00:00:00Z',
    notes: null,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function makeActivity(overrides: Partial<RiderActivity> = {}): RiderActivity {
  return {
    organizationId: 'org-1',
    athleteId: 'ath-1',
    teamId: 't1',
    externalId: 'ext-1',
    activityDate: '2027-06-14',
    sportType: 'MountainBikeRide',
    distanceMeters: 16093.44,
    elevationGainMeters: 304.8,
    movingTimeSeconds: 3600,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('AthleteTrainingService', () => {
  const athleteRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const activityRepo = {
    upsert: vi.fn(),
    listByAthlete: vi.fn(),
    listByTeam: vi.fn(),
    deleteByAthlete: vi.fn(),
  };
  const timeTrialRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByTeam: vi.fn(),
    delete: vi.fn(),
    upsertResult: vi.fn(),
    listResultsByTimeTrial: vi.fn(),
    listResultsByAthlete: vi.fn(),
  };
  const attendanceRepo = {
    upsert: vi.fn(),
    getByEventAndAthlete: vi.fn(),
    listByEvent: vi.fn(),
    listByAthlete: vi.fn(),
  };

  let service: AthleteTrainingService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AthleteTrainingService(
      athleteRepo,
      activityRepo,
      timeTrialRepo,
      attendanceRepo,
    );
  });

  it('builds individual athlete training dashboard with TT & attendance correlation', async () => {
    const now = new Date('2027-06-15T12:00:00Z');
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete());
    activityRepo.listByAthlete.mockResolvedValueOnce({
      items: [makeActivity({ activityDate: '2027-06-14' })],
      cursor: undefined,
    });
    timeTrialRepo.listResultsByAthlete.mockResolvedValueOnce({
      items: [
        {
          organizationId: 'org-1',
          timeTrialId: 'tt-1',
          teamId: 't1',
          athleteId: 'ath-1',
          recordedDate: '2027-05-15',
          durationSeconds: 780,
          lapsCompleted: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      cursor: undefined,
    });
    attendanceRepo.listByAthlete.mockResolvedValueOnce({
      items: [
        { organizationId: 'org-1', eventId: 'e1', teamId: 't1', athleteId: 'ath-1', eventDate: '2027-05-10', checkedInAt: '2027-05-10T23:30:00Z', checkedOutAt: '2027-05-11T01:30:00Z', abcdePassed: true, checkedInBy: 'c1', clientMutationId: 'm1', createdAt: '', updatedAt: '' },
        { organizationId: 'org-1', eventId: 'e2', teamId: 't1', athleteId: 'ath-1', eventDate: '2027-05-12', checkedInAt: null, checkedOutAt: null, abcdePassed: false, checkedInBy: 'c1', clientMutationId: 'm2', createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    const dash = await service.getAthleteDashboard(
      'org-1',
      'ath-1',
      { seasonStart: '2027-04-01', seasonEnd: '2027-11-15' },
      now,
    );

    expect(dash.athlete.stravaConnected).toBe(true);
    expect(dash.analytics.season.miles).toBe(10);
    expect(dash.timeTrials).toHaveLength(1);
    expect(dash.attendance).toEqual({ totalRecords: 2, presentCount: 1, attendanceRatePct: 50 });
  });

  it('validates season window dates and throws NotFoundError for missing athlete', async () => {
    await expect(
      service.getAthleteDashboard('org-1', 'ath-1', { seasonStart: 'bad-date' }),
    ).rejects.toThrow(ValidationError);

    await expect(
      service.getAthleteDashboard('org-1', 'ath-1', {
        seasonStart: '2027-10-01',
        seasonEnd: '2027-05-01',
      }),
    ).rejects.toThrow('on or before');

    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.getAthleteDashboard('org-1', 'missing')).rejects.toThrow(NotFoundError);
  });

  it('builds team training watchlist sorting flagged riders first', async () => {
    const now = new Date('2027-06-15T12:00:00Z');
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        makeAthlete({ athleteId: 'ath-inactive', firstName: 'Idle', lastName: 'Rider', stravaAthleteId: '101' }),
        makeAthlete({ athleteId: 'ath-disc', firstName: 'No', lastName: 'Strava', stravaAthleteId: '' }),
        makeAthlete({ athleteId: 'ath-arch', status: 'inactive' }),
      ],
      cursor: undefined,
    });
    activityRepo.listByTeam.mockResolvedValueOnce({
      items: [makeActivity({ athleteId: 'ath-inactive', activityDate: '2027-05-01' })],
      cursor: undefined,
    });

    const wl = await service.getTeamWatchlist('org-1', 't1', {}, now);
    expect(wl.connectedCount).toBe(1);
    expect(wl.flaggedCount).toBe(1);
    expect(wl.flaggedRiders[0].athleteId).toBe('ath-inactive');
    expect(wl.riders).toHaveLength(2);
  });

  it('includes goalSummary on athlete dashboard when optional goalRepo returns a season goal', async () => {
    const goalRepo = {
      upsert: vi.fn(),
      listBySeason: vi.fn(),
      listByAthlete: vi.fn(),
      delete: vi.fn(),
      getByAthleteAndSeason: vi.fn().mockResolvedValueOnce({
        organizationId: 'org-1',
        seasonYear: 2027,
        athleteId: 'ath-1',
        teamId: 't1',
        primaryFocus: 'finish_races',
        categoryTier: 'freshman_jvb',
        targetEventName: 'State Champs',
        targetEventDate: '2027-10-23',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 4,
        riderStatement: 'Finish strong!',
        skillGoal: null,
        coachNotes: null,
        status: 'active',
        submittedBy: 'athlete',
        targetWeeklyHours: null,
        targetWeeklyMiles: null,
        targetWeeklyElevationFeet: null,
        targetPeakCtl: null,
        baseline: null,
        createdAt: '',
        updatedAt: '',
      }),
    };

    const withGoals = new AthleteTrainingService(
      athleteRepo,
      activityRepo,
      timeTrialRepo,
      attendanceRepo,
      goalRepo,
    );

    athleteRepo.getById.mockResolvedValueOnce(makeAthlete());
    activityRepo.listByAthlete.mockResolvedValueOnce({ items: [], cursor: undefined });
    timeTrialRepo.listResultsByAthlete.mockResolvedValueOnce({ items: [], cursor: undefined });
    attendanceRepo.listByAthlete.mockResolvedValueOnce({ items: [], cursor: undefined });

    const dash = await withGoals.getAthleteDashboard(
      'org-1',
      'ath-1',
      { seasonStart: '2027-04-01', seasonEnd: '2027-11-15' },
      new Date('2027-06-15T12:00:00Z'),
    );
    expect(dash.goalSummary?.goal.riderStatement).toBe('Finish strong!');
    expect(dash.goalSummary?.requirements.targetPeakCtl).toBe(30);
    expect(dash.goalSummary?.progress.daysToTargetEvent).toBeGreaterThan(100);
  });
});
