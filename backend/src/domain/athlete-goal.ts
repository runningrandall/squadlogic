import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AthleteTrainingAnalytics } from './training-analytics.js';

export const GoalFocusSchema = z.enum([
  'fun_and_friends',
  'build_skills',
  'finish_races',
  'move_up_group',
  'podium_state',
]);
export type GoalFocus = z.infer<typeof GoalFocusSchema>;

export const GoalCategoryTierSchema = z.enum([
  'devo',
  'freshman_jvb',
  'jva',
  'varsity',
]);
export type GoalCategoryTier = z.infer<typeof GoalCategoryTierSchema>;

export const GoalStatusSchema = z.enum([
  'pending_review',
  'active',
  'achieved',
  'revised',
]);
export type GoalStatus = z.infer<typeof GoalStatusSchema>;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const SaveAthleteGoalSchema = z.object({
  seasonYear: z.number().int().min(2020).max(2100).default(() => new Date().getUTCFullYear()),
  teamId: z.string().max(120).default(''),
  primaryFocus: GoalFocusSchema,
  categoryTier: GoalCategoryTierSchema.default('freshman_jvb'),
  targetEventName: z.string().max(150).optional(),
  targetEventDate: z.union([z.string().regex(DATE_RE), z.literal('')]).optional(),
  committedDaysPerWeek: z.number().int().min(1).max(7).default(3),
  committedHoursPerWeek: z.number().min(1).max(20).default(4),
  riderStatement: z.string().trim().min(1).max(1000),
  skillGoal: z.string().max(400).optional(),
  coachNotes: z.string().max(1000).optional(),
  status: GoalStatusSchema.default('active'),
  targetWeeklyHours: z.number().min(0.5).max(25).optional(),
  targetWeeklyMiles: z.number().min(1).max(250).optional(),
  targetWeeklyElevationFeet: z.number().min(0).max(30000).optional(),
  targetPeakCtl: z.number().min(5).max(120).optional(),
  refreshBaseline: z.boolean().optional(),
});
export type SaveAthleteGoalDto = z.output<typeof SaveAthleteGoalSchema>;

export const CreateGoalIntakeLinkSchema = z.object({
  seasonYear: z.number().int().min(2020).max(2100).optional(),
  teamId: z.string().min(1).max(120).optional(),
  baseUrl: z.string().url().optional(),
});
export type CreateGoalIntakeLinkDto = z.output<typeof CreateGoalIntakeLinkSchema>;

export const CreateLegacyGoalIntakeLinkSchema = z.object({
  seasonYear: z.number().int().min(2020).max(2100).optional(),
  teamId: z.string().trim().min(1, 'teamId is required').max(120),
  baseUrl: z.string().url().optional(),
});
export type CreateLegacyGoalIntakeLinkDto = z.output<typeof CreateLegacyGoalIntakeLinkSchema>;

export const RevokeGoalIntakeLinkSchema = z.object({
  jti: z.string().min(1).max(128).optional(),
});
export type RevokeGoalIntakeLinkDto = z.output<typeof RevokeGoalIntakeLinkSchema>;

export const PublicGoalIntakeSubmitSchema = z.object({
  organizationId: z.string().min(1),
  token: z.string().min(10),
  primaryFocus: GoalFocusSchema,
  categoryTier: GoalCategoryTierSchema.default('freshman_jvb'),
  targetEventName: z.string().max(150).optional(),
  targetEventDate: z.union([z.string().regex(DATE_RE), z.literal('')]).optional(),
  committedDaysPerWeek: z.number().int().min(1).max(7),
  committedHoursPerWeek: z.number().min(1).max(20),
  riderStatement: z.string().trim().min(2).max(1000),
  skillGoal: z.string().max(400).optional(),
});
export type PublicGoalIntakeSubmitDto = z.output<typeof PublicGoalIntakeSubmitSchema>;

export interface AthleteBaselineSnapshot {
  capturedAt: string;
  startingCtl: number;
  baselineWeeklyHours: number;
  baselineWeeklyMiles: number;
  baselineWeeklyElevationFeet: number;
  baselineTimeTrialSeconds: number | null;
  baselineSkillAverage: number | null;
}

