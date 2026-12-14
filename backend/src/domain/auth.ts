export const ROLE_PRIORITY = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Parent',
  'Athlete',
] as const;

export type UserRole = (typeof ROLE_PRIORITY)[number];

export const ORG_WIDE_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
] as const;

export type OrgRole = (typeof ORG_WIDE_ROLES)[number];

export const STAFF_TEAM_ROLES = [
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
] as const;

export type StaffTeamRole = (typeof STAFF_TEAM_ROLES)[number];

export const FAMILY_TEAM_ROLES = ['Parent', 'Athlete'] as const;

export type FamilyTeamRole = (typeof FAMILY_TEAM_ROLES)[number];

export const ALL_TEAM_ACCESS_ROLES = [
  ...STAFF_TEAM_ROLES,
  ...FAMILY_TEAM_ROLES,
] as const;

export type TeamAccessRole = (typeof ALL_TEAM_ACCESS_ROLES)[number];

/**
 * Per-team capability precedence (highest privilege to lowest on a specific team).
 * Ensures hybrid callers (e.g., OrgUser + TeamAdmin on team-a, or OrgManager + TeamAdmin
 * on team-a) retain their higher per-team write/admin permissions on assigned teams.
 */
export const TEAM_CAPABILITY_PRIORITY = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
  'OrgManager',
  'TeamManager',
  'RideLeader',
  'OrgUser',
  'TeamUser',
  'Parent',
  'Athlete',
] as const;

const ORG_ROLE_SET: ReadonlySet<string> = new Set(ORG_WIDE_ROLES);
const STAFF_TEAM_ROLE_SET: ReadonlySet<string> = new Set(STAFF_TEAM_ROLES);
const FAMILY_TEAM_ROLE_SET: ReadonlySet<string> = new Set(FAMILY_TEAM_ROLES);
const TEAM_ACCESS_ROLE_SET: ReadonlySet<string> = new Set(ALL_TEAM_ACCESS_ROLES);

export function getHighestRole(groups: string[]): UserRole {
  for (const role of ROLE_PRIORITY) {
    if (groups.includes(role)) return role;
  }
  return 'Athlete';
}

export function isOrgWideRole(role: string | undefined): role is OrgRole {
  return role !== undefined && ORG_ROLE_SET.has(role);
}

export function isStaffTeamRole(role: string | undefined): role is StaffTeamRole {
  return role !== undefined && STAFF_TEAM_ROLE_SET.has(role);
}

export function isFamilyTeamRole(role: string | undefined): role is FamilyTeamRole {
  return role !== undefined && FAMILY_TEAM_ROLE_SET.has(role);
}

export function isTeamAccessRole(role: string | undefined): role is TeamAccessRole {
  return role !== undefined && TEAM_ACCESS_ROLE_SET.has(role);
}

export function getHighestOrgRole(groups: string[]): OrgRole | undefined {
  for (const role of ORG_WIDE_ROLES) {
    if (groups.includes(role)) return role;
  }
  return undefined;
}

export function getTeamCapabilityRank(role: string | undefined): number {
  if (!role) return TEAM_CAPABILITY_PRIORITY.length;
  const idx = TEAM_CAPABILITY_PRIORITY.indexOf(role as UserRole);
  return idx === -1 ? TEAM_CAPABILITY_PRIORITY.length : idx;
}

/**
 * Resolves the effective role for a specific team as maxRank(orgRole, teamRole)
 * using per-team capability precedence.
 */
export function resolveEffectiveTeamRole(
  orgRole?: OrgRole,
  teamRole?: UserRole,
): UserRole | undefined {
  if (!orgRole && !teamRole) return undefined;
  if (!orgRole) return teamRole;
  if (!teamRole) return orgRole;
  return getTeamCapabilityRank(orgRole) <= getTeamCapabilityRank(teamRole)
    ? orgRole
    : teamRole;
}
