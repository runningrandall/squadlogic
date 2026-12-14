import { z } from 'zod';

export const GuardianSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.union([z.string().email(), z.literal('')]).default(''),
  phone: z.string().max(40).default(''),
  isPrimary: z.boolean().default(false),
});

export type Guardian = z.output<typeof GuardianSchema>;

export const PitzoneStatusSchema = z.enum(['pending', 'verified']);
export type PitzoneStatus = z.infer<typeof PitzoneStatusSchema>;

export const DuesStatusSchema = z.enum(['unpaid', 'partial', 'paid', 'scholarship']);
export type DuesStatus = z.infer<typeof DuesStatusSchema>;

export interface Athlete {
  athleteId: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  dateOfBirth: string | null;
  grade?: number | null;
  positions: string[];
  jerseyNumber: string | null;
  status: 'active' | 'inactive' | 'injured' | 'suspended';
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  guardians?: Guardian[];
  medicalConditions?: string | null;
  allergies?: string | null;
  medications?: string | null;
  dietaryNotes?: string | null;
  seasonYear?: number | null;
  pitzoneStatus?: PitzoneStatus;
  duesStatus?: DuesStatus;
  kitOrdered?: boolean;
  kitPickedUp?: boolean;
  teamsGuestUserId?: string | null;
  userId?: string | null;
  stravaAthleteId?: string | null;
  stravaConsentAt?: string | null;
  stravaConsentBy?: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export const CreateAthleteSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  email: z.union([z.string().email(), z.literal('')]).optional().default(''),
  phone: z.string().optional(),
  dateOfBirth: z.string().date().optional(),
  grade: z.number().int().min(6).max(12).optional(),
  positions: z.array(z.string()).default([]),
  jerseyNumber: z.string().optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  guardians: z.array(GuardianSchema).optional(),
  medicalConditions: z.string().max(1000).optional(),
  allergies: z.string().max(1000).optional(),
  medications: z.string().max(1000).optional(),
  dietaryNotes: z.string().max(1000).optional(),
  seasonYear: z.number().int().min(2020).max(2100).optional(),
  pitzoneStatus: PitzoneStatusSchema.optional(),
  duesStatus: DuesStatusSchema.optional(),
  kitOrdered: z.boolean().optional(),
  kitPickedUp: z.boolean().optional(),
  teamsGuestUserId: z.string().max(200).optional(),
  userId: z.string().max(200).optional(),
  stravaAthleteId: z.string().max(100).optional(),
  stravaConsentAt: z.string().max(60).optional(),
  stravaConsentBy: z.string().max(120).optional(),
  notes: z.string().max(2000).optional(),
});

export type CreateAthleteDto = z.output<typeof CreateAthleteSchema>;

export const UpdateAthleteSchema = z.object({
  firstName: z.string().min(1).max(100).optional(),
  lastName: z.string().min(1).max(100).optional(),
  email: z.union([z.string().email(), z.literal('')]).optional(),
  phone: z.string().optional(),
  dateOfBirth: z.string().date().optional(),
  grade: z.number().int().min(6).max(12).optional(),
  positions: z.array(z.string()).optional(),
  jerseyNumber: z.string().optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
  guardians: z.array(GuardianSchema).optional(),
  medicalConditions: z.string().max(1000).optional(),
  allergies: z.string().max(1000).optional(),
  medications: z.string().max(1000).optional(),
  dietaryNotes: z.string().max(1000).optional(),
  seasonYear: z.number().int().min(2020).max(2100).optional(),
  pitzoneStatus: PitzoneStatusSchema.optional(),
  duesStatus: DuesStatusSchema.optional(),
  kitOrdered: z.boolean().optional(),
  kitPickedUp: z.boolean().optional(),
  teamsGuestUserId: z.string().max(200).optional(),
  userId: z.string().max(200).nullable().optional(),
  stravaAthleteId: z.string().max(100).optional(),
  stravaConsentAt: z.string().max(60).optional(),
  stravaConsentBy: z.string().max(120).optional(),
  notes: z.string().max(2000).optional(),
  status: z.enum(['active', 'inactive', 'injured', 'suspended']).optional(),
});

export type UpdateAthleteDto = z.infer<typeof UpdateAthleteSchema>;
