import { z } from 'zod';

export const PracticeEventTypeSchema = z.enum([
  'practice',
  'skills',
  'time_trial',
  'trail_work',
  'race',
  'social',
]);
export type PracticeEventType = z.infer<typeof PracticeEventTypeSchema>;

export const WeatherStatusSchema = z.enum(['scheduled', 'modified', 'cancelled']);
export type WeatherStatus = z.infer<typeof WeatherStatusSchema>;

export const SessionPlanSchema = z.object({
  warmup: z.string().max(1000).default(''),
  skillFocus: z.string().max(1000).default(''),
  mainSet: z.string().max(2000).default(''),
  coachNotes: z.string().max(2000).default(''),
  templateId: z.string().max(160).optional(),
  templateTitle: z.string().max(200).optional(),
});
export type SessionPlan = z.output<typeof SessionPlanSchema>;

export interface PracticeEvent {
  eventId: string;
  organizationId: string;
  teamId: string;
  type: PracticeEventType;
  title: string;
  startsAt: string;
  endsAt: string;
  locationName: string;
  trailheadUrl?: string | null;
  trailSyncBooked: boolean;
  weatherStatus: WeatherStatus;
  weatherNote?: string | null;
  sessionPlan?: SessionPlan | null;
  createdAt: string;
  updatedAt: string;
}

export const CreatePracticeEventSchema = z.object({
  type: PracticeEventTypeSchema.default('practice'),
  title: z.string().min(1).max(200),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  locationName: z.string().min(1).max(200),
  trailheadUrl: z.string().url().optional(),
  trailSyncBooked: z.boolean().default(false),
  weatherStatus: WeatherStatusSchema.default('scheduled'),
  weatherNote: z.string().max(1000).optional(),
  sessionPlan: SessionPlanSchema.optional(),
});
export type CreatePracticeEventDto = z.output<typeof CreatePracticeEventSchema>;

export const UpdatePracticeEventSchema = z.object({
  type: PracticeEventTypeSchema.optional(),
  title: z.string().min(1).max(200).optional(),
  startsAt: z.string().datetime().optional(),
  endsAt: z.string().datetime().optional(),
  locationName: z.string().min(1).max(200).optional(),
  trailheadUrl: z.string().url().optional(),
  trailSyncBooked: z.boolean().optional(),
  weatherStatus: WeatherStatusSchema.optional(),
  weatherNote: z.string().max(1000).optional(),
  sessionPlan: SessionPlanSchema.optional(),
});
export type UpdatePracticeEventDto = z.infer<typeof UpdatePracticeEventSchema>;
