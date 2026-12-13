import { describe, it, expect, vi, beforeEach } from 'vitest';
import { trace } from '../../test-utils/trace.js';

const mockSend = vi.fn();
vi.mock('../../lib/dynamodb.js', () => ({
  dynamoClient: { send: (...args: unknown[]) => mockSend(...args) },
  TABLE_NAME: 'TestTable',
}));
vi.mock('@aws-sdk/lib-dynamodb', () => ({
  UpdateCommand: vi.fn((input) => ({ type: 'Update', input })),
}));

class ConditionalCheckFailedException extends Error {
  name = 'ConditionalCheckFailedException';
}
vi.mock('@aws-sdk/client-dynamodb', () => ({ ConditionalCheckFailedException }));

const { DynamoRateLimiterAdapter } = await import('../dynamo-rate-limiter-adapter.js');
const { RateLimitExceededError, TooManyRequestsError } = await import('../../lib/errors.js');

describe('DynamoRateLimiterAdapter', () => {
  let adapter: InstanceType<typeof DynamoRateLimiterAdapter>;

  beforeEach(() => {
    vi.clearAllMocks();
    adapter = new DynamoRateLimiterAdapter();
  });

  it('increments the fixed-window counter for the key', async () => {
    mockSend.mockResolvedValueOnce({});
    await adapter.enforce('1.2.3.4', 100, 300);

    expect(mockSend).toHaveBeenCalledOnce();
    const [cmd] = mockSend.mock.calls[0];
    expect(cmd.input.TableName).toBe('TestTable');
    expect(cmd.input.Key.pk).toBe('RATE_LIMIT#1.2.3.4');
    expect(cmd.input.Key.sk).toMatch(/^WINDOW#\d+$/);
    expect(cmd.input.ExpressionAttributeValues[':limit']).toBe(100);
  });

  it('throws RateLimitExceededError with positive retryAfterSeconds when the condition check fails', async () => {
    trace("FR-023-AC-5");
    mockSend.mockRejectedValueOnce(new ConditionalCheckFailedException());

    try {
      await adapter.enforce('1.2.3.4', 100, 300);
      expect.unreachable('Should have thrown RateLimitExceededError');
    } catch (err) {
      expect(err).toBeInstanceOf(RateLimitExceededError);
      expect(err).toBeInstanceOf(TooManyRequestsError);
      expect((err as InstanceType<typeof RateLimitExceededError>).retryAfterSeconds).toBeGreaterThanOrEqual(1);
      expect((err as InstanceType<typeof RateLimitExceededError>).retryAfterSeconds).toBeLessThanOrEqual(300);
    }

    mockSend.mockRejectedValueOnce({ name: 'ConditionalCheckFailedException' });
    await expect(adapter.enforce('1.2.3.4', 100, 60)).rejects.toThrow(RateLimitExceededError);
  });

  it('rethrows unrelated errors', async () => {
    mockSend.mockRejectedValueOnce(new Error('network blip'));

    await expect(adapter.enforce('1.2.3.4', 100, 300)).rejects.toThrow(
      'network blip',
    );
  });
});
