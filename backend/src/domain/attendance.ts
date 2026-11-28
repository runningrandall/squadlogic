import { z } from 'zod';

export interface AttendanceRecord {
  organizationId: string;
  eventId: string;
  teamId: string;
  athleteId: string;
  eventDate: string;
  groupId?: string | null;
  abcdePassed: boolean;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  checkedInBy: string;
  clientMutationId: string;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const AttendanceBatchItemSchema = z.object({
  athleteId: z.string().min(1),
  groupId: z.string().min(1).nullable().optional(),
  abcdePassed: z.boolean().default(false),
  checkedInAt: z.string().datetime().nullable().optional(),
  checkedOutAt: z.string().datetime().nullable().optional(),
  clientMutationId: z.string().min(1).max(120),
  notes: z.string().max(500).optional(),
});
export type AttendanceBatchItemDto = z.output<typeof AttendanceBatchItemSchema>;

export const AttendanceBatchSchema = z.object({
  records: z.array(AttendanceBatchItemSchema).min(1).max(200),
});
export type AttendanceBatchDto = z.output<typeof AttendanceBatchSchema>;
