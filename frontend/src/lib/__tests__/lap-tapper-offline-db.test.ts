import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trace } from '@/lib/quoin-trace';
import { ApiError } from '../api';
import {
  LAP_TAPPER_DB_NAME,
  LAP_TAPPER_DB_VERSION,
  LAP_TAPPER_SESSION_TTL_MS,
  clearAllLapTapperData,
  clearLapTapperOfflineData,
  computeLapSplitFromClock,
  deleteLapTapperSession,
  dismissQuarantinedLapTapperMutations,
  enqueueLapTapperMutation,
  flushLapTapperOutbox,
  formatRaceClock,
  generateLapMutationId,
  listLapTapperSessions,
  listPendingLapTapperMutations,
  listQuarantinedLapTapperMutations,
  loadLapTapperSession,
  makeLapTapperSessionId,
  purgeExpiredLapTapperSessions,
  purgeUnauthorizedTeamCaches,
  removeLapTapperMutations,
  saveLapTapperSession,
  type LapTapperOutboxItem,
  type LapTapperScope,
  type LapTapperSession,
} from '../lap-tapper-offline-db';

function createMockIndexedDb() {
  const databases = new Map<
    string,
    {
      version: number;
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
    open(name: string, version = 1) {
      let dbRecord = databases.get(name);
      const oldVersion = dbRecord ? dbRecord.version : 0;
      const needsUpgrade = !dbRecord || version > oldVersion;
      if (!dbRecord) {
        dbRecord = { version, stores: new Map() };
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
        deleteObjectStore: (storeName: string) => {
          record.stores.delete(storeName);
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
        onupgradeneeded: ((ev: { oldVersion: number; newVersion: number }) => void) | null;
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
        if (needsUpgrade) {
          record.version = version;
          openReq.onupgradeneeded?.({ oldVersion, newVersion: version });
        }
        openReq.onsuccess?.(new Event('success'));
      });

      return openReq;
    },
    _seedLegacyV1(
      dbName: string,
      legacySessions: Record<string, unknown>[],
      legacyOutbox: Record<string, unknown>[],
    ) {
      const sessionsStore = { keyPath: 'sessionId', rows: new Map<string, unknown>() };
      for (const s of legacySessions) sessionsStore.rows.set(String(s.sessionId), clone(s));
      const outboxStore = { keyPath: 'mutationId', rows: new Map<string, unknown>() };
      for (const m of legacyOutbox) outboxStore.rows.set(String(m.mutationId), clone(m));
      databases.set(dbName, {
        version: 1,
        stores: new Map([
          ['sessions', sessionsStore],
          ['outbox', outboxStore],
        ]),
      });
    },
    _dumpStore(dbName: string, storeName: string) {
      const store = databases.get(dbName)?.stores.get(storeName);
      return store ? Array.from(store.rows.values()) : [];
    },
  };
}

const SCOPE_A: LapTapperScope = {
  userId: 'user-1',
  organizationId: 'org-1',
  teamId: 'team-a',
};

const SCOPE_B: LapTapperScope = {
  userId: 'user-1',
  organizationId: 'org-1',
  teamId: 'team-b',
};

const SCOPE_OTHER_USER: LapTapperScope = {
  userId: 'user-2',
  organizationId: 'org-1',
  teamId: 'team-a',
};

