import {
  OrgAccessService,
  type OrgAccessIdentityProvider,
} from '../org-access-service.js';
import type { Coach } from '../../domain/coach.js';
import type { UserTeamAccess } from '../../domain/user-team-access.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import type { CoachRepository } from '../../ports/coach-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { CognitoOrgUser } from '../../ports/identity-provider.js';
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

describe('OrgAccessService (FR-024)', () => {
  let identityProvider: {
    listOrganizationUsers: ReturnType<typeof vi.fn>;
    updateUserOrgRole: ReturnType<typeof vi.fn>;
  };
  let userTeamAccessRepo: {
    listByUser: ReturnType<typeof vi.fn>;
    listByTeam: ReturnType<typeof vi.fn>;
    getByUserAndTeam: ReturnType<typeof vi.fn>;
    upsert: ReturnType<typeof vi.fn>;
    softRevoke: ReturnType<typeof vi.fn>;
  };
  let coachRepo: {
    create: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
    listByOrganization: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let eventPublisher: { publish: ReturnType<typeof vi.fn> };
  let service: OrgAccessService;

  const orgUsers: CognitoOrgUser[] = [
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
      groups: ['OrgAdmin', 'TeamAdmin'],
      orgRole: 'OrgAdmin',
    },
    {
      userId: 'u-manager',
      username: 'manager1',
      email: 'manager@example.com',
      enabled: true,
      groups: ['OrgManager'],
      orgRole: 'OrgManager',
    },
    {
      userId: 'u-team-only',
      username: 'coach1',
      email: 'coach@example.com',
      enabled: true,
      groups: ['RideLeader'],
      orgRole: null,
    },
  ];

  beforeEach(() => {
    identityProvider = {
      listOrganizationUsers: vi.fn().mockResolvedValue(orgUsers),
      updateUserOrgRole: vi.fn().mockResolvedValue(undefined),
    };
    userTeamAccessRepo = {
      listByUser: vi.fn().mockResolvedValue([]),
      listByTeam: vi.fn(),
      getByUserAndTeam: vi.fn(),
      upsert: vi.fn(),
      softRevoke: vi.fn(),
    };
    coachRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
      update: vi.fn(),
      delete: vi.fn(),
    };
    eventPublisher = {
      publish: vi.fn().mockResolvedValue(undefined),
    };
    service = new OrgAccessService(
      identityProvider as unknown as OrgAccessIdentityProvider,
      userTeamAccessRepo as unknown as UserTeamAccessRepository,
      coachRepo as unknown as CoachRepository,
      eventPublisher as unknown as EventPublisher,
    );
  });

  it('listOrgAccess enriches Cognito org users with paginated coach links (by userId or email) and active teamRoles', async () => {
    trace("FR-024-AC-1");
    coachRepo.listByOrganization
      .mockResolvedValueOnce({
        items: [
          makeCoach({
            coachId: 'c-by-id',
            userId: 'u-admin-1',
            firstName: 'Dana',
            lastName: 'Lead',
            email: 'different@example.com',
          }),
        ],
        cursor: 'page-2',
      })
      .mockResolvedValueOnce({
        items: [
          makeCoach({
            coachId: 'c-by-email',
            userId: undefined,
            firstName: 'Sam',
            lastName: 'Manager',
            email: 'MANAGER@EXAMPLE.COM',
          }),
        ],
      });

    userTeamAccessRepo.listByUser.mockImplementation(
      async (_orgId: string, userId: string) => {
        if (userId === 'u-manager') {
          return [
            makeAccess({ userId, teamId: 'team-a', role: 'TeamManager', status: 'active' }),
            makeAccess({ userId, teamId: 'team-b', role: 'TeamAdmin', status: 'revoked' }),
          ];
        }
        return [];
      },
    );

    const members = await service.listOrgAccess('org-1');

    expect(identityProvider.listOrganizationUsers).toHaveBeenCalledWith('org-1');
    expect(members).toHaveLength(4);
    expect(members[0]).toEqual({
      userId: 'u-admin-1',
      username: 'admin1',
      email: 'admin1@example.com',
      enabled: true,
      orgRole: 'OrgAdmin',
      coachId: 'c-by-id',
      coachName: 'Dana Lead',
      teamRoles: {},
    });
    expect(members[2]).toEqual({
      userId: 'u-manager',
      username: 'manager1',
      email: 'manager@example.com',
      enabled: true,
      orgRole: 'OrgManager',
      coachId: 'c-by-email',
      coachName: 'Sam Manager',
      teamRoles: { 'team-a': 'TeamManager' },
    });
    expect(members[3]?.coachId).toBeUndefined();
    expect(members[3]?.orgRole).toBeNull();
  });

  it('updateOrgRole rejects cross-org / missing user with NotFoundError', async () => {
    trace("FR-024-AC-2");
    await expect(
      service.updateOrgRole('org-1', 'u-other-org', 'u-admin-1', {
        orgRole: 'OrgUser',
      }),
    ).rejects.toThrow(NotFoundError);
    expect(identityProvider.updateUserOrgRole).not.toHaveBeenCalled();
  });

  it('updateOrgRole rejects self-demotion and self-revocation of OrgAdmin with ConflictError and zero Cognito mutations', async () => {
    trace("FR-024-AC-3");
    await expect(
      service.updateOrgRole('org-1', 'u-admin-1', 'u-admin-1', {
        orgRole: 'OrgManager',
      }),
    ).rejects.toThrow(ConflictError);

    await expect(
      service.updateOrgRole('org-1', 'u-admin-1', 'u-admin-1', {
        orgRole: null,
      }),
    ).rejects.toThrow(ConflictError);

    expect(identityProvider.updateUserOrgRole).not.toHaveBeenCalled();
  });

  it('updateOrgRole rejects demoting or revoking the last remaining OrgAdmin with ConflictError and zero Cognito mutations', async () => {
    trace("FR-024-AC-3");
    identityProvider.listOrganizationUsers.mockResolvedValue([
      orgUsers[0]!, // sole OrgAdmin
      orgUsers[2]!,
    ]);

    await expect(
      service.updateOrgRole('org-1', 'u-admin-1', 'u-superadmin', {
        orgRole: 'OrgManager',
      }),
    ).rejects.toThrow(ConflictError);

    await expect(
      service.updateOrgRole('org-1', 'u-admin-1', 'u-superadmin', {
        orgRole: null,
      }),
    ).rejects.toThrow(ConflictError);

    expect(identityProvider.updateUserOrgRole).not.toHaveBeenCalled();
  });

  it('updateOrgRole promotes a user without session revocation and publishes OrgAccessUpdated', async () => {
    trace("FR-024-AC-2");
    const updated = await service.updateOrgRole(
      'org-1',
      'u-team-only',
      'u-admin-1',
      { orgRole: 'OrgManager' },
    );

    expect(identityProvider.updateUserOrgRole).toHaveBeenCalledWith({
      username: 'coach1',
      orgRole: 'OrgManager',
      revokeSessions: false,
    });
    expect(eventPublisher.publish).toHaveBeenCalledWith('OrgAccessUpdated', {
      organizationId: 'org-1',
      targetUserId: 'u-team-only',
      actorUserId: 'u-admin-1',
      previousOrgRole: null,
      orgRole: 'OrgManager',
      sessionsRevoked: false,
    });
    expect(updated.orgRole).toBe('OrgManager');
  });

  it('updateOrgRole revokes orgRole to null, assigns highest active team fallback role, revokes sessions, and survives event publish failures', async () => {
    trace("FR-024-AC-2", "FR-024-AC-4");
    userTeamAccessRepo.listByUser.mockResolvedValueOnce([
      makeAccess({ userId: 'u-admin-2', teamId: 'team-a', role: 'RideLeader', status: 'active' }),
      makeAccess({ userId: 'u-admin-2', teamId: 'team-b', role: 'TeamAdmin', status: 'active' }),
      makeAccess({ userId: 'u-admin-2', teamId: 'team-c', role: 'TeamManager', status: 'revoked' }),
    ]);
    eventPublisher.publish.mockRejectedValueOnce(new Error('EventBridge unavailable'));

    const updated = await service.updateOrgRole(
      'org-1',
      'u-admin-2',
      'u-admin-1',
      { orgRole: null },
    );

    expect(identityProvider.updateUserOrgRole).toHaveBeenCalledWith({
      username: 'admin2',
      orgRole: null,
      fallbackTeamRole: 'TeamAdmin',
      revokeSessions: true,
    });
    expect(updated).toMatchObject({
      userId: 'u-admin-2',
      orgRole: null,
      teamRoles: {
        'team-a': 'RideLeader',
        'team-b': 'TeamAdmin',
      },
    });
  });

  it('updateOrgRole demotes OrgAdmin to OrgManager with revokeSessions=true when another OrgAdmin exists', async () => {
    trace("FR-024-AC-4");
    const updated = await service.updateOrgRole(
      'org-1',
      'u-admin-2',
      'u-admin-1',
      { orgRole: 'OrgManager' },
    );

    expect(identityProvider.updateUserOrgRole).toHaveBeenCalledWith({
      username: 'admin2',
      orgRole: 'OrgManager',
      revokeSessions: true,
    });
    expect(updated.orgRole).toBe('OrgManager');
  });
});
