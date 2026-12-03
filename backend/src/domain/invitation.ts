import { z } from 'zod';

export const INVITABLE_ROLES = [
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Athlete',
] as const;

export const InvitableRoleSchema = z.enum(INVITABLE_ROLES);
export type InvitableRole = z.infer<typeof InvitableRoleSchema>;

export const InvitationStatusSchema = z.enum([
  'pending',
  'accepted',
  'revoked',
  'expired',
]);
export type InvitationStatus = z.infer<typeof InvitationStatusSchema>;

export const CreateInvitationSchema = z.object({
  email: z
    .string()
    .trim()
    .email('Invalid email address')
    .transform((v) => v.toLowerCase())
    .optional(),
  teamId: z.string().trim().min(1).optional(),
  role: InvitableRoleSchema.default('RideLeader'),
  maxUses: z.number().int().min(1).max(100).default(1),
  expiresInDays: z.number().int().min(1).max(90).default(14),
});

export type CreateInvitationDto = z.infer<typeof CreateInvitationSchema>;

export const CreateOnboardingOrgSchema = z.object({
  organizationName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(100, 'Organization name must be at most 100 characters'),
  teamName: z
    .string()
    .trim()
    .min(2, 'Team name must be at least 2 characters')
    .max(100, 'Team name must be at most 100 characters'),
  sport: z.string().trim().min(1).max(50).default('Mountain Biking'),
  season: z.string().trim().min(1).max(50).default('2027'),
  timezone: z.string().trim().min(1).max(50).default('America/Denver'),
});

export type CreateOnboardingOrgDto = z.infer<typeof CreateOnboardingOrgSchema>;

export const JoinOnboardingSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(4, 'Invite code is too short')
      .max(32)
      .transform((v) => v.toUpperCase())
      .optional(),
    invitationId: z.string().trim().min(1).optional(),
  })
  .refine((data) => Boolean(data.code || data.invitationId), {
    message: 'Either an invite code or an invitation ID is required',
  });

export type JoinOnboardingDto = z.infer<typeof JoinOnboardingSchema>;

export interface Invitation {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  teamId?: string;
  teamName?: string;
  email?: string;
  code: string;
  role: InvitableRole;
  status: InvitationStatus;
  maxUses: number;
  useCount: number;
  invitedByUserId: string;
  expiresAt: string;
  acceptedByUserId?: string;
  acceptedAt?: string;
  createdAt: string;
  updatedAt: string;
}
