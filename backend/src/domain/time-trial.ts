import { z } from 'zod';

export interface TimeTrial {
  timeTrialId: string;
  organizationId: string;
  teamId: string;
  name: string;
  courseName: string;
  date: string;
  laps: number;
  distanceMiles?: number | null;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TimeTrialResult {
  organizationId: string;
  timeTrialId: string;
  teamId: string;
  athleteId: string;
  recordedDate: string;
  durationSeconds: number;
  lapsCompleted: number;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RankedTimeTrialResult extends TimeTrialResult {
  rank: number;
  deltaFromLeaderSeconds: number;
}

export interface AthleteTimeTrialHistoryEntry extends TimeTrialResult {
  deltaFromPreviousSeconds: number | null;
}

export const CreateTimeTrialSchema = z.object({
  name: z.string().min(1).max(200),
  courseName: z.string().min(1).max(200),
  date: z.string().date(),
  laps: z.number().int().min(1).max(20).default(1),
  distanceMiles: z.number().positive().max(100).optional(),
  notes: z.string().max(1000).optional(),
});

export type CreateTimeTrialDto = z.output<typeof CreateTimeTrialSchema>;

export const RecordTimeTrialResultSchema = z.object({
  durationSeconds: z.number().positive().max(86400),
  lapsCompleted: z.number().int().min(1).max(20).default(1),
  notes: z.string().max(500).optional(),
});

export type RecordTimeTrialResultDto = z.output<typeof RecordTimeTrialResultSchema>;
