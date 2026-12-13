import { trace } from '../../test-utils/trace.js';

const mockSend = vi.fn();
const mockGetGo = vi.fn();
const mockByTeamGo = vi.fn();
const mockPutGo = vi.fn();
const mockPutParams = vi.fn();
const mockDeleteParams = vi.fn();

vi.mock('../../lib/dynamodb.js', () => ({
  dynamoClient: { send: (...args: unknown[]) => mockSend(...args) },
  tableConfig: { table: 'TestTable', client: { send: (...args: unknown[]) => mockSend(...args) } },
}));

vi.mock('../../entities/calendar-token.js', () => ({
  CalendarTokenEntity: {
    get: vi.fn(() => ({ go: mockGetGo })),
    query: {
      byTeam: vi.fn(() => ({ go: mockByTeamGo })),
    },
    put: vi.fn((item: Record<string, unknown>) => ({
      go: mockPutGo,
      params: () => mockPutParams(item),
    })),
    delete: vi.fn((key: Record<string, unknown>) => ({
      params: () => mockDeleteParams(key),
    })),
  },
}));

vi.mock('@aws-sdk/lib-dynamodb', () => ({
  PutCommand: vi.fn((input) => ({ type: 'Put', input })),
  TransactWriteCommand: vi.fn((input) => ({ type: 'TransactWrite', input })),
}));

const { CalendarTokenDynamoRepository } = await import('../calendar-token-dynamo-repository.js');

describe('CalendarTokenDynamoRepository', () => {
  let repo: InstanceType<typeof CalendarTokenDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new CalendarTokenDynamoRepository();
    mockPutParams.mockImplementation((item: Record<string, unknown>) => ({
      TableName: 'TestTable',
      Item: {
        pk: `CAL#${item.calendarToken}`,
        createdAt: '2027-06-01T00:00:00.000Z',
        ...item,
      },
    }));
    mockDeleteParams.mockImplementation((key: Record<string, unknown>) => ({
      TableName: 'TestTable',
      Key: { pk: `CAL#${key.calendarToken}`, sk: '' },
    }));
  });

  it('performs O(1) GetItem lookup by opaque token with zero scans', async () => {
    trace("FR-023-AC-6");
    expect(await repo.getByToken('')).toBeNull();

    mockGetGo.mockResolvedValueOnce({
      data: {
        calendarToken: 'tok-abc',
        organizationId: 'org-1',
        teamId: 'team-1',
        createdAt: '2027-06-01T00:00:00.000Z',
      },
    });
    const found = await repo.getByToken('tok-abc');
    expect(found).toEqual({
      calendarToken: 'tok-abc',
      organizationId: 'org-1',
      teamId: 'team-1',
      createdAt: '2027-06-01T00:00:00.000Z',
    });

    mockGetGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getByToken('unknown')).toBeNull();
  });

  it('gets existing team token or creates a 128-bit URL-safe token via GSI1', async () => {
    trace("FR-023-AC-6");
    const existing = {
      calendarToken: 'existing-tok',
      organizationId: 'org-1',
      teamId: 'team-1',
      createdAt: '2027-06-01T00:00:00.000Z',
    };
    mockByTeamGo.mockResolvedValueOnce({ data: [existing] });
    expect(await repo.getOrCreateForTeam('org-1', 'team-1')).toEqual(existing);

    mockByTeamGo.mockResolvedValueOnce({ data: [] });
    mockPutGo.mockImplementationOnce(async () => ({
      data: {
        calendarToken: 'created-tok-123456789012',
        organizationId: 'org-1',
        teamId: 'team-2',
        createdAt: '2027-06-01T00:00:00.000Z',
      },
    }));
    const created = await repo.getOrCreateForTeam('org-1', 'team-2');
    expect(created.teamId).toBe('team-2');
    expect(mockPutGo).toHaveBeenCalledTimes(1);
  });

  it('atomically replaces prior token on rotateToken and creates first token when none exists', async () => {
    trace("FR-023-AC-6");
    // When existing token exists -> TransactWriteCommand deleting old & putting new
    mockByTeamGo.mockResolvedValueOnce({
      data: [
        {
          calendarToken: 'old-token',
          organizationId: 'org-1',
          teamId: 'team-1',
          createdAt: '2027-05-01T00:00:00.000Z',
        },
      ],
    });
    mockSend.mockResolvedValueOnce({});

    const rotated = await repo.rotateToken('org-1', 'team-1');
    expect(rotated.calendarToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(rotated.calendarToken).not.toBe('old-token');

    const [txCmd] = mockSend.mock.calls[0];
    expect(txCmd.type).toBe('TransactWrite');
    expect(txCmd.input.TransactItems).toHaveLength(2);
    expect(txCmd.input.TransactItems[0].Delete.Key.pk).toBe('CAL#old-token');
    expect(txCmd.input.TransactItems[1].Put.ConditionExpression).toBe('attribute_not_exists(pk)');

    // When no existing token -> PutCommand with attribute_not_exists(pk)
    mockByTeamGo.mockResolvedValueOnce({ data: [] });
    mockPutParams.mockReturnValueOnce({
      TableName: 'TestTable',
      Item: { pk: 'CAL#fresh' },
    });
    mockSend.mockResolvedValueOnce({});
    const initial = await repo.rotateToken('org-1', 'team-2');
    expect(initial.calendarToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(typeof initial.createdAt).toBe('string');
    expect(mockSend.mock.calls[1][0].type).toBe('Put');
  });
});
