import { trace } from '../../test-utils/trace.js';

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { ChatChannelEntity } = await import('../chat-channel.js');
const { ChatMessageEntity } = await import('../chat-message.js');
const { ChatReportEntity } = await import('../chat-report.js');
const { ChatMuteBlockEntity } = await import('../chat-mute-block.js');
const { ChatReadCursorEntity } = await import('../chat-read-cursor.js');

describe('Chat DynamoDB ElectroDB entities', () => {
  it('defines ChatChannelEntity schema, keys, and timestamps', () => {
    trace("FR-027-AC-1");
    expect(ChatChannelEntity.schema.model.entity).toBe('chatChannel');
    expect(ChatChannelEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    expect(ChatChannelEntity.schema.indexes.primary.sk.composite).toEqual([
      'channelId',
    ]);

    const attrs = ChatChannelEntity.schema.attributes;
    expect(typeof (attrs.createdAt.default as () => string)()).toBe('string');
    expect(typeof (attrs.createdAt.set as () => string)()).toBe('string');
    expect(typeof (attrs.updatedAt.default as () => string)()).toBe('string');
    expect(typeof (attrs.updatedAt.set as () => string)()).toBe('string');
  });

  it('defines ChatMessageEntity primary + byParent GSI1 and immutable originalBody', () => {
    trace("FR-027-AC-3");
    expect(ChatMessageEntity.schema.model.entity).toBe('chatMessage');
    expect(ChatMessageEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'channelId',
    ]);
    expect(ChatMessageEntity.schema.indexes.primary.sk.composite).toEqual([
      'messageId',
    ]);
    expect(ChatMessageEntity.schema.indexes.byParent.index).toBe(
      'gsi1pk-gsi1sk-index',
    );
    expect(ChatMessageEntity.schema.indexes.byParent.pk.composite).toEqual([
      'organizationId',
      'channelId',
      'parentMessageId',
    ]);
    expect(ChatMessageEntity.schema.indexes.byParent.sk.composite).toEqual([
      'messageId',
    ]);

    const attrs = ChatMessageEntity.schema.attributes;
    expect(attrs.originalBody.readOnly).toBe(true);
    expect(typeof (attrs.createdAt.default as () => string)()).toBe('string');
    expect(typeof (attrs.createdAt.set as () => string)()).toBe('string');
    expect(typeof (attrs.updatedAt.default as () => string)()).toBe('string');
    expect(typeof (attrs.updatedAt.set as () => string)()).toBe('string');
  });

  it('defines ChatReportEntity, ChatMuteBlockEntity, and ChatReadCursorEntity schemas', () => {
    trace("FR-027-AC-4");
    expect(ChatReportEntity.schema.model.entity).toBe('chatReport');
    expect(ChatReportEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    expect(ChatReportEntity.schema.indexes.primary.sk.composite).toEqual([
      'reportId',
    ]);
    expect(
      typeof (ChatReportEntity.schema.attributes.createdAt.default as () => string)(),
    ).toBe('string');
    expect(
      typeof (ChatReportEntity.schema.attributes.createdAt.set as () => string)(),
    ).toBe('string');
    expect(
      typeof (ChatReportEntity.schema.attributes.updatedAt.default as () => string)(),
    ).toBe('string');
    expect(
      typeof (ChatReportEntity.schema.attributes.updatedAt.set as () => string)(),
    ).toBe('string');

    expect(ChatMuteBlockEntity.schema.model.entity).toBe('chatMuteBlock');
    expect(ChatMuteBlockEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'userId',
    ]);
    expect(ChatMuteBlockEntity.schema.indexes.primary.sk.composite).toEqual([
      'kind',
      'targetId',
    ]);
    expect(
      typeof (
        ChatMuteBlockEntity.schema.attributes.createdAt.default as () => string
      )(),
    ).toBe('string');
    expect(
      typeof (
        ChatMuteBlockEntity.schema.attributes.createdAt.set as () => string
      )(),
    ).toBe('string');

    expect(ChatReadCursorEntity.schema.model.entity).toBe('chatReadCursor');
    expect(ChatReadCursorEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'userId',
    ]);
    expect(ChatReadCursorEntity.schema.indexes.primary.sk.composite).toEqual([
      'channelId',
    ]);
    expect(
      typeof (
        ChatReadCursorEntity.schema.attributes.lastReadAt.default as () => string
      )(),
    ).toBe('string');
  });
});