function makeSession(
  raceId: string,
  scope: LapTapperScope = SCOPE_A,
  updatedAt = 1_700_000_000_000,
): LapTapperSession {
  return {
    sessionId: makeLapTapperSessionId(scope, raceId),
    userId: scope.userId,
    organizationId: scope.organizationId,
    teamId: scope.teamId,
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
    cachedAt: updatedAt,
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
    userId: SCOPE_A.userId,
    organizationId: SCOPE_A.organizationId,
    teamId: SCOPE_A.teamId,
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

  it('partitions sessions strictly by (userId, organizationId, teamId) and enforces 24-hour TTL', async () => {
    trace("FR-017-AC-6");
    trace("FR-017-CON-1");
    const t0 = 1_700_000_000_000;
    const s1 = makeSession('race-1', SCOPE_A, t0);
    const s2 = makeSession('race-2', SCOPE_A, t0 + 2000);
    const sB = makeSession('race-1', SCOPE_B, t0 + 1000);
    const sOtherUser = makeSession('race-1', SCOPE_OTHER_USER, t0 + 1000);

    await saveLapTapperSession(s1);
    await saveLapTapperSession(s2);
    await saveLapTapperSession(sB);
    await saveLapTapperSession(sOtherUser);

    const loadedA = await loadLapTapperSession(SCOPE_A, 'race-1', t0 + 5000);
    expect(loadedA?.teamId).toBe('team-a');

    // Cross-team & cross-user isolation
    const listedA = await listLapTapperSessions(SCOPE_A, t0 + 5000);
    expect(listedA.map((s) => s.raceId)).toEqual(['race-2', 'race-1']);
    const listedB = await listLapTapperSessions(SCOPE_B, t0 + 5000);
    expect(listedB.map((s) => s.raceId)).toEqual(['race-1']);
    expect(listedB[0].teamId).toBe('team-b');

    // 24h TTL expiry deletes expired sessions
    expect(
      await loadLapTapperSession(SCOPE_A, 'race-1', t0 + LAP_TAPPER_SESSION_TTL_MS + 1),
    ).toBeNull();
    const purged = await purgeExpiredLapTapperSessions(
      t0 + 2000 + LAP_TAPPER_SESSION_TTL_MS + 1,
    );
    expect(purged).toBe(3);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'sessions')).toHaveLength(0);

    // Delete single session works
    await saveLapTapperSession(s1);
    await deleteLapTapperSession(SCOPE_A, 'race-1');
    expect(await loadLapTapperSession(SCOPE_A, 'race-1', t0 + 1000)).toBeNull();
  });

  it('purges untagged v1 legacy stores during v2 schema upgrade', async () => {
    trace("FR-017-CON-1");
    expect(LAP_TAPPER_DB_VERSION).toBeGreaterThanOrEqual(2);
    mockIdb._seedLegacyV1(
      LAP_TAPPER_DB_NAME,
      [{ sessionId: 'team-1::race-legacy', teamId: 'team-1', raceId: 'race-legacy', updatedAt: Date.now() }],
      [{ mutationId: 'mut-legacy', teamId: 'team-1', raceId: 'race-legacy', queuedAt: 1 }],
    );

    expect(await listLapTapperSessions(SCOPE_A)).toEqual([]);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'sessions')).toHaveLength(0);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'outbox')).toHaveLength(0);
  });

  it('queues outbox mutations in chronological order and flushes grouped batches', async () => {
    await enqueueLapTapperMutation(makeOutboxItem('zzz-2', 2000));
    await enqueueLapTapperMutation(makeOutboxItem('aaa-1', 1000));
    await enqueueLapTapperMutation(
      makeOutboxItem('bbb-3', 1500, { raceId: 'race-2', raceName: 'Region 2' }),
    );
    // Team B mutation must not be flushed when flushing Team A
    await enqueueLapTapperMutation(
      makeOutboxItem('team-b-only', 1200, { teamId: 'team-b' }),
    );

    const pendingA = await listPendingLapTapperMutations(SCOPE_A);
    expect(pendingA.map((m) => m.mutationId)).toEqual(['aaa-1', 'bbb-3', 'zzz-2']);

    const syncBatch = vi.fn().mockResolvedValue(undefined);
    const result = await flushLapTapperOutbox(SCOPE_A, syncBatch);

    expect(result).toEqual({
      syncedCount: 3,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    });
    expect(syncBatch).toHaveBeenCalledTimes(2);
    expect(await listPendingLapTapperMutations(SCOPE_A)).toEqual([]);
    expect((await listPendingLapTapperMutations(SCOPE_B)).map((m) => m.mutationId)).toEqual([
      'team-b-only',
    ]);
  });

  it('quarantines HTTP 401/403/404 outbox failures out of retry loops while retaining transient failures', async () => {
    trace("FR-017-AC-7");
    await enqueueLapTapperMutation(makeOutboxItem('ok-1', 1000, { raceId: 'race-ok' }));
    await enqueueLapTapperMutation(makeOutboxItem('forbid-1', 1500, { raceId: 'race-403' }));
    await enqueueLapTapperMutation(makeOutboxItem('fail-1', 2000, { raceId: 'race-net' }));

    const syncBatch = vi.fn(async (_teamId, batch) => {
      if (batch.raceId === 'race-403') {
        throw new ApiError('Forbidden for team-a', 403);
      }
      if (batch.raceId === 'race-net') {
        throw new Error('Network offline');
      }
    });

    const result = await flushLapTapperOutbox(SCOPE_A, syncBatch);
    expect(result.syncedCount).toBe(1);
    expect(result.failedCount).toBe(1);
    expect(result.quarantinedCount).toBe(1);
    expect(result.remainingCount).toBe(1);
    expect(result.quarantined[0]).toMatchObject({
      mutationId: 'forbid-1',
      statusCode: 403,
      teamId: 'team-a',
    });

    // Only transient item stays in retry queue
    const remaining = await listPendingLapTapperMutations(SCOPE_A);
    expect(remaining.map((m) => m.mutationId)).toEqual(['fail-1']);

    // Quarantined item is listed and dismissible
    const quarantined = await listQuarantinedLapTapperMutations(SCOPE_A);
    expect(quarantined).toHaveLength(1);
    await dismissQuarantinedLapTapperMutations(['forbid-1']);
    expect(await listQuarantinedLapTapperMutations(SCOPE_A)).toEqual([]);
  });

  it('chunks large outbox queues into batches of <=100 entries', async () => {
    for (let i = 0; i < 105; i++) {
      await enqueueLapTapperMutation(makeOutboxItem(`m-${i}`, 1000 + i));
    }

    const sizes: number[] = [];
    const result = await flushLapTapperOutbox(SCOPE_A, async (_teamId, batch) => {
      sizes.push(batch.laps.length);
    });

    expect(sizes).toEqual([100, 5]);
    expect(result.syncedCount).toBe(105);
    expect(result.remainingCount).toBe(0);
  });

  it('purges unauthorized, mismatched, and expired Lap Tapper sessions/outbox via purgeUnauthorizedTeamCaches', async () => {
    trace("FR-017-AC-6");
    const now = Date.now();
    await saveLapTapperSession(makeSession('race-keep', SCOPE_B, now));
    await saveLapTapperSession(makeSession('race-revoked', SCOPE_A, now));
    await saveLapTapperSession(
      makeSession('race-expired', SCOPE_B, now - LAP_TAPPER_SESSION_TTL_MS - 5000),
    );

    await enqueueLapTapperMutation(
      makeOutboxItem('lap-keep', 1000, {
        ...SCOPE_B,
      }),
    );
    await enqueueLapTapperMutation(
      makeOutboxItem('lap-revoked', 2000, {
        ...SCOPE_A,
      }),
    );

    await purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-b'], { now });

    expect((await listLapTapperSessions(SCOPE_B, now)).map((s) => s.raceId)).toEqual([
      'race-keep',
    ]);
    expect(await listLapTapperSessions(SCOPE_A, now)).toEqual([]);
    expect((await listPendingLapTapperMutations(SCOPE_B)).map((m) => m.mutationId)).toEqual([
      'lap-keep',
    ]);
    expect(await listPendingLapTapperMutations(SCOPE_A)).toEqual([]);
  });

  it('supports removeLapTapperMutations, clearAllLapTapperData, and missing indexedDB', async () => {
    await saveLapTapperSession(makeSession('race-clear', SCOPE_A, Date.now()));
    await enqueueLapTapperMutation(makeOutboxItem('m-clear', 1000));
    await removeLapTapperMutations([]);
    expect(await listPendingLapTapperMutations(SCOPE_A)).toHaveLength(1);

    await clearAllLapTapperData();
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'sessions')).toHaveLength(0);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'outbox')).toHaveLength(0);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'quarantine')).toHaveLength(0);

    await saveLapTapperSession(makeSession('race-clear-2', SCOPE_A, Date.now()));
    await enqueueLapTapperMutation(makeOutboxItem('m-clear-2', 2000));
    await clearLapTapperOfflineData();
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'sessions')).toHaveLength(0);
    expect(mockIdb._dumpStore(LAP_TAPPER_DB_NAME, 'outbox')).toHaveLength(0);

    vi.stubGlobal('indexedDB', undefined);
    await expect(saveLapTapperSession(makeSession('none', SCOPE_A))).resolves.toBeUndefined();
    await expect(loadLapTapperSession(SCOPE_A, 'none')).resolves.toBeNull();
    await expect(listLapTapperSessions(SCOPE_A)).resolves.toEqual([]);
    await expect(listPendingLapTapperMutations(SCOPE_A)).resolves.toEqual([]);
    await expect(listQuarantinedLapTapperMutations(SCOPE_A)).resolves.toEqual([]);
    await expect(
      purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-b']),
    ).resolves.toBeUndefined();
    await expect(clearAllLapTapperData()).resolves.toBeUndefined();
  });
});
