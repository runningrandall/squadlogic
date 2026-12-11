import {
  computeGoalRequirements,
  signGoalIntakeToken,
  verifyGoalIntakeToken,
  type AthleteBaselineSnapshot,
  type AthleteGoal,
  type GoalRequirements,
  type PublicGoalIntakeSubmitDto,
  type SaveAthleteGoalDto,
} from '../domain/athlete-goal.js';
import { buildAthleteTrainingAnalytics } from '../domain/training-analytics.js';
import {
  toPublicTeamBrandSummary,
  type PublicTeamBrandSummary,
} from '../domain/team-brand-profile.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import type { AthleteGoalRepository } from '../ports/athlete-goal-repository.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { RiderActivityRepository } from '../ports/rider-activity-repository.js';
import type { SkillAssessmentRepository } from '../ports/skill-assessment-repository.js';
import type { TeamBrandProfileRepository } from '../ports/team-brand-profile-repository.js';
import type { TimeTrialRepository } from '../ports/time-trial-repository.js';

export interface AthleteGoalWithRequirements {
  goal: AthleteGoal;
  requirements: GoalRequirements;
}

export interface GoalIntakeLinkResult {
  token: string;
  intakeUrl: string;
  expiresAt: string;
}

export interface PublicGoalIntakeInfo {
  organizationId: string;
  athleteId: string;
  teamId: string;
  athleteFirstName: string;
  seasonYear: number;
  existingGoal: {
    primaryFocus: AthleteGoal['primaryFocus'];
    categoryTier: AthleteGoal['categoryTier'];
    targetEventName: string | null;
    targetEventDate: string | null;
    committedDaysPerWeek: number;
    committedHoursPerWeek: number;
    riderStatement: string;
    skillGoal: string | null;
    status: AthleteGoal['status'];
  } | null;
  teamBranding: PublicTeamBrandSummary | null;
}

const FOURTEEN_DAYS_SECONDS = 14 * 24 * 60 * 60;

export class AthleteGoalService {
  constructor(
    private readonly goalRepo: AthleteGoalRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly activityRepo: RiderActivityRepository,
    private readonly timeTrialRepo: TimeTrialRepository,
    private readonly skillRepo: SkillAssessmentRepository,
    private readonly orgSecrets: Pick<OrgSecretsPort, 'getOrCreateGoalSigningSecret'>,
    private readonly brandProfileRepo?: Pick<TeamBrandProfileRepository, 'getByTeam'>,
  ) {}

  private async captureBaseline(
    organizationId: string,
    athleteId: string,
    seasonYear: number,
    now: Date,
  ): Promise<AthleteBaselineSnapshot> {
    const [activitiesPage, ttPage, skillsPage] = await Promise.all([
      this.activityRepo.listByAthlete(organizationId, athleteId, { limit: 200 }),
      this.timeTrialRepo.listResultsByAthlete(organizationId, athleteId, { limit: 50 }),
      this.skillRepo.listByAthlete(organizationId, athleteId, { limit: 50 }),
    ]);

    const analytics = buildAthleteTrainingAnalytics(activitiesPage.items, {
      seasonStart: `${seasonYear}-01-01`,
      seasonEnd: `${seasonYear}-12-31`,
      connected: true,
      now,
    });

    const recent4 = analytics.weeklyRollups.slice(-4);
    const divisor = Math.max(1, recent4.length);
    const avgHours = Number(
      (recent4.reduce((s, w) => s + w.movingHours, 0) / divisor).toFixed(1),
    );
    const avgMiles = Number((recent4.reduce((s, w) => s + w.miles, 0) / divisor).toFixed(1));
    const avgElev = Math.round(recent4.reduce((s, w) => s + w.elevationFeet, 0) / divisor);

    const sortedTt = [...ttPage.items].sort((a, b) => a.recordedDate.localeCompare(b.recordedDate));
    const sortedSkills = [...skillsPage.items].sort((a, b) =>
      a.assessedAt.localeCompare(b.assessedAt),
    );

    return {
      capturedAt: now.toISOString(),
      startingCtl: analytics.readiness.fitnessCtl,
      baselineWeeklyHours: avgHours,
      baselineWeeklyMiles: avgMiles,
      baselineWeeklyElevationFeet: avgElev,
      baselineTimeTrialSeconds: sortedTt[0]?.durationSeconds ?? null,
      baselineSkillAverage: sortedSkills[0]?.averageScore ?? null,
    };
  }

