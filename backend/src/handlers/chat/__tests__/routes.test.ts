import Fastify from 'fastify';
import { trace } from '../../../test-utils/trace.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, {
  ForbiddenError,
  UnprocessableEntityError,
} from '../../../lib/errors.js';
import { SAFESPORT_SUPERVISION_ERROR_CODE } from '../../../domain/chat.js';

const mockService = {
  listChannels: vi.fn(),
  createChannel: vi.fn(),
  addChannelMember: vi.fn(),
  removeChannelMember: vi.fn(),
  createSupervisedThread: vi.fn(),
  listMessages: vi.fn(),
  postMessage: vi.fn(),
  listReplies: vi.fn(),
  deleteMessage: vi.fn(),
  reportMessage: vi.fn(),
  markChannelRead: vi.fn(),
  listReports: vi.fn(),
  resolveReport: vi.fn(),
  setChannelMute: vi.fn(),
  removeChannelMute: vi.fn(),
  listBlockedUsers: vi.fn(),
  blockUser: vi.fn(),
  unblockUser: vi.fn(),
};

vi.mock('../../../adapters/chat-dynamo-repository.js', () => ({
  ChatDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/guardian-link-dynamo-repository.js', () => ({
  GuardianLinkDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../application/chat-service.js', () => ({
  ChatService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: chatRoutes } = await import('../routes.js');

const managerHeaders = {
  'x-user-role': 'TeamManager',
  'x-organization-id': 'org-1',
  'x-user-id': 'mgr-1',
  'x-user-email': 'mgr@team.org',
  'x-team-id': 'team-1',
};

const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-organization-id': 'org-1',
  'x-user-id': 'rl-1',
  'x-user-email': 'rl@team.org',
  'x-team-id': 'team-1',
};

const parentHeaders = {
  'x-user-role': 'Parent',
  'x-organization-id': 'org-1',
  'x-user-id': 'parent-1',
  'x-user-email': 'parent@family.org',
  'x-team-id': 'team-1',
};

const otherTeamHeaders = {
  'x-user-role': 'Parent',
  'x-organization-id': 'org-1',
  'x-user-id': 'parent-2',
  'x-team-id': 'team-other',
};

describe('Chat routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(chatRoutes);
  });

  it('enforces team membership isolation on channels and allows coaches/parents appropriately', async () => {
    trace("FR-027-AC-1");
    mockService.listChannels.mockResolvedValue([
      { channelId: 'announcements', type: 'announcements', name: 'Announcements' },
      { channelId: 'general', type: 'general', name: 'General' },
    ]);

    const okRes = await app.inject({
      method: 'GET',
      url: '/teams/team-1/chat/channels',
      headers: parentHeaders,
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().items).toHaveLength(2);

    // Non-member of team-1 gets 403
    const forbiddenRes = await app.inject({
      method: 'GET',
      url: '/teams/team-1/chat/channels',
      headers: otherTeamHeaders,
    });
    expect(forbiddenRes.statusCode).toBe(403);

    // RideLeader can create a channel; Parent gets 403
    mockService.createChannel.mockResolvedValue({
      channelId: 'ch-1',
      type: 'ride_group',
      name: 'Varsity',
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/team-1/chat/channels',
          headers: rideLeaderHeaders,
          payload: { type: 'ride_group', name: 'Varsity' },
        })
      ).statusCode,
    ).toBe(201);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/team-1/chat/channels',
          headers: parentHeaders,
          payload: { type: 'ride_group', name: 'Varsity' },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('routes supervised-thread creation and surfaces 422 SAFESPORT_SUPERVISION_REQUIRED', async () => {
    trace("FR-027-AC-2");
    mockService.createSupervisedThread.mockResolvedValueOnce({
      channelId: 'sup-1',
      type: 'supervised',
      name: 'Supervised: Maya Lin',
    });
    const createdRes = await app.inject({
      method: 'POST',
      url: '/teams/team-1/chat/supervised-threads',
      headers: rideLeaderHeaders,
      payload: { athleteId: 'ath-1' },
    });
    expect(createdRes.statusCode).toBe(201);

    mockService.createSupervisedThread.mockRejectedValueOnce(
      new UnprocessableEntityError(
        'SafeSport supervision required',
        SAFESPORT_SUPERVISION_ERROR_CODE,
      ),
    );
    const rejectedRes = await app.inject({
      method: 'POST',
      url: '/teams/team-1/chat/supervised-threads',
      headers: rideLeaderHeaders,
      payload: { athleteId: 'ath-1' },
    });
    expect(rejectedRes.statusCode).toBe(422);
    expect(rejectedRes.json().code).toBe(SAFESPORT_SUPERVISION_ERROR_CODE);
  });

  it('routes channel member add/remove for coaches and blocks unauthorized roles or SafeSport violations', async () => {
    trace("FR-027-AC-2");
    mockService.addChannelMember.mockResolvedValueOnce({
      channelId: 'ch-1',
      type: 'ride_group',
      name: 'Varsity',
      participantUserIds: ['rl-1', 'rider-1'],
    });
    const addRes = await app.inject({
      method: 'POST',
      url: '/teams/team-1/chat/channels/ch-1/members',
      headers: rideLeaderHeaders,
      payload: { userId: '  rider-1  ' },
    });
    expect(addRes.statusCode).toBe(200);
    expect(mockService.addChannelMember).toHaveBeenCalledWith(
      'org-1',
      'team-1',
      'ch-1',
      'rl-1',
      'RideLeader',
      'rider-1',
    );

    // Invalid empty userId -> 400
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/team-1/chat/channels/ch-1/members',
          headers: rideLeaderHeaders,
          payload: { userId: '   ' },
        })
      ).statusCode,
    ).toBe(400);

    // Parent cannot add or remove channel members -> 403
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/team-1/chat/channels/ch-1/members',
          headers: parentHeaders,
          payload: { userId: 'rider-1' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/teams/team-1/chat/channels/ch-1/members/rider-1',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(403);

    // Coach removes member -> 200
    mockService.removeChannelMember.mockResolvedValueOnce({
      channelId: 'ch-1',
      type: 'ride_group',
      name: 'Varsity',
      participantUserIds: ['rl-1'],
    });
    const removeRes = await app.inject({
      method: 'DELETE',
      url: '/teams/team-1/chat/channels/ch-1/members/rider-1',
      headers: managerHeaders,
    });
    expect(removeRes.statusCode).toBe(200);
    expect(mockService.removeChannelMember).toHaveBeenCalledWith(
      'org-1',
      'team-1',
      'ch-1',
      'mgr-1',
      'TeamManager',
      'rider-1',
    );

    // SafeSport violation removing last guardian -> 422
    mockService.removeChannelMember.mockRejectedValueOnce(
      new UnprocessableEntityError(
        'SafeSport requires at least one linked parent/guardian',
        SAFESPORT_SUPERVISION_ERROR_CODE,
      ),
    );
    const blockedRemove = await app.inject({
      method: 'DELETE',
      url: '/teams/team-1/chat/channels/sup-1/members/parent-1',
      headers: rideLeaderHeaders,
    });
    expect(blockedRemove.statusCode).toBe(422);
    expect(blockedRemove.json().code).toBe(SAFESPORT_SUPERVISION_ERROR_CODE);
  });

  it('routes messages, replies, incremental sync, and read cursor updates', async () => {
    trace("FR-027-AC-3");
    mockService.listMessages.mockResolvedValue({
      items: [{ messageId: 'm1', body: 'Hello' }],
      latestMessageId: 'm1',
    });
    const listRes = await app.inject({
      method: 'GET',
      url: '/teams/team-1/chat/channels/general/messages?after=m0&limit=50',
      headers: parentHeaders,
    });
    expect(listRes.statusCode).toBe(200);
    expect(mockService.listMessages).toHaveBeenCalledWith(
      'org-1',
      'team-1',
      'general',
      'parent-1',
      'Parent',
      { after: 'm0', limit: 50 },
    );

    mockService.postMessage.mockResolvedValue({
      messageId: 'm2',
      body: 'Reply!',
      parentMessageId: 'm1',
    });
    const postRes = await app.inject({
      method: 'POST',
      url: '/teams/team-1/chat/channels/general/messages',
      headers: parentHeaders,
      payload: { body: 'Reply!', parentMessageId: 'm1' },
    });
    expect(postRes.statusCode).toBe(201);

    mockService.postMessage.mockRejectedValueOnce(
      new ForbiddenError('Only coaches may post top-level announcements'),
    );
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/team-1/chat/channels/announcements/messages',
          headers: parentHeaders,
          payload: { body: 'Top-level blocked' },
        })
      ).statusCode,
    ).toBe(403);

    mockService.listReplies.mockResolvedValue({
      parent: { messageId: 'm1' },
      items: [{ messageId: 'm2' }],
    });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/team-1/chat/channels/general/messages/m1/replies',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.markChannelRead.mockResolvedValue({
      channelId: 'general',
      lastReadMessageId: 'm2',
    });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-1/chat/channels/general/read',
          headers: parentHeaders,
          payload: { lastReadMessageId: 'm2' },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('routes delete, report, moderation queue, mutes, and blocks', async () => {
    trace("FR-027-AC-4");
    mockService.deleteMessage.mockResolvedValue({
      messageId: 'm1',
      body: '[Message removed]',
      isDeleted: true,
    });
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/teams/team-1/chat/channels/general/messages/m1',
          headers: managerHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.reportMessage.mockResolvedValue({
      reportId: 'rep-1',
      status: 'open',
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/team-1/chat/channels/general/messages/m1/report',
          headers: parentHeaders,
          payload: { reason: 'Abusive message' },
        })
      ).statusCode,
    ).toBe(201);

    mockService.listReports.mockResolvedValue([{ reportId: 'rep-1' }]);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/team-1/chat/reports?status=open',
          headers: managerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/team-1/chat/reports',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.resolveReport.mockResolvedValue({
      reportId: 'rep-1',
      status: 'reviewed',
    });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-1/chat/reports/rep-1',
          headers: managerHeaders,
          payload: { status: 'reviewed' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-1/chat/reports/rep-1',
          headers: rideLeaderHeaders,
          payload: { status: 'dismissed' },
        })
      ).statusCode,
    ).toBe(403);

    mockService.setChannelMute.mockResolvedValue({
      kind: 'mute_channel',
      targetId: 'general',
    });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/me/chat-mutes/general',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.removeChannelMute.mockResolvedValue(undefined);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/me/chat-mutes/general',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(204);

    mockService.listBlockedUsers.mockResolvedValue([
      { kind: 'block_user', targetId: 'bad-user' },
    ]);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/me/chat-blocks',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.blockUser.mockResolvedValue({
      kind: 'block_user',
      targetId: 'bad-user',
    });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/me/chat-blocks/bad-user',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.unblockUser.mockResolvedValue(undefined);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/me/chat-blocks/bad-user',
          headers: parentHeaders,
        })
      ).statusCode,
    ).toBe(204);
  });
});
