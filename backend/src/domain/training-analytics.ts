import type { RiderActivity, TrainingLoadSource } from './strava-sync.js';

export type TrainingReadinessStatus =
  | 'optimal'
  | 'fresh'
  | 'caution'
  | 'overtraining_risk'
  | 'rest_needed'
  | 'inactive'
  | 'insufficient_data';

export interface ActivityLoadResult {
  trainingLoad: number;
  loadSource: TrainingLoadSource;
}

export interface PmcPoint {
  date: string;
  dailyLoad: number;
  fitnessCtl: number;
  fatigueAtl: number;
  formTsb: number;
}

export interface PeriodVolumeBucket {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  miles: number;
  elevationFeet: number;
  movingHours: number;
  rides: number;
  trainingLoad: number;
}

export interface ConsistencyDay {
  date: string;
  rides: number;
  miles: number;
  trainingLoad: number;
}

export interface SportBreakdownItem {
  sportType: string;
  rides: number;
  miles: number;
  elevationFeet: number;
  movingHours: number;
  sharePct: number;
}

export interface TrainingAlert {
  code:
    | 'overtraining_acwr'
    | 'overtraining_tsb'
    | 'high_ctl_ramp'
    | 'caution_acwr'
    | 'volume_spike'
    | 'no_rest_day'
    | 'inactive_14d'
    | 'race_fresh';
  severity: 'info' | 'warning' | 'danger';
  title: string;
  message: string;
}

export interface TrainingReadinessSummary {
  status: TrainingReadinessStatus;
  fitnessCtl: number;
  fatigueAtl: number;
  formTsb: number;
  acwr: number | null;
  ctlRamp7d: number;
  consecutiveActiveDays: number;
  daysSinceLastRide: number | null;
  alerts: TrainingAlert[];
}

export interface PeriodKpiSummary {
  miles: number;
  elevationFeet: number;
  movingHours: number;
  rides: number;
  trainingLoad: number;
  avgRideMiles: number;
}

export interface SeasonSummary extends PeriodKpiSummary {
  longestRideMiles: number;
  biggestWeekMiles: number;
  biggestClimbWeekFeet: number;
  activeWeeks: number;
  sportBreakdown: SportBreakdownItem[];
}

export interface AthleteTrainingAnalytics {
  seasonStart: string;
  seasonEnd: string;
  generatedAt: string;
  readiness: TrainingReadinessSummary;
  thisWeek: PeriodKpiSummary;
  thisMonth: PeriodKpiSummary;
  season: SeasonSummary;
  pmcSeries: PmcPoint[];
  weeklyRollups: PeriodVolumeBucket[];
  monthlyRollups: PeriodVolumeBucket[];
  consistencyGrid: ConsistencyDay[];
}

const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;
const DAY_MS = 24 * 60 * 60 * 1000;

export type LoadableActivity = Pick<
  RiderActivity,
  | 'activityDate'
  | 'sportType'
  | 'distanceMeters'
  | 'elevationGainMeters'
  | 'movingTimeSeconds'
  | 'averageHeartrate'
  | 'sufferScore'
  | 'trainingLoad'
  | 'loadSource'
>;

export function computeActivityLoad(
  activity: Pick<
    RiderActivity,
    'movingTimeSeconds' | 'elevationGainMeters' | 'averageHeartrate' | 'sufferScore'
  >,
): ActivityLoadResult {
  if (typeof activity.sufferScore === 'number' && activity.sufferScore > 0) {
    return {
      trainingLoad: Math.round(activity.sufferScore * 1.15),
      loadSource: 'suffer_score',
    };
  }

  if (
    typeof activity.averageHeartrate === 'number' &&
    activity.averageHeartrate > 60 &&
    activity.movingTimeSeconds > 0
  ) {
    const hours = activity.movingTimeSeconds / 3600;
    const hrRatio = Math.max(0.4, Math.min(1.3, (activity.averageHeartrate - 60) / 115));
    return {
      trainingLoad: Math.max(1, Math.round(hours * 100 * hrRatio * hrRatio)),
      loadSource: 'heart_rate',
    };
  }

  const hours = Math.max(0, activity.movingTimeSeconds) / 3600;
  const climbThousandsFt = (Math.max(0, activity.elevationGainMeters) * FEET_PER_METER) / 1000;
  return {
    trainingLoad: Math.max(0, Math.round(hours * 50 + climbThousandsFt * 12)),
    loadSource: 'duration_climbing',
  };
}

