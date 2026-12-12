import { z } from 'zod';

export const REQUIRED_TRAIL_WORK_HOURS = 3;
export const REQUIRED_TEAM_SHIFTS = 1;
export const REQUIRED_LEAGUE_SHIFTS = 1;

export interface ObligationThresholds {
  requiredTrailWorkHours: number;
  requiredTeamShifts: number;
  requiredLeagueShifts: number;
  requireRegistrationVerified: boolean;
  registrationSystemLabel?: string;
}

export const DEFAULT_OBLIGATION_THRESHOLDS: ObligationThresholds = {
  requiredTrailWorkHours: REQUIRED_TRAIL_WORK_HOURS,
  requiredTeamShifts: REQUIRED_TEAM_SHIFTS,
  requiredLeagueShifts: REQUIRED_LEAGUE_SHIFTS,
  requireRegistrationVerified: true,
  registrationSystemLabel: 'PitZone',
};

export interface ObligationRecord {
  organizationId: string;
  seasonYear: number;
  athleteId: string;
  teamId: string;
  pitzoneVerified: boolean;
  trailWorkHours: number;
  teamShiftsCompleted: number;
  leagueShiftsCompleted: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Obligation extends ObligationRecord {
  raceEligible: boolean;
}

export function computeRaceEligible(
  record: Pick<
    ObligationRecord,
    'pitzoneVerified' | 'trailWorkHours' | 'teamShiftsCompleted' | 'leagueShiftsCompleted'
  >,
  thresholds: ObligationThresholds = DEFAULT_OBLIGATION_THRESHOLDS,
): boolean {
  const registrationOk = thresholds.requireRegistrationVerified
    ? record.pitzoneVerified
    : true;
  return (
    registrationOk &&
    record.trailWorkHours >= thresholds.requiredTrailWorkHours &&
    record.teamShiftsCompleted >= thresholds.requiredTeamShifts &&
    record.leagueShiftsCompleted >= thresholds.requiredLeagueShifts
  );
}

export function withRaceEligible(
  record: ObligationRecord,
  thresholds: ObligationThresholds = DEFAULT_OBLIGATION_THRESHOLDS,
): Obligation {
  return {
    ...record,
    raceEligible: computeRaceEligible(record, thresholds),
  };
}

export const UpsertObligationSchema = z.object({
  teamId: z.string().default(''),
  pitzoneVerified: z.boolean().default(false),
  trailWorkHours: z.number().min(0).max(500).default(0),
  teamShiftsCompleted: z.number().int().min(0).max(50).default(0),
  leagueShiftsCompleted: z.number().int().min(0).max(50).default(0),
  notes: z.string().max(1000).optional(),
});

export type UpsertObligationDto = z.output<typeof UpsertObligationSchema>;

export const LogTrailHoursSchema = z.object({
  hours: z.number().positive().max(24),
  note: z.string().max(500).optional(),
});

export type LogTrailHoursDto = z.output<typeof LogTrailHoursSchema>;
