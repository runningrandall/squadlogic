import { getHighestRole, ROLE_PRIORITY } from '../auth.js';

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

  it('contains all 9 expected roles in descending priority order', () => {
    expect(ROLE_PRIORITY).toEqual([
      'SuperAdmin',
      'OrgAdmin',
      'OrgManager',
      'OrgUser',
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Athlete',
    ]);
  });
});
