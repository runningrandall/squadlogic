import {
  computeGoalRequirements,
  evaluateGoalProgress,
  type AthleteGoal,
  type GoalProgress,
  type GoalRequirements,
} from '../domain/athlete-goal.js';
import type { RiderActivity } from '../domain/strava-sync.js';
import {
  buildAthleteTrainingAnalytics,
  type AthleteTrainingAnalytics,
  type TrainingAlert,
  type TrainingReadinessStatus,
} from '../domain/training-analytics.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { loadTeamActiveMemberIds } from '../lib/team-scoping.js';
import type { AthleteGoalRepository } from '../ports/athlete-goal-repository.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { AttendanceRepository } from '../ports/attendance-repository.js';
import type { RiderActivityRepository } from '../ports/rider-activity-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TimeTrialRepository } from '../ports/time-trial-repository.js';

export interface SeasonWindowQuery {
  seasonStart?: string;
  seasonEnd?: string;
}

export interface AthleteTrainingDashboard {
  athlete: {
    athleteId: string;
    firstName: string;
    lastName: string;
    grade: number | null;
    stravaConnected: boolean;
    stravaConsentBy: string | null;
    stravaConsentAt: string | null;
  };
  analytics: AthleteTrainingAnalytics;
  timeTrials: {
    timeTrialId: string;
    recordedDate: string;
    durationSeconds: number;
    lapsCompleted: number;
  }[];
  attendance: {
    totalRecords: number;
    presentCount: number;
    attendanceRatePct: number | null;
  };
  goalSummary: {
    goal: AthleteGoal;
    requirements: GoalRequirements;
    progress: GoalProgress;
  } | null;
}

export interface TeamWatchlistRow {
  athleteId: string;
  firstName: string;
  lastName: string;
  connected: boolean;
  status: TrainingReadinessStatus;
  fitnessCtl: number;
  fatigueAtl: number;
  formTsb: number;
  acwr: number | null;
  ctlRamp7d: number;
  consecutiveActiveDays: number;
  daysSinceLastRide: number | null;
  miles7d: number;
  miles30d: number;
  seasonMiles: number;
  seasonElevationFeet: number;
  alerts: TrainingAlert[];
}

export interface TeamTrainingWatchlist {
  teamId: string;
  seasonStart: string;
  seasonEnd: string;
  flaggedCount: number;
  connectedCount: number;
  flaggedRiders: TeamWatchlistRow[];
  riders: TeamWatchlistRow[];
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function resolveSeasonWindow(
  query: SeasonWindowQuery,
  now: Date = new Date(),
): { seasonStart: string; seasonEnd: string } {
  const year = now.getUTCFullYear();
  const seasonStart = query.seasonStart ?? `${year}-01-01`;
  const seasonEnd = query.seasonEnd ?? `${year}-12-31`;

  if (!ISO_DATE_RE.test(seasonStart) || !ISO_DATE_RE.test(seasonEnd)) {
    throw new ValidationError('seasonStart and seasonEnd must be valid YYYY-MM-DD dates');
  }
  if (seasonStart > seasonEnd) {
    throw new ValidationError('seasonStart must be on or before seasonEnd');
  }

  return { seasonStart, seasonEnd };
}

async function loadAllPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    all.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return all;
}

export class AthleteTrainingService {
  constructor(
    private readonly athleteRepo: AthleteRepository,
    private readonly activityRepo: RiderActivityRepository,
    private readonly timeTrialRepo: TimeTrialRepository,
    private readonly attendanceRepo: AttendanceRepository,
    private readonly goalRepo?: AthleteGoalRepository,
    private readonly teamMemberRepo?: TeamMemberRepository,
  ) {}

