import { trace } from '../../test-utils/trace.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));
const mockAdd = vi.fn(() => ({ go: mockGo }));
const mockGt = vi.fn(() => ({ go: mockGo }));

const mockChannelPrimary = vi.fn(() => ({ go: mockGo }));
const mockMessagePrimary = vi.fn(() => ({ go: mockGo, gt: mockGt }));
const mockMessageByParent = vi.fn(() => ({ go: mockGo }));
const mockReportPrimary = vi.fn(() => ({ go: mockGo }));
const mockMuteBlockPrimary = vi.fn(() => ({ go: mockGo }));
const mockCursorPrimary = vi.fn(() => ({ go: mockGo }));

vi.mock('../../entities/chat-channel.js', () => ({
  ChatChannelEntity: {
    get: vi.fn(() => ({ go: mockGo })),
    put: vi.fn(() => ({ go: mockGo })),
    patch: vi.fn(() => ({ set: mockSet })),
    query: { primary: mockChannelPrimary },
  },
}));

vi.mock('../../entities/chat-message.js', () => ({
  ChatMessageEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    patch: vi.fn(() => ({ set: mockSet, add: mockAdd })),
    query: { primary: mockMessagePrimary, byParent: mockMessageByParent },
  },
}));

vi.mock('../../entities/chat-report.js', () => ({
  ChatReportEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    patch: vi.fn(() => ({ set: mockSet })),
    query: { primary: mockReportPrimary },
  },
}));

vi.mock('../../entities/chat-mute-block.js', () => ({
  ChatMuteBlockEntity: {
    put: vi.fn(() => ({ go: mockGo })),
    delete: vi.fn(() => ({ go: mockGo })),
    query: { primary: mockMuteBlockPrimary },
  },
}));