function getEffectiveLoad(activity: LoadableActivity): number {
  if (typeof activity.trainingLoad === 'number' && activity.trainingLoad >= 0) {
    return activity.trainingLoad;
  }
  return computeActivityLoad(activity).trainingLoad;
}

function parseUtcDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function startOfIsoWeek(date: Date): Date {
  const day = date.getUTCDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  return addDays(parseUtcDate(formatUtcDate(date)), diff);
}

function round1(value: number): number {
  return Number(value.toFixed(1));
}

function summarizeBucket(activities: LoadableActivity[]): PeriodKpiSummary {
  let meters = 0;
  let elev = 0;
  let secs = 0;
  let load = 0;
  for (const act of activities) {
    meters += act.distanceMeters;
    elev += act.elevationGainMeters;
    secs += act.movingTimeSeconds;
    load += getEffectiveLoad(act);
  }
  const miles = round1(meters / METERS_PER_MILE);
  return {
    miles,
    elevationFeet: Math.round(elev * FEET_PER_METER),
    movingHours: round1(secs / 3600),
    rides: activities.length,
    trainingLoad: Math.round(load),
    avgRideMiles: activities.length > 0 ? round1(miles / activities.length) : 0,
  };
}

export function computePmcSeries(
  activities: LoadableActivity[],
  startDateStr: string,
  endDateStr: string,
): PmcPoint[] {
  const dailyLoadMap = new Map<string, number>();
  for (const act of activities) {
    dailyLoadMap.set(
      act.activityDate,
      (dailyLoadMap.get(act.activityDate) ?? 0) + getEffectiveLoad(act),
    );
  }

  const startDate = parseUtcDate(startDateStr);
  const endDate = parseUtcDate(endDateStr);
  const warmupStart = addDays(startDate, -42);

  let ctl = 0;
  let atl = 0;
  const series: PmcPoint[] = [];

  for (let cursor = warmupStart; cursor <= endDate; cursor = addDays(cursor, 1)) {
    const iso = formatUtcDate(cursor);
    const load = dailyLoadMap.get(iso) ?? 0;
    ctl = ctl + (load - ctl) / 42;
    atl = atl + (load - atl) / 7;
    const tsb = ctl - atl;

    if (cursor >= startDate) {
      series.push({
        date: iso,
        dailyLoad: Math.round(load),
        fitnessCtl: round1(ctl),
        fatigueAtl: round1(atl),
        formTsb: round1(tsb),
      });
    }
  }

  return series;
}

export function computeWeeklyRollups(
  activities: LoadableActivity[],
  now: Date = new Date(),
  weeks = 16,
): PeriodVolumeBucket[] {
  const currentWeekStart = startOfIsoWeek(now);
  const firstWeekStart = addDays(currentWeekStart, -(weeks - 1) * 7);
  const buckets = new Map<string, LoadableActivity[]>();

  for (let i = 0; i < weeks; i++) {
    const start = formatUtcDate(addDays(firstWeekStart, i * 7));
    buckets.set(start, []);
  }

  for (const act of activities) {
    const weekStart = formatUtcDate(startOfIsoWeek(parseUtcDate(act.activityDate)));
    const list = buckets.get(weekStart);
    if (list) list.push(act);
  }

  const result: PeriodVolumeBucket[] = [];
  for (let i = 0; i < weeks; i++) {
    const startDateObj = addDays(firstWeekStart, i * 7);
    const endDateObj = addDays(startDateObj, 6);
    const key = formatUtcDate(startDateObj);
    const summary = summarizeBucket(buckets.get(key) ?? []);
    result.push({
      key,
      label: key.slice(5), // MM-DD
      startDate: key,
      endDate: formatUtcDate(endDateObj),
      miles: summary.miles,
      elevationFeet: summary.elevationFeet,
      movingHours: summary.movingHours,
      rides: summary.rides,
      trainingLoad: summary.trainingLoad,
    });
  }

  return result;
}

