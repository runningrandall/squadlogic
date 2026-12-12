export const ROLE_PRIORITY = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Athlete',
] as const;

export type UserRole = (typeof ROLE_PRIORITY)[number];

export function getHighestRole(groups: string[]): UserRole {
  for (const role of ROLE_PRIORITY) {
    if (groups.includes(role)) return role;
  }
  return 'Athlete';
}
