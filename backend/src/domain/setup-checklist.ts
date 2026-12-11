import { z } from 'zod';

export const SetupChecklistStepIdSchema = z.enum([
  'coaches_invited',
  'roster_imported',
  'ride_groups_ready',
  'first_practice_scheduled',
  'comms_connected',
  'strava_configured',
]);
export type SetupChecklistStepId = z.infer<typeof SetupChecklistStepIdSchema>;

export const SetupChecklistStepSchema = z.object({
  id: SetupChecklistStepIdSchema,
  title: z.string().min(1),
  description: z.string().min(1),
  completed: z.boolean(),
  optional: z.boolean(),
  estimatedMinutes: z.number().int().min(0),
  href: z.string().min(1),
  ctaLabel: z.string().min(1),
  metricSummary: z.string().min(1),
  warning: z.string().min(1).optional(),
});
export type SetupChecklistStep = z.infer<typeof SetupChecklistStepSchema>;

export const TeamSetupChecklistResponseSchema = z.object({
  teamId: z.string().min(1),
  teamName: z.string().min(1),
  completedRequiredCount: z.number().int().min(0),
  totalRequiredCount: z.number().int().min(0),
  completedOptionalCount: z.number().int().min(0),
  totalOptionalCount: z.number().int().min(0),
  percentComplete: z.number().int().min(0).max(100),
  isComplete: z.boolean(),
  estimatedMinutesRemaining: z.number().int().min(0),
  steps: z.array(SetupChecklistStepSchema),
});
export type TeamSetupChecklistResponse = z.infer<
  typeof TeamSetupChecklistResponseSchema
>;
