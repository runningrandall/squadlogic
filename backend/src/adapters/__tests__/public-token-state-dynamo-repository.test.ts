import { trace } from '../../test-utils/trace.js';

const mockSend = vi.fn();
const mockTokenGetGo = vi.fn();
const mockTokenPutGo = vi.fn();
const mockTokenPutParams = vi.fn();
const mockGoalPutParams = vi.fn();

vi.mock('../../lib/dynamodb.js', () => ({
  dynamoClient: { send: (...args: unknown[]) => mockSend(...args) },
  tableConfig: { table: 'TestTable', client: { send: (...args: unknown[]) => mockSend(...args) } },
}));

vi.mock('../../entities/public-token-state.js', () => ({
  PublicTokenStateEntity: {
    get: vi.fn(() => ({ go: mockTokenGetGo })),
    put: vi.fn((item: Record<string, unknown>) => ({
      go: mockTokenPutGo,
      params: () => mockTokenPutParams(item),
    })),
  },
}));

vi.mock('../../entities/athlete-goal.js', () => ({
  AthleteGoalEntity: {
    put: vi.fn((item: Record<string, unknown>) => ({
      params: () => mockGoalPutParams(item),
    })),
  },
}));

vi.mock('@aws-sdk/lib-dynamodb', () => ({
  PutCommand: vi.fn((input) => ({ type: 'Put', input })),
  TransactWriteCommand: vi.fn((input) => ({ type: 'TransactWrite', input })),
}));

class ConditionalCheckFailedException extends Error {
  name = 'ConditionalCheckFailedException';
}
class TransactionCanceledException extends Error {
  name = 'TransactionCanceledException';
}

vi.mock('@aws-sdk/client-dynamodb', () => ({
  ConditionalCheckFailedException,
  TransactionCanceledException,
}));

const {
  PublicTokenStateDynamoRepository,
  buildJtiStateKey,
  buildRevokedBeforeStateKey,
} = await import('../public-token-state-dynamo-repository.js');
const { ConflictError } = await import('../../lib/errors.js');

const sampleGoalInput = {
  organizationId: 'org-1',
  seasonYear: 2027,
  athleteId: 'ath-1',
  teamId: 'team-1',
  primaryFocus: 'finish_races' as const,
  categoryTier: 'freshman_jvb' as const,
  targetEventName: 'State Champs',
  targetEventDate: '2027-10-20',
  committedDaysPerWeek: 3,
  committedHoursPerWeek: 4,
  riderStatement: 'Finish every race!',
  skillGoal: 'Cornering',
  coachNotes: 'Keep steady',
  status: 'pending_review' as const,
  submittedBy: 'athlete' as const,
  targetWeeklyHours: 4,
  targetWeeklyMiles: 25,
  targetWeeklyElevationFeet: 2000,
  targetPeakCtl: 30,
  baseline: null,
};

