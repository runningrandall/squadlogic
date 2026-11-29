import { z } from 'zod';

export const IncidentSeveritySchema = z.enum(['minor', 'moderate', 'severe']);
export type IncidentSeverity = z.infer<typeof IncidentSeveritySchema>;

export interface Incident {
  incidentId: string;
  organizationId: string;
  teamId: string;
  eventId?: string | null;
  athleteId: string;
  occurredAt: string;
  severity: IncidentSeverity;
  description: string;
  actionTaken: string;
  pitzoneFiled: boolean;
  reportedBy: string;
  clientMutationId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const CreateIncidentSchema = z.object({
  eventId: z.string().min(1).optional(),
  athleteId: z.string().min(1),
  occurredAt: z.string().datetime(),
  severity: IncidentSeveritySchema,
  description: z.string().min(1).max(2000),
  actionTaken: z.string().min(1).max(2000),
  clientMutationId: z.string().max(120).optional(),
});
export type CreateIncidentDto = z.output<typeof CreateIncidentSchema>;

export const UpdateIncidentSchema = z.object({
  severity: IncidentSeveritySchema.optional(),
  description: z.string().min(1).max(2000).optional(),
  actionTaken: z.string().min(1).max(2000).optional(),
  pitzoneFiled: z.boolean().optional(),
});
export type UpdateIncidentDto = z.infer<typeof UpdateIncidentSchema>;
