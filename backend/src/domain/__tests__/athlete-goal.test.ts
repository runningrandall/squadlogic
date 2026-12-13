import { createHmac } from 'node:crypto';
import {
  computeGoalRequirements,
  CreateLegacyGoalIntakeLinkSchema,
  evaluateGoalProgress,
  PublicGoalIntakeSubmitSchema,
  RevokeGoalIntakeLinkSchema,
  SaveAthleteGoalSchema,
  signGoalIntakeToken,
  verifyGoalIntakeToken,
} from '../athlete-goal.js';

describe('athlete-goal domain', () => {
  it('validates schemas and defaults', () => {
    const saved = SaveAthleteGoalSchema.parse({
      primaryFocus: 'finish_races',
      riderStatement: 'Finish every region race strong!',
    });
    expect(saved.categoryTier).toBe('freshman_jvb');
    expect(saved.status).toBe('active');

    const intake = PublicGoalIntakeSubmitSchema.parse({
      organizationId: 'org-1',
      token: '1234567890.sig',
      primaryFocus: 'move_up_group',
      committedDaysPerWeek: 4,
      committedHoursPerWeek: 5,
      riderStatement: 'Move up to Ride Group 2',
    });
    expect(intake.committedDaysPerWeek).toBe(4);
    expect(CreateLegacyGoalIntakeLinkSchema.parse({ teamId: 't1' }).teamId).toBe('t1');
    expect(() => CreateLegacyGoalIntakeLinkSchema.parse({})).toThrow();
    expect(RevokeGoalIntakeLinkSchema.parse({ jti: 'j1' }).jti).toBe('j1');
  });

  it('signs and verifies goal intake tokens with jti/iat and rejects invalid/expired/corrupt tokens', () => {
    const secret = 'goal-signing-secret';
    const token = signGoalIntakeToken(
      {
        jti: 'goal-jti-1',
        iat: 3000,
        exp: 5000,
        organizationId: 'org-1',
        athleteId: 'a1',
        teamId: 't1',
        seasonYear: 2027,
      },
      secret,
    );

    expect(verifyGoalIntakeToken(token, secret, 4000)).toEqual({
      jti: 'goal-jti-1',
      iat: 3000,
      exp: 5000,
      organizationId: 'org-1',
      athleteId: 'a1',
      teamId: 't1',
      seasonYear: 2027,
    });
    expect(verifyGoalIntakeToken(token, secret, 6000)).toBeNull();
    expect(verifyGoalIntakeToken('nodot', secret, 4000)).toBeNull();
    expect(verifyGoalIntakeToken(`${token}x`, secret, 4000)).toBeNull();

    const missingJtiEncoded = Buffer.from(
      JSON.stringify({ organizationId: 'org-1', athleteId: 'a1', teamId: 't1', seasonYear: 2027, exp: 5000 }),
      'utf8',
    ).toString('base64url');
    const missingJtiSig = createHmac('sha256', secret).update(missingJtiEncoded).digest('base64url');
    expect(verifyGoalIntakeToken(`${missingJtiEncoded}.${missingJtiSig}`, secret, 4000)).toBeNull();

    const badEncoded = Buffer.from('{bad', 'utf8').toString('base64url');
    const badSig = createHmac('sha256', secret).update(badEncoded).digest('base64url');
    expect(verifyGoalIntakeToken(`${badEncoded}.${badSig}`, secret, 4000)).toBeNull();
  });

  it('computes goal requirements and flags commitment gap, overcommit days, and aggressive ramp', () => {
    const now = new Date('2027-07-01T12:00:00Z');
    const req = computeGoalRequirements(
      {
        primaryFocus: 'podium_state',
        categoryTier: 'varsity',
        targetEventDate: '2027-08-15', // ~6.4 weeks away -> ~4.4 build weeks
        committedDaysPerWeek: 6,
        committedHoursPerWeek: 2.5, // way below varsity podium ~8 hrs/wk
        targetWeeklyHours: null,
        targetWeeklyMiles: null,
        targetWeeklyElevationFeet: null,
        targetPeakCtl: null,
        baseline: {
          capturedAt: '2027-07-01T00:00:00Z',
          startingCtl: 10,
          baselineWeeklyHours: 2,
          baselineWeeklyMiles: 12,
          baselineWeeklyElevationFeet: 800,
          baselineTimeTrialSeconds: null,
          baselineSkillAverage: null,
        },
      },
      now,
    );

    expect(req.taperStartDate).toBe('2027-08-01');
    expect(req.requiredCtlRampPerWeek).toBeGreaterThan(6);
    expect(req.feasibilityWarnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(['commitment_gap', 'overcommit_days', 'aggressive_ramp']),
    );

    // Explicit coach overrides respected
    const overridden = computeGoalRequirements(
      {
        primaryFocus: 'fun_and_friends',
        categoryTier: 'devo',
        targetEventDate: null,
        committedDaysPerWeek: 3,
        committedHoursPerWeek: 3,
        targetWeeklyHours: 3.5,
        targetWeeklyMiles: 20,
        targetWeeklyElevationFeet: 1200,
        targetPeakCtl: 22,
        baseline: null,
      },
      now,
    );
    expect(overridden.targetWeeklyHours).toBe(3.5);
    expect(overridden.targetWeeklyMiles).toBe(20);
    expect(overridden.targetPeakCtl).toBe(22);
    expect(overridden.feasibilityWarnings).toHaveLength(0);
  });

  it('evaluates goal progress across behind, on_track, ahead, over_pacing, and taper window', () => {
    const now = new Date('2027-10-15T12:00:00Z');
    const req = {
      targetWeeklyHours: 4,
      targetWeeklyMiles: 25,
      targetWeeklyElevationFeet: 2000,
      targetDaysPerWeek: 3,
      targetPeakCtl: 30,
      maxSafeWeeklyCtlRamp: 4,
      weeksToTargetEvent: 1.1,
      requiredCtlRampPerWeek: null,
      taperStartDate: '2027-10-09',
      feasibilityWarnings: [],
    };
    const makeAnalytics = (hours: number) => ({
      weeklyRollups: [
        { key: 'w1', label: 'w1', startDate: '', endDate: '', miles: 25, elevationFeet: 2000, movingHours: hours, rides: 3, trainingLoad: 150 },
      ],
      readiness: {
        status: 'optimal' as const,
        fitnessCtl: 27,
        fatigueAtl: 25,
        formTsb: 2,
        acwr: 0.93,
        ctlRamp7d: 1,
        consecutiveActiveDays: 2,
        daysSinceLastRide: 0,
        alerts: [],
      },
    });

    const onTrack = evaluateGoalProgress({ targetEventDate: '2027-10-23' }, req, makeAnalytics(4), now);
    expect(onTrack.pacingStatus).toBe('on_track');
    expect(onTrack.daysToTargetEvent).toBe(8);
    expect(onTrack.inTaperWindow).toBe(true);

    expect(
      evaluateGoalProgress({ targetEventDate: null }, req, makeAnalytics(2), now).pacingStatus,
    ).toBe('behind');
    expect(
      evaluateGoalProgress({ targetEventDate: null }, req, makeAnalytics(4.6), now).pacingStatus,
    ).toBe('ahead');
    expect(
      evaluateGoalProgress({ targetEventDate: null }, req, makeAnalytics(6), now).pacingStatus,
    ).toBe('over_pacing');
  });
});
