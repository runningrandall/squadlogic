import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trace } from '@/lib/quoin-trace';
import {
  LAP_TAPPER_DB_NAME,
  clearAllLapTapperData,
  clearLapTapperOfflineData,
  computeLapSplitFromClock,
  deleteLapTapperSession,
  enqueueLapTapperMutation,
  flushLapTapperOutbox,
  formatRaceClock,
  generateLapMutationId,
  listLapTapperSessions,
  listPendingLapTapperMutations,
  loadLapTapperSession,
  makeLapTapperSessionId,
  purgeUnauthorizedTeamCaches,
  removeLapTapperMutations,
  saveLapTapperSession,
  type LapTapperOutboxItem,
  type LapTapperSession,
} from '../lap-tapper-offline-db';

function createMockIndexedDb() {
  const databases = new Map<
    string,
    {
      stores: Map<string, { keyPath: string; rows: Map<string, unknown> }>;
    }
  >();

  function clone<T>(val: T): T {
    return structuredClone(val);
  }

  function makeRequest<T>(executor: () => T) {
    const req: {
      result: T | undefined;
      error: unknown;
      onsuccess: ((ev: Event) => void) | null;
      onerror: ((ev: Event) => void) | null;
    } = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
    };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.(new Event('success'));
      } catch (err) {
        req.error = err;
        req.onerror?.(new Event('error'));
      }
    });
    return req;
  }

  return {
    open(name: string) {
      let dbRecord = databases.get(name);
      const isNew = !dbRecord;
      if (!dbRecord) {
        dbRecord = { stores: new Map() };
        databases.set(name, dbRecord);
      }
      const record = dbRecord;

      const db = {
        objectStoreNames: {
          contains: (storeName: string) => record.stores.has(storeName),
        },
        createObjectStore: (storeName: string, opts: { keyPath: string }) => {
          const store = { keyPath: opts.keyPath, rows: new Map<string, unknown>() };
          record.stores.set(storeName, store);
          return store;
        },
        close: vi.fn(),
        transaction: (storeNames: string | string[]) => {
          const names = Array.isArray(storeNames) ? storeNames : [storeNames];
          const tx: {
            oncomplete: ((ev: Event) => void) | null;
            onerror: ((ev: Event) => void) | null;
            error: unknown;
            objectStore: (storeName: string) => {
              put: (val: Record<string, unknown>) => unknown;
              get: (key: string) => unknown;
              getAll: () => unknown;
              delete: (key: string) => unknown;
              clear: () => unknown;
            };
          } = {
            oncomplete: null,
            onerror: null,
            error: null,
            objectStore: (storeName: string) => {
              if (!names.includes(storeName)) {
                throw new Error(`Store ${storeName} not in transaction`);
              }
              const store = record.stores.get(storeName);
              if (!store) {
                throw new Error(`Store ${storeName} does not exist`);
              }
              return {
                put: (val: Record<string, unknown>) => {
                  const key = String(val[store.keyPath]);
                  store.rows.set(key, clone(val));
                  return makeRequest(() => key);
                },
                get: (key: string) =>
                  makeRequest(() => {
                    const hit = store.rows.get(key);
                    return hit === undefined ? undefined : clone(hit);
                  }),
                getAll: () =>
                  makeRequest(() =>
                    Array.from(store.rows.values()).map((row) => clone(row)),
                  ),
                delete: (key: string) => {
                  store.rows.delete(key);
                  return makeRequest(() => undefined);
                },
                clear: () => {
                  store.rows.clear();
                  return makeRequest(() => undefined);
                },
              };
            },
          };

          queueMicrotask(() => {
            tx.oncomplete?.(new Event('complete'));
          });
          return tx;
        },
      };

      const openReq: {
        result: typeof db;
        error: unknown;
        onupgradeneeded: ((ev: Event) => void) | null;
        onsuccess: ((ev: Event) => void) | null;
        onerror: ((ev: Event) => void) | null;
      } = {
        result: db,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
      };

      queueMicrotask(() => {
        if (isNew) {
          openReq.onupgradeneeded?.(new Event('upgradeneeded'));
        }
        openReq.onsuccess?.(new Event('success'));
      });

      return openReq;
    },
    _dumpStore(dbName: string, storeName: string) {
      const store = databases.get(dbName)?.stores.get(storeName);
      return store ? Array.from(store.rows.values()) : [];
    },
  };
}

