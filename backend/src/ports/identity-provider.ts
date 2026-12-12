import type { UserRole } from '../domain/auth.js';

export interface AssignUserOrganizationParams {
  username: string;
  organizationId: string;
  teamId?: string;
  role: UserRole;
}

export interface IdentityProviderPort {
  assignUserOrganization(params: AssignUserOrganizationParams): Promise<void>;
}
