import { z } from 'zod';

export const CoachRoleTypeSchema = z.enum([
  'head_coach',
  'assistant_coach',
  'ride_leader',
  'role_lead',
]);
export type CoachRoleType = z.infer<typeof CoachRoleTypeSchema>;

export const NicaLicenseLevelSchema = z.enum(['none', '1', '2', '3']);
export type NicaLicenseLevel = z.infer<typeof NicaLicenseLevelSchema>;

export interface Coach {
  coachId: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  roleType?: CoachRoleType;
  nicaLicenseLevel?: NicaLicenseLevel;
  licenseExpiresAt?: string | null;
  shadowRidesCompleted?: number;
  shadowCleared?: boolean;
  teamsUserId?: string | null;
  userId?: string | null;
  certifications: string[];
  specialties: string[];
  status: 'active' | 'inactive';
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export const CreateCoachSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.string().email(),
  phone: z.string().optional(),
  roleType: CoachRoleTypeSchema.optional(),
  nicaLicenseLevel: NicaLicenseLevelSchema.optional(),
  licenseExpiresAt: z.string().date().optional(),
  shadowRidesCompleted: z.number().int().min(0).max(50).optional(),
  shadowCleared: z.boolean().optional(),
  teamsUserId: z.string().max(200).optional(),
  userId: z.string().max(200).optional(),
  certifications: z.array(z.string()).default([]),
  specialties: z.array(z.string()).default([]),
  notes: z.string().max(2000).optional(),
});

export type CreateCoachDto = z.output<typeof CreateCoachSchema>;

export const UpdateCoachSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  roleType: CoachRoleTypeSchema.optional(),
  nicaLicenseLevel: NicaLicenseLevelSchema.optional(),
  licenseExpiresAt: z.string().date().optional(),
  shadowRidesCompleted: z.number().int().min(0).max(50).optional(),
  shadowCleared: z.boolean().optional(),
  teamsUserId: z.string().max(200).optional(),
  userId: z.string().max(200).nullable().optional(),
  certifications: z.array(z.string()).optional(),
  specialties: z.array(z.string()).optional(),
  notes: z.string().max(2000).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

export type UpdateCoachDto = z.infer<typeof UpdateCoachSchema>;