export interface AthleteGoal {
  organizationId: string;
  seasonYear: number;
  athleteId: string;
  teamId: string;
  primaryFocus: GoalFocus;
  categoryTier: GoalCategoryTier;
  targetEventName: string | null;
  targetEventDate: string | null;
  committedDaysPerWeek: number;
  committedHoursPerWeek: number;
  riderStatement: string;
  skillGoal: string | null;
  coachNotes: string | null;
  status: GoalStatus;
  submittedBy: 'coach' | 'athlete';
  targetWeeklyHours: number | null;
  targetWeeklyMiles: number | null;
  targetWeeklyElevationFeet: number | null;
  targetPeakCtl: number | null;
  baseline: AthleteBaselineSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalFeasibilityWarning {
  code: 'commitment_gap' | 'aggressive_ramp' | 'overcommit_days';
  severity: 'info' | 'warning';
  title: string;
  message: string;
}

export interface GoalRequirements {
  targetWeeklyHours: number;
  targetWeeklyMiles: number;
  targetWeeklyElevationFeet: number;
  targetDaysPerWeek: number;
  targetPeakCtl: number;
  maxSafeWeeklyCtlRamp: number;
  weeksToTargetEvent: number | null;
  requiredCtlRampPerWeek: number | null;
  taperStartDate: string | null;
  feasibilityWarnings: GoalFeasibilityWarning[];
}

export type GoalPacingStatus = 'on_track' | 'ahead' | 'behind' | 'over_pacing';

export interface GoalProgress {
  pacingStatus: GoalPacingStatus;
  weeklyHoursCompliancePct: number;
  weeklyMilesCompliancePct: number;
  weeklyElevationCompliancePct: number;
  ctlProgressPct: number;
  daysToTargetEvent: number | null;
  inTaperWindow: boolean;
}

export interface GoalIntakeTokenPayload {
  jti: string;
  iat: number;
  exp: number;
  organizationId: string;
  athleteId: string;
  teamId: string;
  seasonYear: number;
}

interface TierBenchmark {
  recommendedHours: number;
  recommendedDays: number;
  recommendedMiles: number;
  recommendedClimbFt: number;
  peakCtl: number;
  maxWeeklyCtlRamp: number;
}

const TIER_BENCHMARKS: Record<GoalCategoryTier, TierBenchmark> = {
  devo: {
    recommendedHours: 2.5,
    recommendedDays: 2,
    recommendedMiles: 15,
    recommendedClimbFt: 1000,
    peakCtl: 18,
    maxWeeklyCtlRamp: 3,
  },
  freshman_jvb: {
    recommendedHours: 4,
    recommendedDays: 3,
    recommendedMiles: 25,
    recommendedClimbFt: 2000,
    peakCtl: 30,
    maxWeeklyCtlRamp: 4,
  },
  jva: {
    recommendedHours: 5.5,
    recommendedDays: 4,
    recommendedMiles: 40,
    recommendedClimbFt: 3500,
    peakCtl: 44,
    maxWeeklyCtlRamp: 5,
  },
  varsity: {
    recommendedHours: 7,
    recommendedDays: 5,
    recommendedMiles: 55,
    recommendedClimbFt: 5000,
    peakCtl: 58,
    maxWeeklyCtlRamp: 6,
  },
};

const FOCUS_MULTIPLIER: Record<GoalFocus, number> = {
  fun_and_friends: 0.85,
  build_skills: 0.9,
  finish_races: 1.0,
  move_up_group: 1.08,
  podium_state: 1.15,
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function signGoalIntakeToken(payload: GoalIntakeTokenPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyGoalIntakeToken(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): GoalIntakeTokenPayload | null {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;

  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as GoalIntakeTokenPayload;
    if (
      typeof parsed.jti !== 'string' ||
      parsed.jti.length === 0 ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      !parsed.organizationId ||
      !parsed.athleteId ||
      !parsed.teamId ||
      typeof parsed.seasonYear !== 'number' ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp < nowSeconds
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function computeGoalRequirements(
  goal: Pick<
    AthleteGoal,
    | 'primaryFocus'
    | 'categoryTier'
    | 'targetEventDate'
    | 'committedDaysPerWeek'
    | 'committedHoursPerWeek'
    | 'targetWeeklyHours'
    | 'targetWeeklyMiles'
    | 'targetWeeklyElevationFeet'
    | 'targetPeakCtl'
    | 'baseline'
  >,
  now: Date = new Date(),
): GoalRequirements {
  const tier = TIER_BENCHMARKS[goal.categoryTier];
  const mult = FOCUS_MULTIPLIER[goal.primaryFocus];

  const recommendedHours = Number((tier.recommendedHours * mult).toFixed(1));
  const targetWeeklyHours =
    goal.targetWeeklyHours ??
    Number(((recommendedHours + goal.committedHoursPerWeek) / 2).toFixed(1));
  const scaleVsTier = targetWeeklyHours / tier.recommendedHours;

  const targetWeeklyMiles =
    goal.targetWeeklyMiles ?? Math.max(5, Math.round(tier.recommendedMiles * scaleVsTier));
  const targetWeeklyElevationFeet =
    goal.targetWeeklyElevationFeet ??
    Math.max(250, Math.round((tier.recommendedClimbFt * scaleVsTier) / 100) * 100);
  const targetDaysPerWeek = Math.min(5, Math.max(2, goal.committedDaysPerWeek));
  const targetPeakCtl = goal.targetPeakCtl ?? Math.round(tier.peakCtl * mult);

  const feasibilityWarnings: GoalFeasibilityWarning[] = [];

  if (goal.committedHoursPerWeek < recommendedHours * 0.75) {
    feasibilityWarnings.push({
      code: 'commitment_gap',
      severity: 'warning',
      title: 'Goal vs. Weekly Commitment Gap',
      message: `This goal typically takes ~${recommendedHours} hrs/wk, while current commitment is ${goal.committedHoursPerWeek} hrs/wk. Discuss adding a ride day or setting a stepping-stone target.`,
    });
  }

  if (goal.committedDaysPerWeek >= 6) {
    feasibilityWarnings.push({
      code: 'overcommit_days',
      severity: 'warning',
      title: 'Protect Recovery Days',
      message: `Committing to ${goal.committedDaysPerWeek} days/wk leaves minimal rest. Youth athletes progress best with 1–2 full recovery days per week.`,
    });
  }

  let weeksToTargetEvent: number | null = null;
  let requiredCtlRampPerWeek: number | null = null;
  let taperStartDate: string | null = null;

  if (goal.targetEventDate) {
    const todayUtc = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
    const targetUtc = new Date(`${goal.targetEventDate}T00:00:00.000Z`);
    const daysOut = Math.round((targetUtc.getTime() - todayUtc.getTime()) / DAY_MS);
    weeksToTargetEvent = Math.max(0, Number((daysOut / 7).toFixed(1)));
    taperStartDate = new Date(targetUtc.getTime() - 14 * DAY_MS).toISOString().slice(0, 10);

    const buildWeeks = Math.max(1, (daysOut - 14) / 7);
    const startCtl = goal.baseline?.startingCtl ?? 0;
    if (daysOut > 14 && targetPeakCtl > startCtl) {
      requiredCtlRampPerWeek = Number(((targetPeakCtl - startCtl) / buildWeeks).toFixed(1));
      if (requiredCtlRampPerWeek > tier.maxWeeklyCtlRamp) {
        feasibilityWarnings.push({
          code: 'aggressive_ramp',
          severity: 'warning',
          title: 'Aggressive Build Ramp Required',
          message: `Reaching target CTL ${targetPeakCtl} from baseline ${startCtl} before taper requires +${requiredCtlRampPerWeek} CTL/wk (safe youth ceiling is +${tier.maxWeeklyCtlRamp}/wk).`,
        });
      }
    }
  }

  return {
    targetWeeklyHours,
    targetWeeklyMiles,
    targetWeeklyElevationFeet,
    targetDaysPerWeek,
    targetPeakCtl,
    maxSafeWeeklyCtlRamp: tier.maxWeeklyCtlRamp,
    weeksToTargetEvent,
    requiredCtlRampPerWeek,
    taperStartDate,
    feasibilityWarnings,
  };
}

export function evaluateGoalProgress(
  goal: Pick<AthleteGoal, 'targetEventDate'>,
  requirements: GoalRequirements,
  analytics: Pick<AthleteTrainingAnalytics, 'weeklyRollups' | 'readiness'>,
  now: Date = new Date(),
): GoalProgress {
  const recent4 = analytics.weeklyRollups.slice(-4);
  const divisor = Math.max(1, recent4.length);
  const avgHours = recent4.reduce((s, w) => s + w.movingHours, 0) / divisor;
  const avgMiles = recent4.reduce((s, w) => s + w.miles, 0) / divisor;
  const avgElev = recent4.reduce((s, w) => s + w.elevationFeet, 0) / divisor;

  const weeklyHoursCompliancePct = Math.round((avgHours / requirements.targetWeeklyHours) * 100);
  const weeklyMilesCompliancePct = Math.round((avgMiles / requirements.targetWeeklyMiles) * 100);
  const weeklyElevationCompliancePct = Math.round(
    (avgElev / Math.max(1, requirements.targetWeeklyElevationFeet)) * 100,
  );
  const ctlProgressPct = Math.round(
    (analytics.readiness.fitnessCtl / Math.max(1, requirements.targetPeakCtl)) * 100,
  );

  let pacingStatus: GoalPacingStatus = 'on_track';
  if (weeklyHoursCompliancePct > 130) {
    pacingStatus = 'over_pacing';
  } else if (weeklyHoursCompliancePct >= 110) {
    pacingStatus = 'ahead';
  } else if (weeklyHoursCompliancePct < 80) {
    pacingStatus = 'behind';
  }

  let daysToTargetEvent: number | null = null;
  let inTaperWindow = false;
  if (goal.targetEventDate) {
    const todayUtc = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
    const targetUtc = new Date(`${goal.targetEventDate}T00:00:00.000Z`);
    daysToTargetEvent = Math.round((targetUtc.getTime() - todayUtc.getTime()) / DAY_MS);
    inTaperWindow = daysToTargetEvent >= 0 && daysToTargetEvent <= 14;
  }

  return {
    pacingStatus,
    weeklyHoursCompliancePct,
    weeklyMilesCompliancePct,
    weeklyElevationCompliancePct,
    ctlProgressPct,
    daysToTargetEvent,
    inTaperWindow,
  };
}
