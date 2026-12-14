import { z } from 'zod';
import {
  ALL_TEAM_ACCESS_ROLES,
  STAFF_TEAM_ROLES,
  type OrgRole,
  type StaffTeamRole,
  type TeamAccessRole,
  type UserRole,
} from './auth.js';

export const UserTeamAccessRoleSchema = z.enum(STAFF_TEAM_ROLES);
export type UserTeamAccessRole = StaffTeamRole;

export const TeamAccessRoleSchema = z.enum(ALL_TEAM_ACCESS_ROLES);

export const UserTeamAccessStatusSchema = z.enum(['active', 'revoked']);
export type UserTeamAccessStatus = z.infer<typeof UserTeamAccessStatusSchema>;

export interface UserTeamAccess {
  organizationId: string;
  userId: string;
  teamId: string;
  role: TeamAccessRole;
  status: UserTeamAccessStatus;
  linkedCoachId?: string;
  revokedAt?: string;
  revokedByUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export const UpsertTeamAccessSchema = z.object({
  role: UserTeamAccessRoleSchema,
  linkedCoachId: z.string().min(1).max(200).optional(),
  cognitoUsername: z.string().min(1).max(200).optional(),
});

export type UpsertTeamAccessDto = z.infer<typeof UpsertTeamAccessSchema>;

export interface TeamMembershipSummary {
  teamId: string;
  teamName: string;
  role: UserRole;
}

export interface TeamAccessContext {
  isOrgWide: boolean;
  orgRole?: OrgRole;
  teamRoles: Record<string, UserRole>;
  authorizedTeamIds: string[];
  usedLegacyFallback: boolean;
  resolveRole(teamId?: string): UserRole | undefined;
}
