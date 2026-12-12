import { z } from 'zod';

export const RaceEligibilityAthleteInputSchema = z.object({
  firstName: z.string().min(1).max(120),
  lastName: z.string().min(1).max(120),
  bibNumber: z.string().max(40).optional(),
});

export const CheckRaceEligibilitySchema = z.object({
  seasonYear: z.number().int().min(2020).max(2100).optional(),
  teamId: z.string().min(1).max(120).optional(),
  athletes: z.array(RaceEligibilityAthleteInputSchema).max(500),
});
export type CheckRaceEligibilityDto = z.output<typeof CheckRaceEligibilitySchema>;

export interface EligibilityCheckItem {
  key: string;
  firstName: string;
  lastName: string;
  matched: boolean;
  athleteId: string | null;
  pitzoneVerified: boolean;
  duesCleared: boolean;
  obligationsMet: boolean;
  status: 'eligible' | 'action_needed' | 'unmatched';
  issues: string[];
}

export interface RaceEligibilityReport {
  seasonYear: number;
  summary: {
    total: number;
    eligible: number;
    actionNeeded: number;
    unmatched: number;
  };
  results: Record<string, EligibilityCheckItem>;
}

export function normalizeRiderNameKey(firstName: string, lastName: string): string {
  return `${lastName.trim().toLowerCase()}|${firstName.trim().toLowerCase()}`;
}
