import type { UserRole } from '../domain/auth.js';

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

export interface IdentityProviderPort {
  assignUserOrganization(params: AssignUserOrganizationParams): Promise<void>;
  reconcileUserGroups?(params: ReconcileUserGroupsParams): Promise<void>;
}
