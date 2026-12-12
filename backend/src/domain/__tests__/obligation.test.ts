import {
  computeRaceEligible,
  LogTrailHoursSchema,
  UpsertObligationSchema,
  withRaceEligible,
  type ObligationRecord,
} from '../obligation.js';

describe('obligation domain', () => {
  it('computes raceEligible true only when all criteria are met', () => {
    expect(
      computeRaceEligible({
        pitzoneVerified: true,
        trailWorkHours: 3,
        teamShiftsCompleted: 1,
        leagueShiftsCompleted: 1,
      }),
    ).toBe(true);

    expect(
      computeRaceEligible({
        pitzoneVerified: false,
        trailWorkHours: 5,
        teamShiftsCompleted: 2,
        leagueShiftsCompleted: 2,
      }),
    ).toBe(false);

    expect(
      computeRaceEligible({
        pitzoneVerified: true,
        trailWorkHours: 2.5,
        teamShiftsCompleted: 1,
        leagueShiftsCompleted: 1,
      }),
    ).toBe(false);

    expect(
      computeRaceEligible({
        pitzoneVerified: true,
        trailWorkHours: 3,
        teamShiftsCompleted: 0,
        leagueShiftsCompleted: 1,
      }),
    ).toBe(false);

    expect(
      computeRaceEligible({
        pitzoneVerified: true,
        trailWorkHours: 3,
        teamShiftsCompleted: 1,
        leagueShiftsCompleted: 0,
      }),
    ).toBe(false);
  });

  it('attaches raceEligible via withRaceEligible', () => {
    const rec: ObligationRecord = {
      organizationId: 'org-1',
      seasonYear: 2027,
      athleteId: 'ath-1',
      teamId: 'team-1',
      pitzoneVerified: true,
      trailWorkHours: 4,
      teamShiftsCompleted: 1,
      leagueShiftsCompleted: 1,
      notes: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    expect(withRaceEligible(rec).raceEligible).toBe(true);
  });

  it('respects custom ObligationThresholds including optional registration verification', () => {
    const cxThresholds = {
      requiredTrailWorkHours: 0,
      requiredTeamShifts: 1,
      requiredLeagueShifts: 0,
      requireRegistrationVerified: true,
      registrationSystemLabel: 'USA Cycling',
    };

    expect(
      computeRaceEligible(
        {
          pitzoneVerified: true,
          trailWorkHours: 0,
          teamShiftsCompleted: 1,
          leagueShiftsCompleted: 0,
        },
        cxThresholds,
      ),
    ).toBe(true);

    expect(
      computeRaceEligible(
        {
          pitzoneVerified: false,
          trailWorkHours: 0,
          teamShiftsCompleted: 1,
          leagueShiftsCompleted: 0,
        },
        { ...cxThresholds, requireRegistrationVerified: false },
      ),
    ).toBe(true);

    const coloradoThresholds = {
      requiredTrailWorkHours: 4,
      requiredTeamShifts: 1,
      requiredLeagueShifts: 1,
      requireRegistrationVerified: true,
      registrationSystemLabel: 'PitZone',
    };
    expect(
      computeRaceEligible(
        {
          pitzoneVerified: true,
          trailWorkHours: 3,
          teamShiftsCompleted: 1,
          leagueShiftsCompleted: 1,
        },
        coloradoThresholds,
      ),
    ).toBe(false);
  });

  it('validates UpsertObligationSchema with defaults', () => {
    expect(UpsertObligationSchema.parse({})).toEqual({
      teamId: '',
      pitzoneVerified: false,
      trailWorkHours: 0,
      teamShiftsCompleted: 0,
      leagueShiftsCompleted: 0,
    });
  });

  it('validates LogTrailHoursSchema', () => {
    expect(LogTrailHoursSchema.parse({ hours: 2.5, note: 'Eagle Mountain' })).toEqual({
      hours: 2.5,
      note: 'Eagle Mountain',
    });
    expect(() => LogTrailHoursSchema.parse({ hours: 0 })).toThrow();
  });
});
