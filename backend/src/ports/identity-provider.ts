import type { UserRole } from '../lib/auth.js';

export interface AssignUserOrganizationParams {
  username: string;
  organizationId: string;
  teamId?: string;
  role: UserRole;
}

export interface IdentityProviderPort {
  assignUserOrganization(params: AssignUserOrganizationParams): Promise<void>;
}
