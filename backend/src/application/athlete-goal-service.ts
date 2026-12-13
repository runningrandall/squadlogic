import { randomBytes } from 'node:crypto';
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
import {
  ConflictError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../lib/errors.js';
import type { AthleteGoalRepository, UpsertAthleteGoalInput } from '../ports/athlete-goal-repository.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { PublicTokenStateRepository } from '../ports/public-token-state-repository.js';
import type { RiderActivityRepository } from '../ports/rider-activity-repository.js';
import type { SkillAssessmentRepository } from '../ports/skill-assessment-repository.js';
import type { TeamBrandProfileRepository } from '../ports/team-brand-profile-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TimeTrialRepository } from '../ports/time-trial-repository.js';

export interface AthleteGoalWithRequirements {
  goal: AthleteGoal;
  requirements: GoalRequirements;
}

export interface GoalIntakeLinkResult {
  token: string;
  intakeUrl: string;
  expiresAt: string;
  jti: string;
}

export interface RevokeGoalIntakeLinkResult {
  revoked: boolean;
  jti?: string;
  athleteId?: string;
  revokedBefore?: number;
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
const DAY_SECONDS = 24 * 60 * 60;

export class AthleteGoalService {
  constructor(
    private readonly goalRepo: AthleteGoalRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly activityRepo: RiderActivityRepository,
    private readonly timeTrialRepo: TimeTrialRepository,
    private readonly skillRepo: SkillAssessmentRepository,
    private readonly orgSecrets: Pick<
      OrgSecretsPort,
      'getGoalSigningSecret' | 'getOrCreateGoalSigningSecret'
    >,
    private readonly brandProfileRepo?: Pick<TeamBrandProfileRepository, 'getByTeam'>,
    private readonly teamMemberRepo?: Pick<TeamMemberRepository, 'listByTeam' | 'getByTeamAndMember'>,
    private readonly tokenStateRepo?: Pick<
      PublicTokenStateRepository,
      'getTokenState' | 'revokeJti' | 'revokeAthleteTokens' | 'consumeGoalTokenAndSave'
    >,
  ) {}

  private async listActiveTeamAthleteIds(
    organizationId: string,
    teamId: string,
  ): Promise<Set<string> | null> {
    if (!this.teamMemberRepo) return null;
    const ids = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await this.teamMemberRepo.listByTeam(organizationId, teamId, {
        limit: 200,
        cursor,
      });
      for (const m of page.items) {
        if (m.memberType === 'athlete' && m.status === 'active') {
          ids.add(m.memberId);
        }
      }
      cursor = page.cursor;
    } while (cursor);
    return ids;
  }

  private async assertActiveTeamAthlete(
    organizationId: string,
    teamId: string,
    athleteId: string,
  ): Promise<void> {
    if (!this.teamMemberRepo) return;
    const member = await this.teamMemberRepo.getByTeamAndMember(
      organizationId,
      teamId,
      'athlete',
      athleteId,
    );
    if (!member || member.status !== 'active') {
      throw new NotFoundError(`Athlete ${athleteId} is not an active member of team ${teamId}`);
    }
  }

  private async assertTokenNotUsedOrRevoked(
    organizationId: string,
    jti: string,
    athleteId: string,
    iat: number,
  ): Promise<void> {
    if (!this.tokenStateRepo) return;
    const { jtiState, revokedBefore } = await this.tokenStateRepo.getTokenState(
      organizationId,
      'goal_intake',
      jti,
      athleteId,
    );
    if (jtiState?.status === 'consumed') {
      throw new ConflictError('This athlete goal check-in link has already been used', 'TOKEN_ALREADY_USED');
    }
    if (jtiState?.status === 'revoked') {
      throw new ConflictError('This athlete goal check-in link has been revoked', 'TOKEN_REVOKED');
    }
    if (revokedBefore !== null && iat <= revokedBefore) {
      throw new ConflictError('This athlete goal check-in link has been revoked', 'TOKEN_REVOKED');
    }
  }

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
    if (!teamId || !teamId.trim()) {
      throw new ValidationError('teamId is required to generate an athlete goal check-in link');
    }

    const athlete = await this.athleteRepo.getById(organizationId, athleteId);
    if (!athlete) {
      throw new NotFoundError(`Athlete ${athleteId} not found`);
    }

    await this.assertActiveTeamAthlete(organizationId, teamId, athleteId);

    const secret = await this.orgSecrets.getOrCreateGoalSigningSecret(organizationId);
    const jti = randomBytes(16).toString('hex');
    const iat = Math.floor(now.getTime() / 1000);
    const exp = iat + FOURTEEN_DAYS_SECONDS;
    const token = signGoalIntakeToken(
      { jti, iat, exp, organizationId, athleteId, teamId, seasonYear },
      secret,
    );
    const trimmedBase = baseUrl.replace(/\/+$/, '');
    const intakeUrl = `${trimmedBase}/goals/intake?orgId=${encodeURIComponent(organizationId)}&token=${encodeURIComponent(token)}`;

    return {
      token,
      intakeUrl,
      expiresAt: new Date(exp * 1000).toISOString(),
      jti,
    };
  }

  async revokeIntakeLink(
    organizationId: string,
    teamId: string,
    athleteId: string,
    jti?: string,
    now: Date = new Date(),
  ): Promise<RevokeGoalIntakeLinkResult> {
    await this.assertActiveTeamAthlete(organizationId, teamId, athleteId);

    const nowEpoch = Math.floor(now.getTime() / 1000);
    const ttl = nowEpoch + FOURTEEN_DAYS_SECONDS + DAY_SECONDS;

    if (jti) {
      await this.tokenStateRepo?.revokeJti({
        organizationId,
        tokenKind: 'goal_intake',
        jti,
        athleteId,
        ttl,
      });
      return { revoked: true, jti };
    }

    await this.tokenStateRepo?.revokeAthleteTokens({
      organizationId,
      tokenKind: 'goal_intake',
      athleteId,
      revokedBefore: nowEpoch,
      ttl,
    });
    return { revoked: true, athleteId, revokedBefore: nowEpoch };
  }

  async inspectIntakeToken(
    organizationId: string,
    token: string,
    now: Date = new Date(),
  ): Promise<PublicGoalIntakeInfo> {
    if (!organizationId || !token) {
      throw new UnauthorizedError('Invalid or expired athlete goal check-in link');
    }

    const secret = await this.orgSecrets.getGoalSigningSecret(organizationId);
    if (!secret) {
      throw new UnauthorizedError('Invalid or expired athlete goal check-in link');
    }

    const payload = verifyGoalIntakeToken(token, secret, Math.floor(now.getTime() / 1000));
    if (!payload || payload.organizationId !== organizationId) {
      throw new UnauthorizedError('Invalid or expired athlete goal check-in link');
    }

    await this.assertTokenNotUsedOrRevoked(
      organizationId,
      payload.jti,
      payload.athleteId,
      payload.iat,
    );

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
    const secret = await this.orgSecrets.getGoalSigningSecret(dto.organizationId);
    if (!secret) {
      throw new UnauthorizedError('Invalid or expired athlete goal check-in link');
    }

    const payload = verifyGoalIntakeToken(dto.token, secret, Math.floor(now.getTime() / 1000));
    if (!payload || payload.organizationId !== dto.organizationId) {
      throw new UnauthorizedError('Invalid or expired athlete goal check-in link');
    }

    await this.assertTokenNotUsedOrRevoked(
      dto.organizationId,
      payload.jti,
      payload.athleteId,
      payload.iat,
    );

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

    const goalInput: UpsertAthleteGoalInput = {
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
    };

    const saved = this.tokenStateRepo
      ? await this.tokenStateRepo.consumeGoalTokenAndSave({
          organizationId: dto.organizationId,
          jti: payload.jti,
          athleteId: athlete.athleteId,
          ttl: payload.exp + DAY_SECONDS,
          goal: goalInput,
        })
      : await this.goalRepo.upsert(goalInput);

    return {
      goal: saved,
      requirements: computeGoalRequirements(saved, now),
    };
  }

  async listSeasonGoals(
    organizationId: string,
    seasonYear: number,
    teamId?: string,
  ): Promise<AthleteGoalWithRequirements[]> {
    const [{ items }, teamAthleteIds] = await Promise.all([
      this.goalRepo.listBySeason(organizationId, seasonYear, { limit: 200 }),
      teamId ? this.listActiveTeamAthleteIds(organizationId, teamId) : Promise.resolve(null),
    ]);
    const filtered = teamAthleteIds
      ? items.filter((goal) => teamAthleteIds.has(goal.athleteId))
      : items;
    return filtered.map((goal) => ({
      goal,
      requirements: computeGoalRequirements(goal),
    }));
  }
}
