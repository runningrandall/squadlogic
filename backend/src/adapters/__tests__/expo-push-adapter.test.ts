import { trace } from '../../test-utils/trace.js';
import {
  EXPO_PUSH_API_URL,
  ExpoPushAdapter,
} from '../expo-push-adapter.js';
import type { PushMessage } from '../../ports/push-dispatch-port.js';

function makeJsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('ExpoPushAdapter (FR-028)', () => {
  it('returns empty array without calling fetch when messages is empty', async () => {
    const fetchFn = vi.fn();
    const adapter = new ExpoPushAdapter(fetchFn as unknown as typeof fetch);

    expect(await adapter.sendBatch([])).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('sends messages to Expo push API, sends bearer token when configured, and maps ok & error tickets including DeviceNotRegistered', async () => {
    trace("FR-028-AC-2");
    const fetchFn = vi.fn().mockResolvedValueOnce(
      makeJsonResponse({
        data: [
          { status: 'ok', id: 'ticket-1' },
          {
            status: 'error',
            message: 'The device is not registered',
            details: { error: 'DeviceNotRegistered' },
          },
          {
            status: 'error',
            message: 'Rate limit exceeded',
            details: { error: 'MessageRateExceeded' },
          },
          {
            status: 'error',
            message: 'Unexpected error',
            details: { error: 'SomeVendorError' },
          },
          { status: 'ok' },
        ],
      }),
    );

    const adapter = new ExpoPushAdapter(
      fetchFn as unknown as typeof fetch,
      'expo-secret-token',
    );
    const messages: PushMessage[] = [
      { to: 'ExponentPushToken[1]', title: 'Alert', body: 'Body 1', sound: 'default' },
      { to: 'ExponentPushToken[2]', title: 'Alert', body: 'Body 2' },
      { to: 'ExponentPushToken[3]', title: 'Alert', body: 'Body 3' },
      { to: 'ExponentPushToken[4]', title: 'Alert', body: 'Body 4' },
      { to: 'ExponentPushToken[5]', title: 'Alert', body: 'Body 5' },
    ];

    const results = await adapter.sendBatch(messages);

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(EXPO_PUSH_API_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
        Authorization: 'Bearer expo-secret-token',
      },
      body: JSON.stringify(messages),
    });

    expect(results).toEqual([
      { to: 'ExponentPushToken[1]', ok: true, id: 'ticket-1' },
      {
        to: 'ExponentPushToken[2]',
        ok: false,
        errorCode: 'DeviceNotRegistered',
        errorMessage: 'The device is not registered',
      },
      {
        to: 'ExponentPushToken[3]',
        ok: false,
        errorCode: 'MessageRateExceeded',
        errorMessage: 'Rate limit exceeded',
      },
      {
        to: 'ExponentPushToken[4]',
        ok: false,
        errorCode: 'Unknown',
        errorMessage: 'Unexpected error',
      },
      { to: 'ExponentPushToken[5]', ok: true },
    ]);
  });

  it('chunks batches larger than 100 messages into multiple sequential HTTP requests', async () => {
    trace("FR-028-AC-2");
    const fetchFn = vi
      .fn()
      .mockImplementation(async (_url: string, init: RequestInit) => {
        const batch = JSON.parse(String(init.body)) as PushMessage[];
        return makeJsonResponse({
          data: batch.map((_, idx) => ({ status: 'ok', id: `id-${idx}` })),
        });
      });

    const adapter = new ExpoPushAdapter(
      fetchFn as unknown as typeof fetch,
      undefined,
    );
    const messages: PushMessage[] = Array.from({ length: 125 }, (_, i) => ({
      to: `ExponentPushToken[${i}]`,
      title: 'Batch',
      body: `Msg ${i}`,
    }));

    const results = await adapter.sendBatch(messages);

    expect(fetchFn).toHaveBeenCalledTimes(2);
    const firstCallBatch = JSON.parse(
      String((fetchFn.mock.calls[0][1] as RequestInit).body),
    );
    const secondCallBatch = JSON.parse(
      String((fetchFn.mock.calls[1][1] as RequestInit).body),
    );
    expect(firstCallBatch).toHaveLength(100);
    expect(secondCallBatch).toHaveLength(25);
    expect(results).toHaveLength(125);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it('throws on non-OK HTTP status and maps malformed response data to Unknown error tickets', async () => {
    const failFetch = vi.fn().mockResolvedValueOnce(makeJsonResponse({}, 503));
    const failAdapter = new ExpoPushAdapter(
      failFetch as unknown as typeof fetch,
      undefined,
    );
    await expect(
      failAdapter.sendBatch([{ to: 'tok-1', title: 'T', body: 'B' }]),
    ).rejects.toThrow('Expo push API failed (503)');

    const malformedFetch = vi.fn().mockResolvedValueOnce(makeJsonResponse({}));
    const malformedAdapter = new ExpoPushAdapter(
      malformedFetch as unknown as typeof fetch,
      undefined,
    );
    const res = await malformedAdapter.sendBatch([
      { to: 'tok-1', title: 'T', body: 'B' },
    ]);
    expect(res).toEqual([
      {
        to: 'tok-1',
        ok: false,
        errorCode: 'Unknown',
        errorMessage: 'Expo push ticket error',
      },
    ]);
  });
});
