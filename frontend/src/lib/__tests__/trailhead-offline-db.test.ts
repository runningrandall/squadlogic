import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trace } from '@/lib/quoin-trace';
import { ApiError } from '../api';
import {
  PACK_TTL_MS,
  TRAILHEAD_DB_NAME,
  TRAILHEAD_DB_VERSION,
  clearAllOfflineData,
  deleteTrailheadPack,
  dismissQuarantinedMutations,
  enqueueMutation,
  flushPendingMutations,
  listCachedTrailheadPacks,
  listPendingMutations,
  listQuarantinedMutations,
  loadTrailheadPack,
  purgeExpiredTrailheadPacks,
  purgeUnauthorizedTeamCaches,
  removeMutations,
  saveTrailheadPack,
  type OfflineMutation,
  type OfflineScope,
  type SaveTrailheadPackInput,
} from '../trailhead-offline-db';

/**
 * Spec-faithful in-memory IndexedDB mock for Vitest/jsdom.
 * Supports DB version upgrades (deleteObjectStore / createObjectStore),
 * get/getAll/put/delete/clear, and transactions.
 */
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

  const mockIndexedDb = {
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
      legacyPacks: Record<string, unknown>[],
      legacyOutbox: Record<string, unknown>[],
    ) {
      const packStore = { keyPath: 'eventId', rows: new Map<string, unknown>() };
      for (const p of legacyPacks) packStore.rows.set(String(p.eventId), clone(p));
      const outboxStore = { keyPath: 'mutationId', rows: new Map<string, unknown>() };
      for (const m of legacyOutbox) outboxStore.rows.set(String(m.mutationId), clone(m));
      databases.set(dbName, {
        version: 1,
        stores: new Map([
          ['packs', packStore],
          ['outbox', outboxStore],
        ]),
      });
    },
    _dumpStore(dbName: string, storeName: string) {
      const store = databases.get(dbName)?.stores.get(storeName);
      return store ? Array.from(store.rows.values()) : [];
    },
  };

  return mockIndexedDb;
}

const SCOPE_A: OfflineScope = {
  userId: 'user-1',
  organizationId: 'org-1',
  teamId: 'team-a',
};

const SCOPE_B: OfflineScope = {
  userId: 'user-1',
  organizationId: 'org-1',
  teamId: 'team-b',
};

const SCOPE_OTHER_USER: OfflineScope = {
  userId: 'user-2',
  organizationId: 'org-1',
  teamId: 'team-a',
};

const SCOPE_OTHER_ORG: OfflineScope = {
  userId: 'user-1',
  organizationId: 'org-2',
  teamId: 'team-a',
};

function makePack(
  eventId: string,
  scope: OfflineScope = SCOPE_A,
  title = 'Tuesday Practice — Eagle Mountain',
): SaveTrailheadPackInput {
  return {
    userId: scope.userId,
    organizationId: scope.organizationId,
    teamId: scope.teamId,
    generatedAt: '2026-08-18T22:00:00.000Z',
    event: {
      eventId,
      teamId: scope.teamId,
      title,
      startsAt: '2026-08-18T23:30:00.000Z',
      endsAt: '2026-08-19T01:00:00.000Z',
      locationName: 'Eagle Mountain Trailhead',
      weatherStatus: 'clear',
      sessionPlan: {
        warmup: '10 min easy spin',
        skillFocus: 'Switchback cornering',
        mainSet: '3x climb repeats',
        coachNotes: 'Bring 2 bottles',
      },
    },
    groups: [{ groupId: 'grp-1', name: 'Varsity / JV A' }],
    riders: [
      {
        athleteId: 'ath-1',
        firstName: 'Maya',
        lastName: 'Jensen',
        grade: 11,
        groupId: 'grp-1',
        groupName: 'Varsity / JV A',
        emergencyContactName: 'Sarah Jensen',
        emergencyContactPhone: '801-555-0199',
        allergies: 'Bee stings (carries EpiPen)',
        medicalConditions: 'Exercise-induced asthma',
        medications: 'Albuterol inhaler',
        dietaryNotes: null,
      },
    ],
    attendance: [],
  };
}