describe('PublicTokenStateDynamoRepository', () => {
  let repo: InstanceType<typeof PublicTokenStateDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new PublicTokenStateDynamoRepository();
    mockTokenPutParams.mockImplementation((item: Record<string, unknown>) => ({
      TableName: 'TestTable',
      Item: { pk: `ORG#${item.organizationId}`, sk: `STATE#${item.stateKey}`, ...item },
    }));
    mockGoalPutParams.mockImplementation((item: Record<string, unknown>) => ({
      TableName: 'TestTable',
      Item: {
        pk: `ORG#${item.organizationId}`,
        sk: `GOAL#${item.athleteId}`,
        createdAt: '2027-06-01T00:00:00.000Z',
        updatedAt: '2027-06-01T00:00:00.000Z',
        ...item,
      },
    }));
  });

  it('builds deterministic state keys and fetches JTI + athlete revokedBefore state', async () => {
    expect(buildJtiStateKey('strava_connect', 'j1')).toBe('strava_connect#j1');
    expect(buildRevokedBeforeStateKey('goal_intake', 'ath-1')).toBe(
      'REVOKED_BEFORE#goal_intake#ath-1',
    );

    mockTokenGetGo
      .mockResolvedValueOnce({ data: { status: 'consumed', ttl: 1000 } })
      .mockResolvedValueOnce({ data: { status: 'revoked', revokedBefore: 900, ttl: 1000 } });

    const withAthlete = await repo.getTokenState('org-1', 'strava_connect', 'j1', 'ath-1');
    expect(withAthlete.jtiState?.status).toBe('consumed');
    expect(withAthlete.revokedBefore).toBe(900);

    mockTokenGetGo.mockResolvedValueOnce({ data: null });
    const withoutAthlete = await repo.getTokenState('org-1', 'goal_intake', 'j2');
    expect(withoutAthlete).toEqual({ jtiState: null, revokedBefore: null });
  });

  it('atomically consumes a JTI once with attribute_not_exists(pk) + TTL and rejects replays with 409', async () => {
    trace("FR-023-AC-2");
    mockSend.mockResolvedValueOnce({});
    await repo.consumeOnce({
      organizationId: 'org-1',
      tokenKind: 'strava_connect',
      jti: 'jti-1',
      athleteId: 'ath-1',
      ttl: 1700086400,
    });

    const [putCmd] = mockSend.mock.calls[0];
    expect(putCmd.type).toBe('Put');
    expect(putCmd.input.ConditionExpression).toBe('attribute_not_exists(pk)');
    expect(putCmd.input.Item.ttl).toBe(1700086400);
    expect(putCmd.input.Item.status).toBe('consumed');

    // Replay throws ConflictError (instanceof ConditionalCheckFailedException)
    mockSend.mockRejectedValueOnce(new ConditionalCheckFailedException());
    await expect(
      repo.consumeOnce({
        organizationId: 'org-1',
        tokenKind: 'strava_connect',
        jti: 'jti-1',
        athleteId: 'ath-1',
        ttl: 1700086400,
      }),
    ).rejects.toThrow(ConflictError);

    // Name-matched ConditionalCheckFailedException also maps to ConflictError
    mockSend.mockRejectedValueOnce({ name: 'ConditionalCheckFailedException' });
    await expect(
      repo.consumeOnce({
        organizationId: 'org-1',
        tokenKind: 'strava_connect',
        jti: 'jti-1',
        athleteId: 'ath-1',
        ttl: 1700086400,
      }),
    ).rejects.toThrow(ConflictError);

    // Unexpected error rethrown
    mockSend.mockRejectedValueOnce(new Error('Dynamo unavailable'));
    await expect(
      repo.consumeOnce({
        organizationId: 'org-1',
        tokenKind: 'strava_connect',
        jti: 'jti-2',
        athleteId: 'ath-1',
        ttl: 1700086400,
      }),
    ).rejects.toThrow('Dynamo unavailable');
  });

  it('revokes individual JTI and per-athlete revokedBefore watermarks with TTL', async () => {
    trace("FR-023-AC-3");
    mockTokenPutGo.mockResolvedValue({});

    await repo.revokeJti({
      organizationId: 'org-1',
      tokenKind: 'goal_intake',
      jti: 'jti-9',
      athleteId: 'ath-1',
      ttl: 1700500000,
    });
    await repo.revokeJti({
      organizationId: 'org-1',
      tokenKind: 'strava_connect',
      jti: 'jti-10',
      ttl: 1700500000,
    });
    await repo.revokeAthleteTokens({
      organizationId: 'org-1',
      tokenKind: 'goal_intake',
      athleteId: 'ath-1',
      revokedBefore: 1700000000,
      ttl: 1700500000,
    });

    expect(mockTokenPutGo).toHaveBeenCalledTimes(3);
  });

  it('commits goal intake + consumed token state atomically via TransactWriteItems and maps conflicts to 409', async () => {
    trace("FR-023-AC-3");
    mockSend.mockResolvedValueOnce({});

    const saved = await repo.consumeGoalTokenAndSave({
      organizationId: 'org-1',
      jti: 'jti-goal-1',
      athleteId: 'ath-1',
      ttl: 1701296000,
      goal: sampleGoalInput,
    });

    expect(saved.riderStatement).toBe('Finish every race!');
    expect(saved.createdAt).toBe('2027-06-01T00:00:00.000Z');
    const [txCmd] = mockSend.mock.calls[0];
    expect(txCmd.type).toBe('TransactWrite');
    expect(txCmd.input.TransactItems).toHaveLength(2);
    expect(txCmd.input.TransactItems[0].Put.ConditionExpression).toBe('attribute_not_exists(pk)');
    expect(txCmd.input.TransactItems[0].Put.Item.ttl).toBe(1701296000);

    // Minimal optional fields + fallback timestamps when item omits createdAt/updatedAt
    mockGoalPutParams.mockReturnValueOnce({
      TableName: 'TestTable',
      Item: { pk: 'ORG#org-1', sk: 'GOAL#ath-1' },
    });
    mockSend.mockResolvedValueOnce({});
    const savedMin = await repo.consumeGoalTokenAndSave({
      organizationId: 'org-1',
      jti: 'jti-goal-2',
      athleteId: 'ath-1',
      ttl: 1701296000,
      goal: {
        ...sampleGoalInput,
        targetEventName: null,
        targetEventDate: null,
        skillGoal: null,
        coachNotes: null,
        targetWeeklyHours: null,
        targetWeeklyMiles: null,
        targetWeeklyElevationFeet: null,
        targetPeakCtl: null,
        baseline: {
          capturedAt: '2027-06-01T00:00:00Z',
          startingCtl: 10,
          baselineWeeklyHours: 2,
          baselineWeeklyMiles: 10,
          baselineWeeklyElevationFeet: 500,
          baselineTimeTrialSeconds: null,
          baselineSkillAverage: null,
        },
      },
    });
    expect(typeof savedMin.createdAt).toBe('string');

    // TransactionCanceledException -> ConflictError
    mockSend.mockRejectedValueOnce(new TransactionCanceledException());
    await expect(
      repo.consumeGoalTokenAndSave({
        organizationId: 'org-1',
        jti: 'jti-goal-1',
        athleteId: 'ath-1',
        ttl: 1701296000,
        goal: sampleGoalInput,
      }),
    ).rejects.toThrow(ConflictError);

    // Name-matched TransactionCanceledException -> ConflictError
    mockSend.mockRejectedValueOnce({ name: 'TransactionCanceledException' });
    await expect(
      repo.consumeGoalTokenAndSave({
        organizationId: 'org-1',
        jti: 'jti-goal-1',
        athleteId: 'ath-1',
        ttl: 1701296000,
        goal: sampleGoalInput,
      }),
    ).rejects.toThrow(ConflictError);

    // Unrelated error rethrown
    mockSend.mockRejectedValueOnce(new Error('Internal failure'));
    await expect(
      repo.consumeGoalTokenAndSave({
        organizationId: 'org-1',
        jti: 'jti-goal-3',
        athleteId: 'ath-1',
        ttl: 1701296000,
        goal: sampleGoalInput,
      }),
    ).rejects.toThrow('Internal failure');
  });
});
