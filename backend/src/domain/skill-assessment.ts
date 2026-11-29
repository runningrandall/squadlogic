import { z } from 'zod';

export const DEFAULT_SKILL_KEYS = [
  'cornering',
  'braking',
  'climbing',
  'descending',
  'dropsObstacles',
  'shiftingCadence',
  'groupEtiquette',
] as const;

export type SkillKey = typeof DEFAULT_SKILL_KEYS[number];

export function computeAverageSkillScore(scores: Record<string, number>): number {
  const values = Object.values(scores);
  if (values.length === 0) return 0;
  const total = values.reduce((sum, n) => sum + n, 0);
  return Number((total / values.length).toFixed(2));
}

export interface SkillAssessment {
  assessmentId: string;
  organizationId: string;
  teamId: string;
  athleteId: string;
  assessedAt: string;
  label: string;
  scores: Record<string, number>;
  averageScore: number;
  assessedBy: string;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const CreateSkillAssessmentSchema = z.object({
  athleteId: z.string().min(1),
  assessedAt: z.string().date(),
  label: z.string().min(1).max(100),
  scores: z.record(z.string().min(1), z.number().int().min(1).max(4)).refine(
    (s) => Object.keys(s).length > 0,
    { message: 'At least one skill score is required' },
  ),
  notes: z.string().max(1000).optional(),
});

export type CreateSkillAssessmentDto = z.output<typeof CreateSkillAssessmentSchema>;
