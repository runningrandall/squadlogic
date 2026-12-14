import {
  TeamAccessRoleSchema,
  UpsertTeamAccessSchema,
  UserTeamAccessRoleSchema,
  UserTeamAccessStatusSchema,
} from '../user-team-access.js';
import { trace } from '../../test-utils/trace.js';

describe('domain/user-team-access', () => {
  it('accepts valid staff team roles and rejects non-staff roles', () => {
    for (const role of ['TeamAdmin', 'TeamManager', 'RideLeader', 'TeamUser']) {
      expect(UserTeamAccessRoleSchema.parse(role)).toBe(role);
    }

    expect(() => UserTeamAccessRoleSchema.parse('Parent')).toThrow();
    expect(() => UserTeamAccessRoleSchema.parse('Athlete')).toThrow();
    expect(() => UserTeamAccessRoleSchema.parse('OrgAdmin')).toThrow();
  });

  it('TeamAccessRoleSchema accepts staff and family roles (Parent, Athlete) while rejecting org roles', () => {
    trace("FR-026-AC-1");
    for (const role of [
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Parent',
      'Athlete',
    ]) {
      expect(TeamAccessRoleSchema.parse(role)).toBe(role);
    }

    expect(() => TeamAccessRoleSchema.parse('OrgAdmin')).toThrow();
    expect(() => TeamAccessRoleSchema.parse('SuperAdmin')).toThrow();
  });

  it('validates active and revoked statuses', () => {
    expect(UserTeamAccessStatusSchema.parse('active')).toBe('active');
    expect(UserTeamAccessStatusSchema.parse('revoked')).toBe('revoked');
    expect(() => UserTeamAccessStatusSchema.parse('deleted')).toThrow();
  });

  it('validates UpsertTeamAccessSchema with optional linkedCoachId and cognitoUsername', () => {
    expect(
      UpsertTeamAccessSchema.parse({
        role: 'TeamAdmin',
        linkedCoachId: 'coach-1',
        cognitoUsername: 'Google_123',
      }),
    ).toEqual({
      role: 'TeamAdmin',
      linkedCoachId: 'coach-1',
      cognitoUsername: 'Google_123',
    });

    expect(UpsertTeamAccessSchema.parse({ role: 'RideLeader' })).toEqual({
      role: 'RideLeader',
    });

    expect(() => UpsertTeamAccessSchema.parse({ role: 'SuperAdmin' })).toThrow();
  });
});