  async getAthleteGoal(
    organizationId: string,
    athleteId: string,
    seasonYear: number,
    now: Date = new Date(),
  ): Promise<AthleteGoalWithRequirements | null> {
    const goal = await this.goalRepo.getByAthleteAndSeason(organizationId, seasonYear, athleteId);
    if (!goal) return null;
    return {
      goal,
      requirements: computeGoalRequirements(goal, now),
    };
  }

  async saveAthleteGoal(
    organizationId: string,
    athleteId: string,
    dto: SaveAthleteGoalDto,
    now: Date = new Date(),
  ): Promise<AthleteGoalWithRequirements> {
    const athlete = await this.athleteRepo.getById(organizationId, athleteId);
    if (!athlete) {
      throw new NotFoundError(`Athlete ${athleteId} not found`);
    }

    const existing = await this.goalRepo.getByAthleteAndSeason(
      organizationId,
      dto.seasonYear,
      athleteId,
    );

    const baseline =
      !existing?.baseline || dto.refreshBaseline
        ? await this.captureBaseline(organizationId, athleteId, dto.seasonYear, now)
        : existing.baseline;

    const saved = await this.goalRepo.upsert({
      organizationId,
      seasonYear: dto.seasonYear,
      athleteId,
      teamId: dto.teamId || existing?.teamId || '',
      primaryFocus: dto.primaryFocus,
      categoryTier: dto.categoryTier,
      targetEventName: dto.targetEventName?.trim() || null,
      targetEventDate: dto.targetEventDate || null,
      committedDaysPerWeek: dto.committedDaysPerWeek,
      committedHoursPerWeek: dto.committedHoursPerWeek,
      riderStatement: dto.riderStatement,
      skillGoal: dto.skillGoal?.trim() || null,
      coachNotes: dto.coachNotes?.trim() || null,
      status: dto.status,
      submittedBy: existing?.submittedBy ?? 'coach',
      targetWeeklyHours: dto.targetWeeklyHours ?? null,
      targetWeeklyMiles: dto.targetWeeklyMiles ?? null,
      targetWeeklyElevationFeet: dto.targetWeeklyElevationFeet ?? null,
      targetPeakCtl: dto.targetPeakCtl ?? null,
      baseline,
    });

    return {
      goal: saved,
      requirements: computeGoalRequirements(saved, now),
    };
  }

  async generateIntakeLink(
    organizationId: string,
    athleteId: string,
    teamId: string,
    seasonYear: number,
    baseUrl = 'https://squadlogic.io',
    now: Date = new Date(),
  ): Promise<GoalIntakeLinkResult> {
    const athlete = await this.athleteRepo.getById(organizationId, athleteId);
    if (!athlete) {
      throw new NotFoundError(`Athlete ${athleteId} not found`);
    }

    const secret = await this.orgSecrets.getOrCreateGoalSigningSecret(organizationId);
    const exp = Math.floor(now.getTime() / 1000) + FOURTEEN_DAYS_SECONDS;
    const token = signGoalIntakeToken(
      { organizationId, athleteId, teamId, seasonYear, exp },
      secret,
    );
    const trimmedBase = baseUrl.replace(/\/+$/, '');
    const intakeUrl = `${trimmedBase}/goals/intake?orgId=${encodeURIComponent(organizationId)}&token=${encodeURIComponent(token)}`;

    return {
      token,
      intakeUrl,
      expiresAt: new Date(exp * 1000).toISOString(),
    };
  }

