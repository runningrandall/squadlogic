import type { Athlete } from '../../domain/athlete.js';
import {
  signGoalIntakeToken,
  verifyGoalIntakeToken,
  type AthleteGoal,
} from '../../domain/athlete-goal.js';
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../lib/errors.js';
import { trace } from '../../test-utils/trace.js';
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
    getGoalSigningSecret: vi.fn(),
    getOrCreateGoalSigningSecret: vi.fn(),
  };
  const teamMemberRepo = {
    listByTeam: vi.fn(),
    getByTeamAndMember: vi.fn(),
  };
  const tokenStateRepo = {
    getTokenState: vi.fn(),
    revokeJti: vi.fn(),
    revokeAthleteTokens: vi.fn(),
    consumeGoalTokenAndSave: vi.fn(),
  };

  let service: AthleteGoalService;

  beforeEach(() => {
    vi.clearAllMocks();
    orgSecrets.getGoalSigningSecret.mockResolvedValue('test-goal-signing-secret-123456');
    orgSecrets.getOrCreateGoalSigningSecret.mockResolvedValue('test-goal-signing-secret-123456');
    teamMemberRepo.getByTeamAndMember.mockResolvedValue({
      organizationId: 'org-1',
      teamId: 't1',
      memberType: 'athlete',
      memberId: 'ath-1',
      status: 'active',
    });
    teamMemberRepo.listByTeam.mockResolvedValue({
      items: [
        { organizationId: 'org-1', teamId: 't1', memberType: 'athlete', memberId: 'ath-1', status: 'active' },
      ],
      cursor: undefined,
    });
    tokenStateRepo.getTokenState.mockResolvedValue({ jtiState: null, revokedBefore: null });
    tokenStateRepo.revokeJti.mockResolvedValue(undefined);
    tokenStateRepo.revokeAthleteTokens.mockResolvedValue(undefined);
    tokenStateRepo.consumeGoalTokenAndSave.mockImplementation(async ({ goal }) => ({
      ...goal,
      createdAt: '2027-04-01T00:00:00Z',
      updatedAt: '2027-04-01T00:00:00Z',
    }));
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
      undefined,
      teamMemberRepo,
      tokenStateRepo,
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
  });

  it('generates 14-day single-use intake tokens with jti/iat, commits transactionally, and rejects replays/revocations with 409', async () => {
    trace("FR-023-AC-3");
    const now = new Date('2027-06-01T12:00:00Z');
    const nowSec = Math.floor(now.getTime() / 1000);

    // teamId required
    await expect(service.generateIntakeLink('org-1', 'ath-1', '', 2027)).rejects.toThrow(
      ValidationError,
    );

    // Athlete not found
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.generateIntakeLink('org-1', 'missing', 't1', 2027)).rejects.toThrow(
      NotFoundError,
    );

    // Athlete not an active member of team t1
    athleteRepo.getById.mockResolvedValue(makeAthlete());
    teamMemberRepo.getByTeamAndMember.mockResolvedValueOnce(null);
    await expect(service.generateIntakeLink('org-1', 'ath-1', 't1', 2027)).rejects.toThrow(
      NotFoundError,
    );

    // Valid link generation: exp - iat === 1209600 (14d)
    const link = await service.generateIntakeLink(
      'org-1',
      'ath-1',
      't1',
      2027,
      'https://team.test/',
      now,
    );
    expect(link.intakeUrl).toContain('https://team.test/goals/intake?orgId=org-1&token=');
    const decoded = verifyGoalIntakeToken(link.token, 'test-goal-signing-secret-123456', nowSec);
    expect(decoded).not.toBeNull();
    expect(decoded!.exp - decoded!.iat).toBe(1209600);
    expect(decoded!.jti).toBe(link.jti);

    // Inspect valid token with existing goal and teamBranding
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
      teamMemberRepo,
      tokenStateRepo,
    );
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(makeGoal());
    const info = await brandedGoalService.inspectIntakeToken('org-1', link.token, now);
    expect(info.athleteFirstName).toBe('Alex');
    expect(info.existingGoal?.riderStatement).toBe('Finish every region race strong!');
    expect(info.teamBranding?.teamDisplayName).toBe('Lehi Composite MTB');

    // Submit atomically via consumeGoalTokenAndSave
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    activityRepo.listByAthlete.mockResolvedValueOnce({ items: [] });
    timeTrialRepo.listResultsByAthlete.mockResolvedValueOnce({ items: [] });
    skillRepo.listByAthlete.mockResolvedValueOnce({ items: [] });

    const submitted = await service.submitPublicGoalIntake(
      {
        organizationId: 'org-1',
        token: link.token,
        primaryFocus: 'build_skills',
        categoryTier: 'devo',
        targetEventName: 'Region 1',
        targetEventDate: '2027-08-21',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 3,
        riderStatement: 'Clean the rock garden without dabbing!',
        skillGoal: 'Rock garden',
      },
      now,
    );
    expect(submitted.goal.status).toBe('pending_review');
    expect(submitted.goal.submittedBy).toBe('athlete');
    expect(tokenStateRepo.consumeGoalTokenAndSave).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        jti: link.jti,
        athleteId: 'ath-1',
        ttl: decoded!.exp + 86400,
      }),
    );

    // Replay after consumption -> 409 Conflict with zero athlete/goal queries
    athleteRepo.getById.mockClear();
    tokenStateRepo.getTokenState.mockResolvedValueOnce({
      jtiState: { status: 'consumed' },
      revokedBefore: null,
    });
    await expect(service.inspectIntakeToken('org-1', link.token, now)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TOKEN_ALREADY_USED',
    });
    expect(athleteRepo.getById).not.toHaveBeenCalled();

    tokenStateRepo.getTokenState.mockResolvedValueOnce({
      jtiState: { status: 'revoked' },
      revokedBefore: null,
    });
    await expect(
      service.submitPublicGoalIntake(
        {
          organizationId: 'org-1',
          token: link.token,
          primaryFocus: 'finish_races',
          categoryTier: 'freshman_jvb',
          committedDaysPerWeek: 3,
          committedHoursPerWeek: 4,
          riderStatement: 'Replay attempt',
        },
        now,
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'TOKEN_REVOKED' });

    // Athlete-level revokedBefore -> 409 Conflict
    tokenStateRepo.getTokenState.mockResolvedValueOnce({
      jtiState: null,
      revokedBefore: nowSec + 5,
    });
    await expect(service.inspectIntakeToken('org-1', link.token, now)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TOKEN_REVOKED',
    });

    // Coach revoke by JTI and by athleteId
    expect(await service.revokeIntakeLink('org-1', 't1', 'ath-1', link.jti, now)).toEqual({
      revoked: true,
      jti: link.jti,
    });
    expect(await service.revokeIntakeLink('org-1', 't1', 'ath-1', undefined, now)).toEqual({
      revoked: true,
      athleteId: 'ath-1',
      revokedBefore: nowSec,
    });
  });

  it('uses read-only getGoalSigningSecret on public paths and returns 401 when missing, expired, or tampered', async () => {
    trace("FR-023-AC-4");
    await expect(service.inspectIntakeToken('', '')).rejects.toThrow(UnauthorizedError);

    // Nonexistent org -> getGoalSigningSecret returns null -> 401, zero getOrCreateGoalSigningSecret calls
    orgSecrets.getGoalSigningSecret.mockResolvedValueOnce(null);
    await expect(service.inspectIntakeToken('nonexistent-org', 'any.tok')).rejects.toThrow(
      UnauthorizedError,
    );
    expect(orgSecrets.getOrCreateGoalSigningSecret).not.toHaveBeenCalled();

    orgSecrets.getGoalSigningSecret.mockResolvedValueOnce(null);
    await expect(
      service.submitPublicGoalIntake({
        organizationId: 'nonexistent-org',
        token: '1234567890.sig',
        primaryFocus: 'finish_races',
        categoryTier: 'devo',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 3,
        riderStatement: 'Ride trails',
      }),
    ).rejects.toThrow(UnauthorizedError);
    expect(orgSecrets.getOrCreateGoalSigningSecret).not.toHaveBeenCalled();

    // Tampered token -> 401
    await expect(service.inspectIntakeToken('org-1', 'bad.token')).rejects.toThrow(
      UnauthorizedError,
    );
    await expect(
      service.submitPublicGoalIntake({
        organizationId: 'org-1',
        token: 'bad.token1234',
        primaryFocus: 'finish_races',
        categoryTier: 'devo',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 3,
        riderStatement: 'Ride trails',
      }),
    ).rejects.toThrow(UnauthorizedError);

    // Missing athlete for valid token -> 404
    const validTok = signGoalIntakeToken(
      {
        jti: 'j-missing-ath',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
        organizationId: 'org-1',
        athleteId: 'ath-1',
        teamId: 't1',
        seasonYear: 2027,
      },
      'test-goal-signing-secret-123456',
    );
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.inspectIntakeToken('org-1', validTok)).rejects.toThrow(NotFoundError);

    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(
      service.submitPublicGoalIntake({
        organizationId: 'org-1',
        token: validTok,
        primaryFocus: 'finish_races',
        categoryTier: 'devo',
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 3,
        riderStatement: 'Ride trails',
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('intersects listSeasonGoals with TeamMemberRepository.listByTeam when teamId is provided', async () => {
    trace("FR-017-AC-4");
    goalRepo.listBySeason.mockResolvedValueOnce({
      items: [
        makeGoal({ athleteId: 'ath-1', teamId: 't1' }),
        makeGoal({ athleteId: 'ath-team-b', teamId: 't2' }),
      ],
    });
    teamMemberRepo.listByTeam
      .mockResolvedValueOnce({
        items: [
          { organizationId: 'org-1', teamId: 't1', memberType: 'athlete', memberId: 'ath-1', status: 'active' },
        ],
        cursor: 'next',
      })
      .mockResolvedValueOnce({ items: [], cursor: undefined });

    const teamGoals = await service.listSeasonGoals('org-1', 2027, 't1');
    expect(teamGoals).toHaveLength(1);
    expect(teamGoals[0].goal.athleteId).toBe('ath-1');

    // Without teamId returns full season list
    goalRepo.listBySeason.mockResolvedValueOnce({
      items: [makeGoal({ athleteId: 'ath-1' }), makeGoal({ athleteId: 'ath-team-b' })],
    });
    const allGoals = await service.listSeasonGoals('org-1', 2027);
    expect(allGoals).toHaveLength(2);
  });

  it('supports fallback upsert when optional tokenStateRepo is omitted', async () => {
    const basicService = new AthleteGoalService(
      goalRepo,
      athleteRepo,
      activityRepo,
      timeTrialRepo,
      skillRepo,
      orgSecrets,
    );
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete());
    goalRepo.getByAthleteAndSeason.mockResolvedValueOnce(
      makeGoal({ coachNotes: 'Keep steady', targetWeeklyHours: 5 }),
    );
    const validTok = signGoalIntakeToken(
      {
        jti: 'j-basic',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
        organizationId: 'org-1',
        athleteId: 'ath-1',
        teamId: 't1',
        seasonYear: 2027,
      },
      'test-goal-signing-secret-123456',
    );
    const res = await basicService.submitPublicGoalIntake({
      organizationId: 'org-1',
      token: validTok,
      primaryFocus: 'finish_races',
      categoryTier: 'freshman_jvb',
      committedDaysPerWeek: 3,
      committedHoursPerWeek: 4,
      riderStatement: 'Fallback submit',
    });
    expect(res.goal.coachNotes).toBe('Keep steady');
    expect(goalRepo.upsert).toHaveBeenCalledTimes(1);
  });
});
