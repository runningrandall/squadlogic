import {
  ALL_TEAM_ACCESS_ROLES,
  FAMILY_TEAM_ROLES,
  getHighestOrgRole,
  getHighestRole,
  getTeamCapabilityRank,
  isFamilyTeamRole,
  isOrgWideRole,
  isStaffTeamRole,
  isTeamAccessRole,
  resolveEffectiveTeamRole,
  ROLE_PRIORITY,
  STAFF_TEAM_ROLES,
  TEAM_CAPABILITY_PRIORITY,
} from '../auth.js';
import { trace } from '../../test-utils/trace.js';

describe('domain/auth', () => {
  it('resolves highest role according to ROLE_PRIORITY', () => {
    expect(getHighestRole(['Athlete', 'RideLeader', 'OrgAdmin'])).toBe('OrgAdmin');
    expect(getHighestRole(['TeamUser', 'SuperAdmin'])).toBe('SuperAdmin');
    expect(getHighestRole(['RideLeader', 'TeamUser'])).toBe('RideLeader');
  });

  it('defaults to Athlete when no recognized roles are present', () => {
    expect(getHighestRole([])).toBe('Athlete');
    expect(getHighestRole(['UnrecognizedGroup'])).toBe('Athlete');
  });

  it('contains all 10 expected roles in descending priority order including Parent', () => {
    trace("FR-026-AC-1");
    expect(ROLE_PRIORITY).toEqual([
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
    ]);
    expect(STAFF_TEAM_ROLES).toEqual([
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
    ]);
    expect(FAMILY_TEAM_ROLES).toEqual(['Parent', 'Athlete']);
    expect(ALL_TEAM_ACCESS_ROLES).toEqual([
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Parent',
      'Athlete',
    ]);
  });

  it('identifies org-wide, staff team, family team, and team-access roles accurately', () => {
    trace("FR-026-AC-1");
    expect(isOrgWideRole('SuperAdmin')).toBe(true);
    expect(isOrgWideRole('OrgAdmin')).toBe(true);
    expect(isOrgWideRole('OrgManager')).toBe(true);
    expect(isOrgWideRole('OrgUser')).toBe(true);
    expect(isOrgWideRole('TeamAdmin')).toBe(false);
    expect(isOrgWideRole('Parent')).toBe(false);
    expect(isOrgWideRole(undefined)).toBe(false);

    expect(isStaffTeamRole('TeamAdmin')).toBe(true);
    expect(isStaffTeamRole('TeamManager')).toBe(true);
    expect(isStaffTeamRole('RideLeader')).toBe(true);
    expect(isStaffTeamRole('TeamUser')).toBe(true);
    expect(isStaffTeamRole('Parent')).toBe(false);
    expect(isStaffTeamRole('Athlete')).toBe(false);
    expect(isStaffTeamRole('OrgAdmin')).toBe(false);
    expect(isStaffTeamRole(undefined)).toBe(false);

    expect(isFamilyTeamRole('Parent')).toBe(true);
    expect(isFamilyTeamRole('Athlete')).toBe(true);
    expect(isFamilyTeamRole('TeamUser')).toBe(false);
    expect(isFamilyTeamRole('OrgAdmin')).toBe(false);
    expect(isFamilyTeamRole(undefined)).toBe(false);

    for (const role of ALL_TEAM_ACCESS_ROLES) {
      expect(isTeamAccessRole(role)).toBe(true);
    }
    expect(isTeamAccessRole('OrgAdmin')).toBe(false);
    expect(isTeamAccessRole(undefined)).toBe(false);

    expect(getHighestRole(['Athlete', 'Parent'])).toBe('Parent');
    expect(getHighestRole(['Parent', 'TeamUser'])).toBe('TeamUser');
    expect(resolveEffectiveTeamRole('OrgUser', 'Parent')).toBe('OrgUser');
    expect(resolveEffectiveTeamRole(undefined, 'Parent')).toBe('Parent');

    expect(getHighestOrgRole(['TeamAdmin', 'OrgUser', 'OrgManager'])).toBe('OrgManager');
    expect(getHighestOrgRole(['TeamAdmin', 'RideLeader', 'Parent'])).toBeUndefined();
  });

  it('resolves per-team effective role using maxRank(orgRole, teamRole)', () => {
    trace("FR-021-AC-4");
    expect(getTeamCapabilityRank(undefined)).toBe(TEAM_CAPABILITY_PRIORITY.length);
    expect(getTeamCapabilityRank('Unknown')).toBe(TEAM_CAPABILITY_PRIORITY.length);

    expect(resolveEffectiveTeamRole(undefined, undefined)).toBeUndefined();
    expect(resolveEffectiveTeamRole(undefined, 'RideLeader')).toBe('RideLeader');
    expect(resolveEffectiveTeamRole('OrgUser', undefined)).toBe('OrgUser');

    // Hybrid OrgUser + TeamAdmin retains TeamAdmin on assigned team
    expect(resolveEffectiveTeamRole('OrgUser', 'TeamAdmin')).toBe('TeamAdmin');
    // Hybrid OrgManager + TeamAdmin retains TeamAdmin on assigned team
    expect(resolveEffectiveTeamRole('OrgManager', 'TeamAdmin')).toBe('TeamAdmin');
    // Hybrid OrgUser + TeamManager retains TeamManager
    expect(resolveEffectiveTeamRole('OrgUser', 'TeamManager')).toBe('TeamManager');
    // Hybrid OrgUser + RideLeader retains RideLeader
    expect(resolveEffectiveTeamRole('OrgUser', 'RideLeader')).toBe('RideLeader');
    // OrgAdmin is never downgraded by a lower team role
    expect(resolveEffectiveTeamRole('OrgAdmin', 'RideLeader')).toBe('OrgAdmin');
    // OrgUser beats TeamUser
    expect(resolveEffectiveTeamRole('OrgUser', 'TeamUser')).toBe('OrgUser');
  });
});
