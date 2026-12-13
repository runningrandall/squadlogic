import Fastify from 'fastify';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, { NotFoundError } from '../../../lib/errors.js';

const mockService = {
  getTeamChecklist: vi.fn(),
};

vi.mock('../../../adapters/team-dynamo-repository.js', () => ({
  TeamDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/coach-dynamo-repository.js', () => ({
  CoachDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/invitation-dynamo-repository.js', () => ({
  InvitationDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-dynamo-repository.js', () => ({
  GroupDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/practice-event-dynamo-repository.js', () => ({
  PracticeEventDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/secrets-manager-org-secrets-adapter.js', () => ({
  SecretsManagerOrgSecretsAdapter: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/setup-checklist-service.js', () => ({
  SetupChecklistService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { default: setupChecklistRoutes } = await import('../routes.js');

const orgAdminHeaders = {
  'x-user-role': 'OrgAdmin',
  'x-organization-id': 'org-1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-organization-id': 'org-1',
  'x-team-id': 'team-1',
};

describe('SetupChecklist routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(setupChecklistRoutes);
  });

  it('returns the setup checklist for authenticated org users', async () => {
    const sampleChecklist = {
      teamId: 'team-1',
      teamName: 'Lehi High Pioneers',
      completedRequiredCount: 2,
      totalRequiredCount: 5,
      completedOptionalCount: 0,
      totalOptionalCount: 1,
      percentComplete: 40,
      isComplete: false,
      estimatedMinutesRemaining: 3,
      steps: [],
    };
    mockService.getTeamChecklist.mockResolvedValue(sampleChecklist);

    const adminRes = await app.inject({
      method: 'GET',
      url: '/teams/team-1/setup-checklist',
      headers: orgAdminHeaders,
    });
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.json()).toEqual(sampleChecklist);
    expect(mockService.getTeamChecklist).toHaveBeenCalledWith('org-1', 'team-1');

    const leaderRes = await app.inject({
      method: 'GET',
      url: '/teams/team-1/setup-checklist',
      headers: rideLeaderHeaders,
    });
    expect(leaderRes.statusCode).toBe(200);
  });

  it('rejects requests without organization context', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/teams/team-1/setup-checklist',
      headers: { 'x-user-role': 'OrgAdmin' },
    });
    expect(res.statusCode).toBe(403);
    expect(mockService.getTeamChecklist).not.toHaveBeenCalled();
  });

  it('returns 404 when the requested team is not found in the organization', async () => {
    mockService.getTeamChecklist.mockRejectedValue(
      new NotFoundError('Team team-missing not found'),
    );

    const res = await app.inject({
      method: 'GET',
      url: '/teams/team-missing/setup-checklist',
      headers: orgAdminHeaders,
    });
    expect(res.statusCode).toBe(404);
  });
});