  async getAthleteDashboard(
    organizationId: string,
    athleteId: string,
    query: SeasonWindowQuery = {},
    now: Date = new Date(),
  ): Promise<AthleteTrainingDashboard> {
    const { seasonStart, seasonEnd } = resolveSeasonWindow(query, now);
    const athlete = await this.athleteRepo.getById(organizationId, athleteId);
    if (!athlete) {
      throw new NotFoundError(`Athlete ${athleteId} not found`);
    }

    const seasonYear = parseInt(seasonStart.slice(0, 4), 10);
    const [activities, ttResults, attendanceRecords, goal] = await Promise.all([
      loadAllPages<RiderActivity>((cursor) =>
        this.activityRepo.listByAthlete(organizationId, athleteId, { limit: 200, cursor }),
      ),
      loadAllPages((cursor) =>
        this.timeTrialRepo.listResultsByAthlete(organizationId, athleteId, { limit: 100, cursor }),
      ),
      loadAllPages((cursor) =>
        this.attendanceRepo.listByAthlete(organizationId, athleteId, { limit: 200, cursor }),
      ),
      this.goalRepo
        ? this.goalRepo.getByAthleteAndSeason(organizationId, seasonYear, athleteId)
        : Promise.resolve(null),
    ]);

    const connected = Boolean(athlete.stravaAthleteId);
    const analytics = buildAthleteTrainingAnalytics(activities, {
      seasonStart,
      seasonEnd,
      connected,
      now,
    });

    const seasonTimeTrials = ttResults
      .filter((r) => r.recordedDate >= seasonStart && r.recordedDate <= seasonEnd)
      .sort((a, b) => a.recordedDate.localeCompare(b.recordedDate))
      .map((r) => ({
        timeTrialId: r.timeTrialId,
        recordedDate: r.recordedDate,
        durationSeconds: r.durationSeconds,
        lapsCompleted: r.lapsCompleted,
      }));

    const seasonAttendance = attendanceRecords.filter(
      (a) => a.eventDate >= seasonStart && a.eventDate <= seasonEnd,
    );
    const presentCount = seasonAttendance.filter((a) => Boolean(a.checkedInAt || a.checkedOutAt)).length;

    let goalSummary: AthleteTrainingDashboard['goalSummary'] = null;
    if (goal) {
      const requirements = computeGoalRequirements(goal, now);
      const progress = evaluateGoalProgress(goal, requirements, analytics, now);
      goalSummary = { goal, requirements, progress };
    }

    return {
      athlete: {
        athleteId: athlete.athleteId,
        firstName: athlete.firstName,
        lastName: athlete.lastName,
        grade: athlete.grade ?? null,
        stravaConnected: connected,
        stravaConsentBy: athlete.stravaConsentBy || null,
        stravaConsentAt: athlete.stravaConsentAt || null,
      },
      analytics,
      timeTrials: seasonTimeTrials,
      attendance: {
        totalRecords: seasonAttendance.length,
        presentCount,
        attendanceRatePct:
          seasonAttendance.length > 0
            ? Math.round((presentCount / seasonAttendance.length) * 100)
            : null,
      },
      goalSummary,
    };
  }

  async getTeamWatchlist(
    organizationId: string,
    teamId: string,
    query: SeasonWindowQuery = {},
    now: Date = new Date(),
  ): Promise<TeamTrainingWatchlist> {
    const { seasonStart, seasonEnd } = resolveSeasonWindow(query, now);

    const [athletes, activities, teamMemberIds] = await Promise.all([
      loadAllPages((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, { limit: 200, cursor }),
      ),
      loadAllPages((cursor) =>
        this.activityRepo.listByTeam(organizationId, teamId, { limit: 200, cursor }),
      ),
      this.teamMemberRepo
        ? loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, teamId)
        : Promise.resolve(null),
    ]);

    const byAthlete = new Map<string, RiderActivity[]>();
    for (const act of activities) {
      const list = byAthlete.get(act.athleteId) ?? [];
      list.push(act);
      byAthlete.set(act.athleteId, list);
    }

    const activeAthletes = athletes.filter(
      (a) =>
        a.status === 'active' &&
        (!teamMemberIds || teamMemberIds.athleteIds.has(a.athleteId)),
    );
    const severityRank: Record<TrainingReadinessStatus, number> = {
      overtraining_risk: 0,
      rest_needed: 1,
      caution: 2,
      inactive: 3,
      fresh: 4,
      optimal: 5,
      insufficient_data: 6,
    };

    const riders: TeamWatchlistRow[] = activeAthletes
      .map((a) => {
        const connected = Boolean(a.stravaAthleteId);
        const riderActs = byAthlete.get(a.athleteId) ?? [];
        const analytics = buildAthleteTrainingAnalytics(riderActs, {
          seasonStart,
          seasonEnd,
          connected,
          now,
        });
        const r = analytics.readiness;
        return {
          athleteId: a.athleteId,
          firstName: a.firstName,
          lastName: a.lastName,
          connected,
          status: r.status,
          fitnessCtl: r.fitnessCtl,
          fatigueAtl: r.fatigueAtl,
          formTsb: r.formTsb,
          acwr: r.acwr,
          ctlRamp7d: r.ctlRamp7d,
          consecutiveActiveDays: r.consecutiveActiveDays,
          daysSinceLastRide: r.daysSinceLastRide,
          miles7d: analytics.thisWeek.miles,
          miles30d: analytics.thisMonth.miles,
          seasonMiles: analytics.season.miles,
          seasonElevationFeet: analytics.season.elevationFeet,
          alerts: r.alerts,
        };
      })
      .sort(
        (a, b) =>
          severityRank[a.status] - severityRank[b.status] ||
          b.seasonMiles - a.seasonMiles ||
          a.lastName.localeCompare(b.lastName),
      );

    const flaggedRiders = riders.filter(
      (r) =>
        r.connected &&
        (r.status === 'overtraining_risk' ||
          r.status === 'rest_needed' ||
          r.status === 'caution' ||
          r.status === 'inactive'),
    );

    return {
      teamId,
      seasonStart,
      seasonEnd,
      flaggedCount: flaggedRiders.length,
      connectedCount: riders.filter((r) => r.connected).length,
      flaggedRiders,
      riders,
    };
  }
}
