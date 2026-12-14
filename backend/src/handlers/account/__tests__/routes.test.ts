import Fastify from 'fastify';
import { AccountService } from '../../../application/account-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, { ConflictError } from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

vi.mock('../../../adapters/cognito-identity-adapter.js', () => ({
  CognitoIdentityAdapter: vi.fn(),
}));
vi.mock('../../../adapters/user-team-access-dynamo-repository.js', () => ({
  UserTeamAccessDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/coach-dynamo-repository.js', () => ({
  CoachDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: accountRoutes } = await import('../routes.js');

describe('Account routes (FR-025)', () => {
  let mockService: {
    deleteOwnAccount: ReturnType<typeof vi.fn>;
  };
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockService = {
      deleteOwnAccount: vi.fn().mockResolvedValue({ deleted: true }),
    };

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(accountRoutes, {
      service: mockService as unknown as AccountService,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('DELETE /me/account rejects missing/invalid confirmation with 400 and maps last-OrgAdmin ConflictError to 409', async () => {
    trace("FR-025-AC-1");

    const missingRes = await app.inject({
      method: 'DELETE',
      url: '/me/account',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-admin',
        'x-user-role': 'OrgAdmin',
      },
      payload: {},
    });
    expect(missingRes.statusCode).toBe(400);
    expect(mockService.deleteOwnAccount).not.toHaveBeenCalled();

    const wrongRes = await app.inject({
      method: 'DELETE',
      url: '/me/account',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-admin',
        'x-user-role': 'OrgAdmin',
      },
      payload: { confirmation: 'delete' },
    });
    expect(wrongRes.statusCode).toBe(400);
    expect(mockService.deleteOwnAccount).not.toHaveBeenCalled();

    mockService.deleteOwnAccount.mockRejectedValueOnce(
      new ConflictError(
        'You are the last OrgAdmin in this organization. Promote another OrgAdmin before deleting your account.',
      ),
    );
    const conflictRes = await app.inject({
      method: 'DELETE',
      url: '/me/account',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-admin',
        'x-user-role': 'OrgAdmin',
      },
      payload: { confirmation: 'DELETE' },
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json()).toMatchObject({
      error: 'ConflictError',
      statusCode: 409,
    });
  });

  it('DELETE /me/account deletes account with or without organizationId and returns 200 { deleted: true }', async () => {
    trace("FR-025-AC-2");

    const withOrgRes = await app.inject({
      method: 'DELETE',
      url: '/me/account',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-1',
        'x-cognito-username': 'google_u1',
        'x-user-email': 'coach@example.com',
        'x-user-role': 'RideLeader',
      },
      payload: { confirmation: 'DELETE' },
    });
    expect(withOrgRes.statusCode).toBe(200);
    expect(withOrgRes.json()).toEqual({ deleted: true });
    expect(mockService.deleteOwnAccount).toHaveBeenCalledWith({
      userId: 'u-1',
      username: 'google_u1',
      organizationId: 'org-1',
      email: 'coach@example.com',
    });

    // Users who have not yet joined an organization must also be able to delete their account
    const preOnboardingRes = await app.inject({
      method: 'DELETE',
      url: '/me/account',
      headers: {
        'x-user-id': 'u-no-org',
        'x-cognito-username': '',
        'x-user-email': '',
      },
      payload: { confirmation: 'DELETE' },
    });
    expect(preOnboardingRes.statusCode).toBe(200);
    expect(preOnboardingRes.json()).toEqual({ deleted: true });
    expect(mockService.deleteOwnAccount).toHaveBeenLastCalledWith({
      userId: 'u-no-org',
      username: 'u-no-org',
      organizationId: undefined,
      email: undefined,
    });
  });

  it('registers with default service factory when no service option is passed', async () => {
    const defaultApp = Fastify();
    await defaultApp.register(errorHandlerPlugin);
    await defaultApp.register(authPlugin);
    await defaultApp.register(accountRoutes);
    await defaultApp.ready();
    await defaultApp.close();
  });
});