export function computeMonthlyRollups(
  activities: LoadableActivity[],
  startDateStr: string,
  endDateStr: string,
): PeriodVolumeBucket[] {
  const start = parseUtcDate(startDateStr);
  const end = parseUtcDate(endDateStr);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const buckets = new Map<string, LoadableActivity[]>();
  const orderedKeys: { key: string; label: string; startDate: string; endDate: string }[] = [];

  let year = start.getUTCFullYear();
  let month = start.getUTCMonth();
  const endYear = end.getUTCFullYear();
  const endMonth = end.getUTCMonth();

  while (year < endYear || (year === endYear && month <= endMonth)) {
    const key = `${year}-${String(month + 1).padStart(2, '0')}`;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    orderedKeys.push({
      key,
      label: `${monthNames[month]} ${String(year).slice(2)}`,
      startDate: `${key}-01`,
      endDate: `${key}-${String(lastDay).padStart(2, '0')}`,
    });
    buckets.set(key, []);
    month++;
    if (month > 11) {
      month = 0;
      year++;
    }
  }

  for (const act of activities) {
    if (act.activityDate < startDateStr || act.activityDate > endDateStr) continue;
    const key = act.activityDate.slice(0, 7);
    const list = buckets.get(key);
    if (list) list.push(act);
  }

  return orderedKeys.map((meta) => {
    const summary = summarizeBucket(buckets.get(meta.key) ?? []);
    return {
      ...meta,
      miles: summary.miles,
      elevationFeet: summary.elevationFeet,
      movingHours: summary.movingHours,
      rides: summary.rides,
      trainingLoad: summary.trainingLoad,
    };
  });
}

export function computeConsistencyGrid(
  activities: LoadableActivity[],
  now: Date = new Date(),
  days = 112,
): {
  grid: ConsistencyDay[];
  consecutiveActiveDays: number;
  daysSinceLastRide: number | null;
} {
  const today = parseUtcDate(formatUtcDate(now));
  const start = addDays(today, -(days - 1));
  const byDate = new Map<string, { rides: number; meters: number; load: number }>();

  let latestDateStr: string | null = null;
  for (const act of activities) {
    if (!latestDateStr || act.activityDate > latestDateStr) {
      latestDateStr = act.activityDate;
    }
    const existing = byDate.get(act.activityDate) ?? { rides: 0, meters: 0, load: 0 };
    existing.rides++;
    existing.meters += act.distanceMeters;
    existing.load += getEffectiveLoad(act);
    byDate.set(act.activityDate, existing);
  }

  const grid: ConsistencyDay[] = [];
  for (let i = 0; i < days; i++) {
    const iso = formatUtcDate(addDays(start, i));
    const day = byDate.get(iso);
    grid.push({
      date: iso,
      rides: day?.rides ?? 0,
      miles: day ? round1(day.meters / METERS_PER_MILE) : 0,
      trainingLoad: day ? Math.round(day.load) : 0,
    });
  }

  // Consecutive active days ending today or yesterday
  let consecutiveActiveDays = 0;
  let cursor = today;
  if (!byDate.has(formatUtcDate(cursor))) {
    cursor = addDays(cursor, -1);
  }
  while (byDate.has(formatUtcDate(cursor))) {
    consecutiveActiveDays++;
    cursor = addDays(cursor, -1);
  }

  const daysSinceLastRide = latestDateStr
    ? Math.max(0, Math.floor((today.getTime() - parseUtcDate(latestDateStr).getTime()) / DAY_MS))
    : null;

  return { grid, consecutiveActiveDays, daysSinceLastRide };
}