vi.mock('../../entities/chat-read-cursor.js', () => ({
  ChatReadCursorEntity: {
    put: vi.fn(() => ({ go: mockGo })),
    query: { primary: mockCursorPrimary },
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { ChatDynamoRepository } = await import('../chat-dynamo-repository.js');
const { ChatChannelEntity } = await import('../../entities/chat-channel.js');
const { ChatMessageEntity } = await import('../../entities/chat-message.js');
const { ChatReportEntity } = await import('../../entities/chat-report.js');
const { ChatMuteBlockEntity } = await import(
  '../../entities/chat-mute-block.js'
);
const { ChatReadCursorEntity } = await import(
  '../../entities/chat-read-cursor.js'
);

const sampleChannel = {
  organizationId: 'org-1',
  teamId: 'team-1',
  channelId: 'general',
  type: 'general' as const,
  name: 'General',
  createdByUserId: 'system',
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

const sampleMessage = {
  organizationId: 'org-1',
  channelId: 'general',
  messageId: '0000000100-abcd1234',
  teamId: 'team-1',
  authorUserId: 'u-1',
  authorName: 'coach@team.org',
  authorRole: 'TeamAdmin',
  body: 'Hello team!',
  originalBody: 'Hello team!',
  replyCount: 0,
  reportedCount: 0,
  createdAt: '2026-12-14T00:01:00.000Z',
  updatedAt: '2026-12-14T00:01:00.000Z',
};

const sampleReport = {
  organizationId: 'org-1',
  teamId: 'team-1',
  reportId: 'rep-1',
  channelId: 'general',
  messageId: '0000000100-abcd1234',
  reporterUserId: 'parent-1',
  reason: 'Inappropriate language',
  status: 'open' as const,
  createdAt: '2026-12-14T00:02:00.000Z',
  updatedAt: '2026-12-14T00:02:00.000Z',
};

describe('ChatDynamoRepository', () => {
  let repo: InstanceType<typeof ChatDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new ChatDynamoRepository();
  });

  it('handles channel get, put (with optional fields), list, and lastMessageAt updates', async () => {
    trace("FR-027-AC-1");
    mockGo.mockResolvedValueOnce({ data: sampleChannel });
    expect(await repo.getChannel('org-1', 'team-1', 'general')).toEqual(
      sampleChannel,
    );

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getChannel('org-1', 'team-1', 'missing')).toBeNull();

    const fullChannel = {
      ...sampleChannel,
      channelId: 'sup-1',
      type: 'supervised' as const,
      description: 'SafeSport thread',
      groupId: 'grp-1',
      athleteId: 'ath-1',
      participantUserIds: ['coach-1', 'parent-1', 'ath-u1'],
      lastMessageAt: '2026-12-14T01:00:00.000Z',
    };
    mockGo.mockResolvedValueOnce({ data: fullChannel });
    expect(await repo.putChannel(fullChannel)).toEqual(fullChannel);
    expect(ChatChannelEntity.put).toHaveBeenCalledWith(
      expect.objectContaining({
        channelId: 'sup-1',
        description: 'SafeSport thread',
        groupId: 'grp-1',
        athleteId: 'ath-1',
        participantUserIds: ['coach-1', 'parent-1', 'ath-u1'],
        lastMessageAt: '2026-12-14T01:00:00.000Z',
      }),
    );

    mockGo.mockResolvedValueOnce({ data: [sampleChannel] });
    expect(await repo.listChannelsByTeam('org-1', 'team-1')).toEqual([
      sampleChannel,
    ]);
    expect(mockChannelPrimary).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-1',
    });

    mockGo.mockResolvedValueOnce({});
    await repo.updateChannelLastMessageAt(
      'org-1',
      'team-1',
      'general',
      '2026-12-14T01:05:00.000Z',
    );
    expect(ChatChannelEntity.patch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-1',
      channelId: 'general',
    });
    expect(mockSet).toHaveBeenCalledWith({
      lastMessageAt: '2026-12-14T01:05:00.000Z',
    });

    // updateChannelParticipants: success, null data, conditional errors, and unexpected error rethrow
    const updatedChannel = {
      ...sampleChannel,
      channelId: 'rg-1',
      type: 'ride_group' as const,
      participantUserIds: ['coach-1', 'rider-1'],
    };
    mockGo.mockResolvedValueOnce({ data: updatedChannel });
    expect(
      await repo.updateChannelParticipants('org-1', 'team-1', 'rg-1', [
        'coach-1',
        'rider-1',
      ]),
    ).toEqual(updatedChannel);
    expect(ChatChannelEntity.patch).toHaveBeenLastCalledWith({
      organizationId: 'org-1',
      teamId: 'team-1',
      channelId: 'rg-1',
    });
    expect(mockSet).toHaveBeenLastCalledWith({
      participantUserIds: ['coach-1', 'rider-1'],
      updatedAt: expect.any(String),
    });
    expect(mockGo).toHaveBeenLastCalledWith({ response: 'all_new' });

    mockGo.mockResolvedValueOnce({ data: null });
    expect(
      await repo.updateChannelParticipants('org-1', 'team-1', 'missing', []),
    ).toBeNull();

    const conditionalErr = Object.assign(new Error('Condition failed'), {
      name: 'ConditionalCheckFailedException',
    });
    mockGo.mockRejectedValueOnce(conditionalErr);
    expect(
      await repo.updateChannelParticipants('org-1', 'team-1', 'missing', []),
    ).toBeNull();

    const wrappedConditionalErr = Object.assign(new Error('ElectroError'), {
      cause: { name: 'ConditionalCheckFailedException' },
    });
    mockGo.mockRejectedValueOnce(wrappedConditionalErr);
    expect(
      await repo.updateChannelParticipants('org-1', 'team-1', 'missing', []),
    ).toBeNull();

    mockGo.mockRejectedValueOnce(new Error('DynamoDB throttled'));
    await expect(
      repo.updateChannelParticipants('org-1', 'team-1', 'rg-1', ['coach-1']),
    ).rejects.toThrow('DynamoDB throttled');
  });

  it('handles message create, get, list (with and without after), replies, counters, and soft delete', async () => {
    trace("FR-027-AC-3");
    mockGo.mockResolvedValueOnce({ data: sampleMessage });
    expect(
      await repo.createMessage({
        organizationId: 'org-1',
        channelId: 'general',
        messageId: sampleMessage.messageId,
        teamId: 'team-1',
        parentMessageId: 'parent-msg',
        authorUserId: 'u-1',
        authorName: 'coach@team.org',
        authorRole: 'TeamAdmin',
        body: 'Hello team!',
        originalBody: 'Hello team!',
      }),
    ).toEqual(sampleMessage);
    expect(ChatMessageEntity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        parentMessageId: 'parent-msg',
        originalBody: 'Hello team!',
        replyCount: 0,
        reportedCount: 0,
      }),
    );

    mockGo.mockResolvedValueOnce({ data: sampleMessage });
    expect(
      await repo.getMessage('org-1', 'general', sampleMessage.messageId),
    ).toEqual(sampleMessage);
    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getMessage('org-1', 'general', 'missing')).toBeNull();

    // Without after cursor
    mockGo.mockResolvedValueOnce({ data: [sampleMessage] });
    expect(await repo.listMessagesByChannel('org-1', 'general')).toEqual([
      sampleMessage,
    ]);
    expect(mockGt).not.toHaveBeenCalled();

    // With after cursor
    mockGo.mockResolvedValueOnce({ data: [sampleMessage] });
    expect(
      await repo.listMessagesByChannel('org-1', 'general', {
        after: '0000000099-00000000',
      }),
    ).toEqual([sampleMessage]);
    expect(mockGt).toHaveBeenCalledWith({ messageId: '0000000099-00000000' });

    // Replies via GSI1
    mockGo.mockResolvedValueOnce({ data: [sampleMessage] });
    expect(
      await repo.listReplies('org-1', 'general', 'parent-msg'),
    ).toEqual([sampleMessage]);
    expect(mockMessageByParent).toHaveBeenCalledWith({
      organizationId: 'org-1',
      channelId: 'general',
      parentMessageId: 'parent-msg',
    });

    // Counters
    mockGo.mockResolvedValueOnce({});
    await repo.incrementReplyCount('org-1', 'general', sampleMessage.messageId);
    expect(mockAdd).toHaveBeenCalledWith({ replyCount: 1 });

    mockGo.mockResolvedValueOnce({});
    await repo.incrementReportedCount(
      'org-1',
      'general',
      sampleMessage.messageId,
    );
    expect(mockAdd).toHaveBeenCalledWith({ reportedCount: 1 });

    // Soft delete preserves originalBody
    const deletedMsg = {
      ...sampleMessage,
      deletedAt: '2026-12-14T02:00:00.000Z',
      deletedByUserId: 'admin-1',
    };
    mockGo.mockResolvedValueOnce({ data: deletedMsg });
    expect(
      await repo.softDeleteMessage(
        'org-1',
        'general',
        sampleMessage.messageId,
        'admin-1',
        '2026-12-14T02:00:00.000Z',
      ),
    ).toEqual(deletedMsg);
    expect(mockSet).toHaveBeenLastCalledWith({
      deletedAt: '2026-12-14T02:00:00.000Z',
      deletedByUserId: 'admin-1',
    });

    mockGo.mockResolvedValueOnce({ data: null });
    expect(
      await repo.softDeleteMessage(
        'org-1',
        'general',
        'missing',
        'admin-1',
        '2026-12-14T02:00:00.000Z',
      ),
    ).toBeNull();
  });

  it('handles reports, mute/block records, and read cursors', async () => {
    trace("FR-027-AC-4");
    mockGo.mockResolvedValueOnce({ data: sampleReport });
    expect(
      await repo.createReport({
        organizationId: 'org-1',
        teamId: 'team-1',
        reportId: 'rep-1',
        channelId: 'general',
        messageId: sampleMessage.messageId,
        reporterUserId: 'parent-1',
        reason: 'Inappropriate language',
      }),
    ).toEqual(sampleReport);
    expect(ChatReportEntity.create).toHaveBeenCalled();

    mockGo.mockResolvedValueOnce({ data: sampleReport });
    expect(await repo.getReport('org-1', 'team-1', 'rep-1')).toEqual(
      sampleReport,
    );
    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getReport('org-1', 'team-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [sampleReport] });
    expect(await repo.listReportsByTeam('org-1', 'team-1')).toEqual([
      sampleReport,
    ]);
    expect(mockReportPrimary).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-1',
    });

    const reviewed = { ...sampleReport, status: 'reviewed' as const };
    mockGo.mockResolvedValueOnce({ data: reviewed });
    expect(
      await repo.updateReportStatus(
        'org-1',
        'team-1',
        'rep-1',
        'reviewed',
        'admin-1',
        '2026-12-14T03:00:00.000Z',
      ),
    ).toEqual(reviewed);
    mockGo.mockResolvedValueOnce({ data: null });
    expect(
      await repo.updateReportStatus(
        'org-1',
        'team-1',
        'missing',
        'dismissed',
        'admin-1',
        '2026-12-14T03:00:00.000Z',
      ),
    ).toBeNull();

    // Mute/Block
    const muteRecord = {
      organizationId: 'org-1',
      userId: 'u-1',
      kind: 'mute_channel' as const,
      targetId: 'general',
      createdAt: '2026-12-14T00:00:00.000Z',
    };
    mockGo.mockResolvedValueOnce({ data: muteRecord });
    expect(
      await repo.putMuteBlock({
        organizationId: 'org-1',
        userId: 'u-1',
        kind: 'mute_channel',
        targetId: 'general',
      }),
    ).toEqual(muteRecord);
    expect(ChatMuteBlockEntity.put).toHaveBeenCalled();

    mockGo.mockResolvedValueOnce({});
    await repo.deleteMuteBlock('org-1', 'u-1', 'mute_channel', 'general');
    expect(ChatMuteBlockEntity.delete).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'u-1',
      kind: 'mute_channel',
      targetId: 'general',
    });

    mockGo.mockResolvedValueOnce({ data: [muteRecord] });
    expect(await repo.listMuteBlocksByUser('org-1', 'u-1')).toEqual([
      muteRecord,
    ]);
    expect(mockMuteBlockPrimary).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'u-1',
    });

    mockGo.mockResolvedValueOnce({ data: [muteRecord] });
    expect(
      await repo.listMuteBlocksByUser('org-1', 'u-1', 'block_user'),
    ).toEqual([muteRecord]);
    expect(mockMuteBlockPrimary).toHaveBeenLastCalledWith({
      organizationId: 'org-1',
      userId: 'u-1',
      kind: 'block_user',
    });

    // Read cursors
    const cursor = {
      organizationId: 'org-1',
      userId: 'u-1',
      channelId: 'general',
      lastReadAt: '2026-12-14T00:05:00.000Z',
      lastReadMessageId: sampleMessage.messageId,
    };
    mockGo.mockResolvedValueOnce({ data: cursor });
    expect(await repo.putReadCursor(cursor)).toEqual(cursor);
    expect(ChatReadCursorEntity.put).toHaveBeenCalledWith(cursor);

    mockGo.mockResolvedValueOnce({ data: [cursor] });
    expect(await repo.listReadCursorsByUser('org-1', 'u-1')).toEqual([cursor]);
    expect(mockCursorPrimary).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'u-1',
    });
  });
});
