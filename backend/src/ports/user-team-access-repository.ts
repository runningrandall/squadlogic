import type { StaffTeamRole } from '../domain/auth.js';
import type { UserTeamAccess } from '../domain/user-team-access.js';

export interface UpsertUserTeamAccessInput {
  organizationId: string;
  userId: string;
  teamId: string;
  role: StaffTeamRole;
  linkedCoachId?: string;
}

export interface UserTeamAccessRepository {
  listByUser(organizationId: string, userId: string): Promise<UserTeamAccess[]>;
  listByTeam(organizationId: string, teamId: string): Promise<UserTeamAccess[]>;
  getByUserAndTeam(
    organizationId: string,
    userId: string,
    teamId: string,
  ): Promise<UserTeamAccess | null>;
  upsert(input: UpsertUserTeamAccessInput): Promise<UserTeamAccess>;
  softRevoke(
    organizationId: string,
    userId: string,
    teamId: string,
    revokedByUserId: string,
  ): Promise<UserTeamAccess | null>;
}
