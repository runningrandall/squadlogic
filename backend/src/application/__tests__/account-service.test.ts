import { AccountService } from '../account-service.js';
import type { Coach } from '../../domain/coach.js';
import type { TeamMember } from '../../domain/team-member.js';
import type { UserTeamAccess } from '../../domain/user-team-access.js';
import { ConflictError } from '../../lib/errors.js';
import type { CoachRepository } from '../../ports/coach-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type {
  CognitoOrgUser,
  IdentityProviderPort,
} from '../../ports/identity-provider.js';
import type { TeamMemberRepository } from '../../ports/team-member-repository.js';
import type { UserTeamAccessRepository } from '../../ports/user-team-access-repository.js';
import { trace } from '../../test-utils/trace.js';

function makeCoach(overrides: Partial<Coach> = {}): Coach {
  return {
    coachId: 'coach-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '555-0100',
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
    userId: 'u-1',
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
    teamId: 'team-a',
    organizationId: 'org-1',
    memberId: 'coach-1',
    memberType: 'coach',
    role: 'head_coach',
    jerseyNumber: null,
    status: 'active',
    joinedAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('AccountService (FR-025)', () => {
  let identityProvider: {
    assignUserOrganization: ReturnType<typeof vi.fn>;
    listOrganizationUsers: ReturnType<typeof vi.fn>;
    deleteUser: ReturnType<typeof vi.fn>;
  };
  let userTeamAccessRepo: {
    listByUser: ReturnType<typeof vi.fn>;
    softRevoke: ReturnType<typeof vi.fn>;
  };
  let coachRepo: {
    listByOrganization: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let teamMemberRepo: {
    listByMember: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let eventPublisher: { publish: ReturnType<typeof vi.fn> };
  let service: AccountService;

  const twoOrgAdmins: CognitoOrgUser[] = [
    {
      userId: 'u-admin-1',
      username: 'admin1',
      email: 'admin1@example.com',
      enabled: true,
      groups: ['OrgAdmin'],
      orgRole: 'OrgAdmin',
    },
    {
      userId: 'u-admin-2',
      username: 'admin2',
      email: 'admin2@example.com',
      enabled: true,
      groups: ['OrgAdmin'],
      orgRole: 'OrgAdmin',
    },
    {
      userId: 'u-coach',
      username: 'coach1',
      email: 'coach1@example.com',
      enabled: true,
      groups: ['RideLeader'],
      orgRole: null,
    },
  ];

  beforeEach(() => {
    identityProvider = {
      assignUserOrganization: vi.fn(),
      listOrganizationUsers: vi.fn().mockResolvedValue(twoOrgAdmins),
      deleteUser: vi.fn().mockResolvedValue(undefined),
    };
    userTeamAccessRepo = {
      listByUser: vi.fn().mockResolvedValue([]),
      softRevoke: vi.fn().mockResolvedValue(null),
    };
    coachRepo = {
      listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
      update: vi.fn().mockResolvedValue(makeCoach({ status: 'inactive', userId: null })),
    };
    teamMemberRepo = {
      listByMember: vi.fn().mockResolvedValue({ items: [] }),
      update: vi.fn().mockResolvedValue(makeTeamMember({ status: 'inactive' })),
    };
    eventPublisher = {
      publish: vi.fn().mockResolvedValue(undefined),
    };

    service = new AccountService(
      identityProvider as unknown as IdentityProviderPort,
      userTeamAccessRepo as unknown as UserTeamAccessRepository,
      coachRepo as unknown as CoachRepository,
      teamMemberRepo as unknown as TeamMemberRepository,
      eventPublisher as unknown as EventPublisher,
    );
  });

  it('rejects the last remaining OrgAdmin with ConflictError and makes zero mutations', async () => {
    trace("FR-025-AC-1");
    identityProvider.listOrganizationUsers.mockResolvedValueOnce([
      twoOrgAdmins[0]!, // sole OrgAdmin
      twoOrgAdmins[2]!,
    ]);

    await expect(
      service.deleteOwnAccount({
        userId: 'u-admin-1',
        username: 'admin1',
        organizationId: 'org-1',
        email: 'admin1@example.com',
      }),
    ).rejects.toThrow(ConflictError);

    expect(userTeamAccessRepo.listByUser).not.toHaveBeenCalled();
    expect(userTeamAccessRepo.softRevoke).not.toHaveBeenCalled();
    expect(coachRepo.listByOrganization).not.toHaveBeenCalled();
    expect(coachRepo.update).not.toHaveBeenCalled();
    expect(teamMemberRepo.listByMember).not.toHaveBeenCalled();
    expect(teamMemberRepo.update).not.toHaveBeenCalled();
    expect(identityProvider.deleteUser).not.toHaveBeenCalled();
    expect(eventPublisher.publish).not.toHaveBeenCalled();
  });

  it('soft-revokes active UserTeamAccess, deactivates & unlinks linked Coaches across pages, deletes Cognito user, and publishes AccountDeleted', async () => {
    trace("FR-025-AC-2");
    userTeamAccessRepo.listByUser.mockResolvedValueOnce([
      makeAccess({ userId: 'u-admin-1', teamId: 'team-a', status: 'active' }),
      makeAccess({ userId: 'u-admin-1', teamId: 'team-b', status: 'revoked' }),
      makeAccess({ userId: 'u-admin-1', teamId: 'team-c', status: 'active' }),
    ]);

    coachRepo.listByOrganization
      .mockResolvedValueOnce({
        items: [
          makeCoach({ coachId: 'coach-linked', userId: 'u-admin-1' }),
          makeCoach({ coachId: 'coach-other', userId: 'u-admin-2' }),
        ],
        cursor: 'coach-page-2',
      })
      .mockResolvedValueOnce({
        items: [makeCoach({ coachId: 'coach-unlinked', userId: undefined })],
      });

    teamMemberRepo.listByMember
      .mockResolvedValueOnce({
        items: [
          makeTeamMember({
            teamMemberId: 'tm-1',
            memberId: 'coach-linked',
            memberType: 'coach',
            status: 'active',
          }),
          makeTeamMember({
            teamMemberId: 'tm-2',
            memberId: 'coach-linked',
            memberType: 'coach',
            status: 'inactive',
          }),
        ],
        cursor: 'tm-page-2',
      })
      .mockResolvedValueOnce({
        items: [
          makeTeamMember({
            teamMemberId: 'tm-3',
            memberId: 'coach-linked',
            memberType: 'coach',
            status: 'active',
          }),
          makeTeamMember({
            teamMemberId: 'tm-4',
            memberId: 'coach-linked',
            memberType: 'athlete',
            status: 'active',
          }),
        ],
      });

    const result = await service.deleteOwnAccount({
      userId: 'u-admin-1',
      username: 'admin1',
      organizationId: 'org-1',
      email: 'admin1@example.com',
    });

    expect(result).toEqual({ deleted: true });

    expect(userTeamAccessRepo.softRevoke).toHaveBeenCalledTimes(2);
    expect(userTeamAccessRepo.softRevoke).toHaveBeenNthCalledWith(
      1,
      'org-1',
      'u-admin-1',
      'team-a',
      'u-admin-1',
    );
    expect(userTeamAccessRepo.softRevoke).toHaveBeenNthCalledWith(
      2,
      'org-1',
      'u-admin-1',
      'team-c',
      'u-admin-1',
    );

    expect(teamMemberRepo.update).toHaveBeenCalledTimes(2);
    expect(teamMemberRepo.update).toHaveBeenNthCalledWith(1, 'org-1', 'tm-1', {
      status: 'inactive',
    });
    expect(teamMemberRepo.update).toHaveBeenNthCalledWith(2, 'org-1', 'tm-3', {
      status: 'inactive',
    });

    expect(coachRepo.update).toHaveBeenCalledTimes(1);
    expect(coachRepo.update).toHaveBeenCalledWith('org-1', 'coach-linked', {
      userId: null,
      status: 'inactive',
    });

    expect(identityProvider.deleteUser).toHaveBeenCalledWith('admin1');
    expect(eventPublisher.publish).toHaveBeenCalledWith('AccountDeleted', {
      userId: 'u-admin-1',
      username: 'admin1',
      organizationId: 'org-1',
      email: 'admin1@example.com',
      revokedTeamAccessCount: 2,
      unlinkedCoachIds: ['coach-linked'],
      deactivatedTeamMemberCount: 2,
    });
  });

  it('allows deletion for a pre-onboarding user without an organizationId', async () => {
    trace("FR-025-AC-2");
    const result = await service.deleteOwnAccount({
      userId: 'u-new',
      username: 'new-user',
    });

    expect(result).toEqual({ deleted: true });
    expect(identityProvider.listOrganizationUsers).not.toHaveBeenCalled();
    expect(userTeamAccessRepo.listByUser).not.toHaveBeenCalled();
    expect(coachRepo.listByOrganization).not.toHaveBeenCalled();
    expect(identityProvider.deleteUser).toHaveBeenCalledWith('new-user');
    expect(eventPublisher.publish).toHaveBeenCalledWith('AccountDeleted', {
      userId: 'u-new',
      username: 'new-user',
      revokedTeamAccessCount: 0,
      unlinkedCoachIds: [],
      deactivatedTeamMemberCount: 0,
    });
  });

  it('allows non-OrgAdmin deletion and survives EventBridge publish failures', async () => {
    eventPublisher.publish.mockRejectedValueOnce(
      new Error('EventBridge unavailable'),
    );

    const result = await service.deleteOwnAccount({
      userId: 'u-coach',
      username: 'coach1',
      organizationId: 'org-1',
    });

    expect(result).toEqual({ deleted: true });
    expect(identityProvider.deleteUser).toHaveBeenCalledWith('coach1');
  });

  it('handles minimal IdentityProviderPort without optional methods and EventBridge failure without orgId', async () => {
    const minimalIdentityProvider: IdentityProviderPort = {
      assignUserOrganization: vi.fn(),
    };
    eventPublisher.publish.mockRejectedValueOnce(new Error('EB down'));

    const minimalService = new AccountService(
      minimalIdentityProvider,
      userTeamAccessRepo as unknown as UserTeamAccessRepository,
      coachRepo as unknown as CoachRepository,
      teamMemberRepo as unknown as TeamMemberRepository,
      eventPublisher as unknown as EventPublisher,
    );

    const result = await minimalService.deleteOwnAccount({
      userId: 'u-1',
      username: 'user1',
      organizationId: '   ',
    });

    expect(result).toEqual({ deleted: true });
  });
});