  async inspectIntakeToken(
    organizationId: string,
    token: string,
  ): Promise<PublicGoalIntakeInfo> {
    if (!organizationId || !token) {
      throw new ValidationError('Invalid or expired athlete goal check-in link');
    }

    const secret = await this.orgSecrets.getOrCreateGoalSigningSecret(organizationId);
    const payload = verifyGoalIntakeToken(token, secret);
    if (!payload || payload.organizationId !== organizationId) {
      throw new ValidationError('Invalid or expired athlete goal check-in link');
    }

    const athlete = await this.athleteRepo.getById(organizationId, payload.athleteId);
    if (!athlete) {
      throw new NotFoundError('Athlete not found');
    }

    const existing = await this.goalRepo.getByAthleteAndSeason(
      organizationId,
      payload.seasonYear,
      athlete.athleteId,
    );
    const brandProfile =
      this.brandProfileRepo && payload.teamId
        ? await this.brandProfileRepo.getByTeam(organizationId, payload.teamId)
        : null;

    return {
      organizationId: payload.organizationId,
      athleteId: athlete.athleteId,
      teamId: payload.teamId,
      athleteFirstName: athlete.firstName,
      seasonYear: payload.seasonYear,
      existingGoal: existing
        ? {
            primaryFocus: existing.primaryFocus,
            categoryTier: existing.categoryTier,
            targetEventName: existing.targetEventName,
            targetEventDate: existing.targetEventDate,
            committedDaysPerWeek: existing.committedDaysPerWeek,
            committedHoursPerWeek: existing.committedHoursPerWeek,
            riderStatement: existing.riderStatement,
            skillGoal: existing.skillGoal,
            status: existing.status,
          }
        : null,
      teamBranding: toPublicTeamBrandSummary(brandProfile),
    };
  }

  async submitPublicGoalIntake(
    dto: PublicGoalIntakeSubmitDto,
    now: Date = new Date(),
  ): Promise<AthleteGoalWithRequirements> {
    const secret = await this.orgSecrets.getOrCreateGoalSigningSecret(dto.organizationId);
    const payload = verifyGoalIntakeToken(dto.token, secret);
    if (!payload || payload.organizationId !== dto.organizationId) {
      throw new ValidationError('Invalid or expired athlete goal check-in link');
    }

    const athlete = await this.athleteRepo.getById(dto.organizationId, payload.athleteId);
    if (!athlete) {
      throw new NotFoundError('Athlete not found');
    }

    const existing = await this.goalRepo.getByAthleteAndSeason(
      dto.organizationId,
      payload.seasonYear,
      athlete.athleteId,
    );

    const baseline =
      existing?.baseline ??
      (await this.captureBaseline(dto.organizationId, athlete.athleteId, payload.seasonYear, now));

    const saved = await this.goalRepo.upsert({
      organizationId: dto.organizationId,
      seasonYear: payload.seasonYear,
      athleteId: athlete.athleteId,
      teamId: payload.teamId || existing?.teamId || '',
      primaryFocus: dto.primaryFocus,
      categoryTier: dto.categoryTier,
      targetEventName: dto.targetEventName?.trim() || null,
      targetEventDate: dto.targetEventDate || null,
      committedDaysPerWeek: dto.committedDaysPerWeek,
      committedHoursPerWeek: dto.committedHoursPerWeek,
      riderStatement: dto.riderStatement,
      skillGoal: dto.skillGoal?.trim() || null,
      coachNotes: existing?.coachNotes ?? null,
      status: 'pending_review',
      submittedBy: 'athlete',
      targetWeeklyHours: existing?.targetWeeklyHours ?? null,
      targetWeeklyMiles: existing?.targetWeeklyMiles ?? null,
      targetWeeklyElevationFeet: existing?.targetWeeklyElevationFeet ?? null,
      targetPeakCtl: existing?.targetPeakCtl ?? null,
      baseline,
    });

    return {
      goal: saved,
      requirements: computeGoalRequirements(saved, now),
    };
  }

  async listSeasonGoals(
    organizationId: string,
    seasonYear: number,
  ): Promise<AthleteGoalWithRequirements[]> {
    const { items } = await this.goalRepo.listBySeason(organizationId, seasonYear, { limit: 200 });
    return items.map((goal) => ({
      goal,
      requirements: computeGoalRequirements(goal),
    }));
  }
}
