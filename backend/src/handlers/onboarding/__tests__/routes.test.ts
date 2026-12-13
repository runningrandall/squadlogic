import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  getStatus: vi.fn(),
  createOrganizationWithTeam: vi.fn(),
  acceptInvitation: vi.fn(),
  listInvitations: vi.fn(),
  createInvitation: vi.fn(),
  revokeInvitation: vi.fn(),
  resendInvitationEmail: vi.fn(),
};

vi.mock('../../../adapters/invitation-dynamo-repository.js', () => ({
  InvitationDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/organization-dynamo-repository.js', () => ({
  OrganizationDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-dynamo-repository.js', () => ({
  TeamDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/coach-dynamo-repository.js', () => ({
  CoachDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/user-team-access-dynamo-repository.js', () => ({
  UserTeamAccessDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/cognito-identity-adapter.js', () => ({
  CognitoIdentityAdapter: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../adapters/ses-email-adapter.js', () => ({
  SesEmailAdapter: vi.fn(),
}));
vi.mock('../../../adapters/secrets-manager-org-secrets-adapter.js', () => ({
  SecretsManagerOrgSecretsAdapter: vi.fn(),
}));
vi.mock('../../../application/onboarding-service.js', () => ({
  OnboardingService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: onboardingRoutes } = await import('../routes.js');

describe('Onboarding & Invitations routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(onboardingRoutes);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /onboarding/status returns onboarding state without org header', async () => {
    mockService.getStatus.mockResolvedValueOnce({
      hasOrganization: false,
      role: 'Athlete',
      email: 'new@example.com',
      pendingInvitations: [],
    });

    const res = await app.inject({
      method: 'GET',
      url: '/onboarding/status',
      headers: {
        'x-user-id': 'u-1',
        'x-user-email': 'new@example.com',
        'x-user-role': 'Athlete',
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ hasOrganization: false, email: 'new@example.com' });
  });

  it('GET /onboarding/status resolves teamAccess when organizationId is present', async () => {
    trace("FR-021-AC-6");
    mockService.getStatus.mockResolvedValueOnce({
      hasOrganization: true,
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      role: 'TeamAdmin',
      orgRole: undefined,
      teamMemberships: [
        { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' },
      ],
      email: 'coach@example.com',
      pendingInvitations: [],
    });

    const res = await app.inject({
      method: 'GET',
      url: '/onboarding/status',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-multi',
        'x-user-email': 'coach@example.com',
        'x-user-role': 'TeamAdmin',
        'x-team-id': 'team-a',
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().teamMemberships).toHaveLength(2);
    expect(mockService.getStatus).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        teamAccess: expect.objectContaining({
          authorizedTeamIds: ['team-a'],
        }),
      }),
    );
  });

  it('POST /onboarding/create-org creates org and team', async () => {
    mockService.createOrganizationWithTeam.mockResolvedValueOnce({
      organization: { organizationId: 'org-1', name: 'Lehi MTB' },
      team: { teamId: 'team-1', name: 'Lehi Pioneers' },
      role: 'OrgAdmin',
    });

    const res = await app.inject({
      method: 'POST',
      url: '/onboarding/create-org',
      headers: { 'x-user-id': 'u-1', 'x-user-email': 'coach@example.com' },
      payload: {
        organizationName: 'Lehi MTB',
        teamName: 'Lehi Pioneers',
      },
    });

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ role: 'OrgAdmin' });
  });

  it('POST /onboarding/join passes userGroups and returns teamAssignments', async () => {
    trace("FR-020-AC-1");
    mockService.acceptInvitation.mockResolvedValueOnce({
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      role: 'TeamAdmin',
      teamAssignments: [
        { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' },
      ],
    });

    const res = await app.inject({
      method: 'POST',
      url: '/onboarding/join',
      headers: {
        'x-user-id': 'u-2',
        'x-user-email': 'maya@example.com',
        'x-user-groups': 'RideLeader',
      },
      payload: { code: 'LEHI-4K9M' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json().teamAssignments).toHaveLength(2);
    expect(mockService.acceptInvitation).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-2',
        email: 'maya@example.com',
        userGroups: ['RideLeader'],
      }),
      { code: 'LEHI-4K9M' },
    );
  });

  it('GET/POST/DELETE /invitations enforce org context, expand access to TeamManager, and pass teamAccess', async () => {
    trace("FR-019-AC-1");
    trace("FR-019-AC-5");
    const noOrgRes = await app.inject({
      method: 'GET',
      url: '/invitations',
      headers: { 'x-user-role': 'OrgAdmin' },
    });
    expect(noOrgRes.statusCode).toBe(403);

    const lowRoleRes = await app.inject({
      method: 'GET',
      url: '/invitations',
      headers: { 'x-organization-id': 'org-1', 'x-user-role': 'RideLeader' },
    });
    expect(lowRoleRes.statusCode).toBe(403);

    // TeamManager is now permitted to call /invitations with subset scoping via teamAccess
    mockService.listInvitations.mockResolvedValueOnce([{ invitationId: 'inv-1' }]);
    const tmListRes = await app.inject({
      method: 'GET',
      url: '/invitations',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-role': 'TeamManager',
        'x-team-id': 'team-a',
      },
    });
    expect(tmListRes.statusCode).toBe(200);
    expect(tmListRes.json()).toEqual({ items: [{ invitationId: 'inv-1' }] });
    expect(mockService.listInvitations).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ authorizedTeamIds: ['team-a'] }),
    );

    mockService.createInvitation.mockResolvedValueOnce({
      invitationId: 'inv-1',
      code: 'ABCD-1234',
      maxUses: 1,
      teamAssignments: [
        { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' },
      ],
    });
    const createRes = await app.inject({
      method: 'POST',
      url: '/invitations',
      headers: { 'x-organization-id': 'org-1', 'x-user-role': 'OrgAdmin' },
      payload: {
        email: 'maya@example.com',
        maxUses: 10,
        teamAssignments: [
          { teamId: 'team-a', role: 'TeamAdmin' },
          { teamId: 'team-b', role: 'RideLeader' },
        ],
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(mockService.createInvitation).toHaveBeenCalledWith(
      'org-1',
      'dev-user',
      'OrgAdmin',
      expect.objectContaining({
        email: 'maya@example.com',
        teamAssignments: [
          { teamId: 'team-a', role: 'TeamAdmin' },
          { teamId: 'team-b', role: 'RideLeader' },
        ],
      }),
      expect.objectContaining({ orgRole: 'OrgAdmin' }),
    );

    mockService.revokeInvitation.mockResolvedValueOnce({
      invitationId: 'inv-1',
      status: 'revoked',
    });
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: '/invitations/inv-1',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-role': 'TeamManager',
        'x-team-id': 'team-a',
      },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json()).toMatchObject({ status: 'revoked' });
    expect(mockService.revokeInvitation).toHaveBeenCalledWith(
      'org-1',
      'inv-1',
      expect.objectContaining({ authorizedTeamIds: ['team-a'] }),
    );
  });

  it('POST /invitations returns 400 Bad Request on invalid Zod payloads (FR-019-AC-2)', async () => {
    trace("FR-019-AC-2");
    const invalidPayloads = [
      {
        teamAssignments: [
          { teamId: 'team-a', role: 'TeamAdmin' },
          { teamId: 'team-a', role: 'RideLeader' },
        ],
      },
      {
        teamAssignments: Array.from({ length: 26 }, (_, i) => ({
          teamId: `t-${i}`,
          role: 'RideLeader',
        })),
      },
      { teamAssignments: [{ teamId: 'team-a', role: 'Athlete' }] },
      { orgRole: 'OrgAdmin', maxUses: 0 },
      { orgRole: 'OrgAdmin', expiresInDays: 91 },
      {
        teamId: 'team-a',
        role: 'RideLeader',
        teamAssignments: [{ teamId: 'team-b', role: 'RideLeader' }],
      },
      {},
    ];

    for (const payload of invalidPayloads) {
      const res = await app.inject({
        method: 'POST',
        url: '/invitations',
        headers: { 'x-organization-id': 'org-1', 'x-user-role': 'OrgAdmin' },
        payload,
      });
      expect(res.statusCode).toBe(400);
    }

    expect(mockService.createInvitation).not.toHaveBeenCalled();
  });

  it('allows hybrid OrgUser + TeamManager caller via TeamAuthorizationService', async () => {
    const teamAuthService = new TeamAuthorizationService({
      listByUser: vi.fn().mockResolvedValueOnce([
        {
          organizationId: 'org-1',
          userId: 'u-hybrid',
          teamId: 'team-a',
          role: 'TeamManager',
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

    const hybridApp = Fastify();
    await hybridApp.register(errorHandlerPlugin);
    await hybridApp.register(authPlugin, { teamAuthorizationService: teamAuthService });
    await hybridApp.register(onboardingRoutes, { teamAuthorizationService: teamAuthService });
    await hybridApp.ready();

    mockService.listInvitations.mockResolvedValueOnce([]);
    const res = await hybridApp.inject({
      method: 'GET',
      url: '/invitations',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-hybrid',
        'x-user-groups': 'OrgUser',
      },
    });
    expect(res.statusCode).toBe(200);
    await hybridApp.close();
  });

  it('POST /invitations/:id/resend enforces admin role and delegates to resendInvitationEmail (FR-024-AC-5)', async () => {
    trace("FR-024-AC-5");
    const denied = await app.inject({
      method: 'POST',
      url: '/invitations/inv-1/resend',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-role': 'RideLeader',
      },
    });
    expect(denied.statusCode).toBe(403);

    mockService.resendInvitationEmail.mockResolvedValueOnce({
      invitationId: 'inv-1',
      email: 'maya@example.com',
      emailSent: true,
      messageId: 'ses-msg-42',
    });

    const ok = await app.inject({
      method: 'POST',
      url: '/invitations/inv-1/resend',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-role': 'OrgAdmin',
      },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({
      invitationId: 'inv-1',
      email: 'maya@example.com',
      emailSent: true,
      messageId: 'ses-msg-42',
    });
    expect(mockService.resendInvitationEmail).toHaveBeenCalledWith(
      'org-1',
      'inv-1',
      expect.objectContaining({ orgRole: 'OrgAdmin' }),
    );
  });
});