export function evaluateTrainingReadiness(
  pmcSeries: PmcPoint[],
  weeklyRollups: PeriodVolumeBucket[],
  consecutiveActiveDays: number,
  daysSinceLastRide: number | null,
  connected: boolean,
): TrainingReadinessSummary {
  const latest = pmcSeries[pmcSeries.length - 1] ?? {
    fitnessCtl: 0,
    fatigueAtl: 0,
    formTsb: 0,
  };
  const weekAgo = pmcSeries.length >= 8 ? pmcSeries[pmcSeries.length - 8] : pmcSeries[0];
  const ctlRamp7d = round1(latest.fitnessCtl - (weekAgo?.fitnessCtl ?? 0));
  const acwr = latest.fitnessCtl >= 8 ? Number((latest.fatigueAtl / latest.fitnessCtl).toFixed(2)) : null;

  const alerts: TrainingAlert[] = [];

  if (!connected) {
    return {
      status: 'insufficient_data',
      fitnessCtl: latest.fitnessCtl,
      fatigueAtl: latest.fatigueAtl,
      formTsb: latest.formTsb,
      acwr,
      ctlRamp7d,
      consecutiveActiveDays,
      daysSinceLastRide,
      alerts,
    };
  }

  if (daysSinceLastRide === null || daysSinceLastRide >= 14) {
    alerts.push({
      code: 'inactive_14d',
      severity: 'info',
      title: '14+ Days Without Strava Activity',
      message:
        daysSinceLastRide === null
          ? 'No activities synced yet for this athlete.'
          : `Last recorded activity was ${daysSinceLastRide} days ago. Consider a quick check-in.`,
    });
  }

  if (acwr !== null && acwr > 1.5) {
    alerts.push({
      code: 'overtraining_acwr',
      severity: 'danger',
      title: 'High Overtraining / Injury Risk',
      message: `Acute:Chronic ratio is ${acwr} (> 1.5). Recent 7-day load is far above 42-day fitness baseline.`,
    });
  } else if (acwr !== null && acwr > 1.3) {
    alerts.push({
      code: 'caution_acwr',
      severity: 'warning',
      title: 'Elevated Load Spike',
      message: `Acute:Chronic ratio is ${acwr} (1.3–1.5 caution band). Monitor recovery before adding hard intervals.`,
    });
  }

  if (latest.formTsb < -30) {
    alerts.push({
      code: 'overtraining_tsb',
      severity: 'danger',
      title: 'Deep Fatigue (Overreaching)',
      message: `Form (TSB) is ${latest.formTsb} (< -30). Schedule a recovery spin or rest day.`,
    });
  }

  if (ctlRamp7d > 7) {
    alerts.push({
      code: 'high_ctl_ramp',
      severity: 'warning',
      title: 'Rapid Fitness Ramp Rate',
      message: `Fitness (CTL) jumped +${ctlRamp7d} in 7 days (safe youth target is <= +7/week).`,
    });
  }

  // Week-over-week hours spike check vs trailing 4-week average
  if (weeklyRollups.length >= 5) {
    const currentWeek = weeklyRollups[weeklyRollups.length - 1];
    const prior4 = weeklyRollups.slice(-5, -1);
    const avgPriorHours = prior4.reduce((s, w) => s + w.movingHours, 0) / 4;
    if (avgPriorHours >= 2 && currentWeek.movingHours > avgPriorHours * 1.3) {
      const pct = Math.round(((currentWeek.movingHours - avgPriorHours) / avgPriorHours) * 100);
      alerts.push({
        code: 'volume_spike',
        severity: 'warning',
        title: `Weekly Volume Jump (+${pct}%)`,
        message: `Current week (${currentWeek.movingHours} hrs) exceeds 4-week average (${round1(avgPriorHours)} hrs) by >30%.`,
      });
    }
  }

  if (consecutiveActiveDays >= 6) {
    alerts.push({
      code: 'no_rest_day',
      severity: 'warning',
      title: `${consecutiveActiveDays} Consecutive Active Days`,
      message: 'Youth riders need at least 1–2 full recovery days per week to absorb training.',
    });
  }

  if (latest.fitnessCtl >= 10 && latest.formTsb >= 5 && alerts.length === 0) {
    alerts.push({
      code: 'race_fresh',
      severity: 'info',
      title: 'Fresh & Race Ready',
      message: `Form (TSB ${latest.formTsb}) is positive on a solid fitness base (CTL ${latest.fitnessCtl}).`,
    });
  }

  let status: TrainingReadinessStatus = 'optimal';
  if (alerts.some((a) => a.severity === 'danger')) {
    status = 'overtraining_risk';
  } else if (alerts.some((a) => a.code === 'no_rest_day')) {
    status = 'rest_needed';
  } else if (alerts.some((a) => a.severity === 'warning')) {
    status = 'caution';
  } else if (daysSinceLastRide === null || daysSinceLastRide >= 14) {
    status = 'inactive';
  } else if (latest.fitnessCtl >= 10 && latest.formTsb >= 5) {
    status = 'fresh';
  } else if (latest.fitnessCtl < 3) {
    status = 'insufficient_data';
  }

  return {
    status,
    fitnessCtl: latest.fitnessCtl,
    fatigueAtl: latest.fatigueAtl,
    formTsb: latest.formTsb,
    acwr,
    ctlRamp7d,
    consecutiveActiveDays,
    daysSinceLastRide,
    alerts,
  };
}

