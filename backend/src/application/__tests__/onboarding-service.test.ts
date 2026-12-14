import {
  assertCoppaAthleteEligible,
  buildInvitationEmailContent,
  canManageInvitation,
  COPPA_UNDER_13_ERROR_CODE,
  OnboardingService,
} from '../onboarding-service.js';
import {
  createTeamAccessContext,
  TeamAuthorizationService,
} from '../team-authorization-service.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../../lib/errors.js';
import type { Athlete } from '../../domain/athlete.js';
import { isAdultRideLeaderRoleType, type Invitation } from '../../domain/invitation.js';
import type { Coach } from '../../domain/coach.js';
import type { TeamMember } from '../../domain/team-member.js';
import type { UserTeamAccess } from '../../domain/user-team-access.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { CoachRepository } from '../../ports/coach-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { IdentityProviderPort } from '../../ports/identity-provider.js';
import type {
  AtomicFamilyInvitationAcceptanceParams,
  AtomicInvitationAcceptanceParams,
  InvitationRepository,
} from '../../ports/invitation-repository.js';
import type { OrganizationRepository } from '../../ports/organization-repository.js';
import type { TeamMemberRepository } from '../../ports/team-member-repository.js';
import type { TeamRepository } from '../../ports/team-repository.js';
import type { UserTeamAccessRepository } from '../../ports/user-team-access-repository.js';
import { logger } from '../../lib/logger.js';
import { trace } from '../../test-utils/trace.js';

const futureIso = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const pastIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

