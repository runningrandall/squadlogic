import Fastify from 'fastify';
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
vi.mock('../../../adapters/cognito-identity-adapter.js', () => ({
  CognitoIdentityAdapter: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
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

  it('POST /onboarding/join joins an organization via code', async () => {
    mockService.acceptInvitation.mockResolvedValueOnce({
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      role: 'RideLeader',
    });

    const res = await app.inject({
      method: 'POST',
      url: '/onboarding/join',
      headers: { 'x-user-id': 'u-2', 'x-user-email': 'rl@example.com' },
      payload: { code: 'LEHI-4K9M' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ organizationId: 'org-1', role: 'RideLeader' });
  });

  it('GET/POST/DELETE /invitations require org context and admin role', async () => {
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

    mockService.listInvitations.mockResolvedValueOnce([{ invitationId: 'inv-1' }]);
    const listRes = await app.inject({
      method: 'GET',
      url: '/invitations',
      headers: { 'x-organization-id': 'org-1', 'x-user-role': 'OrgAdmin' },
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toEqual({ items: [{ invitationId: 'inv-1' }] });

    mockService.createInvitation.mockResolvedValueOnce({
      invitationId: 'inv-1',
      code: 'ABCD-1234',
    });
    const createRes = await app.inject({
      method: 'POST',
      url: '/invitations',
      headers: { 'x-organization-id': 'org-1', 'x-user-role': 'OrgAdmin' },
      payload: { email: 'coach@example.com', role: 'RideLeader' },
    });
    expect(createRes.statusCode).toBe(201);

    mockService.revokeInvitation.mockResolvedValueOnce({
      invitationId: 'inv-1',
      status: 'revoked',
    });
    const deleteRes = await app.inject({
      method: 'DELETE',
      url: '/invitations/inv-1',
      headers: { 'x-organization-id': 'org-1', 'x-user-role': 'OrgAdmin' },
    });
    expect(deleteRes.statusCode).toBe(200);
    expect(deleteRes.json()).toMatchObject({ status: 'revoked' });
  });
});