export function buildAthleteTrainingAnalytics(
  activities: LoadableActivity[],
  options: {
    seasonStart: string;
    seasonEnd: string;
    connected: boolean;
    now?: Date;
  },
): AthleteTrainingAnalytics {
  const now = options.now ?? new Date();
  const todayIso = formatUtcDate(now);
  const pmcEnd = options.seasonEnd < todayIso ? options.seasonEnd : todayIso;
  const pmcStart = options.seasonStart <= pmcEnd ? options.seasonStart : pmcEnd;

  const seasonActivities = activities.filter(
    (a) => a.activityDate >= options.seasonStart && a.activityDate <= options.seasonEnd,
  );

  const weekStartIso = formatUtcDate(startOfIsoWeek(now));
  const monthPrefix = todayIso.slice(0, 7);

  const thisWeek = summarizeBucket(activities.filter((a) => a.activityDate >= weekStartIso));
  const thisMonth = summarizeBucket(
    activities.filter((a) => a.activityDate.startsWith(monthPrefix)),
  );
  const seasonBase = summarizeBucket(seasonActivities);

  const pmcSeries = computePmcSeries(activities, pmcStart, pmcEnd);
  const weeklyRollups = computeWeeklyRollups(activities, now, 16);
  const monthlyRollups = computeMonthlyRollups(
    seasonActivities,
    options.seasonStart,
    options.seasonEnd,
  );
  const { grid: consistencyGrid, consecutiveActiveDays, daysSinceLastRide } =
    computeConsistencyGrid(activities, now, 112);

  // Season highlights & sport breakdown
  let longestRideMeters = 0;
  const seasonWeekTotals = new Map<string, { meters: number; elev: number }>();
  const sportMap = new Map<string, LoadableActivity[]>();

  for (const act of seasonActivities) {
    if (act.distanceMeters > longestRideMeters) longestRideMeters = act.distanceMeters;
    const wk = formatUtcDate(startOfIsoWeek(parseUtcDate(act.activityDate)));
    const wt = seasonWeekTotals.get(wk) ?? { meters: 0, elev: 0 };
    wt.meters += act.distanceMeters;
    wt.elev += act.elevationGainMeters;
    seasonWeekTotals.set(wk, wt);

    const sportList = sportMap.get(act.sportType) ?? [];
    sportList.push(act);
    sportMap.set(act.sportType, sportList);
  }

  let biggestWeekMeters = 0;
  let biggestClimbMeters = 0;
  for (const wt of seasonWeekTotals.values()) {
    if (wt.meters > biggestWeekMeters) biggestWeekMeters = wt.meters;
    if (wt.elev > biggestClimbMeters) biggestClimbMeters = wt.elev;
  }

  const totalSeasonRides = seasonActivities.length;
  const sportBreakdown: SportBreakdownItem[] = [...sportMap.entries()]
    .map(([sportType, list]) => {
      const s = summarizeBucket(list);
      return {
        sportType,
        rides: s.rides,
        miles: s.miles,
        elevationFeet: s.elevationFeet,
        movingHours: s.movingHours,
        sharePct: totalSeasonRides > 0 ? Math.round((s.rides / totalSeasonRides) * 100) : 0,
      };
    })
    .sort((a, b) => b.rides - a.rides);

  const readiness = evaluateTrainingReadiness(
    pmcSeries,
    weeklyRollups,
    consecutiveActiveDays,
    daysSinceLastRide,
    options.connected,
  );

  return {
    seasonStart: options.seasonStart,
    seasonEnd: options.seasonEnd,
    generatedAt: now.toISOString(),
    readiness,
    thisWeek,
    thisMonth,
    season: {
      ...seasonBase,
      longestRideMiles: round1(longestRideMeters / METERS_PER_MILE),
      biggestWeekMiles: round1(biggestWeekMeters / METERS_PER_MILE),
      biggestClimbWeekFeet: Math.round(biggestClimbMeters * FEET_PER_METER),
      activeWeeks: seasonWeekTotals.size,
      sportBreakdown,
    },
    pmcSeries,
    weeklyRollups,
    monthlyRollups,
    consistencyGrid,
  };
}
