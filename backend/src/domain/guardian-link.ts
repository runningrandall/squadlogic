import { z } from 'zod';

export const GuardianRelationshipSchema = z.enum(['parent', 'guardian']);
export type GuardianRelationship = z.infer<typeof GuardianRelationshipSchema>;

export const GuardianLinkStatusSchema = z.enum(['active', 'revoked']);
export type GuardianLinkStatus = z.infer<typeof GuardianLinkStatusSchema>;

export interface GuardianLink {
  organizationId: string;
  parentUserId: string;
  athleteId: string;
  relationship: GuardianRelationship;
  status: GuardianLinkStatus;
  createdAt: string;
  updatedAt: string;
}

export const UpsertGuardianLinkSchema = z.object({
  organizationId: z.string().min(1).max(200),
  parentUserId: z.string().min(1).max(200),
  athleteId: z.string().min(1).max(200),
  relationship: GuardianRelationshipSchema.default('parent'),
});

export type UpsertGuardianLinkDto = z.output<typeof UpsertGuardianLinkSchema>;