const baseInvite: Invitation = {
  invitationId: 'inv-1',
  organizationId: 'org-1',
  organizationName: 'Lehi MTB',
  teamId: 'team-1',
  teamName: 'Lehi Pioneers',
  teamAssignments: [
    { teamId: 'team-1', teamName: 'Lehi Pioneers', role: 'RideLeader' },
  ],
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

const twoTeamInvite: Invitation = {
  invitationId: 'inv-multi',
  organizationId: 'org-1',
  organizationName: 'Lehi MTB',
  teamAssignments: [
    { teamId: 'team-a', teamName: 'Team Alpha', role: 'TeamAdmin' },
    { teamId: 'team-b', teamName: 'Team Beta', role: 'RideLeader' },
  ],
  email: 'maya@example.com',
  code: 'MAYA-2T88',
  role: 'TeamAdmin',
  status: 'pending',
  maxUses: 1,
  useCount: 0,
  invitedByUserId: 'org-admin-1',
  expiresAt: futureIso,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function makeCoach(overrides: Partial<Coach> = {}): Coach {
  return {
    coachId: 'coach-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '',
    roleType: 'ride_leader',
    certifications: [],
    specialties: [],
    status: 'active',
    notes: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAccess(overrides: Partial<UserTeamAccess> = {}): UserTeamAccess {
  return {
    organizationId: 'org-1',
    userId: 'u-alex',
    teamId: 'team-a',
    role: 'RideLeader',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTeamMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    teamMemberId: 'tm-1',
    organizationId: 'org-1',
    teamId: 'team-a',
    memberId: 'coach-1',
    memberType: 'coach',
    role: 'assistant_coach',
    jerseyNumber: null,
    status: 'active',
    joinedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Liam',
    lastName: 'Rider',
    email: 'liam@example.com',
    phone: '',
    dateOfBirth: '2011-05-01',
    grade: 9,
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    notes: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('OnboardingService', () => {
  let invitationRepo: { [K in keyof InvitationRepository]: ReturnType<typeof vi.fn> };
  let orgRepo: { [K in keyof OrganizationRepository]: ReturnType<typeof vi.fn> };
  let teamRepo: { [K in keyof TeamRepository]: ReturnType<typeof vi.fn> };
  let identityProvider: { [K in keyof IdentityProviderPort]: ReturnType<typeof vi.fn> };
  let eventPublisher: { [K in keyof EventPublisher]: ReturnType<typeof vi.fn> };
  let coachRepo: { [K in keyof CoachRepository]: ReturnType<typeof vi.fn> };
  let teamMemberRepo: { [K in keyof TeamMemberRepository]: ReturnType<typeof vi.fn> };
  let userTeamAccessRepo: { [K in keyof UserTeamAccessRepository]: ReturnType<typeof vi.fn> };
  let athleteRepo: { [K in keyof AthleteRepository]: ReturnType<typeof vi.fn> };
  let service: OnboardingService;

  beforeEach(() => {
    invitationRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      getByCode: vi.fn().mockResolvedValue(null),
      listByEmail: vi.fn().mockResolvedValue([]),
      listByOrganization: vi.fn().mockResolvedValue([]),
      recordAcceptance: vi.fn(),
      getAcceptanceReceipt: vi.fn().mockResolvedValue(null),
      acceptAtomically: vi.fn().mockResolvedValue(undefined),
      acceptFamilyAtomically: vi.fn().mockResolvedValue(undefined),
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
      reconcileUserGroups: vi.fn().mockResolvedValue(undefined),
    };
    eventPublisher = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
    coachRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
      update: vi.fn(),
      delete: vi.fn(),
    };
    teamMemberRepo = {
      add: vi.fn(),
      getById: vi.fn(),
      getByTeamAndMember: vi.fn(),
      listByTeam: vi.fn(),
      listByMember: vi.fn().mockResolvedValue({ items: [] }),
      update: vi.fn(),
      remove: vi.fn(),
    };
    userTeamAccessRepo = {
      listByUser: vi.fn().mockResolvedValue([]),
      listByTeam: vi.fn().mockResolvedValue([]),
      getByUserAndTeam: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(),
      softRevoke: vi.fn(),
    };
    athleteRepo = {
      create: vi.fn(),
      getById: vi.fn().mockResolvedValue(null),
      listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
      update: vi.fn(),
      delete: vi.fn(),
    };
    service = new OnboardingService(
      invitationRepo,
      orgRepo,
      teamRepo,
      identityProvider,
      eventPublisher,
      undefined,
      coachRepo,
      teamMemberRepo,
      userTeamAccessRepo,
      undefined,
      undefined,
      athleteRepo,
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
          makeAccess({ userId: 'u-multi', teamId: 'team-a', role: 'TeamAdmin' }),
          makeAccess({ userId: 'u-multi', teamId: 'team-b', role: 'RideLeader' }),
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

  describe('createInvitation (FR-019)', () => {
    it('creates a multi-team email invitation with resolved teamNames and forces maxUses to 1', async () => {
      trace("FR-019-AC-1");
      orgRepo.getById.mockResolvedValueOnce({ organizationId: 'org-1', name: 'Lehi MTB' });
      teamRepo.getById
        .mockResolvedValueOnce({ teamId: 'team-a', name: 'Team Alpha' })
        .mockResolvedValueOnce({ teamId: 'team-b', name: 'Team Beta' });
      invitationRepo.getByCode.mockResolvedValueOnce(null);
      invitationRepo.create.mockImplementation(async (rec) => rec);

      const inv = await service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
        email: 'maya@example.com',
        maxUses: 10,
        expiresInDays: 14,
        teamAssignments: [
          { teamId: 'team-a', role: 'TeamAdmin' },
          { teamId: 'team-b', role: 'RideLeader' },
        ],
      });

      expect(inv.organizationName).toBe('Lehi MTB');
      expect(inv.maxUses).toBe(1);
      expect(inv.role).toBe('TeamAdmin');
      expect(inv.teamId).toBeUndefined();
      expect(inv.teamAssignments).toEqual([
        { teamId: 'team-a', teamName: 'Team Alpha', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Team Beta', role: 'RideLeader' },
      ]);
      expect(inv.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(eventPublisher.publish).toHaveBeenCalledWith(
        'InvitationCreated',
        expect.objectContaining({
          organizationId: 'org-1',
          teamAssignments: inv.teamAssignments,
        }),
      );
    });

    it('retries up to 3 times on invite code collision and throws ConflictError after 4 collisions', async () => {
      orgRepo.getById.mockResolvedValue({ organizationId: 'org-1', name: 'Lehi MTB' });
      invitationRepo.create.mockImplementation(async (rec) => rec);

      // 2 collisions then free on 3rd attempt
      invitationRepo.getByCode
        .mockResolvedValueOnce(baseInvite)
        .mockResolvedValueOnce(baseInvite)
        .mockResolvedValueOnce(null);

      const inv = await service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
        orgRole: 'OrgManager',
        maxUses: 5,
        expiresInDays: 7,
      });
      expect(inv.orgRole).toBe('OrgManager');
      expect(inv.maxUses).toBe(5);
      expect(invitationRepo.getByCode).toHaveBeenCalledTimes(3);

      // 4 consecutive collisions -> ConflictError
      invitationRepo.getByCode.mockResolvedValue(baseInvite);
      await expect(
        service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
          orgRole: 'OrgUser',
          maxUses: 1,
          expiresInDays: 14,
        }),
      ).rejects.toThrow(ConflictError);
    });

    it('supports legacy single-team and org-wide shorthands and falls back to default org name', async () => {
      orgRepo.getById.mockResolvedValueOnce(null);
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-1', name: 'Lehi Pioneers' });
      invitationRepo.create.mockImplementation(async (rec) => rec);

      const legacyTeamInv = await service.createInvitation(
        'org-1',
        'admin-1',
        'OrgAdmin',
        {
          teamId: 'team-1',
          role: 'RideLeader',
          maxUses: 20,
          expiresInDays: 7,
        },
      );
      expect(legacyTeamInv.organizationName).toBe('SquadLogic Organization');
      expect(legacyTeamInv.teamId).toBe('team-1');
      expect(legacyTeamInv.teamAssignments).toEqual([
        { teamId: 'team-1', teamName: 'Lehi Pioneers', role: 'RideLeader' },
      ]);

      orgRepo.getById.mockResolvedValueOnce({ organizationId: 'org-1', name: 'Lehi MTB' });
      const legacyOrgInv = await service.createInvitation(
        'org-1',
        'admin-1',
        'OrgAdmin',
        {
          role: 'OrgUser',
          maxUses: 3,
          expiresInDays: 14,
        },
      );
      expect(legacyOrgInv.orgRole).toBe('OrgUser');
      expect(legacyOrgInv.teamAssignments).toEqual([]);

      // Invalid direct DTO without targets -> ValidationError
      await expect(
        service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
          maxUses: 1,
          expiresInDays: 14,
        }),
      ).rejects.toThrow(ValidationError);
    });

    it('throws NotFoundError (404) when any teamId does not exist in caller organization and persists nothing', async () => {
      trace("FR-019-AC-3");
      teamRepo.getById
        .mockResolvedValueOnce({ teamId: 'team-a', name: 'Team Alpha' })
        .mockResolvedValueOnce(null);

      await expect(
        service.createInvitation('org-1', 'admin-1', 'OrgAdmin', {
          maxUses: 1,
          expiresInDays: 14,
          teamAssignments: [
            { teamId: 'team-a', role: 'RideLeader' },
            { teamId: 'team-other-org', role: 'RideLeader' },
          ],
        }),
      ).rejects.toThrow(NotFoundError);

      expect(invitationRepo.create).not.toHaveBeenCalled();
    });

    it('enforces per-team anti-escalation and rejects unauthorized teams or orgRole with 403 Forbidden', async () => {
      trace("FR-019-AC-4");
      const callerAccess = createTeamAccessContext({
        teamRoles: {
          'team-a': 'TeamAdmin',
          'team-b': 'RideLeader',
        },
        usedLegacyFallback: false,
      });

      // Attempting TeamManager on team-b (where caller is RideLeader) -> 403
      await expect(
        service.createInvitation(
          'org-1',
          'coach-1',
          'TeamAdmin',
          {
            maxUses: 1,
            expiresInDays: 14,
            teamAssignments: [{ teamId: 'team-b', role: 'TeamManager' }],
          },
          callerAccess,
        ),
      ).rejects.toThrow(ForbiddenError);

      // Attempting unauthorized team-c -> 403
      await expect(
        service.createInvitation(
          'org-1',
          'coach-1',
          'TeamAdmin',
          {
            maxUses: 1,
            expiresInDays: 14,
            teamAssignments: [{ teamId: 'team-c', role: 'RideLeader' }],
          },
          callerAccess,
        ),
      ).rejects.toThrow(ForbiddenError);

      // Attempting orgRole as team-scoped caller -> 403
      await expect(
        service.createInvitation(
          'org-1',
          'coach-1',
          'TeamAdmin',
          {
            maxUses: 1,
            expiresInDays: 14,
            orgRole: 'OrgUser',
          },
          callerAccess,
        ),
      ).rejects.toThrow(ForbiddenError);

      // TeamManager trying to invite TeamAdmin on their own team -> 403
      const tmAccess = createTeamAccessContext({
        teamRoles: { 'team-a': 'TeamManager' },
        usedLegacyFallback: false,
      });
      await expect(
        service.createInvitation(
          'org-1',
          'mgr-1',
          'TeamManager',
          {
            maxUses: 1,
            expiresInDays: 14,
            teamAssignments: [{ teamId: 'team-a', role: 'TeamAdmin' }],
          },
          tmAccess,
        ),
      ).rejects.toThrow(ForbiddenError);

      // OrgManager trying to invite OrgAdmin -> 403
      await expect(
        service.createInvitation('org-1', 'om-1', 'OrgManager', {
          maxUses: 1,
          expiresInDays: 14,
          orgRole: 'OrgAdmin',
        }),
      ).rejects.toThrow(ForbiddenError);

      expect(invitationRepo.create).not.toHaveBeenCalled();
    });
  });

  describe('listInvitations and revokeInvitation strict subset enforcement (FR-019-AC-5)', () => {
    it('omits invitations outside TeamManager/TeamAdmin strict subset on GET and returns 403 on DELETE', async () => {
      trace("FR-019-AC-5");
      const crossTeamInvite: Invitation = {
        ...twoTeamInvite,
        invitationId: 'inv-cross',
        teamAssignments: [
          { teamId: 'team-a', teamName: 'Team A', role: 'RideLeader' },
          { teamId: 'team-b', teamName: 'Team B', role: 'TeamAdmin' },
        ],
      };
      const higherRoleSameTeamInvite: Invitation = {
        ...twoTeamInvite,
        invitationId: 'inv-higher',
        teamAssignments: [
          { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
        ],
      };
      const orgRoleInvite: Invitation = {
        ...twoTeamInvite,
        invitationId: 'inv-org',
        orgRole: 'OrgUser',
        teamAssignments: [
          { teamId: 'team-a', teamName: 'Team A', role: 'RideLeader' },
        ],
      };
      const emptyLegacyInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-empty',
        teamId: undefined,
        teamName: undefined,
        teamAssignments: [],
        role: 'Athlete',
      };
      const allowedInvite: Invitation = {
        ...twoTeamInvite,
        invitationId: 'inv-allowed',
        teamAssignments: [
          { teamId: 'team-a', teamName: 'Team A', role: 'RideLeader' },
        ],
        role: 'RideLeader',
      };

      const teamManagerOnA = createTeamAccessContext({
        teamRoles: { 'team-a': 'TeamManager' },
        usedLegacyFallback: false,
      });

      invitationRepo.listByOrganization.mockResolvedValueOnce([
        crossTeamInvite,
        higherRoleSameTeamInvite,
        orgRoleInvite,
        emptyLegacyInvite,
        allowedInvite,
      ]);

      const visible = await service.listInvitations('org-1', teamManagerOnA);
      expect(visible.map((i) => i.invitationId)).toEqual(['inv-allowed']);

      // DELETE on cross-team invite -> 403 Forbidden (unchanged)
      invitationRepo.getById.mockResolvedValueOnce(crossTeamInvite);
      await expect(
        service.revokeInvitation('org-1', 'inv-cross', teamManagerOnA),
      ).rejects.toThrow(ForbiddenError);
      expect(invitationRepo.revoke).not.toHaveBeenCalled();

      // DELETE on orgRole invite -> 403 Forbidden
      invitationRepo.getById.mockResolvedValueOnce(orgRoleInvite);
      await expect(
        service.revokeInvitation('org-1', 'inv-org', teamManagerOnA),
      ).rejects.toThrow(ForbiddenError);

      // DELETE on allowed subset invite -> succeeds
      invitationRepo.getById.mockResolvedValueOnce(allowedInvite);
      invitationRepo.revoke.mockResolvedValueOnce({
        ...allowedInvite,
        status: 'revoked',
      });
      const revoked = await service.revokeInvitation(
        'org-1',
        'inv-allowed',
        teamManagerOnA,
      );
      expect(revoked.status).toBe('revoked');

      // OrgAdmin sees all invitations
      const orgAdminAccess = createTeamAccessContext({
        orgRole: 'OrgAdmin',
        teamRoles: {},
        usedLegacyFallback: false,
      });
      invitationRepo.listByOrganization.mockResolvedValueOnce([
        crossTeamInvite,
        orgRoleInvite,
        allowedInvite,
      ]);
      const allForOrgAdmin = await service.listInvitations('org-1', orgAdminAccess);
      expect(allForOrgAdmin).toHaveLength(3);

      // Direct call without callerAccess still returns all and handles NotFound on revoke
      invitationRepo.listByOrganization.mockResolvedValueOnce([baseInvite]);
      expect(await service.listInvitations('org-1')).toHaveLength(1);

      invitationRepo.getById.mockResolvedValueOnce(null);
      await expect(service.revokeInvitation('org-1', 'missing')).rejects.toThrow(
        NotFoundError,
      );

      // Check canManageInvitation returns false when caller is RideLeader on the team
      const rideLeaderOnA = createTeamAccessContext({
        teamRoles: { 'team-a': 'RideLeader' },
        usedLegacyFallback: false,
      });
      expect(canManageInvitation(allowedInvite, rideLeaderOnA)).toBe(false);
    });
  });

  describe('acceptInvitation (FR-020)', () => {
    const mayaCtx = {
      userId: 'u-maya',
      username: 'Google_maya',
      email: 'maya.chen@example.com',
      organizationId: '',
      role: 'Athlete',
    };

    it('atomically provisions Coach (userId linked), 2 TeamMembers, 2 UserTeamAccess, receipt, Cognito sync, and InvitationAccepted event', async () => {
      trace("FR-020-AC-1");
      const invite = { ...twoTeamInvite, email: 'maya.chen@example.com' };
      invitationRepo.getByCode.mockResolvedValueOnce(invite);
      coachRepo.listByOrganization.mockResolvedValueOnce({ items: [] });
      userTeamAccessRepo.listByUser.mockResolvedValueOnce([]);

      const res = await service.acceptInvitation(mayaCtx, { code: 'MAYA-2T88' });

      expect(res).toEqual({
        organizationId: 'org-1',
        organizationName: 'Lehi MTB',
        role: 'TeamAdmin',
        teamAssignments: invite.teamAssignments,
      });

      expect(invitationRepo.acceptAtomically).toHaveBeenCalledTimes(1);
      const txParams = invitationRepo.acceptAtomically.mock
        .calls[0]![0] as AtomicInvitationAcceptanceParams;

      expect(txParams.expectedUseCount).toBe(0);
      expect(txParams.newUseCount).toBe(1);
      expect(txParams.newStatus).toBe('accepted');
      expect(txParams.coachAction).toMatchObject({
        mode: 'create',
        organizationId: 'org-1',
        userId: 'u-maya',
        firstName: 'Maya',
        lastName: 'Chen',
        email: 'maya.chen@example.com',
        roleType: 'head_coach',
      });
      expect(txParams.teamMembers).toHaveLength(2);
      expect(txParams.teamMembers[0]).toMatchObject({
        mode: 'create',
        teamId: 'team-a',
        role: 'head_coach',
      });
      expect(txParams.teamMembers[1]).toMatchObject({
        mode: 'create',
        teamId: 'team-b',
        role: 'assistant_coach',
      });
      expect(txParams.teamAccesses).toEqual([
        {
          organizationId: 'org-1',
          userId: 'u-maya',
          teamId: 'team-a',
          role: 'TeamAdmin',
          linkedCoachId: txParams.coachAction.coachId,
        },
        {
          organizationId: 'org-1',
          userId: 'u-maya',
          teamId: 'team-b',
          role: 'RideLeader',
          linkedCoachId: txParams.coachAction.coachId,
        },
      ]);

      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'Google_maya',
        organizationId: 'org-1',
        teamId: undefined,
        role: 'TeamAdmin',
        removeTeamIdAttribute: true,
        reconcileGroups: true,
      });

      expect(eventPublisher.publish).toHaveBeenCalledWith(
        'InvitationAccepted',
        expect.objectContaining({
          organizationId: 'org-1',
          invitationId: 'inv-multi',
          userId: 'u-maya',
          teamAssignments: invite.teamAssignments,
        }),
      );
    });

    it('accepts invitation by invitationId via email lookup and same-org getById fallback', async () => {
      trace("FR-020-AC-1");
      invitationRepo.listByEmail.mockResolvedValueOnce([baseInvite]);
      const res = await service.acceptInvitation(
        { ...mayaCtx, email: 'coach@example.com' },
        { invitationId: 'inv-1' },
      );
      expect(res.organizationId).toBe('org-1');
      expect(res.teamId).toBe('team-1');
      expect(res.teamName).toBe('Lehi Pioneers');

      // Non-email invite accepted by invitationId by a same-org user (falls back to getById)
      const openInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-open',
        email: undefined,
        maxUses: 5,
        useCount: 1,
      };
      invitationRepo.listByEmail.mockResolvedValueOnce([]);
      invitationRepo.getById.mockResolvedValueOnce(openInvite);

      const res2 = await service.acceptInvitation(
        {
          ...mayaCtx,
          email: '',
          organizationId: 'org-1',
          role: 'RideLeader',
        },
        { invitationId: 'inv-open' },
      );
      expect(res2.organizationId).toBe('org-1');
      const txParams = invitationRepo.acceptAtomically.mock
        .calls[1]![0] as AtomicInvitationAcceptanceParams;
      expect(txParams.newUseCount).toBe(2);
      expect(txParams.newStatus).toBe('pending');
      expect(txParams.coachAction).toMatchObject({
        mode: 'create',
        firstName: 'Google_maya',
        lastName: 'Coach',
        email: 'u-maya@squadlogic.local',
      });
    });

    it('allows existing same-org coach on team-a to accept team-b invite without duplicating Coach, preserves team-a, and deletes custom:teamId', async () => {
      trace("FR-020-AC-2");
      const teamBInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-team-b',
        email: 'alex@example.com',
        teamId: 'team-b',
        teamName: 'Team Beta',
        teamAssignments: [
          { teamId: 'team-b', teamName: 'Team Beta', role: 'TeamManager' },
        ],
        role: 'TeamManager',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(teamBInvite);

      // Existing coach matched by userId across paginated pages
      coachRepo.listByOrganization
        .mockResolvedValueOnce({ items: [makeCoach({ coachId: 'other', email: 'x@x.com' })], cursor: 'p2' })
        .mockResolvedValueOnce({ items: [makeCoach({ coachId: 'coach-alex', userId: 'u-alex', email: 'alex@example.com' })] });

      // Existing active UserTeamAccess on team-a
      userTeamAccessRepo.listByUser.mockResolvedValueOnce([
        makeAccess({ userId: 'u-alex', teamId: 'team-a', role: 'RideLeader', status: 'active' }),
      ]);
      // Existing TeamMember on team-a (paginated)
      teamMemberRepo.listByMember
        .mockResolvedValueOnce({ items: [makeTeamMember({ teamMemberId: 'tm-a', teamId: 'team-a', memberId: 'coach-alex' })], cursor: 'tm-p2' })
        .mockResolvedValueOnce({ items: [] });

      const res = await service.acceptInvitation(
        {
          userId: 'u-alex',
          username: 'alex',
          email: 'alex@example.com',
          organizationId: 'org-1',
          teamId: 'team-a',
          role: 'RideLeader',
          userGroups: ['RideLeader'],
        },
        { code: 'LEHI-4K9M' },
      );

      expect(res.teamAssignments).toEqual([
        { teamId: 'team-b', teamName: 'Team Beta', role: 'TeamManager' },
      ]);

      const txParams = invitationRepo.acceptAtomically.mock
        .calls[0]![0] as AtomicInvitationAcceptanceParams;
      // Zero duplicate coach created
      expect(txParams.coachAction).toEqual({
        mode: 'existing',
        coachId: 'coach-alex',
      });
      // Only team-b added; team-a left untouched
      expect(txParams.teamAccesses).toEqual([
        {
          organizationId: 'org-1',
          userId: 'u-alex',
          teamId: 'team-b',
          role: 'TeamManager',
          linkedCoachId: 'coach-alex',
        },
      ]);
      // Cognito deletes custom:teamId (now 2 active teams: team-a + team-b) and upgrades group to TeamManager
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'alex',
        organizationId: 'org-1',
        teamId: undefined,
        role: 'TeamManager',
        removeTeamIdAttribute: true,
        reconcileGroups: true,
      });
    });

    it('links unique unlinked Coach by email, avoids ambiguous email matches, updates existing TeamMember, and preserves higher existing role on re-invite', async () => {
      trace("FR-020-AC-2");
      const lowerRoleInvite: Invitation = {
        ...baseInvite,
        email: 'alex@example.com',
        teamId: 'team-a',
        teamName: 'Team Alpha',
        teamAssignments: [
          { teamId: 'team-a', teamName: 'Team Alpha', role: 'RideLeader' },
        ],
        role: 'RideLeader',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(lowerRoleInvite);
      coachRepo.listByOrganization.mockResolvedValueOnce({
        items: [makeCoach({ coachId: 'coach-unlinked', userId: undefined, email: 'ALEX@EXAMPLE.COM' })],
      });
      // Alex is ALREADY TeamAdmin on team-a!
      userTeamAccessRepo.listByUser.mockResolvedValueOnce([
        makeAccess({ userId: 'u-alex', teamId: 'team-a', role: 'TeamAdmin', status: 'active' }),
      ]);
      teamMemberRepo.listByMember.mockResolvedValueOnce({
        items: [makeTeamMember({ teamMemberId: 'tm-a', teamId: 'team-a', memberId: 'coach-unlinked', role: 'assistant_coach' })],
      });

      await service.acceptInvitation(
        {
          userId: 'u-alex',
          username: 'alex',
          email: 'alex@example.com',
          organizationId: 'org-1',
          role: 'TeamAdmin',
        },
        { code: 'LEHI-4K9M' },
      );

      const txParams = invitationRepo.acceptAtomically.mock
        .calls[0]![0] as AtomicInvitationAcceptanceParams;
      expect(txParams.coachAction).toEqual({
        mode: 'link',
        coachId: 'coach-unlinked',
        organizationId: 'org-1',
        userId: 'u-alex',
      });
      // Preserves higher existing role TeamAdmin (never downgrades to RideLeader)
      expect(txParams.teamAccesses[0]?.role).toBe('TeamAdmin');
      // Updates existing TeamMember row instead of creating duplicate
      expect(txParams.teamMembers[0]).toMatchObject({
        mode: 'update',
        teamMemberId: 'tm-a',
        role: 'head_coach',
      });

      // Single active team keeps custom:teamId set
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'alex',
        organizationId: 'org-1',
        teamId: 'team-a',
        role: 'TeamAdmin',
        removeTeamIdAttribute: false,
        reconcileGroups: true,
      });

      // Ambiguous duplicate unlinked email matches -> creates new Coach instead of guessing
      vi.clearAllMocks();
      invitationRepo.getByCode.mockResolvedValueOnce(lowerRoleInvite);
      invitationRepo.getAcceptanceReceipt.mockResolvedValueOnce(null);
      coachRepo.listByOrganization.mockResolvedValueOnce({
        items: [
          makeCoach({ coachId: 'c-dup-1', userId: undefined, email: 'alex@example.com' }),
          makeCoach({ coachId: 'c-dup-2', userId: undefined, email: 'alex@example.com' }),
        ],
      });
      userTeamAccessRepo.listByUser.mockResolvedValueOnce([]);

      await service.acceptInvitation(
        {
          userId: 'u-alex-2',
          username: 'alex2',
          email: 'alex@example.com',
          organizationId: '',
          role: 'Athlete',
        },
        { code: 'LEHI-4K9M' },
      );
      const dupParams = invitationRepo.acceptAtomically.mock
        .calls[0]![0] as AtomicInvitationAcceptanceParams;
      expect(dupParams.coachAction.mode).toBe('create');
    });

    it('preserves legacy single-team membership when a pre-migration same-org user accepts a second team', async () => {
      trace("FR-020-AC-2");
      const teamBInvite: Invitation = {
        ...baseInvite,
        email: undefined,
        teamId: 'team-b',
        teamName: 'Team Beta',
        teamAssignments: [
          { teamId: 'team-b', teamName: 'Team Beta', role: 'TeamManager' },
        ],
        role: 'TeamManager',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(teamBInvite);
      userTeamAccessRepo.listByUser.mockResolvedValueOnce([]); // zero rows yet!

      await service.acceptInvitation(
        {
          userId: 'u-legacy',
          username: 'legacy-coach',
          email: 'legacy@example.com',
          organizationId: 'org-1',
          teamId: 'team-a',
          role: 'RideLeader',
        },
        { code: 'LEHI-4K9M' },
      );

      const txParams = invitationRepo.acceptAtomically.mock
        .calls[0]![0] as AtomicInvitationAcceptanceParams;
      expect(txParams.teamAccesses.map((a) => `${a.teamId}:${a.role}`)).toEqual([
        'team-b:TeamManager',
        'team-a:RideLeader',
      ]);
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith(
        expect.objectContaining({
          removeTeamIdAttribute: true,
          teamId: undefined,
          role: 'TeamManager',
        }),
      );
    });

    it('rejects cross-organization invitation acceptance with 409 Conflict and mutates zero records', async () => {
      trace("FR-020-AC-3");
      const org2Invite: Invitation = {
        ...baseInvite,
        organizationId: 'org-2',
        email: 'alex@example.com',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(org2Invite);

      await expect(
        service.acceptInvitation(
          {
            userId: 'u-alex',
            username: 'alex',
            email: 'alex@example.com',
            organizationId: 'org-1',
            role: 'RideLeader',
          },
          { code: 'LEHI-4K9M' },
        ),
      ).rejects.toThrow(ConflictError);

      expect(invitationRepo.acceptAtomically).not.toHaveBeenCalled();
      expect(identityProvider.assignUserOrganization).not.toHaveBeenCalled();
    });

    it('rejects email mismatch or missing verified JWT email on email-bound invite with 403 Forbidden', async () => {
      trace("FR-020-AC-4");
      invitationRepo.getByCode.mockResolvedValueOnce(twoTeamInvite);
      await expect(
        service.acceptInvitation(
          { ...mayaCtx, email: 'other@example.com' },
          { code: 'MAYA-2T88' },
        ),
      ).rejects.toThrow(ForbiddenError);

      // Missing verified JWT email (e.g., production request with only untrusted x-user-email header stripped by auth.ts)
      invitationRepo.getByCode.mockResolvedValueOnce(twoTeamInvite);
      await expect(
        service.acceptInvitation(
          { ...mayaCtx, email: '' },
          { code: 'MAYA-2T88' },
        ),
      ).rejects.toThrow(ForbiddenError);

      expect(invitationRepo.acceptAtomically).not.toHaveBeenCalled();
    });

    it('returns 404 for unknown code/id and 400 for revoked, expired, or exhausted invites without mutating records', async () => {
      trace("FR-020-AC-5");
      invitationRepo.getByCode.mockResolvedValueOnce(null);
      await expect(
        service.acceptInvitation(mayaCtx, { code: 'NOPE-0000' }),
      ).rejects.toThrow(NotFoundError);

      invitationRepo.listByEmail.mockResolvedValueOnce([]);
      await expect(
        service.acceptInvitation(mayaCtx, { invitationId: 'missing' }),
      ).rejects.toThrow(NotFoundError);

      invitationRepo.getByCode.mockResolvedValueOnce({
        ...baseInvite,
        email: undefined,
        status: 'revoked',
      });
      await expect(
        service.acceptInvitation(mayaCtx, { code: 'LEHI-4K9M' }),
      ).rejects.toThrow(ValidationError);

      invitationRepo.getByCode.mockResolvedValueOnce({
        ...baseInvite,
        email: undefined,
        expiresAt: pastIso,
      });
      await expect(
        service.acceptInvitation(mayaCtx, { code: 'LEHI-4K9M' }),
      ).rejects.toThrow(ValidationError);

      invitationRepo.getByCode.mockResolvedValueOnce({
        ...baseInvite,
        email: undefined,
        useCount: 1,
        maxUses: 1,
      });
      await expect(
        service.acceptInvitation(mayaCtx, { code: 'LEHI-4K9M' }),
      ).rejects.toThrow(ValidationError);

      expect(invitationRepo.acceptAtomically).not.toHaveBeenCalled();
    });

    it('handles concurrent TransactionCanceledException and idempotent per-user receipt replay without re-incrementing useCount', async () => {
      trace("FR-020-AC-6");
      // Concurrent second claimant hits conditional failure
      invitationRepo.getByCode.mockResolvedValueOnce({
        ...baseInvite,
        email: undefined,
        maxUses: 1,
        useCount: 0,
      });
      invitationRepo.acceptAtomically.mockRejectedValueOnce(
        new ValidationError(
          'This invitation is no longer available or has already been claimed',
        ),
      );

      await expect(
        service.acceptInvitation(mayaCtx, { code: 'LEHI-4K9M' }),
      ).rejects.toThrow(ValidationError);

      // Replay by same user on maxUses: 5 invite (receipt already exists) -> skips transaction, retries Cognito
      const multiUseInvite: Invitation = {
        ...twoTeamInvite,
        email: undefined,
        maxUses: 5,
        useCount: 1,
      };
      invitationRepo.getByCode.mockResolvedValueOnce(multiUseInvite);
      invitationRepo.getAcceptanceReceipt.mockResolvedValueOnce({
        organizationId: 'org-1',
        invitationId: 'inv-multi',
        userId: 'u-maya',
        coachId: 'coach-maya',
        acceptedAt: '2026-12-13T00:00:00.000Z',
      });
      userTeamAccessRepo.listByUser.mockResolvedValueOnce([
        makeAccess({ userId: 'u-maya', teamId: 'team-a', role: 'TeamAdmin' }),
        makeAccess({ userId: 'u-maya', teamId: 'team-b', role: 'RideLeader' }),
      ]);

      const replayRes = await service.acceptInvitation(mayaCtx, {
        code: 'MAYA-2T88',
      });
      expect(replayRes.organizationId).toBe('org-1');
      expect(replayRes.teamAssignments).toHaveLength(2);
      // acceptAtomically was NOT called a second time -> useCount stays 1
      expect(invitationRepo.acceptAtomically).toHaveBeenCalledTimes(1);
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'Google_maya',
        organizationId: 'org-1',
        teamId: undefined,
        role: 'TeamAdmin',
        removeTeamIdAttribute: true,
        reconcileGroups: true,
      });
    });

    it('provisions TeamUser with roleType role_lead and manager TeamMember role, excluded from Two-Adult counts', async () => {
      trace("FR-020-AC-7");
      const teamUserInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-tu',
        email: 'volunteer@example.com',
        teamId: 'team-a',
        teamName: 'Team Alpha',
        teamAssignments: [
          { teamId: 'team-a', teamName: 'Team Alpha', role: 'TeamUser' },
        ],
        role: 'TeamUser',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(teamUserInvite);

      await service.acceptInvitation(
        {
          userId: 'u-vol',
          username: 'volunteer',
          email: 'volunteer@example.com',
          organizationId: '',
          role: 'Athlete',
        },
        { code: 'LEHI-4K9M' },
      );

      const txParams = invitationRepo.acceptAtomically.mock
        .calls[0]![0] as AtomicInvitationAcceptanceParams;
      expect(txParams.coachAction.mode).toBe('create');
      if (txParams.coachAction.mode === 'create') {
        expect(txParams.coachAction.roleType).toBe('role_lead');
        expect(isAdultRideLeaderRoleType(txParams.coachAction.roleType)).toBe(false);
      }
      expect(txParams.teamMembers[0]?.role).toBe('manager');
      expect(txParams.teamAccesses[0]?.role).toBe('TeamUser');
    });

    it('logs EventPublisher failure without rolling back provisioned access and handles orgRole-only invites', async () => {
      const logErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const orgOnlyInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-org-only',
        teamId: undefined,
        teamName: undefined,
        orgRole: 'OrgAdmin',
        teamAssignments: [],
        email: undefined,
        role: 'OrgAdmin',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(orgOnlyInvite);
      eventPublisher.publish.mockRejectedValueOnce(new Error('EventBridge down'));

      const res = await service.acceptInvitation(
        {
          userId: 'u-org',
          username: 'org-user',
          email: 'director@example.com',
          organizationId: 'org-1',
          role: 'OrgUser',
          userGroups: ['OrgUser'],
        },
        { code: 'LEHI-4K9M' },
      );

      expect(res.orgRole).toBe('OrgAdmin');
      expect(res.teamAssignments).toEqual([]);
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'org-user',
        organizationId: 'org-1',
        teamId: undefined,
        role: 'OrgAdmin',
        removeTeamIdAttribute: true,
        reconcileGroups: true,
      });
      expect(logErrorSpy).toHaveBeenCalledWith(
        'Failed to publish InvitationAccepted event',
        expect.objectContaining({
          organizationId: 'org-1',
          invitationId: 'inv-org-only',
        }),
      );
      logErrorSpy.mockRestore();
    });

    it('supports minimal repository fallback without acceptAtomically/receipt/optional repos', async () => {
      const minimalRepo: InvitationRepository = {
        create: vi.fn(),
        getById: vi.fn(),
        getByCode: vi.fn().mockResolvedValueOnce({
          ...baseInvite,
          email: undefined,
          role: 'Athlete',
          teamId: undefined,
          teamName: undefined,
          teamAssignments: [],
        }),
        listByEmail: vi.fn(),
        listByOrganization: vi.fn(),
        recordAcceptance: vi.fn().mockResolvedValueOnce({ ...baseInvite, status: 'accepted' }),
        revoke: vi.fn(),
      };
      const minimalService = new OnboardingService(
        minimalRepo,
        orgRepo,
        teamRepo,
        identityProvider,
        eventPublisher,
      );

      const res = await minimalService.acceptInvitation(
        { ...mayaCtx, email: '', username: '' },
        { code: 'LEHI-4K9M' },
      );
      expect(res.organizationId).toBe('org-1');
      expect(minimalRepo.recordAcceptance).toHaveBeenCalledTimes(1);
    });
  });

  describe('SES invite email delivery & resend (FR-024-AC-5)', () => {
    it('buildInvitationEmailContent escapes HTML and formats link, code, and roles', () => {
      trace("FR-024-AC-5");
      const content = buildInvitationEmailContent(
        {
          ...baseInvite,
          organizationName: 'Lehi <MTB> & "Co"',
          orgRole: 'OrgManager',
          teamAssignments: [
            { teamId: 'team-1', teamName: 'Trail <Blazers>', role: 'TeamAdmin' },
          ],
          code: 'LEHI-4K9M',
        },
        'https://dev.squadlogic.io/',
      );

      expect(content.subject).toBe(
        `You're invited to join Lehi <MTB> & "Co" on SquadLogic`,
      );
      expect(content.html).toContain('Lehi &lt;MTB&gt; &amp; &quot;Co&quot;');
      expect(content.html).toContain('Trail &lt;Blazers&gt;');
      expect(content.html).toContain(
        'https://dev.squadlogic.io/login?invite=LEHI-4K9M',
      );
      expect(content.html).toContain('Organization role: OrgManager');
      expect(content.text).toContain('LEHI-4K9M');
      expect(content.text).toContain('Team "Trail <Blazers>": TeamAdmin');

      // Fallback when neither orgRole nor teamAssignments exist
      const fallbackContent = buildInvitationEmailContent(
        {
          ...baseInvite,
          orgRole: undefined,
          teamAssignments: [],
          role: 'RideLeader',
        },
        'https://squadlogic.io',
      );
      expect(fallbackContent.text).toContain('Role: RideLeader');
    });

    it('createInvitation delivers SES email using org secret sender, team secret sender, or SES_FROM_EMAIL fallback, and treats SES failures as non-fatal', async () => {
      trace("FR-024-AC-5");
      const prevFrom = process.env.SES_FROM_EMAIL;
      const prevAppUrl = process.env.APP_URL;
      process.env.SES_FROM_EMAIL = 'noreply@squadlogic.io';
      process.env.APP_URL = 'https://dev.squadlogic.io';

      try {
        const sendDirectEmail = vi.fn().mockResolvedValue({ messageId: 'msg-1' });
        const getSecrets = vi.fn().mockResolvedValue({
          sesEmail: {
            enabled: true,
            senderEmail: 'invites@lehimtb.org',
            senderName: 'Lehi MTB Invites',
            audienceMode: 'coaches_only',
          },
        });
        const emailService = new OnboardingService(
          invitationRepo,
          orgRepo,
          teamRepo,
          identityProvider,
          eventPublisher,
          undefined,
          coachRepo,
          teamMemberRepo,
          userTeamAccessRepo,
          { sendUrgentEmail: vi.fn(), sendDirectEmail },
          { getSecrets },
        );

        orgRepo.getById.mockResolvedValue({ organizationId: 'org-1', name: 'Lehi MTB' });
        teamRepo.getById.mockResolvedValue({ teamId: 'team-a', name: 'Team Alpha' });
        invitationRepo.getByCode.mockResolvedValue(null);
        invitationRepo.create.mockImplementation(async (rec) => rec);

        // 1. Org-level SES sender succeeds
        const created1 = await emailService.createInvitation(
          'org-1',
          'admin-1',
          'OrgAdmin',
          {
            email: 'coach1@example.com',
            teamAssignments: [{ teamId: 'team-a', role: 'RideLeader' }],
            maxUses: 1,
            expiresInDays: 14,
          },
        );
        expect(created1.emailSent).toBe(true);
        expect(created1.emailError).toBeUndefined();
        expect(sendDirectEmail).toHaveBeenCalledWith(
          expect.objectContaining({
            fromEmail: 'invites@lehimtb.org',
            fromName: 'Lehi MTB Invites',
            toEmail: 'coach1@example.com',
          }),
        );

        // 2. Team-level SES sender fallback (matched by assigned teamId, then any team)
        getSecrets.mockResolvedValueOnce({
          teamsById: {
            'team-a': {
              sesEmail: {
                enabled: true,
                senderEmail: 'team-a@lehimtb.org',
                audienceMode: 'coaches_only',
              },
            },
          },
        });
        const created2 = await emailService.createInvitation(
          'org-1',
          'admin-1',
          'OrgAdmin',
          {
            email: 'coach2@example.com',
            teamAssignments: [{ teamId: 'team-a', role: 'RideLeader' }],
            maxUses: 1,
            expiresInDays: 14,
          },
        );
        expect(created2.emailSent).toBe(true);
        expect(sendDirectEmail).toHaveBeenLastCalledWith(
          expect.objectContaining({ fromEmail: 'team-a@lehimtb.org' }),
        );

        // 3. Any team's SES sender when org-wide invite has no teamAssignments
        getSecrets.mockResolvedValueOnce({
          teamsById: {
            'team-z': {
              sesEmail: {
                enabled: true,
                senderEmail: 'team-z@lehimtb.org',
                audienceMode: 'coaches_only',
              },
            },
          },
        });
        const created3 = await emailService.createInvitation(
          'org-1',
          'admin-1',
          'OrgAdmin',
          {
            email: 'orguser@example.com',
            orgRole: 'OrgUser',
            maxUses: 1,
            expiresInDays: 14,
          },
        );
        expect(created3.emailSent).toBe(true);
        expect(sendDirectEmail).toHaveBeenLastCalledWith(
          expect.objectContaining({ fromEmail: 'team-z@lehimtb.org' }),
        );

        // 4. Org secrets read error -> falls back to SES_FROM_EMAIL; SES error -> non-fatal
        getSecrets.mockRejectedValueOnce(new Error('SecretsManager denied'));
        sendDirectEmail.mockRejectedValueOnce(new Error('SES sandbox rejection'));
        const created4 = await emailService.createInvitation(
          'org-1',
          'admin-1',
          'OrgAdmin',
          {
            email: 'unverified@example.com',
            orgRole: 'OrgUser',
            maxUses: 1,
            expiresInDays: 14,
          },
        );
        expect(created4.emailSent).toBe(false);
        expect(created4.emailError).toBe('SES sandbox rejection');
        expect(sendDirectEmail).toHaveBeenLastCalledWith(
          expect.objectContaining({ fromEmail: 'noreply@squadlogic.io' }),
        );

        // 5. No email on invite -> emailSent: false, sendDirectEmail not called again
        const prevCalls = sendDirectEmail.mock.calls.length;
        const linkOnly = await emailService.createInvitation(
          'org-1',
          'admin-1',
          'OrgAdmin',
          {
            orgRole: 'OrgUser',
            maxUses: 5,
            expiresInDays: 14,
          },
        );
        expect(linkOnly.emailSent).toBe(false);
        expect(sendDirectEmail).toHaveBeenCalledTimes(prevCalls);
      } finally {
        if (prevFrom === undefined) delete process.env.SES_FROM_EMAIL;
        else process.env.SES_FROM_EMAIL = prevFrom;
        if (prevAppUrl === undefined) delete process.env.APP_URL;
        else process.env.APP_URL = prevAppUrl;
      }
    });

    it('resendInvitationEmail validates status/expiry/email/permissions and handles SES success, unconfigured, and failures cleanly', async () => {
      trace("FR-024-AC-5");
      const prevFrom = process.env.SES_FROM_EMAIL;
      process.env.SES_FROM_EMAIL = 'noreply@squadlogic.io';

      try {
        const sendDirectEmail = vi.fn().mockResolvedValue({ messageId: 'ses-99' });
        const emailService = new OnboardingService(
          invitationRepo,
          orgRepo,
          teamRepo,
          identityProvider,
          eventPublisher,
          undefined,
          coachRepo,
          teamMemberRepo,
          userTeamAccessRepo,
          { sendUrgentEmail: vi.fn(), sendDirectEmail },
          { getSecrets: vi.fn().mockResolvedValue(null) },
        );

        // Missing -> 404
        invitationRepo.getById.mockResolvedValueOnce(null);
        await expect(
          emailService.resendInvitationEmail('org-1', 'missing'),
        ).rejects.toThrow(NotFoundError);

        // Unauthorized TeamManager trying to resend an OrgAdmin invite -> 403
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          orgRole: 'OrgAdmin',
          teamAssignments: [],
          email: 'boss@example.com',
        });
        const tmAccess = createTeamAccessContext({
          orgRole: undefined,
          teamRoles: { 'team-1': 'TeamManager' },
          usedLegacyFallback: false,
        });
        await expect(
          emailService.resendInvitationEmail('org-1', 'inv-1', tmAccess),
        ).rejects.toThrow(ForbiddenError);

        // Revoked -> 400
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          status: 'revoked',
          email: 'coach@example.com',
        });
        await expect(
          emailService.resendInvitationEmail('org-1', 'inv-1'),
        ).rejects.toThrow(ValidationError);

        // Expired -> 400
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          status: 'pending',
          expiresAt: pastIso,
          email: 'coach@example.com',
        });
        await expect(
          emailService.resendInvitationEmail('org-1', 'inv-1'),
        ).rejects.toThrow(ValidationError);

        // No email -> 400
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          status: 'pending',
          email: undefined,
        });
        await expect(
          emailService.resendInvitationEmail('org-1', 'inv-1'),
        ).rejects.toThrow(ValidationError);

        // Success
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          status: 'pending',
          email: 'coach@example.com',
        });
        const resOk = await emailService.resendInvitationEmail('org-1', 'inv-1');
        expect(resOk).toEqual({
          invitationId: 'inv-1',
          email: 'coach@example.com',
          emailSent: true,
          messageId: 'ses-99',
        });

        // SES failure -> clean non-500 response
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          status: 'pending',
          email: 'coach@example.com',
        });
        sendDirectEmail.mockRejectedValueOnce(new Error('SES throttled'));
        const resErr = await emailService.resendInvitationEmail('org-1', 'inv-1');
        expect(resErr).toEqual({
          invitationId: 'inv-1',
          email: 'coach@example.com',
          emailSent: false,
          emailError: 'SES throttled',
        });

        // Unconfigured gateway -> clean non-500 response
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          status: 'pending',
          email: 'coach@example.com',
        });
        const resNoGateway = await service.resendInvitationEmail('org-1', 'inv-1');
        expect(resNoGateway).toEqual({
          invitationId: 'inv-1',
          email: 'coach@example.com',
          emailSent: false,
          emailError: 'Email delivery is not configured',
        });

        // Unconfigured sender email -> clean non-500 response
        delete process.env.SES_FROM_EMAIL;
        invitationRepo.getById.mockResolvedValueOnce({
          ...baseInvite,
          status: 'pending',
          email: 'coach@example.com',
        });
        const resNoSender = await emailService.resendInvitationEmail('org-1', 'inv-1');
        expect(resNoSender).toEqual({
          invitationId: 'inv-1',
          email: 'coach@example.com',
          emailSent: false,
          emailError: 'Sender email is not configured',
        });
      } finally {
        if (prevFrom === undefined) delete process.env.SES_FROM_EMAIL;
        else process.env.SES_FROM_EMAIL = prevFrom;
      }
    });
  });

  describe('Family & COPPA-gated 13+ Athlete invitations and onboarding (FR-026)', () => {
    const teamManagerAccess = createTeamAccessContext({
      orgRole: undefined,
      teamRoles: { 'team-a': 'TeamManager' },
      usedLegacyFallback: false,
    });

    it('assertCoppaAthleteEligible enforces exact fail-closed UTC age >= 13 boundary', () => {
      trace("FR-026-AC-2");
      const now = new Date('2026-12-14T12:00:00.000Z');
      // Exact 13th birthday passes
      expect(() => assertCoppaAthleteEligible('2013-12-14', now)).not.toThrow();
      // Day before 13th birthday fails with 422 COPPA_UNDER_13
      try {
        assertCoppaAthleteEligible('2013-12-15', now);
        expect.fail('Expected under-13 rejection');
      } catch (err) {
        expect(err).toBeInstanceOf(UnprocessableEntityError);
        expect((err as UnprocessableEntityError).code).toBe(COPPA_UNDER_13_ERROR_CODE);
      }
      // Missing, blank, and invalid calendar date fail closed
      for (const badDob of [null, undefined, '', '2012-02-30', 'not-a-date']) {
        expect(() => assertCoppaAthleteEligible(badDob, now)).toThrow(
          UnprocessableEntityError,
        );
      }
    });

    it('createFamilyInvitation creates Parent invites linked to 1+ team athletes and 13+ Athlete invites, sending SES email and rejecting unauthorized/non-team/under-13 (FR-026-AC-2)', async () => {
      trace("FR-026-AC-2");
      const sendDirectEmail = vi.fn().mockResolvedValue({ messageId: 'ses-fam-1' });
      const familyService = new OnboardingService(
        invitationRepo,
        orgRepo,
        teamRepo,
        identityProvider,
        eventPublisher,
        undefined,
        coachRepo,
        teamMemberRepo,
        userTeamAccessRepo,
        { sendUrgentEmail: vi.fn(), sendDirectEmail },
        {
          getSecrets: vi.fn().mockResolvedValue({
            teamsById: {
              'team-a': {
                sesEmail: {
                  senderEmail: 'team-a@squadlogic.io',
                  senderName: 'Team Alpha',
                },
              },
            },
          }),
        },
        athleteRepo,
      );

      // 1. Unauthorized role (RideLeader or TeamManager of another team) -> 403
      const rideLeaderAccess = createTeamAccessContext({
        orgRole: undefined,
        teamRoles: { 'team-a': 'RideLeader' },
        usedLegacyFallback: false,
      });
      await expect(
        familyService.createFamilyInvitation(
          'org-1',
          'team-a',
          'u-rl',
          {
            email: 'parent@example.com',
            familyRole: 'Parent',
            athleteIds: ['ath-1'],
            expiresInDays: 14,
          },
          rideLeaderAccess,
        ),
      ).rejects.toThrow(ForbiddenError);

      // 2. Team not found -> 404
      teamRepo.getById.mockResolvedValueOnce(null);
      await expect(
        familyService.createFamilyInvitation(
          'org-1',
          'team-a',
          'u-tm',
          {
            email: 'parent@example.com',
            familyRole: 'Parent',
            athleteIds: ['ath-1'],
            expiresInDays: 14,
          },
          teamManagerAccess,
        ),
      ).rejects.toThrow(NotFoundError);

      // 3. Athlete not active on team-a -> 400 ValidationError
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-a', name: 'Team Alpha' });
      teamMemberRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeTeamMember({
            memberId: 'ath-other',
            memberType: 'athlete',
            status: 'active',
          }),
          makeTeamMember({
            memberId: 'ath-inactive',
            memberType: 'athlete',
            status: 'inactive',
          }),
        ],
      });
      await expect(
        familyService.createFamilyInvitation(
          'org-1',
          'team-a',
          'u-tm',
          {
            email: 'parent@example.com',
            familyRole: 'Parent',
            athleteIds: ['ath-inactive'],
            expiresInDays: 14,
          },
          teamManagerAccess,
        ),
      ).rejects.toThrow(ValidationError);

      // 4. Athlete record missing in athleteRepository -> 404
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-a', name: 'Team Alpha' });
      teamMemberRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeTeamMember({ memberId: 'ath-ghost', memberType: 'athlete', status: 'active' }),
        ],
      });
      athleteRepo.getById.mockResolvedValueOnce(null);
      await expect(
        familyService.createFamilyInvitation(
          'org-1',
          'team-a',
          'u-tm',
          {
            email: 'parent@example.com',
            familyRole: 'Parent',
            athleteIds: ['ath-ghost'],
            expiresInDays: 14,
          },
          teamManagerAccess,
        ),
      ).rejects.toThrow(NotFoundError);

      // 5. Athlete invite for under-13 DOB -> 422 COPPA_UNDER_13 and nothing persisted
      const under13Year = new Date().getUTCFullYear() - 10;
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-a', name: 'Team Alpha' });
      teamMemberRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeTeamMember({ memberId: 'ath-kid', memberType: 'athlete', status: 'active' }),
        ],
      });
      athleteRepo.getById.mockResolvedValueOnce(
        makeAthlete({ athleteId: 'ath-kid', dateOfBirth: `${under13Year}-06-15` }),
      );
      await expect(
        familyService.createFamilyInvitation(
          'org-1',
          'team-a',
          'u-tm',
          {
            email: 'kid@example.com',
            familyRole: 'Athlete',
            athleteIds: ['ath-kid'],
            expiresInDays: 14,
          },
          teamManagerAccess,
        ),
      ).rejects.toMatchObject({
        statusCode: 422,
        code: COPPA_UNDER_13_ERROR_CODE,
      });
      expect(invitationRepo.create).not.toHaveBeenCalled();

      // 6. Parent invite for 2 active team athletes (including an under-13 kid) -> succeeds + sends SES email
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-a', name: 'Team Alpha' });
      teamMemberRepo.listByTeam
        .mockResolvedValueOnce({
          items: [
            makeTeamMember({ memberId: 'ath-1', memberType: 'athlete', status: 'active' }),
          ],
          cursor: 'page-2',
        })
        .mockResolvedValueOnce({
          items: [
            makeTeamMember({ memberId: 'ath-kid', memberType: 'athlete', status: 'active' }),
          ],
        });
      athleteRepo.getById
        .mockResolvedValueOnce(makeAthlete({ athleteId: 'ath-1', dateOfBirth: '2010-05-01' }))
        .mockResolvedValueOnce(
          makeAthlete({ athleteId: 'ath-kid', dateOfBirth: `${under13Year}-06-15` }),
        );
      orgRepo.getById.mockResolvedValueOnce({ organizationId: 'org-1', name: 'Lehi MTB' });
      invitationRepo.create.mockImplementationOnce(async (rec) => ({
        ...rec,
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      }));

      const parentResult = await familyService.createFamilyInvitation(
        'org-1',
        'team-a',
        'u-tm',
        {
          email: 'parent@example.com',
          familyRole: 'Parent',
          athleteIds: ['ath-1', 'ath-kid'],
          expiresInDays: 14,
        },
        teamManagerAccess,
      );

      expect(parentResult.familyRole).toBe('Parent');
      expect(parentResult.role).toBe('Parent');
      expect(parentResult.linkedAthleteIds).toEqual(['ath-1', 'ath-kid']);
      expect(parentResult.maxUses).toBe(1);
      expect(parentResult.emailSent).toBe(true);
      expect(sendDirectEmail).toHaveBeenCalledWith(
        expect.objectContaining({
          fromEmail: 'team-a@squadlogic.io',
          toEmail: 'parent@example.com',
        }),
      );
      expect(eventPublisher.publish).toHaveBeenCalledWith(
        'InvitationCreated',
        expect.objectContaining({
          familyRole: 'Parent',
          teamId: 'team-a',
          linkedAthleteIds: ['ath-1', 'ath-kid'],
        }),
      );

      // 7. Eligible 13+ Athlete invite succeeds
      const teenYear = new Date().getUTCFullYear() - 15;
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-a', name: 'Team Alpha' });
      teamMemberRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeTeamMember({ memberId: 'ath-teen', memberType: 'athlete', status: 'active' }),
        ],
      });
      athleteRepo.getById.mockResolvedValueOnce(
        makeAthlete({ athleteId: 'ath-teen', dateOfBirth: `${teenYear}-01-15` }),
      );
      orgRepo.getById.mockResolvedValueOnce(null); // exercises default org name fallback
      invitationRepo.create.mockImplementationOnce(async (rec) => ({
        ...rec,
        createdAt: '2026-12-14T00:00:00.000Z',
        updatedAt: '2026-12-14T00:00:00.000Z',
      }));

      const athleteResult = await familyService.createFamilyInvitation(
        'org-1',
        'team-a',
        'u-tm',
        {
          email: 'teen@example.com',
          familyRole: 'Athlete',
          athleteIds: ['ath-teen'],
          expiresInDays: 7,
        },
        teamManagerAccess,
      );
      expect(athleteResult.familyRole).toBe('Athlete');
      expect(athleteResult.linkedAthleteIds).toEqual(['ath-teen']);

      // 8. canManageInvitation grants TeamManager on team-a access to family invite and denies team-b manager
      expect(canManageInvitation(parentResult, teamManagerAccess)).toBe(true);
      const otherTeamManager = createTeamAccessContext({
        orgRole: undefined,
        teamRoles: { 'team-b': 'TeamManager' },
        usedLegacyFallback: false,
      });
      expect(canManageInvitation(parentResult, otherTeamManager)).toBe(false);

      // 9. buildInvitationEmailContent formats Parent & Athlete roles clearly
      const parentEmail = buildInvitationEmailContent(parentResult, 'https://squadlogic.io');
      expect(parentEmail.text).toContain('Parent / Guardian');
      const athleteEmail = buildInvitationEmailContent(
        { ...athleteResult, teamName: undefined },
        'https://squadlogic.io',
      );
      expect(athleteEmail.text).toContain('Athlete (13+)');
    });

    it('acceptInvitation atomically provisions GuardianLinks for Parent and links Athlete.userId for 13+ Athlete without creating Coach or TeamMember (FR-026-AC-3)', async () => {
      trace("FR-026-AC-3");
      const parentInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-parent-1',
        teamId: 'team-a',
        teamName: 'Team Alpha',
        teamAssignments: [],
        familyRole: 'Parent',
        linkedAthleteIds: ['ath-1', 'ath-2'],
        email: 'parent@example.com',
        role: 'Parent',
        code: 'PRNT-1234',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(parentInvite);

      const parentJoin = await service.acceptInvitation(
        {
          userId: 'u-parent-1',
          username: 'parent-user',
          email: 'parent@example.com',
          organizationId: '',
          role: 'Athlete',
        },
        { code: 'PRNT-1234' },
      );

      expect(parentJoin).toMatchObject({
        organizationId: 'org-1',
        teamId: 'team-a',
        role: 'Parent',
        familyRole: 'Parent',
        linkedAthleteIds: ['ath-1', 'ath-2'],
        teamAssignments: [],
      });
      expect(coachRepo.listByOrganization).not.toHaveBeenCalled();
      expect(invitationRepo.acceptAtomically).not.toHaveBeenCalled();
      expect(invitationRepo.acceptFamilyAtomically).toHaveBeenCalledTimes(1);

      const parentTxParams = invitationRepo.acceptFamilyAtomically.mock
        .calls[0]?.[0] as AtomicFamilyInvitationAcceptanceParams;
      expect(parentTxParams.teamAccess).toEqual({
        organizationId: 'org-1',
        userId: 'u-parent-1',
        teamId: 'team-a',
        role: 'Parent',
      });
      expect(parentTxParams.guardianLinks).toEqual([
        {
          organizationId: 'org-1',
          parentUserId: 'u-parent-1',
          athleteId: 'ath-1',
          relationship: 'parent',
        },
        {
          organizationId: 'org-1',
          parentUserId: 'u-parent-1',
          athleteId: 'ath-2',
          relationship: 'parent',
        },
      ]);
      expect(parentTxParams.athleteLink).toBeUndefined();
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'parent-user',
        organizationId: 'org-1',
        teamId: 'team-a',
        role: 'Parent',
        removeTeamIdAttribute: false,
        reconcileGroups: true,
      });

      // 2. 13+ Athlete invitation acceptance re-verifies COPPA DOB and links Athlete.userId
      vi.clearAllMocks();
      const teenYear = new Date().getUTCFullYear() - 15;
      const athleteInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-ath-1',
        teamId: 'team-a',
        teamName: 'Team Alpha',
        teamAssignments: [],
        familyRole: 'Athlete',
        linkedAthleteIds: ['ath-teen'],
        email: 'teen@example.com',
        role: 'Athlete',
        code: 'TEEN-5678',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(athleteInvite);
      athleteRepo.getById.mockResolvedValueOnce(
        makeAthlete({ athleteId: 'ath-teen', dateOfBirth: `${teenYear}-03-10` }),
      );

      const teenJoin = await service.acceptInvitation(
        {
          userId: 'u-teen-1',
          username: 'teen-user',
          email: 'teen@example.com',
          organizationId: '',
          role: 'Athlete',
        },
        { code: 'TEEN-5678' },
      );

      expect(teenJoin).toMatchObject({
        role: 'Athlete',
        familyRole: 'Athlete',
        linkedAthleteIds: ['ath-teen'],
      });
      const athleteTxParams = invitationRepo.acceptFamilyAtomically.mock
        .calls[0]?.[0] as AtomicFamilyInvitationAcceptanceParams;
      expect(athleteTxParams.teamAccess).toEqual({
        organizationId: 'org-1',
        userId: 'u-teen-1',
        teamId: 'team-a',
        role: 'Athlete',
      });
      expect(athleteTxParams.athleteLink).toEqual({
        organizationId: 'org-1',
        athleteId: 'ath-teen',
        userId: 'u-teen-1',
      });
      expect(athleteTxParams.guardianLinks).toBeUndefined();
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith({
        username: 'teen-user',
        organizationId: 'org-1',
        teamId: 'team-a',
        role: 'Athlete',
        removeTeamIdAttribute: false,
        reconcileGroups: true,
      });
    });

    it('re-enforces COPPA under-13 gate and hijack check on Athlete acceptance and preserves higher staff roles for dual-role parents (FR-026-AC-3)', async () => {
      trace("FR-026-AC-3");
      const athleteInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-ath-2',
        teamId: 'team-a',
        teamName: 'Team Alpha',
        teamAssignments: [],
        familyRole: 'Athlete',
        linkedAthleteIds: ['ath-kid'],
        email: 'kid@example.com',
        role: 'Athlete',
        code: 'KID0-0001',
      };

      // Under-13 DOB at acceptance time -> 422 COPPA_UNDER_13
      const under13Year = new Date().getUTCFullYear() - 11;
      invitationRepo.getByCode.mockResolvedValueOnce(athleteInvite);
      athleteRepo.getById.mockResolvedValueOnce(
        makeAthlete({ athleteId: 'ath-kid', dateOfBirth: `${under13Year}-08-01` }),
      );
      await expect(
        service.acceptInvitation(
          {
            userId: 'u-kid',
            username: 'kid-user',
            email: 'kid@example.com',
            organizationId: '',
            role: 'Athlete',
          },
          { code: 'KID0-0001' },
        ),
      ).rejects.toMatchObject({
        statusCode: 422,
        code: COPPA_UNDER_13_ERROR_CODE,
      });
      expect(invitationRepo.acceptFamilyAtomically).not.toHaveBeenCalled();

      // Missing athlete at acceptance time -> fail-closed 422 COPPA_UNDER_13
      invitationRepo.getByCode.mockResolvedValueOnce(athleteInvite);
      athleteRepo.getById.mockResolvedValueOnce(null);
      await expect(
        service.acceptInvitation(
          {
            userId: 'u-kid',
            username: 'kid-user',
            email: 'kid@example.com',
            organizationId: '',
            role: 'Athlete',
          },
          { code: 'KID0-0001' },
        ),
      ).rejects.toMatchObject({
        statusCode: 422,
        code: COPPA_UNDER_13_ERROR_CODE,
      });

      // Hijack prevention: athlete already linked to a different user -> 409 ConflictError
      const teenYear = new Date().getUTCFullYear() - 15;
      invitationRepo.getByCode.mockResolvedValueOnce(athleteInvite);
      athleteRepo.getById.mockResolvedValueOnce(
        makeAthlete({
          athleteId: 'ath-kid',
          dateOfBirth: `${teenYear}-04-01`,
          userId: 'u-original-owner',
        }),
      );
      await expect(
        service.acceptInvitation(
          {
            userId: 'u-hijacker',
            username: 'hijacker',
            email: 'kid@example.com',
            organizationId: '',
            role: 'Athlete',
          },
          { code: 'KID0-0001' },
        ),
      ).rejects.toThrow(ConflictError);

      // Existing RideLeader in same org accepting a Parent invite preserves RideLeader role & linkedCoachId
      const parentInvite: Invitation = {
        ...baseInvite,
        invitationId: 'inv-parent-staff',
        teamId: 'team-a',
        teamName: 'Team Alpha',
        teamAssignments: [],
        familyRole: 'Parent',
        linkedAthleteIds: ['ath-1'],
        email: 'coach-parent@example.com',
        role: 'Parent',
        code: 'CPAR-1111',
      };
      invitationRepo.getByCode.mockResolvedValueOnce(parentInvite);
      userTeamAccessRepo.listByUser.mockResolvedValueOnce([
        makeAccess({
          userId: 'u-coach-parent',
          teamId: 'team-a',
          role: 'RideLeader',
          linkedCoachId: 'coach-77',
          status: 'active',
        }),
      ]);

      await service.acceptInvitation(
        {
          userId: 'u-coach-parent',
          username: 'coach-parent',
          email: 'coach-parent@example.com',
          organizationId: 'org-1',
          teamId: 'team-a',
          role: 'RideLeader',
          userGroups: ['RideLeader'],
        },
        { code: 'CPAR-1111' },
      );

      const staffParentTx = invitationRepo.acceptFamilyAtomically.mock
        .calls[0]?.[0] as AtomicFamilyInvitationAcceptanceParams;
      expect(staffParentTx.teamAccess).toEqual({
        organizationId: 'org-1',
        userId: 'u-coach-parent',
        teamId: 'team-a',
        role: 'RideLeader',
        linkedCoachId: 'coach-77',
      });
      expect(identityProvider.assignUserOrganization).toHaveBeenCalledWith(
        expect.objectContaining({
          role: 'RideLeader',
        }),
      );

      // Malformed family invitation missing linkedAthleteIds or >1 athlete for Athlete role -> ValidationError
      invitationRepo.getByCode.mockResolvedValueOnce({
        ...parentInvite,
        linkedAthleteIds: [],
      });
      await expect(
        service.acceptInvitation(
          {
            userId: 'u-1',
            username: 'u-1',
            email: 'coach-parent@example.com',
            organizationId: '',
            role: 'Athlete',
          },
          { code: 'CPAR-1111' },
        ),
      ).rejects.toThrow(ValidationError);

      invitationRepo.getByCode.mockResolvedValueOnce({
        ...athleteInvite,
        linkedAthleteIds: ['ath-1', 'ath-2'],
      });
      await expect(
        service.acceptInvitation(
          {
            userId: 'u-1',
            username: 'u-1',
            email: 'kid@example.com',
            organizationId: '',
            role: 'Athlete',
          },
          { code: 'KID0-0001' },
        ),
      ).rejects.toThrow(ValidationError);

      // Minimal repo fallback (no acceptFamilyAtomically, no userTeamAccessRepo) + non-fatal event failure
      const loggerErrorSpy = vi.spyOn(logger, 'error').mockImplementation(() => {});
      const minimalRepo: InvitationRepository = {
        create: vi.fn(),
        getById: vi.fn(),
        getByCode: vi.fn().mockResolvedValueOnce(parentInvite),
        listByEmail: vi.fn().mockResolvedValue([]),
        listByOrganization: vi.fn().mockResolvedValue([]),
        recordAcceptance: vi.fn().mockResolvedValue(parentInvite),
        revoke: vi.fn(),
      };
      eventPublisher.publish.mockRejectedValueOnce(new Error('EB down'));
      const minimalService = new OnboardingService(
        minimalRepo,
        orgRepo,
        teamRepo,
        identityProvider,
        eventPublisher,
      );
      const fallbackRes = await minimalService.acceptInvitation(
        {
          userId: 'u-parent-min',
          username: 'parent-min',
          email: 'coach-parent@example.com',
          organizationId: '',
          role: 'Athlete',
        },
        { code: 'CPAR-1111' },
      );
      expect(fallbackRes.familyRole).toBe('Parent');
      expect(minimalRepo.recordAcceptance).toHaveBeenCalledTimes(1);
      expect(loggerErrorSpy).toHaveBeenCalled();
      loggerErrorSpy.mockRestore();
    });
  });
});
