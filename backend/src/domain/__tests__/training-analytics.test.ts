import {
  buildAthleteTrainingAnalytics,
  computeActivityLoad,
  computeConsistencyGrid,
  computeMonthlyRollups,
  computePmcSeries,
  computeWeeklyRollups,
  evaluateTrainingReadiness,
  type LoadableActivity,
} from '../training-analytics.js';

function makeAct(date: string, overrides: Partial<LoadableActivity> = {}): LoadableActivity {
  return {
    activityDate: date,
    sportType: 'MountainBikeRide',
    distanceMeters: 16093.44, // 10 miles
    elevationGainMeters: 304.8, // 1000 ft
    movingTimeSeconds: 3600, // 1 hour
    ...overrides,
  };
}

describe('training-analytics domain', () => {
  it('computes 3-tier activity training load (suffer_score, heart_rate, duration_climbing)', () => {
    expect(
      computeActivityLoad({
        movingTimeSeconds: 3600,
        elevationGainMeters: 304.8,
        sufferScore: 80,
      }),
    ).toEqual({ trainingLoad: 92, loadSource: 'suffer_score' });

    expect(
      computeActivityLoad({
        movingTimeSeconds: 3600,
        elevationGainMeters: 304.8,
        averageHeartrate: 150,
      }),
    ).toEqual({ trainingLoad: 61, loadSource: 'heart_rate' });

    expect(
      computeActivityLoad({
        movingTimeSeconds: 3600,
        elevationGainMeters: 304.8,
      }),
    ).toEqual({ trainingLoad: 62, loadSource: 'duration_climbing' });
  });

  it('computes PMC series with 42-day warmup and respects precomputed trainingLoad', () => {
    const acts = [
      makeAct('2027-05-01', { trainingLoad: 100 }),
      makeAct('2027-05-15', { trainingLoad: 80 }),
      makeAct('2027-06-01', { trainingLoad: 120 }),
    ];
    const series = computePmcSeries(acts, '2027-06-01', '2027-06-03');
    expect(series).toHaveLength(3);
    expect(series[0].date).toBe('2027-06-01');
    expect(series[0].dailyLoad).toBe(120);
    expect(series[0].fitnessCtl).toBeGreaterThan(0);
    expect(series[0].fatigueAtl).toBeGreaterThan(series[0].fitnessCtl);
    expect(series[0].formTsb).toBeLessThan(0);
  });

  it('builds weekly rollups and multi-year monthly rollups', () => {
    const now = new Date('2027-06-15T12:00:00Z');
    const acts = [
      makeAct('2026-12-20'),
      makeAct('2027-01-10'),
      makeAct('2027-06-14'),
      makeAct('2027-06-15'),
    ];

    const weekly = computeWeeklyRollups(acts, now, 4);
    expect(weekly).toHaveLength(4);
    expect(weekly[3].rides).toBe(2);
    expect(weekly[3].miles).toBe(20);

    const monthly = computeMonthlyRollups(acts, '2026-12-01', '2027-02-28');
    expect(monthly.map((m) => m.key)).toEqual(['2026-12', '2027-01', '2027-02']);
    expect(monthly[0].rides).toBe(1);
    expect(monthly[1].rides).toBe(1);
    expect(monthly[2].rides).toBe(0);
  });

  it('computes consistency grid, active streak ending yesterday, and daysSinceLastRide', () => {
    const now = new Date('2027-06-15T12:00:00Z');
    const acts = [
      makeAct('2027-06-12'),
      makeAct('2027-06-13'),
      makeAct('2027-06-14'),
    ];
    const res = computeConsistencyGrid(acts, now, 14);
    expect(res.grid).toHaveLength(14);
    expect(res.consecutiveActiveDays).toBe(3);
    expect(res.daysSinceLastRide).toBe(1);

    const empty = computeConsistencyGrid([], now, 7);
    expect(empty.consecutiveActiveDays).toBe(0);
    expect(empty.daysSinceLastRide).toBeNull();
  });

  it('evaluates overtraining, caution, volume spike, rest_needed, fresh, inactive, and disconnected states', () => {
    // Disconnected
    expect(evaluateTrainingReadiness([], [], 0, null, false).status).toBe('insufficient_data');

    // Inactive (no rides ever)
    const inactive = evaluateTrainingReadiness([], [], 0, null, true);
    expect(inactive.status).toBe('inactive');
    expect(inactive.alerts[0].code).toBe('inactive_14d');

    // Overtraining risk (ACWR > 1.5, TSB < -30, CTL ramp > 7)
    const overPmc = [
      { date: '2027-06-08', dailyLoad: 50, fitnessCtl: 12, fatigueAtl: 15, formTsb: -3 },
      ...Array.from({ length: 6 }, (_, i) => ({
        date: `2027-06-0${i + 9}`,
        dailyLoad: 120,
        fitnessCtl: 15 + i,
        fatigueAtl: 40 + i,
        formTsb: -25,
      })),
      { date: '2027-06-15', dailyLoad: 150, fitnessCtl: 22, fatigueAtl: 55, formTsb: -33 },
    ];
    const volumeSpikeWeeks = [
      { key: 'w1', label: 'w1', startDate: '', endDate: '', miles: 20, elevationFeet: 1000, movingHours: 3, rides: 3, trainingLoad: 150 },
      { key: 'w2', label: 'w2', startDate: '', endDate: '', miles: 20, elevationFeet: 1000, movingHours: 3, rides: 3, trainingLoad: 150 },
      { key: 'w3', label: 'w3', startDate: '', endDate: '', miles: 20, elevationFeet: 1000, movingHours: 3, rides: 3, trainingLoad: 150 },
      { key: 'w4', label: 'w4', startDate: '', endDate: '', miles: 20, elevationFeet: 1000, movingHours: 3, rides: 3, trainingLoad: 150 },
      { key: 'w5', label: 'w5', startDate: '', endDate: '', miles: 40, elevationFeet: 3000, movingHours: 5.5, rides: 5, trainingLoad: 350 },
    ];
    const danger = evaluateTrainingReadiness(overPmc, volumeSpikeWeeks, 7, 0, true);
    expect(danger.status).toBe('overtraining_risk');
    expect(danger.alerts.map((a) => a.code)).toEqual(
      expect.arrayContaining([
        'overtraining_acwr',
        'overtraining_tsb',
        'high_ctl_ramp',
        'volume_spike',
        'no_rest_day',
      ]),
    );

    // Caution band (ACWR 1.4, no danger alerts, < 6 consecutive days)
    const cautionPmc = [
      { date: '2027-06-15', dailyLoad: 80, fitnessCtl: 20, fatigueAtl: 28, formTsb: -8 },
    ];
    expect(evaluateTrainingReadiness(cautionPmc, [], 3, 0, true).status).toBe('caution');

    // Rest needed (6 consecutive active days, normal load)
    const normalPmc = [
      { date: '2027-06-15', dailyLoad: 40, fitnessCtl: 20, fatigueAtl: 21, formTsb: -1 },
    ];
    expect(evaluateTrainingReadiness(normalPmc, [], 6, 0, true).status).toBe('rest_needed');

    // Fresh / Race Ready
    const freshPmc = [
      { date: '2027-06-15', dailyLoad: 10, fitnessCtl: 25, fatigueAtl: 15, formTsb: 10 },
    ];
    const fresh = evaluateTrainingReadiness(freshPmc, [], 1, 1, true);
    expect(fresh.status).toBe('fresh');
    expect(fresh.alerts[0].code).toBe('race_fresh');

    // Optimal build
    expect(evaluateTrainingReadiness(normalPmc, [], 2, 1, true).status).toBe('optimal');

    // Low CTL baseline
    const lowPmc = [{ date: '2027-06-15', dailyLoad: 10, fitnessCtl: 1.5, fatigueAtl: 2, formTsb: -0.5 }];
    expect(evaluateTrainingReadiness(lowPmc, [], 1, 2, true).status).toBe('insufficient_data');
  });

  it('assembles full AthleteTrainingAnalytics with season highlights and sport breakdown', () => {
    const now = new Date('2027-06-15T12:00:00Z');
    const acts = [
      makeAct('2027-06-01', { sportType: 'MountainBikeRide', distanceMeters: 24140, elevationGainMeters: 609.6 }),
      makeAct('2027-06-14', { sportType: 'Ride', distanceMeters: 16093.44, elevationGainMeters: 304.8 }),
      makeAct('2027-06-15', { sportType: 'MountainBikeRide', distanceMeters: 8046.72, elevationGainMeters: 152.4 }),
    ];

    const analytics = buildAthleteTrainingAnalytics(acts, {
      seasonStart: '2027-04-01',
      seasonEnd: '2027-11-15',
      connected: true,
      now,
    });

    expect(analytics.season.rides).toBe(3);
    expect(analytics.season.longestRideMiles).toBe(15);
    expect(analytics.season.activeWeeks).toBe(2);
    expect(analytics.season.sportBreakdown[0].sportType).toBe('MountainBikeRide');
    expect(analytics.thisWeek.rides).toBe(2);
    expect(analytics.thisMonth.rides).toBe(3);
    expect(analytics.monthlyRollups).toHaveLength(8); // Apr..Nov
  });
});
