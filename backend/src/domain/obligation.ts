import { z } from 'zod';

export const REQUIRED_TRAIL_WORK_HOURS = 3;
export const REQUIRED_TEAM_SHIFTS = 1;
export const REQUIRED_LEAGUE_SHIFTS = 1;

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
): boolean {
  return (
    record.pitzoneVerified &&
    record.trailWorkHours >= REQUIRED_TRAIL_WORK_HOURS &&
    record.teamShiftsCompleted >= REQUIRED_TEAM_SHIFTS &&
    record.leagueShiftsCompleted >= REQUIRED_LEAGUE_SHIFTS
  );
}

export function withRaceEligible(record: ObligationRecord): Obligation {
  return {
    ...record,
    raceEligible: computeRaceEligible(record),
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
