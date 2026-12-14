/**
 * Canonical SquadLogic role & per-team capability hierarchy.
 * Exact 1:1 parity with `backend/src/domain/auth.ts`.
 */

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

export const ORG_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
] as const;

/** Alias matching `backend/src/domain/auth.ts`. */
export const ORG_WIDE_ROLES = ORG_ROLES;

export type OrgRole = (typeof ORG_ROLES)[number];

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
 * Roles permitted to operate field-ops workflows on mobile and web
 * (Trailhead Check-In + Medical Cards, Lap Tapper timing).
 * Strictly `RideLeader` and above (`TeamUser`, `OrgUser`, `Parent`, `Athlete` excluded).
 */
export const FIELD_OPS_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
] as const;

export type FieldOpsRole = (typeof FIELD_OPS_ROLES)[number];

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

const USER_ROLE_SET: ReadonlySet<string> = new Set(ROLE_PRIORITY);
const ORG_ROLE_SET: ReadonlySet<string> = new Set(ORG_ROLES);
const STAFF_TEAM_ROLE_SET: ReadonlySet<string> = new Set(STAFF_TEAM_ROLES);
const FAMILY_TEAM_ROLE_SET: ReadonlySet<string> = new Set(FAMILY_TEAM_ROLES);
const TEAM_ACCESS_ROLE_SET: ReadonlySet<string> = new Set(ALL_TEAM_ACCESS_ROLES);
const FIELD_OPS_ROLE_SET: ReadonlySet<string> = new Set(FIELD_OPS_ROLES);

export function getHighestRole(groups: readonly string[]): UserRole {
  for (const role of ROLE_PRIORITY) {
    if (groups.includes(role)) return role;
  }
  return 'Athlete';
}

export function getHighestOrgRole(groups: readonly string[]): OrgRole | undefined {
  for (const role of ORG_ROLES) {
    if (groups.includes(role)) return role;
  }
  return undefined;
}

export function getTeamCapabilityRank(role: string | undefined): number {
  if (!role) return TEAM_CAPABILITY_PRIORITY.length;
  const idx = TEAM_CAPABILITY_PRIORITY.indexOf(role as UserRole);
  return idx === -1 ? TEAM_CAPABILITY_PRIORITY.length : idx;
}

function isKnownUserRole(role: string | undefined): role is UserRole {
  return role !== undefined && USER_ROLE_SET.has(role);
}

/**
 * Resolves the effective role for a specific team as maxRank(orgRole, teamRole)
 * using per-team capability precedence (`TEAM_CAPABILITY_PRIORITY`).
 */
export function getEffectiveTeamRole(
  orgRole?: OrgRole | string | null,
  teamRole?: UserRole | string | null,
): UserRole | undefined {
  const validOrgRole = orgRole && isKnownUserRole(orgRole) ? orgRole : undefined;
  const validTeamRole = teamRole && isKnownUserRole(teamRole) ? teamRole : undefined;

  if (!validOrgRole && !validTeamRole) return undefined;
  if (!validOrgRole) return validTeamRole;
  if (!validTeamRole) return validOrgRole;

  return getTeamCapabilityRank(validOrgRole) <= getTeamCapabilityRank(validTeamRole)
    ? validOrgRole
    : validTeamRole;
}

/** Alias matching `backend/src/domain/auth.ts`. */
export const resolveEffectiveTeamRole = getEffectiveTeamRole;

export function isOrgWideRole(role: string | undefined | null): role is OrgRole {
  return typeof role === 'string' && ORG_ROLE_SET.has(role);
}

export function isStaffTeamRole(
  role: string | undefined | null,
): role is StaffTeamRole {
  return typeof role === 'string' && STAFF_TEAM_ROLE_SET.has(role);
}

/**
 * Returns true for any organization-wide or team-level staff role
 * (`SuperAdmin`, `OrgAdmin`, `OrgManager`, `OrgUser`, `TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`).
 */
export function isStaffRole(
  role: string | undefined | null,
): role is OrgRole | StaffTeamRole {
  return isOrgWideRole(role) || isStaffTeamRole(role);
}

/**
 * Returns true for roles authorized to access Trailhead Check-In (attendance &
 * medical cards) and Lap Tapper on mobile (`RideLeader`+).
 */
export function isFieldOpsRole(
  role: string | undefined | null,
): role is FieldOpsRole {
  return typeof role === 'string' && FIELD_OPS_ROLE_SET.has(role);
}

export function isFamilyRole(
  role: string | undefined | null,
): role is FamilyTeamRole {
  return typeof role === 'string' && FAMILY_TEAM_ROLE_SET.has(role);
}

/** Alias matching `backend/src/domain/auth.ts`. */
export const isFamilyTeamRole = isFamilyRole;

export function isTeamAccessRole(
  role: string | undefined | null,
): role is TeamAccessRole {
  return typeof role === 'string' && TEAM_ACCESS_ROLE_SET.has(role);
}