function makeSession(
  raceId: string,
  updatedAt = 1_700_000_000_000,
): LapTapperSession {
  return {
    sessionId: makeLapTapperSessionId('team-1', raceId),
    teamId: 'team-1',
    raceId,
    raceName: `Region 1 (${raceId})`,
    raceDate: '2026-08-29',
    seasonYear: 2026,
    seriesStage: 'region_1',
    clockStartedAtMs: 1_700_000_000_000,
    riders: [
      {
        athleteId: 'ath-1',
        athleteName: 'Maya Jensen',
        category: 'JV A Girls',
        bibNumber: '104',
        grade: 11,
      },
    ],
    riderState: {},
    updatedAt,
  };
}

function makeOutboxItem(
  mutationId: string,
  queuedAt: number,
  overrides: Partial<LapTapperOutboxItem> = {},
): LapTapperOutboxItem {
  return {
    mutationId,
    teamId: 'team-1',
    raceId: 'race-1',
    raceName: 'Region 1',
    raceDate: '2026-08-29',
    seasonYear: 2026,
    seriesStage: 'region_1',
    queuedAt,
    payload: {
      athleteId: 'ath-1',
      athleteName: 'Maya Jensen',
      category: 'JV A Girls',
      status: 'finished',
      lapSplitsSeconds: [720],
      totalTimeSeconds: 720,
      clientMutationId: mutationId,
    },
    ...overrides,
  };
}

