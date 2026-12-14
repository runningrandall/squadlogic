import { z } from 'zod';
import type { TeamAccessRole } from './auth.js';
import { InvitableOrgRoleSchema, type InvitableOrgRole } from './invitation.js';

export const UpdateOrgRoleSchema = z.object({
  orgRole: InvitableOrgRoleSchema.nullable(),
});

export type UpdateOrgRoleDto = z.infer<typeof UpdateOrgRoleSchema>;

export interface OrgAccessMember {
  userId: string;
  username: string;
  email: string;
  enabled: boolean;
  orgRole: InvitableOrgRole | null;
  coachId?: string;
  coachName?: string;
  teamRoles: Record<string, TeamAccessRole>;
}
