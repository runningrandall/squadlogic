import {
  CreateInvitationSchema,
  CreateOnboardingOrgSchema,
  JoinOnboardingSchema,
} from '../invitation.js';

describe('Invitation domain schemas', () => {
  describe('CreateInvitationSchema', () => {
    it('parses valid email invitation with defaults', () => {
      const result = CreateInvitationSchema.parse({
        email: '  Coach@Example.COM ',
      });
      expect(result).toEqual({
        email: 'coach@example.com',
        role: 'RideLeader',
        maxUses: 1,
        expiresInDays: 14,
      });
    });

    it('parses reusable team invite code without email', () => {
      const result = CreateInvitationSchema.parse({
        teamId: 'team-1',
        role: 'TeamManager',
        maxUses: 25,
        expiresInDays: 30,
      });
      expect(result).toEqual({
        teamId: 'team-1',
        role: 'TeamManager',
        maxUses: 25,
        expiresInDays: 30,
      });
    });

    it('rejects invalid email and out-of-range maxUses', () => {
      expect(() =>
        CreateInvitationSchema.parse({ email: 'not-an-email' }),
      ).toThrow();
      expect(() =>
        CreateInvitationSchema.parse({ maxUses: 101 }),
      ).toThrow();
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
});
