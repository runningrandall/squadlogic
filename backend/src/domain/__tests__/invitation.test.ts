import {
  CreateFamilyInvitationSchema,
  CreateInvitationSchema,
  CreateOnboardingOrgSchema,
  isAdultRideLeaderRoleType,
  isInvitableOrgRole,
  JoinOnboardingSchema,
  mapStaffRoleToCoachRoleType,
  mapStaffRoleToTeamMemberRole,
  normalizeInvitation,
  type Invitation,
} from '../invitation.js';
import { trace } from '../../test-utils/trace.js';

const baseLegacyInvite: Invitation = {
  invitationId: 'inv-1',
  organizationId: 'org-1',
  organizationName: 'Lehi MTB',
  teamId: 'team-a',
  teamName: 'Lehi Pioneers',
  code: 'LEHI-4K9M',
  role: 'RideLeader',
  status: 'pending',
  maxUses: 1,
  useCount: 0,
  invitedByUserId: 'admin-1',
  expiresAt: '2027-01-01T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('Invitation domain schemas and helpers', () => {
  describe('CreateInvitationSchema', () => {
    it('parses multi-team email invitation with per-team roles', () => {
      trace("FR-019-AC-1");
      const result = CreateInvitationSchema.parse({
        email: '  Maya@Example.COM ',
        maxUses: 10,
        teamAssignments: [
          { teamId: 'team-a', role: 'TeamAdmin' },
          { teamId: 'team-b', role: 'RideLeader' },
        ],
      });
      expect(result).toEqual({
        email: 'maya@example.com',
        teamAssignments: [
          { teamId: 'team-a', role: 'TeamAdmin' },
          { teamId: 'team-b', role: 'RideLeader' },
        ],
        maxUses: 10,
        expiresInDays: 14,
      });
    });

    it('parses orgRole-only and hybrid orgRole + teamAssignments invitations', () => {
      const orgOnly = CreateInvitationSchema.parse({
        orgRole: 'OrgManager',
        maxUses: 5,
        expiresInDays: 30,
      });
      expect(orgOnly.orgRole).toBe('OrgManager');
      expect(orgOnly.teamAssignments).toBeUndefined();

      const hybrid = CreateInvitationSchema.parse({
        orgRole: 'OrgUser',
        teamAssignments: [{ teamId: 'team-a', role: 'TeamAdmin' }],
      });
      expect(hybrid.orgRole).toBe('OrgUser');
      expect(hybrid.teamAssignments).toHaveLength(1);
    });

    it('parses legacy teamId + staff role and legacy org role shorthand', () => {
      const legacyTeam = CreateInvitationSchema.parse({
        teamId: 'team-1',
        role: 'TeamManager',
        maxUses: 25,
        expiresInDays: 30,
      });
      expect(legacyTeam).toEqual({
        teamId: 'team-1',
        role: 'TeamManager',
        maxUses: 25,
        expiresInDays: 30,
      });

      const legacyOrg = CreateInvitationSchema.parse({
        role: 'OrgAdmin',
      });
      expect(legacyOrg.role).toBe('OrgAdmin');
      expect(legacyOrg.maxUses).toBe(1);
      expect(legacyOrg.expiresInDays).toBe(14);
    });

    it('rejects duplicate teamIds, >25 teams, invalid bounds, Athlete role, mixed legacy+new, and empty payloads', () => {
      trace("FR-019-AC-2");
      // Duplicate teamIds
      expect(() =>
        CreateInvitationSchema.parse({
          teamAssignments: [
            { teamId: 'team-a', role: 'TeamAdmin' },
            { teamId: 'team-a', role: 'RideLeader' },
          ],
        }),
      ).toThrow(/Duplicate teamId/);

      // 26 team assignments (> 25 limit)
      const twentySix = Array.from({ length: 26 }, (_, i) => ({
        teamId: `team-${i + 1}`,
        role: 'RideLeader' as const,
      }));
      expect(() =>
        CreateInvitationSchema.parse({ teamAssignments: twentySix }),
      ).toThrow();

      // Empty teamAssignments array
      expect(() =>
        CreateInvitationSchema.parse({ teamAssignments: [] }),
      ).toThrow();

      // Out-of-range maxUses
      expect(() =>
        CreateInvitationSchema.parse({
          orgRole: 'OrgAdmin',
          maxUses: 0,
        }),
      ).toThrow();
      expect(() =>
        CreateInvitationSchema.parse({
          orgRole: 'OrgAdmin',
          maxUses: 101,
        }),
      ).toThrow();

      // Out-of-range expiresInDays
      expect(() =>
        CreateInvitationSchema.parse({
          orgRole: 'OrgAdmin',
          expiresInDays: 0,
        }),
      ).toThrow();
      expect(() =>
        CreateInvitationSchema.parse({
          orgRole: 'OrgAdmin',
          expiresInDays: 91,
        }),
      ).toThrow();

      // Athlete and Parent roles rejected in both teamAssignments and legacy role
      expect(() =>
        CreateInvitationSchema.parse({
          teamAssignments: [{ teamId: 'team-a', role: 'Athlete' }],
        }),
      ).toThrow();
      expect(() =>
        CreateInvitationSchema.parse({
          teamId: 'team-a',
          role: 'Athlete',
        }),
      ).toThrow();
      expect(() =>
        CreateInvitationSchema.parse({
          teamAssignments: [{ teamId: 'team-a', role: 'Parent' }],
        }),
      ).toThrow();
      expect(() =>
        CreateInvitationSchema.parse({
          teamId: 'team-a',
          role: 'Parent',
        }),
      ).toThrow();

      // Mixed legacy + new fields
      expect(() =>
        CreateInvitationSchema.parse({
          teamId: 'team-a',
          teamAssignments: [{ teamId: 'team-b', role: 'RideLeader' }],
        }),
      ).toThrow(/Cannot mix/);
      expect(() =>
        CreateInvitationSchema.parse({
          role: 'OrgUser',
          orgRole: 'OrgAdmin',
        }),
      ).toThrow(/Cannot mix/);

      // Neither orgRole nor teamAssignments nor legacy role
      expect(() =>
        CreateInvitationSchema.parse({ email: 'maya@example.com' }),
      ).toThrow();

      // Legacy teamId without role
      expect(() =>
        CreateInvitationSchema.parse({ teamId: 'team-a' }),
      ).toThrow(/requires a staff role/);

      // Legacy org role with teamId
      expect(() =>
        CreateInvitationSchema.parse({ teamId: 'team-a', role: 'OrgAdmin' }),
      ).toThrow(/Organization-wide role/);

      // Legacy team role without teamId
      expect(() =>
        CreateInvitationSchema.parse({ role: 'RideLeader' }),
      ).toThrow(/requires teamId/);

      // Invalid email
      expect(() =>
        CreateInvitationSchema.parse({
          email: 'not-an-email',
          orgRole: 'OrgUser',
        }),
      ).toThrow();
    });
  });

  describe('normalizeInvitation', () => {
    it('normalizes legacy single-teamId invitations into a single-element teamAssignments array', () => {
      trace("FR-019-AC-6");
      const normalized = normalizeInvitation(baseLegacyInvite);
      expect(normalized.teamAssignments).toEqual([
        { teamId: 'team-a', teamName: 'Lehi Pioneers', role: 'RideLeader' },
      ]);
      expect(normalized.teamId).toBe('team-a');
      expect(normalized.teamName).toBe('Lehi Pioneers');

      // Falls back to teamId when legacy teamName is missing
      const noName = normalizeInvitation({
        ...baseLegacyInvite,
        teamName: undefined,
      });
      expect(noName.teamAssignments).toEqual([
        { teamId: 'team-a', teamName: 'team-a', role: 'RideLeader' },
      ]);
    });

    it('normalizes legacy org-wide invitation without teamId to orgRole', () => {
      trace("FR-019-AC-6");
      const normalized = normalizeInvitation({
        ...baseLegacyInvite,
        teamId: undefined,
        teamName: undefined,
        role: 'OrgManager',
      });
      expect(normalized.orgRole).toBe('OrgManager');
      expect(normalized.teamAssignments).toEqual([]);
    });

    it('preserves modern teamAssignments and orgRole records without loss', () => {
      const modern = normalizeInvitation({
        ...baseLegacyInvite,
        teamId: undefined,
        teamName: undefined,
        orgRole: 'OrgUser',
        teamAssignments: [
          { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
          { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' },
        ],
        role: 'OrgUser',
      });
      expect(modern.orgRole).toBe('OrgUser');
      expect(modern.teamAssignments).toHaveLength(2);

      const orgRoleOnly = normalizeInvitation({
        ...baseLegacyInvite,
        teamId: undefined,
        teamName: undefined,
        orgRole: 'OrgAdmin',
        role: 'OrgAdmin',
      });
      expect(orgRoleOnly.orgRole).toBe('OrgAdmin');
      expect(orgRoleOnly.teamAssignments).toEqual([]);

      // Legacy Athlete record deserializes cleanly with empty teamAssignments
      const legacyAthlete = normalizeInvitation({
        ...baseLegacyInvite,
        role: 'Athlete',
      });
      expect(legacyAthlete.teamAssignments).toEqual([]);
      expect(legacyAthlete.orgRole).toBeUndefined();
    });
  });

  describe('Role mapping helpers', () => {
    it('maps staff roles to TeamMember.role and Coach.roleType and excludes role_lead from Two-Adult counts', () => {
      trace("FR-020-AC-7");
      expect(mapStaffRoleToTeamMemberRole('TeamAdmin')).toBe('head_coach');
      expect(mapStaffRoleToTeamMemberRole('TeamManager')).toBe('manager');
      expect(mapStaffRoleToTeamMemberRole('RideLeader')).toBe('assistant_coach');
      expect(mapStaffRoleToTeamMemberRole('TeamUser')).toBe('manager');

      expect(mapStaffRoleToCoachRoleType('OrgAdmin')).toBe('head_coach');
      expect(mapStaffRoleToCoachRoleType('TeamAdmin')).toBe('head_coach');
      expect(mapStaffRoleToCoachRoleType('OrgManager')).toBe('assistant_coach');
      expect(mapStaffRoleToCoachRoleType('TeamManager')).toBe('assistant_coach');
      expect(mapStaffRoleToCoachRoleType('RideLeader')).toBe('ride_leader');
      expect(mapStaffRoleToCoachRoleType('OrgUser')).toBe('role_lead');
      expect(mapStaffRoleToCoachRoleType('TeamUser')).toBe('role_lead');

      expect(isAdultRideLeaderRoleType('head_coach')).toBe(true);
      expect(isAdultRideLeaderRoleType('assistant_coach')).toBe(true);
      expect(isAdultRideLeaderRoleType('ride_leader')).toBe(true);
      expect(isAdultRideLeaderRoleType('role_lead')).toBe(false);

      expect(isInvitableOrgRole('OrgAdmin')).toBe(true);
      expect(isInvitableOrgRole('TeamAdmin')).toBe(false);
      expect(isInvitableOrgRole(undefined)).toBe(false);
    });
  });

  describe('CreateOnboardingOrgSchema', () => {
    it('applies defaults for sport, season, and timezone', () => {
      const result = CreateOnboardingOrgSchema.parse({
        organizationName: 'Lehi MTB',
        teamName: 'Lehi High Pioneers',
      });
      expect(result).toEqual({
        organizationName: 'Lehi MTB',
        teamName: 'Lehi High Pioneers',
        sport: 'Mountain Biking',
        season: '2027',
        timezone: 'America/Denver',
      });
    });

    it('rejects short names', () => {
      expect(() =>
        CreateOnboardingOrgSchema.parse({
          organizationName: 'A',
          teamName: 'Valid Team',
        }),
      ).toThrow();
    });
  });

  describe('JoinOnboardingSchema', () => {
    it('uppercases invite code', () => {
      const result = JoinOnboardingSchema.parse({ code: ' abcd-1234 ' });
      expect(result.code).toBe('ABCD-1234');
    });

    it('accepts invitationId without code', () => {
      const result = JoinOnboardingSchema.parse({ invitationId: 'inv-1' });
      expect(result.invitationId).toBe('inv-1');
    });

    it('requires either code or invitationId', () => {
      expect(() => JoinOnboardingSchema.parse({})).toThrow();
    });
  });

  describe('CreateFamilyInvitationSchema (FR-026-AC-2)', () => {
    it('parses Parent invitations with 1+ athletes and Athlete invitations with exactly 1 athlete', () => {
      trace("FR-026-AC-2");
      const parentInvite = CreateFamilyInvitationSchema.parse({
        email: '  Parent@Example.COM ',
        familyRole: 'Parent',
        athleteIds: ['ath-1', 'ath-2'],
      });
      expect(parentInvite).toEqual({
        email: 'parent@example.com',
        familyRole: 'Parent',
        athleteIds: ['ath-1', 'ath-2'],
        expiresInDays: 14,
      });

      const athleteInvite = CreateFamilyInvitationSchema.parse({
        email: 'teen@example.com',
        familyRole: 'Athlete',
        athleteIds: ['ath-13plus'],
        expiresInDays: 7,
      });
      expect(athleteInvite).toEqual({
        email: 'teen@example.com',
        familyRole: 'Athlete',
        athleteIds: ['ath-13plus'],
        expiresInDays: 7,
      });
    });

    it('rejects duplicate athleteIds, >1 athlete for Athlete role, empty/excessive athleteIds, and invalid emails', () => {
      trace("FR-026-AC-2");
      expect(() =>
        CreateFamilyInvitationSchema.parse({
          email: 'teen@example.com',
          familyRole: 'Athlete',
          athleteIds: ['ath-1', 'ath-2'],
        }),
      ).toThrow(/exactly one athlete/);

      expect(() =>
        CreateFamilyInvitationSchema.parse({
          email: 'parent@example.com',
          familyRole: 'Parent',
          athleteIds: ['ath-1', 'ath-1'],
        }),
      ).toThrow(/Duplicate athleteId/);

      expect(() =>
        CreateFamilyInvitationSchema.parse({
          email: 'parent@example.com',
          familyRole: 'Parent',
          athleteIds: [],
        }),
      ).toThrow();

      expect(() =>
        CreateFamilyInvitationSchema.parse({
          email: 'parent@example.com',
          familyRole: 'Parent',
          athleteIds: Array.from({ length: 11 }, (_, i) => `ath-${i}`),
        }),
      ).toThrow();

      expect(() =>
        CreateFamilyInvitationSchema.parse({
          email: 'not-an-email',
          familyRole: 'Parent',
          athleteIds: ['ath-1'],
        }),
      ).toThrow();

      expect(() =>
        CreateFamilyInvitationSchema.parse({
          email: 'staff@example.com',
          familyRole: 'RideLeader',
          athleteIds: ['ath-1'],
        }),
      ).toThrow();
    });
  });
});