describe('trailhead-offline-db', () => {
  let mockIdb: ReturnType<typeof createMockIndexedDb>;

  beforeEach(() => {
    mockIdb = createMockIndexedDb();
    vi.stubGlobal('indexedDB', mockIdb);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('caches and loads a scoped trailhead pack with rider medical cards and strictly isolates by (userId, organizationId, teamId)', async () => {
    trace("FR-017-AC-6");
    trace("FR-017-CON-1");
    const t0 = 1_700_000_000_000;
    await saveTrailheadPack(makePack('ev-shared', SCOPE_A, 'Team A Practice'), { cachedAt: t0 });
    await saveTrailheadPack(makePack('ev-shared', SCOPE_B, 'Team B Practice'), { cachedAt: t0 });
    await saveTrailheadPack(makePack('ev-other-user', SCOPE_OTHER_USER, 'Other User'), { cachedAt: t0 });
    await saveTrailheadPack(makePack('ev-other-org', SCOPE_OTHER_ORG, 'Other Org'), { cachedAt: t0 });

    const loadedA = await loadTrailheadPack(SCOPE_A, 'ev-shared', t0 + 1000);
    expect(loadedA?.event.title).toBe('Team A Practice');
    expect(loadedA?.riders[0].allergies).toBe('Bee stings (carries EpiPen)');

    const loadedB = await loadTrailheadPack(SCOPE_B, 'ev-shared', t0 + 1000);
    expect(loadedB?.event.title).toBe('Team B Practice');

    // Cross-team, cross-user, and cross-org isolation
    expect(await loadTrailheadPack(SCOPE_A, 'ev-other-user', t0 + 1000)).toBeNull();
    expect(await loadTrailheadPack(SCOPE_A, 'ev-other-org', t0 + 1000)).toBeNull();
    expect((await listCachedTrailheadPacks(SCOPE_B, t0 + 1000)).map((p) => p.event.title)).toEqual([
      'Team B Practice',
    ]);

    // Rejects untagged writes missing any scope key
    await expect(
      saveTrailheadPack({ ...makePack('ev-bad', SCOPE_A), teamId: '' }),
    ).rejects.toThrow(/requires non-empty/);
    await expect(
      enqueueMutation({
        mutationId: 'bad-mut',
        kind: 'attendance',
        eventId: 'ev-1',
        userId: '',
        organizationId: 'org-1',
        teamId: 'team-a',
        queuedAt: t0,
        payload: { athleteId: 'a1', abcdePassed: true, clientMutationId: 'bad-mut' },
      }),
    ).rejects.toThrow(/requires non-empty/);
  });

  it('purges untagged v1 legacy stores during v2 schema upgrade', async () => {
    trace("FR-017-CON-1");
    expect(TRAILHEAD_DB_VERSION).toBeGreaterThanOrEqual(2);
    mockIdb._seedLegacyV1(
      TRAILHEAD_DB_NAME,
      [{ eventId: 'legacy-ev-1', cachedAt: Date.now(), event: { eventId: 'legacy-ev-1' } }],
      [{ mutationId: 'legacy-mut-1', kind: 'attendance', eventId: 'legacy-ev-1', queuedAt: 1 }],
    );

    // Opening v2 triggers onupgradeneeded and wipes legacy v1 stores
    const listed = await listCachedTrailheadPacks(SCOPE_A);
    expect(listed).toEqual([]);
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'packs')).toHaveLength(0);
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'outbox')).toHaveLength(0);
  });

  it('enforces the 24-hour TTL on medical cards and deletes expired packs', async () => {
    const t0 = 1_700_000_000_000;
    await saveTrailheadPack(makePack('ev-ttl', SCOPE_A), { cachedAt: t0 });

    const atBoundary = await loadTrailheadPack(SCOPE_A, 'ev-ttl', t0 + PACK_TTL_MS);
    expect(atBoundary).not.toBeNull();

    const expired = await loadTrailheadPack(SCOPE_A, 'ev-ttl', t0 + PACK_TTL_MS + 1);
    expect(expired).toBeNull();
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'packs')).toHaveLength(0);
  });

  it('actively purges expired packs in listCachedTrailheadPacks and purgeExpiredTrailheadPacks', async () => {
    const t0 = 1_700_000_000_000;
    await saveTrailheadPack(makePack('ev-old', SCOPE_A), { cachedAt: t0 });
    await saveTrailheadPack(makePack('ev-fresh', SCOPE_A), {
      cachedAt: t0 + PACK_TTL_MS - 10_000,
    });

    const freshList = await listCachedTrailheadPacks(SCOPE_A, t0 + PACK_TTL_MS + 1);
    expect(freshList.map((p) => p.eventId)).toEqual(['ev-fresh']);
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'packs')).toHaveLength(1);

    const purged = await purgeExpiredTrailheadPacks(t0 + PACK_TTL_MS * 2);
    expect(purged).toBe(1);
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'packs')).toHaveLength(0);
  });

  it('preserves original cachedAt timestamp when updating local attendance offline', async () => {
    const t0 = 1_700_000_000_000;
    const basePack = makePack('ev-preserve', SCOPE_A);
    await saveTrailheadPack(basePack, { cachedAt: t0 });

    await saveTrailheadPack(
      {
        ...basePack,
        attendance: [
          {
            athleteId: 'ath-1',
            groupId: 'grp-1',
            abcdePassed: true,
            checkedInAt: '2026-08-18T23:31:00.000Z',
            checkedOutAt: null,
            clientMutationId: 'mut-checkin-1',
          },
        ],
      },
      { cachedAt: t0 },
    );

    const expired = await loadTrailheadPack(SCOPE_A, 'ev-preserve', t0 + PACK_TTL_MS + 1);
    expect(expired).toBeNull();
  });

  it('queues offline attendance mutations scoped by (userId, organizationId, teamId) in chronological order', async () => {
    trace("FR-017-CON-1");
    const checkIn: OfflineMutation = {
      mutationId: 'zzz-mut-1',
      kind: 'attendance',
      eventId: 'ev-1',
      ...SCOPE_A,
      queuedAt: 1000,
      payload: {
        athleteId: 'ath-1',
        groupId: 'grp-1',
        abcdePassed: true,
        checkedInAt: '2026-08-18T23:30:00.000Z',
        checkedOutAt: null,
        clientMutationId: 'zzz-mut-1',
      },
    };
    const checkOut: OfflineMutation = {
      mutationId: 'aaa-mut-2',
      kind: 'attendance',
      eventId: 'ev-1',
      ...SCOPE_A,
      queuedAt: 2000,
      payload: {
        athleteId: 'ath-1',
        groupId: 'grp-1',
        abcdePassed: true,
        checkedInAt: '2026-08-18T23:30:00.000Z',
        checkedOutAt: '2026-08-19T01:02:00.000Z',
        clientMutationId: 'aaa-mut-2',
      },
    };
    const teamBMut: OfflineMutation = {
      mutationId: 'team-b-mut',
      kind: 'attendance',
      eventId: 'ev-1',
      ...SCOPE_B,
      queuedAt: 1500,
      payload: {
        athleteId: 'ath-2',
        abcdePassed: true,
        clientMutationId: 'team-b-mut',
      },
    };

    await enqueueMutation(checkOut);
    await enqueueMutation(checkIn);
    await enqueueMutation(teamBMut);

    const pendingA = await listPendingMutations(SCOPE_A);
    expect(pendingA.map((m) => m.mutationId)).toEqual(['zzz-mut-1', 'aaa-mut-2']);

    const pendingB = await listPendingMutations(SCOPE_B);
    expect(pendingB.map((m) => m.mutationId)).toEqual(['team-b-mut']);
  });

  it('flushes queued attendance and incident mutations and drains succeeded items', async () => {
    await enqueueMutation({
      mutationId: 'mut-att-1',
      kind: 'attendance',
      eventId: 'ev-1',
      ...SCOPE_A,
      queuedAt: 1000,
      payload: {
        athleteId: 'ath-1',
        groupId: 'grp-1',
        abcdePassed: true,
        checkedInAt: '2026-08-18T23:30:00.000Z',
        checkedOutAt: null,
        clientMutationId: 'mut-att-1',
      },
    });
    await enqueueMutation({
      mutationId: 'mut-att-2',
      kind: 'attendance',
      eventId: 'ev-1',
      ...SCOPE_A,
      queuedAt: 2000,
      payload: {
        athleteId: 'ath-1',
        groupId: 'grp-1',
        abcdePassed: true,
        checkedInAt: '2026-08-18T23:30:00.000Z',
        checkedOutAt: '2026-08-19T01:00:00.000Z',
        clientMutationId: 'mut-att-2',
      },
    });
    await enqueueMutation({
      mutationId: 'mut-inc-1',
      kind: 'incident',
      ...SCOPE_A,
      queuedAt: 1500,
      payload: {
        eventId: 'ev-1',
        athleteId: 'ath-1',
        occurredAt: '2026-08-19T00:15:00.000Z',
        severity: 'minor',
        description: 'Scraped knee on loose gravel corner',
        actionTaken: 'Cleaned and bandaged at trailhead; parent notified',
        clientMutationId: 'mut-inc-1',
      },
    });

    const syncAttendanceBatch = vi.fn().mockResolvedValue(undefined);
    const submitIncident = vi.fn().mockResolvedValue(undefined);

    const result = await flushPendingMutations(SCOPE_A, {
      syncAttendanceBatch,
      submitIncident,
    });

    expect(result).toEqual({
      syncedCount: 3,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    });
    expect(syncAttendanceBatch).toHaveBeenCalledTimes(1);
    expect(submitIncident).toHaveBeenCalledWith(
      'team-a',
      expect.objectContaining({ clientMutationId: 'mut-inc-1' }),
    );
    expect(await listPendingMutations(SCOPE_A)).toEqual([]);
  });

  it('retains transient network failures for retry while quarantining HTTP 401/403/404 failures out of retry loops', async () => {
    trace("FR-017-AC-7");
    await enqueueMutation({
      mutationId: 'mut-403-att',
      kind: 'attendance',
      eventId: 'ev-forbidden',
      ...SCOPE_A,
      queuedAt: 1000,
      payload: {
        athleteId: 'ath-1',
        abcdePassed: true,
        checkedInAt: '2026-08-18T23:30:00.000Z',
        clientMutationId: 'mut-403-att',
      },
    });
    await enqueueMutation({
      mutationId: 'mut-404-inc',
      kind: 'incident',
      ...SCOPE_A,
      queuedAt: 1200,
      payload: {
        eventId: 'ev-missing',
        athleteId: 'ath-2',
        occurredAt: '2026-08-19T00:10:00.000Z',
        severity: 'minor',
        description: 'Missing team',
        actionTaken: 'Bandaged',
        clientMutationId: 'mut-404-inc',
      },
    });
    await enqueueMutation({
      mutationId: 'mut-transient-inc',
      kind: 'incident',
      ...SCOPE_A,
      queuedAt: 1500,
      payload: {
        eventId: 'ev-ok',
        athleteId: 'ath-3',
        occurredAt: '2026-08-19T00:15:00.000Z',
        severity: 'moderate',
        description: 'Network hiccup',
        actionTaken: 'Escorted',
        clientMutationId: 'mut-transient-inc',
      },
    });

    const syncAttendanceBatch = vi
      .fn()
      .mockRejectedValue(new ApiError('Forbidden for team-a', 403));
    const submitIncident = vi
      .fn()
      .mockRejectedValueOnce(new ApiError('Not Found', 404))
      .mockRejectedValueOnce(new Error('Network offline'));

    const result = await flushPendingMutations(SCOPE_A, {
      syncAttendanceBatch,
      submitIncident,
    });

    expect(result.syncedCount).toBe(0);
    expect(result.failedCount).toBe(1);
    expect(result.quarantinedCount).toBe(2);
    expect(result.remainingCount).toBe(1);
    expect(result.quarantined.map((q) => q.statusCode).sort()).toEqual([403, 404]);

    // Quarantined items are removed from the retry queue
    const pending = await listPendingMutations(SCOPE_A);
    expect(pending.map((m) => m.mutationId)).toEqual(['mut-transient-inc']);

    // And are surfaced in listQuarantinedMutations for the UI warning banner
    const quarantined = await listQuarantinedMutations(SCOPE_A);
    expect(quarantined).toHaveLength(2);
    expect(quarantined.some((q) => q.mutationId === 'mut-403-att' && q.statusCode === 403)).toBe(
      true,
    );

    // Subsequent flush does NOT retry quarantined mutations
    syncAttendanceBatch.mockClear();
    submitIncident.mockReset().mockResolvedValue(undefined);
    const secondFlush = await flushPendingMutations(SCOPE_A, {
      syncAttendanceBatch,
      submitIncident,
    });
    expect(syncAttendanceBatch).not.toHaveBeenCalled();
    expect(secondFlush.syncedCount).toBe(1);
    expect(secondFlush.remainingCount).toBe(0);

    // User can dismiss quarantined warnings
    await dismissQuarantinedMutations(quarantined.map((q) => q.mutationId));
    expect(await listQuarantinedMutations(SCOPE_A)).toEqual([]);
  });

  it('chunks large offline attendance queues into batches of <=100 records', async () => {
    for (let i = 0; i < 105; i++) {
      await enqueueMutation({
        mutationId: `mut-chunk-${i}`,
        kind: 'attendance',
        eventId: 'ev-big',
        ...SCOPE_A,
        queuedAt: 1000 + i,
        payload: {
          athleteId: `ath-${i}`,
          abcdePassed: true,
          checkedInAt: '2026-08-18T23:30:00.000Z',
          clientMutationId: `mut-chunk-${i}`,
        },
      });
    }

    const batchSizes: number[] = [];
    const result = await flushPendingMutations(SCOPE_A, {
      syncAttendanceBatch: vi.fn(async (_eventId, records) => {
        batchSizes.push(records.length);
      }),
      submitIncident: vi.fn().mockResolvedValue(undefined),
    });

    expect(batchSizes).toEqual([100, 5]);
    expect(result.syncedCount).toBe(105);
    expect(result.remainingCount).toBe(0);
  });

  it('wipes all cached medical cards, queued mutations, and quarantined items on sign-out', async () => {
    await saveTrailheadPack(makePack('ev-wipe-1', SCOPE_A));
    await enqueueMutation({
      mutationId: 'mut-wipe-1',
      kind: 'attendance',
      eventId: 'ev-wipe-1',
      ...SCOPE_A,
      queuedAt: Date.now(),
      payload: {
        athleteId: 'ath-1',
        abcdePassed: true,
        clientMutationId: 'mut-wipe-1',
      },
    });

    await clearAllOfflineData();

    expect(await listCachedTrailheadPacks(SCOPE_A)).toEqual([]);
    expect(await listPendingMutations(SCOPE_A)).toEqual([]);
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'packs')).toHaveLength(0);
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'outbox')).toHaveLength(0);
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'quarantine')).toHaveLength(0);
  });

  it('supports direct deleteTrailheadPack and removeMutations helpers', async () => {
    await saveTrailheadPack(makePack('ev-del', SCOPE_A));
    await deleteTrailheadPack(SCOPE_A, 'ev-del');
    expect(await loadTrailheadPack(SCOPE_A, 'ev-del')).toBeNull();

    await enqueueMutation({
      mutationId: 'mut-del-1',
      kind: 'attendance',
      eventId: 'ev-del',
      ...SCOPE_A,
      queuedAt: 1000,
      payload: {
        athleteId: 'ath-1',
        abcdePassed: false,
        clientMutationId: 'mut-del-1',
      },
    });
    await removeMutations([]);
    expect(await listPendingMutations(SCOPE_A)).toHaveLength(1);
    await removeMutations(['mut-del-1']);
    expect(await listPendingMutations(SCOPE_A)).toHaveLength(0);
  });

  it('purges unauthorized, mismatched-user, mismatched-org, and expired Trailhead caches via purgeUnauthorizedTeamCaches', async () => {
    trace("FR-017-AC-6");
    const now = Date.now();
    await saveTrailheadPack(makePack('ev-keep', SCOPE_B), { cachedAt: now });
    await saveTrailheadPack(makePack('ev-revoked-team', SCOPE_A), { cachedAt: now });
    await saveTrailheadPack(makePack('ev-other-user', SCOPE_OTHER_USER), { cachedAt: now });
    await saveTrailheadPack(makePack('ev-expired', SCOPE_B), {
      cachedAt: now - PACK_TTL_MS - 5000,
    });

    await enqueueMutation({
      mutationId: 'mut-keep',
      kind: 'incident',
      ...SCOPE_B,
      queuedAt: 1000,
      payload: {
        athleteId: 'ath-1',
        occurredAt: '2026-08-19T00:15:00.000Z',
        severity: 'minor',
        description: 'Scraped knee',
        actionTaken: 'Bandaged',
        clientMutationId: 'mut-keep',
      },
    });
    await enqueueMutation({
      mutationId: 'mut-revoked',
      kind: 'attendance',
      eventId: 'ev-revoked-team',
      ...SCOPE_A,
      queuedAt: 2000,
      payload: {
        athleteId: 'ath-2',
        abcdePassed: true,
        clientMutationId: 'mut-revoked',
      },
    });

    await purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-b'], { now });

    expect((await listCachedTrailheadPacks(SCOPE_B, now)).map((p) => p.eventId)).toEqual([
      'ev-keep',
    ]);
    expect(await listCachedTrailheadPacks(SCOPE_A, now)).toEqual([]);
    expect((await listPendingMutations(SCOPE_B)).map((m) => m.mutationId)).toEqual(['mut-keep']);
    expect(await listPendingMutations(SCOPE_A)).toEqual([]);

    // Org-wide allowAllOrgTeams retains all org teams for same (userId, orgId) while purging other orgs
    const scopeC: OfflineScope = { userId: 'user-1', organizationId: 'org-1', teamId: 'team-c' };
    await saveTrailheadPack(makePack('ev-org-team-c', scopeC), { cachedAt: now });
    await saveTrailheadPack(makePack('ev-other-org', SCOPE_OTHER_ORG), { cachedAt: now });
    await purgeUnauthorizedTeamCaches('user-1', 'org-1', [], {
      allowAllOrgTeams: true,
      now,
    });
    expect(mockIdb._dumpStore(TRAILHEAD_DB_NAME, 'packs')).toHaveLength(2);
    expect(await listCachedTrailheadPacks(SCOPE_OTHER_ORG, now)).toEqual([]);
  });

  it('degrades gracefully when indexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(saveTrailheadPack(makePack('ev-none', SCOPE_A))).resolves.toBeUndefined();
    await expect(loadTrailheadPack(SCOPE_A, 'ev-none')).resolves.toBeNull();
    await expect(listCachedTrailheadPacks(SCOPE_A)).resolves.toEqual([]);
    await expect(listPendingMutations(SCOPE_A)).resolves.toEqual([]);
    await expect(listQuarantinedMutations(SCOPE_A)).resolves.toEqual([]);
    await expect(
      purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-a']),
    ).resolves.toBeUndefined();
    await expect(clearAllOfflineData()).resolves.toBeUndefined();
  });
});
