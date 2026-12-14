import type { TeamAccessRole, UserRole } from '../domain/auth.js';
import type { InvitableOrgRole } from '../domain/invitation.js';

export interface AssignUserOrganizationParams {
  username: string;
  organizationId: string;
  teamId?: string;
  role: UserRole;
  removeTeamIdAttribute?: boolean;
  reconcileGroups?: boolean;
}

export interface ReconcileUserGroupsParams {
  username: string;
  organizationId: string;
  role?: UserRole;
  teamId?: string;
  removeTeamIdAttribute?: boolean;
}

export interface CognitoOrgUser {
  userId: string;
  username: string;
  email: string;
  enabled: boolean;
  groups: string[];
  orgRole: InvitableOrgRole | null;
}

export interface UpdateUserOrgRoleParams {
  username: string;
  orgRole: InvitableOrgRole | null;
  fallbackTeamRole?: TeamAccessRole;
  revokeSessions?: boolean;
}

export interface IdentityProviderPort {
  assignUserOrganization(params: AssignUserOrganizationParams): Promise<void>;
  reconcileUserGroups?(params: ReconcileUserGroupsParams): Promise<void>;
  listOrganizationUsers?(organizationId: string): Promise<CognitoOrgUser[]>;
  updateUserOrgRole?(params: UpdateUserOrgRoleParams): Promise<void>;
  deleteUser?(username: string): Promise<void>;
}
