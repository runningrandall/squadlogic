import type { Athlete } from '../../domain/athlete.js';
import { signGoalIntakeToken, type AthleteGoal } from '../../domain/athlete-goal.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { AthleteGoalService } from '../athlete-goal-service.js';

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '',
    dateOfBirth: '2011-01-01',
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    notes: null,
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

function makeGoal(overrides: Partial<AthleteGoal> = {}): AthleteGoal {
  return {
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
    riderStatement: 'Finish every region race strong!',
    skillGoal: 'Cornering',
    coachNotes: null,
    status: 'active',
    submittedBy: 'coach',
    targetWeeklyHours: null,
    targetWeeklyMiles: null,
    targetWeeklyElevationFeet: null,
    targetPeakCtl: null,
    baseline: {
      capturedAt: '2027-04-01T00:00:00Z',
      startingCtl: 10,
      baselineWeeklyHours: 2.5,
      baselineWeeklyMiles: 15,
      baselineWeeklyElevationFeet: 1000,
      baselineTimeTrialSeconds: 780,
      baselineSkillAverage: 2.8,
    },
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

describe('AthleteGoalService', () => {
  const goalRepo = {
    upsert: vi.fn(),
    getByAthleteAndSeason: vi.fn(),
    listBySeason: vi.fn(),
    listByAthlete: vi.fn(),
    delete: vi.fn(),
  };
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
  const skillRepo = {
    create: vi.fn(),
    listByTeam: vi.fn(),
    listByAthlete: vi.fn(),
    delete: vi.fn(),
  };
  const orgSecrets = {
    getOrCreateGoalSigningSecret: vi.fn(),
  };

  let service: AthleteGoalService;

  beforeEach(() => {
    vi.clearAllMocks();
    orgSecrets.getOrCreateGoalSigningSecret.mockResolvedValue('test-goal-signing-secret-123456');
    goalRepo.upsert.mockImplementation(async (input) => ({
      ...input,
      createdAt: '2027-04-01T00:00:00Z',
      updatedAt: '2027-04-01T00:00:00Z',
    }));
    service = new AthleteGoalService(
      goalRepo,
      athleteRepo,
      activityRepo,
      timeTrialRepo,
      skillRepo,
      orgSecrets,
    );
  });

  it('gets athlete goal with requirements or returns null when unset', async () => {
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    expect(await service.getAthleteGoal('org-1', 'ath-1', 2027)).toBeNull();

    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(makeGoal());
    const found = await service.getAthleteGoal('org-1', 'ath-1', 2027);
    expect(found?.goal.riderStatement).toBe('Finish every region race strong!');
    expect(found?.requirements.targetWeeklyHours).toBeGreaterThan(0);
  });

  it('saves athlete goal capturing automatic baseline on first save and preserving it on updates', async () => {
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(
      service.saveAthleteGoal('org-1', 'missing', {
        seasonYear: 2027,
        teamId: 't1',
        primaryFocus: 'finish_races',
        categoryTier: 'freshman_jvb',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 4,
        riderStatement: 'Go fast',
        status: 'active',
      }),
    ).rejects.toThrow(NotFoundError);

    // First save captures baseline from Strava + TT + Skills
    athleteRepo.getById.mockResolvedValue(makeAthlete());
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    activityRepo.listByAthlete.mockResolvedValueOnce({
      items: [
        {
          organizationId: 'org-1',
          athleteId: 'ath-1',
          teamId: 't1',
          externalId: 'e1',
          activityDate: '2027-04-01',
          sportType: 'MountainBikeRide',
          distanceMeters: 16093.44,
          elevationGainMeters: 304.8,
          movingTimeSeconds: 3600,
          createdAt: '',
          updatedAt: '',
        },
      ],
    });
    timeTrialRepo.listResultsByAthlete.mockResolvedValueOnce({
      items: [
        { recordedDate: '2027-04-15', durationSeconds: 750 },
        { recordedDate: '2027-03-20', durationSeconds: 800 },
      ],
    });
    skillRepo.listByAthlete.mockResolvedValueOnce({
      items: [
        { assessedAt: '2027-04-10', averageScore: 3.2 },
        { assessedAt: '2027-03-25', averageScore: 2.5 },
      ],
    });

    const created = await service.saveAthleteGoal(
      'org-1',
      'ath-1',
      {
        seasonYear: 2027,
        teamId: 't1',
        primaryFocus: 'move_up_group',
        categoryTier: 'jva',
        targetEventName: 'State Champs',
        targetEventDate: '2027-10-23',
        committedDaysPerWeek: 4,
        committedHoursPerWeek: 5,
        riderStatement: 'Move up to Group 2',
        skillGoal: 'Switchbacks',
        coachNotes: 'Strong climber',
        status: 'active',
      },
      new Date('2027-04-02T12:00:00Z'),
    );

    expect(created.goal.baseline?.baselineTimeTrialSeconds).toBe(800);
    expect(created.goal.baseline?.baselineSkillAverage).toBe(2.5);

    // Subsequent save without refreshBaseline preserves original baseline
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(created.goal);
    const updated = await service.saveAthleteGoal('org-1', 'ath-1', {
      seasonYear: 2027,
      teamId: '',
      primaryFocus: 'podium_state',
      categoryTier: 'jva',
      committedDaysPerWeek: 4,
      committedHoursPerWeek: 5,
      riderStatement: 'Updated statement',
      status: 'active',
    });
    expect(updated.goal.baseline).toEqual(created.goal.baseline);
    expect(activityRepo.listByAthlete).toHaveBeenCalledTimes(1);
  });

  it('generates, inspects, and submits zero-login athlete goal intake links', async () => {
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.generateIntakeLink('org-1', 'missing', 't1', 2027)).rejects.toThrow(
      NotFoundError,
    );

    athleteRepo.getById.mockResolvedValue(makeAthlete());
    const link = await service.generateIntakeLink('org-1', 'ath-1', 't1', 2027, 'https://team.test/');
    expect(link.intakeUrl).toContain('https://team.test/goals/intake?orgId=org-1&token=');

    // Inspect invalid token
    await expect(service.inspectIntakeToken('', '')).rejects.toThrow(ValidationError);
    await expect(service.inspectIntakeToken('org-1', 'bad.token')).rejects.toThrow(ValidationError);

    // Inspect valid token (missing athlete)
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.inspectIntakeToken('org-1', link.token)).rejects.toThrow(NotFoundError);

    // Inspect valid token with existing goal, then with no existing goal
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(makeGoal());
    const info = await service.inspectIntakeToken('org-1', link.token);
    expect(info.athleteFirstName).toBe('Alex');
    expect(info.existingGoal?.riderStatement).toBe('Finish every region race strong!');

    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    const infoEmpty = await service.inspectIntakeToken('org-1', link.token);
    expect(infoEmpty.existingGoal).toBeNull();
    expect(infoEmpty.teamBranding).toBeNull();

    // Inspect valid token with optional teamBranding attached
    const brandProfileRepo = {
      getByTeam: vi.fn().mockResolvedValueOnce({
        organizationId: 'org-1',
        teamId: 't1',
        teamDisplayName: 'Lehi Composite MTB',
        tagline: null,
        logoUrl: 'https://cdn/lehi.png',
        primaryColor: '#1d4ed8',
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
    };
    const brandedGoalService = new AthleteGoalService(
      goalRepo,
      athleteRepo,
      activityRepo,
      timeTrialRepo,
      skillRepo,
      orgSecrets,
      brandProfileRepo,
    );
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    const brandedInfo = await brandedGoalService.inspectIntakeToken('org-1', link.token);
    expect(brandedInfo.teamBranding).toEqual({
      teamDisplayName: 'Lehi Composite MTB',
      logoUrl: 'https://cdn/lehi.png',
      primaryColor: '#1d4ed8',
      accentColor: '#0f172a',
    });

    // Default baseUrl
    const defaultLink = await service.generateIntakeLink('org-1', 'ath-1', 't1', 2027);
    expect(defaultLink.intakeUrl).toContain('https://squadlogic.io/goals/intake');

    // Public submit invalid token
    await expect(
      service.submitPublicGoalIntake({
        organizationId: 'org-1',
        token: 'bad.tok',
        primaryFocus: 'build_skills',
        categoryTier: 'devo',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 3,
        riderStatement: 'Ride more trails',
      }),
    ).rejects.toThrow(ValidationError);

    // Public submit missing athlete
    const validTok = signGoalIntakeToken(
      {
        organizationId: 'org-1',
        athleteId: 'ath-1',
        teamId: 't1',
        seasonYear: 2027,
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      'test-goal-signing-secret-123456',
    );
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(
      service.submitPublicGoalIntake({
        organizationId: 'org-1',
        token: validTok,
        primaryFocus: 'build_skills',
        categoryTier: 'devo',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 3,
        riderStatement: 'Ride more trails',
      }),
    ).rejects.toThrow(NotFoundError);

    // Public submit happy path -> status pending_review, submittedBy athlete
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    activityRepo.listByAthlete.mockResolvedValueOnce({ items: [] });
    timeTrialRepo.listResultsByAthlete.mockResolvedValueOnce({ items: [] });
    skillRepo.listByAthlete.mockResolvedValueOnce({ items: [] });

    const submitted = await service.submitPublicGoalIntake({
      organizationId: 'org-1',
      token: validTok,
      primaryFocus: 'build_skills',
      categoryTier: 'devo',
      targetEventName: 'Region 1',
      targetEventDate: '2027-08-21',
      committedDaysPerWeek: 3,
      committedHoursPerWeek: 3,
      riderStatement: 'Clean the rock garden without dabbing!',
      skillGoal: 'Rock garden',
    });
    expect(submitted.goal.status).toBe('pending_review');
    expect(submitted.goal.submittedBy).toBe('athlete');

    // Re-submitting preserves existing baseline and coachNotes
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(
      makeGoal({ coachNotes: 'Keep steady', targetWeeklyHours: 5 }),
    );
    const resubmitted = await service.submitPublicGoalIntake({
      organizationId: 'org-1',
      token: validTok,
      primaryFocus: 'finish_races',
      categoryTier: 'freshman_jvb',
      committedDaysPerWeek: 3,
      committedHoursPerWeek: 4,
      riderStatement: 'Updated rider goal',
    });
    expect(resubmitted.goal.coachNotes).toBe('Keep steady');
    expect(resubmitted.goal.targetWeeklyHours).toBe(5);
  });

  it('lists all season goals with computed requirements', async () => {
    goalRepo.listBySeason.mockResolvedValueOnce({ items: [makeGoal()] });
    const list = await service.listSeasonGoals('org-1', 2027);
    expect(list).toHaveLength(1);
    expect(list[0].requirements.targetPeakCtl).toBeGreaterThan(0);
  });
});
