import { OnboardingService } from '../onboarding-service.js';
import {
  createTeamAccessContext,
  TeamAuthorizationService,
} from '../team-authorization-service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '../../lib/errors.js';
import type { Invitation } from '../../domain/invitation.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { IdentityProviderPort } from '../../ports/identity-provider.js';
import type { InvitationRepository } from '../../ports/invitation-repository.js';
import type { OrganizationRepository } from '../../ports/organization-repository.js';
import type { TeamRepository } from '../../ports/team-repository.js';
import { trace } from '../../test-utils/trace.js';

const futureIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const pastIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

const baseInvite: Invitation = {
  invitationId: 'inv-1',
  organizationId: 'org-1',
  organizationName: 'Lehi MTB',
  teamId: 'team-1',
  teamName: 'Lehi Pioneers',
  email: 'coach@example.com',
  code: 'LEHI-4K9M',
  role: 'RideLeader',
  status: 'pending',
  maxUses: 1,
  useCount: 0,
  invitedByUserId: 'admin-1',
  expiresAt: futureIso,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('OnboardingService', () => {
  let invitationRepo: { [K in keyof InvitationRepository]: ReturnType<typeof vi.fn> };
  let orgRepo: { [K in keyof OrganizationRepository]: ReturnType<typeof vi.fn> };
  let teamRepo: { [K in keyof TeamRepository]: ReturnType<typeof vi.fn> };
  let identityProvider: { [K in keyof IdentityProviderPort]: ReturnType<typeof vi.fn> };
  let eventPublisher: { [K in keyof EventPublisher]: ReturnType<typeof vi.fn> };
  let service: OnboardingService;

  beforeEach(() => {
    invitationRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      getByCode: vi.fn(),
      listByEmail: vi.fn(),
      listByOrganization: vi.fn(),
      recordAcceptance: vi.fn(),
      revoke: vi.fn(),
    };
    orgRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      getBySlug: vi.fn(),
      list: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    teamRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      listByOrganization: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    identityProvider = {
      assignUserOrganization: vi.fn().mockResolvedValue(undefined),
    };
    eventPublisher = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
    service = new OnboardingService(
      invitationRepo,
      orgRepo,
      teamRepo,
      identityProvider,
      eventPublisher,
    );
  });

  describe('getStatus', () => {
    it('returns existing organization when user already has organizationId', async () => {
      orgRepo.getById.mockResolvedValueOnce({ organizationId: 'org-1', name: 'Lehi MTB' });

      const status = await service.getStatus({
        userId: 'u-1',
        username: 'Google_1',
        email: 'coach@example.com',
        organizationId: 'org-1',
        teamId: 'team-1',
        role: 'OrgAdmin',
      });

      expect(status).toEqual({
        hasOrganization: true,
        organizationId: 'org-1',
        organizationName: 'Lehi MTB',
        teamId: 'team-1',
        role: 'OrgAdmin',
        orgRole: 'OrgAdmin',
        teamMemberships: [],
        email: 'coach@example.com',
        pendingInvitations: [],
      });
    });

    it('returns orgRole, resolved teamMemberships, and same-org pendingInvitations for onboarded multi-team users', async () => {
      trace("FR-021-AC-6");
      const teamAuthService = new TeamAuthorizationService({
        listByUser: vi.fn().mockResolvedValueOnce([
          {
            organizationId: 'org-1',
            userId: 'u-multi',
            teamId: 'team-a',
            role: 'TeamAdmin',
            status: 'active',
            createdAt: '2026-12-12T00:00:00.000Z',
            updatedAt: '2026-12-12T00:00:00.000Z',
          },
          {
            organizationId: 'org-1',
            userId: 'u-multi',
            teamId: 'team-b',
            role: 'RideLeader',
            status: 'active',
            createdAt: '2026-12-12T00:00:00.000Z',
            updatedAt: '2026-12-12T00:00:00.000Z',
          },
        ]),
        listByTeam: vi.fn(),
        getByUserAndTeam: vi.fn(),
        upsert: vi.fn(),
        softRevoke: vi.fn(),
      });
      const serviceWithAuth = new OnboardingService(
        invitationRepo,
        orgRepo,
        teamRepo,
        identityProvider,
        eventPublisher,
        teamAuthService,
      );

      orgRepo.getById.mockResolvedValueOnce({ organizationId: 'org-1', name: 'Lehi MTB' });
      teamRepo.getById
        .mockResolvedValueOnce({ teamId: 'team-a', name: 'Lehi High' })
        .mockResolvedValueOnce(null);
      invitationRepo.listByEmail.mockResolvedValueOnce([
        baseInvite,
        { ...baseInvite, invitationId: 'inv-other-org', organizationId: 'org-2' },
      ]);

      const status = await serviceWithAuth.getStatus({
        userId: 'u-multi',
        username: 'Google_multi',
        email: 'coach@example.com',
        organizationId: 'org-1',
        role: 'OrgUser',
        userGroups: ['OrgUser', 'TeamAdmin'],
      });

      expect(status.hasOrganization).toBe(true);
      expect(status.orgRole).toBe('OrgUser');
      expect(status.teamMemberships).toEqual([
        { teamId: 'team-a', teamName: 'Lehi High', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'team-b', role: 'RideLeader' },
      ]);
      expect(status.pendingInvitations).toHaveLength(1);
      expect(status.pendingInvitations[0]?.organizationId).toBe('org-1');
    });

    it('uses pre-resolved teamAccess and legacy fallback when TeamAuthorizationService is omitted', async () => {
      orgRepo.getById.mockResolvedValue({ organizationId: 'org-1', name: 'Lehi MTB' });
      teamRepo.getById.mockResolvedValue({ teamId: 'team-1', name: 'Lehi High' });

      const withLegacy = await service.getStatus({
        userId: 'u-legacy',
        username: 'u-legacy',
        email: '',
        organizationId: 'org-1',
        teamId: 'team-1',
        role: 'TeamAdmin',
      });
      expect(withLegacy.orgRole).toBeUndefined();
      expect(withLegacy.teamMemberships).toEqual([
        { teamId: 'team-1', teamName: 'Lehi High', role: 'TeamAdmin' },
      ]);

      const withExplicit = await service.getStatus({
        userId: 'u-explicit',
        username: 'u-explicit',
        email: '',
        organizationId: 'org-1',
        role: '',
        teamAccess: createTeamAccessContext({
          teamRoles: { 'team-1': 'RideLeader' },
          usedLegacyFallback: false,
        }),
      });
      expect(withExplicit.teamMemberships).toEqual([
        { teamId: 'team-1', teamName: 'Lehi High', role: 'RideLeader' },
      ]);
    });

    it('returns active pending invitations matching user email', async () => {
      invitationRepo.listByEmail.mockResolvedValueOnce([
        baseInvite,
        { ...baseInvite, invitationId: 'inv-expired', expiresAt: pastIso },
        { ...baseInvite, invitationId: 'inv-revoked', status: 'revoked' },
        { ...baseInvite, invitationId: 'inv-used', useCount: 1, maxUses: 1 },
      ]);

      const status = await service.getStatus({
        userId: 'u-2',
        username: 'Google_2',
        email: 'coach@example.com',
        organizationId: '',
        role: 'Athlete',
      });

      expect(status.hasOrganization).toBe(false);
      expect(status.pendingInvitations).toHaveLength(1);
      expect(status.pendingInvitations[0]?.invitationId).toBe('inv-1');
    });

    it('returns empty invitations when email is blank', async () => {
      const status = await service.getStatus({
        userId: 'u-3',
        username: 'u-3',
        email: '',
        organizationId: '',
        role: 'Athlete',
      });

      expect(status.pendingInvitations).toEqual([]);
      expect(invitationRepo.listByEmail).not.toHaveBeenCalled();
    });
  });

  describe('createOrganizationWithTeam', () => {
    it('creates organization and initial team and assigns OrgAdmin role', async () => {
      orgRepo.getBySlug.mockResolvedValueOnce(null);
      orgRepo.create.mockImplementation(async (org) => org);
      teamRepo.create.mockImplementation(async (team) => team);

      const res = await service.createOrganizationWithTeam(
        {
          userId: 'u-1',
          username: 'Google_1',
          email: 'headcoach@example.com',
          organizationId: '',
          role: 'Athlete',
        },
        {
          organizationName: 'Lehi MTB',
          teamName: 'Lehi Pioneers',
          sport: 'Mountain Biking',
          season: '2027',
          timezone: 'America/Denver',
        },
      );

      expect(res.role).toBe('OrgAdmin');
      expect(res.organization.slug).toBe('lehi-mtb');
      expect(res.team.name).toBe('Lehi Pioneers');
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith(
        expect.objectContaining({
          username: 'Google_1',
          organizationId: res.organization.organizationId,
          teamId: res.team.teamId,
          role: 'OrgAdmin',
        }),
      );
      expect(eventPublisher.publish).toHaveBeenCalledWith(
        'OrganizationCreated',
        expect.objectContaining({
          organizationId: res.organization.organizationId,
        }),
      );
    });

    it('appends random suffix when slug already exists and handles symbol-only name', async () => {
      orgRepo.getBySlug.mockResolvedValueOnce({ organizationId: 'other' });
      orgRepo.create.mockImplementation(async (org) => org);
      teamRepo.create.mockImplementation(async (team) => team);

      const res = await service.createOrganizationWithTeam(
        {
          userId: 'u-1',
          username: 'u-1',
          email: '',
          organizationId: '',
          role: 'Athlete',
        },
        {
          organizationName: '!!!',
          teamName: 'Squad',
          sport: 'Mountain Biking',
          season: '2027',
          timezone: 'America/Denver',
        },
      );

      expect(res.organization.slug).toMatch(/^org-[0-9a-f]{4}$/);
      expect(res.organization.billingEmail).toBe('admin@squadlogic.io');
    });

    it('throws ConflictError if user already has an organization', async () => {
      await expect(
        service.createOrganizationWithTeam(
          {
            userId: 'u-1',
            username: 'u-1',
            email: 'coach@example.com',
            organizationId: 'org-existing',
            role: 'OrgAdmin',
          },
          {
            organizationName: 'Duplicate Org',
            teamName: 'Team',
            sport: 'Mountain Biking',
            season: '2027',
            timezone: 'America/Denver',
          },
        ),
      ).rejects.toThrow(ConflictError);
    });
  });

  describe('acceptInvitation', () => {
    const newUserCtx = {
      userId: 'u-2',
      username: 'Google_2',
      email: 'coach@example.com',
      organizationId: '',
      role: 'Athlete',
    };

    it('accepts invite by code and marks accepted when maxUses reached', async () => {
      invitationRepo.getByCode.mockResolvedValueOnce(baseInvite);
      invitationRepo.recordAcceptance.mockResolvedValueOnce({
        ...baseInvite,
        useCount: 1,
        status: 'accepted',
      });

      const res = await service.acceptInvitation(newUserCtx, { code: 'LEHI-4K9M' });

      expect(res).toEqual({
        organizationId: 'org-1',
        organizationName: 'Lehi MTB',
        teamId: 'team-1',
        teamName: 'Lehi Pioneers',
        role: 'RideLeader',
      });
      expect(invitationRepo.recordAcceptance).toHaveBeenCalledWith(
        'org-1',
        'inv-1',
        'u-2',
        1,
        'accepted',
      );
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'Google_2',
        organizationId: 'org-1',
        teamId: 'team-1',
        role: 'RideLeader',
      });
    });

    it('keeps status pending for reusable invite codes with remaining uses', async () => {
      const reusableInvite: Invitation = {
        ...baseInvite,
        email: undefined,
        maxUses: 10,
        useCount: 2,
      };
      invitationRepo.getByCode.mockResolvedValueOnce(reusableInvite);
      invitationRepo.recordAcceptance.mockResolvedValueOnce({
        ...reusableInvite,
        useCount: 3,
      });

      await service.acceptInvitation(newUserCtx, { code: 'LEHI-4K9M' });

      expect(invitationRepo.recordAcceptance).toHaveBeenCalledWith(
        'org-1',
        'inv-1',
        'u-2',
        3,
        'pending',
      );
    });

    it('accepts invite by invitationId matched to user email', async () => {
      invitationRepo.listByEmail.mockResolvedValueOnce([baseInvite]);
      invitationRepo.recordAcceptance.mockResolvedValueOnce({
        ...baseInvite,
        useCount: 1,
        status: 'accepted',
      });

      const res = await service.acceptInvitation(newUserCtx, { invitationId: 'inv-1' });
      expect(res.organizationId).toBe('org-1');
    });

    it('throws ConflictError if user already has an org', async () => {
      await expect(
        service.acceptInvitation(
          { ...newUserCtx, organizationId: 'org-existing' },
          { code: 'LEHI-4K9M' },
        ),
      ).rejects.toThrow(ConflictError);
    });

    it('throws NotFoundError for unknown code or invitationId', async () => {
      invitationRepo.getByCode.mockResolvedValueOnce(null);
      await expect(
        service.acceptInvitation(newUserCtx, { code: 'NOPE-0000' }),
      ).rejects.toThrow(NotFoundError);

      invitationRepo.listByEmail.mockResolvedValueOnce([]);
      await expect(
        service.acceptInvitation(newUserCtx, { invitationId: 'missing' }),
      ).rejects.toThrow(NotFoundError);
    });

    it('throws ValidationError for non-pending, expired, or exhausted invites', async () => {
      invitationRepo.getByCode.mockResolvedValueOnce({ ...baseInvite, status: 'revoked' });
      await expect(
        service.acceptInvitation(newUserCtx, { code: 'LEHI-4K9M' }),
      ).rejects.toThrow(ValidationError);

      invitationRepo.getByCode.mockResolvedValueOnce({ ...baseInvite, expiresAt: pastIso });
      await expect(
        service.acceptInvitation(newUserCtx, { code: 'LEHI-4K9M' }),
      ).rejects.toThrow(ValidationError);

      invitationRepo.getByCode.mockResolvedValueOnce({ ...baseInvite, useCount: 1, maxUses: 1 });
      await expect(
        service.acceptInvitation(newUserCtx, { code: 'LEHI-4K9M' }),
      ).rejects.toThrow(ValidationError);
    });

    it('throws ForbiddenError if email-locked invite belongs to someone else', async () => {
      invitationRepo.getByCode.mockResolvedValueOnce(baseInvite);
      await expect(
        service.acceptInvitation(
          { ...newUserCtx, email: 'other@example.com' },
          { code: 'LEHI-4K9M' },
        ),
      ).rejects.toThrow(ForbiddenError);
    });
  });

  describe('createInvitation / listInvitations / revokeInvitation', () => {
    it('creates an email invitation with team lookup', async () => {
      orgRepo.getById.mockResolvedValueOnce({ organizationId: 'org-1', name: 'Lehi MTB' });
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-1', name: 'Lehi Pioneers' });
      invitationRepo.create.mockImplementation(async (rec) => rec);

      const inv = await service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
        email: 'newcoach@example.com',
        teamId: 'team-1',
        role: 'RideLeader',
        maxUses: 10, // forced to 1 for email-locked invites
        expiresInDays: 14,
      });

      expect(inv.organizationName).toBe('Lehi MTB');
      expect(inv.teamName).toBe('Lehi Pioneers');
      expect(inv.maxUses).toBe(1);
      expect(inv.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    });

    it('creates reusable org-wide code when org lookup returns null', async () => {
      orgRepo.getById.mockResolvedValueOnce(null);
      invitationRepo.create.mockImplementation(async (rec) => rec);

      const inv = await service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
        role: 'RideLeader',
        maxUses: 20,
        expiresInDays: 7,
      });

      expect(inv.organizationName).toBe('SquadLogic Organization');
      expect(inv.maxUses).toBe(20);
    });

    it('prevents privilege escalation when inviter role is lower than target role', async () => {
      await expect(
        service.createInvitation('org-1', 'admin-2', 'TeamAdmin', {
          role: 'OrgAdmin',
          maxUses: 1,
          expiresInDays: 14,
        }),
      ).rejects.toThrow(ForbiddenError);

      await expect(
        service.createInvitation('org-1', 'admin-2', 'UnknownRole', {
          role: 'Athlete',
          maxUses: 1,
          expiresInDays: 14,
        }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('throws NotFoundError when specified teamId does not exist', async () => {
      orgRepo.getById.mockResolvedValueOnce({ organizationId: 'org-1', name: 'Lehi MTB' });
      teamRepo.getById.mockResolvedValueOnce(null);

      await expect(
        service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
          teamId: 'missing-team',
          role: 'RideLeader',
          maxUses: 1,
          expiresInDays: 14,
        }),
      ).rejects.toThrow(NotFoundError);
    });

    it('lists and revokes invitations', async () => {
      invitationRepo.listByOrganization.mockResolvedValueOnce([baseInvite]);
      expect(await service.listInvitations('org-1')).toEqual([baseInvite]);

      invitationRepo.getById.mockResolvedValueOnce(baseInvite);
      invitationRepo.revoke.mockResolvedValueOnce({ ...baseInvite, status: 'revoked' });
      const revoked = await service.revokeInvitation('org-1', 'inv-1');
      expect(revoked.status).toBe('revoked');

      invitationRepo.getById.mockResolvedValueOnce(null);
      await expect(service.revokeInvitation('org-1', 'missing')).rejects.toThrow(
        NotFoundError,
      );
    });
  });
});