describe('lap-tapper-offline-db', () => {
  let mockIdb: ReturnType<typeof createMockIndexedDb>;

  beforeEach(() => {
    mockIdb = createMockIndexedDb();
    vi.stubGlobal('indexedDB', mockIdb);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('computes lap deltas, formats race clock, and generates mutation IDs', () => {
    const t0 = 1_700_000_000_000;
    const lap1 = computeLapSplitFromClock(t0, [], t0 + 725_400);
    expect(lap1).toEqual({ splitSeconds: 725.4, totalSeconds: 725.4 });

    const lap2 = computeLapSplitFromClock(t0, [t0 + 725_400], t0 + 1_470_900);
    expect(lap2).toEqual({ splitSeconds: 745.5, totalSeconds: 1470.9 });

    expect(formatRaceClock(0)).toBe('00:00');
    expect(formatRaceClock(725)).toBe('12:05');
    expect(formatRaceClock(3725)).toBe('1:02:05');
    expect(generateLapMutationId().length).toBeGreaterThan(8);
  });

  it('saves, loads, lists most-recent-first, and deletes race sessions', async () => {
    const s1 = makeSession('race-1', 1000);
    const s2 = makeSession('race-2', 2000);
    await saveLapTapperSession(s1);
    await saveLapTapperSession(s2);

    const loaded = await loadLapTapperSession(s1.sessionId);
    expect(loaded?.raceId).toBe('race-1');
    expect(loaded?.riders[0].athleteName).toBe('Maya Jensen');

    const listed = await listLapTapperSessions();
    expect(listed.map((s) => s.raceId)).toEqual(['race-2', 'race-1']);

    await deleteLapTapperSession(s1.sessionId);
    expect(await loadLapTapperSession(s1.sessionId)).toBeNull();
  });

  it('queues outbox mutations in chronological order and flushes grouped batches', async () => {
    await enqueueLapTapperMutation(makeOutboxItem('zzz-2', 2000));
    await enqueueLapTapperMutation(makeOutboxItem('aaa-1', 1000));
    await enqueueLapTapperMutation(
      makeOutboxItem('bbb-3', 1500, { raceId: 'race-2', raceName: 'Region 2' }),
    );

    const pending = await listPendingLapTapperMutations();
    expect(pending.map((m) => m.mutationId)).toEqual(['aaa-1', 'bbb-3', 'zzz-2']);

    const syncBatch = vi.fn().mockResolvedValue(undefined);
    const result = await flushLapTapperOutbox(syncBatch);

    expect(result).toEqual({ syncedCount: 3, failedCount: 0, remainingCount: 0 });
    expect(syncBatch).toHaveBeenCalledTimes(2);
    expect(await listPendingLapTapperMutations()).toEqual([]);
  });

  it('retains failed race batches for retry while draining succeeded ones', async () => {
    await enqueueLapTapperMutation(makeOutboxItem('ok-1', 1000, { raceId: 'race-ok' }));
    await enqueueLapTapperMutation(makeOutboxItem('fail-1', 2000, { raceId: 'race-fail' }));

    const syncBatch = vi.fn(async (_teamId, batch) => {
      if (batch.raceId === 'race-fail') {
        throw new Error('Network offline');
      }
    });

    const result = await flushLapTapperOutbox(syncBatch);
    expect(result).toEqual({ syncedCount: 1, failedCount: 1, remainingCount: 1 });
    const remaining = await listPendingLapTapperMutations();
    expect(remaining.map((m) => m.mutationId)).toEqual(['fail-1']);
  });

  it('chunks large outbox queues into batches of <=100 entries', async () => {
    for (let i = 0; i < 105; i++) {
      await enqueueLapTapperMutation(makeOutboxItem(`m-${i}`, 1000 + i));
    }

    const sizes: number[] = [];
    const result = await flushLapTapperOutbox(async (_teamId, batch) => {
      sizes.push(batch.laps.length);
    });

    expect(sizes).toEqual([100, 5]);
    expect(result).toEqual({ syncedCount: 105, failedCount: 0, remainingCount: 0 });
  });

  it('purges unauthorized, mismatched, and untagged Lap Tapper sessions/outbox via purgeUnauthorizedTeamCaches', async () => {
    trace("FR-017-AC-6");
    await saveLapTapperSession({
      ...makeSession('race-keep', 3000),
      sessionId: makeLapTapperSessionId('team-b', 'race-keep'),
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-b',
    });
    await saveLapTapperSession({
      ...makeSession('race-revoked', 2000),
      sessionId: makeLapTapperSessionId('team-a', 'race-revoked'),
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-a',
    });
    await saveLapTapperSession(makeSession('race-untagged', 1000));

    await enqueueLapTapperMutation(
      makeOutboxItem('lap-keep', 1000, {
        userId: 'user-1',
        organizationId: 'org-1',
        teamId: 'team-b',
      }),
    );
    await enqueueLapTapperMutation(
      makeOutboxItem('lap-revoked', 2000, {
        userId: 'user-1',
        organizationId: 'org-1',
        teamId: 'team-a',
      }),
    );

    await purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-b']);

    const remainingSessions = await listLapTapperSessions();
    expect(remainingSessions.map((s) => s.raceId)).toEqual(['race-keep']);
    const remainingOutbox = await listPendingLapTapperMutations();
    expect(remainingOutbox.map((m) => m.mutationId)).toEqual(['lap-keep']);
  });

  it('supports removeLapTapperMutations, clearAllLapTapperData, and missing indexedDB', async () => {
    await saveLapTapperSession(makeSession('race-clear'));
    await enqueueLapTapperMutation(makeOutboxItem('m-clear', 1000));
    await removeLapTapperMutations([]);
    expect(await listPendingLapTapperMutations()).toHaveLength(1);

    await clearAllLapTapperData();
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'sessions')).toHaveLength(0);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'outbox')).toHaveLength(0);

    await saveLapTapperSession(makeSession('race-clear-2'));
    await enqueueLapTapperMutation(makeOutboxItem('m-clear-2', 2000));
    await clearLapTapperOfflineData();
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'sessions')).toHaveLength(0);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'outbox')).toHaveLength(0);

    vi.stubGlobal('indexedDB', undefined);
    await expect(saveLapTapperSession(makeSession('none'))).resolves.toBeUndefined();
    await expect(loadLapTapperSession('none')).resolves.toBeNull();
    await expect(listLapTapperSessions()).resolves.toEqual([]);
    await expect(listPendingLapTapperMutations()).resolves.toEqual([]);
    await expect(
      purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-b']),
    ).resolves.toBeUndefined();
    await expect(clearAllLapTapperData()).resolves.toBeUndefined();
  });
});
