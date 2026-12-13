import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { trace } from '@/lib/quoin-trace';
import {
  PACK_TTL_MS,
  clearAllOfflineData,
  deleteTrailheadPack,
  enqueueMutation,
  flushPendingMutations,
  listCachedTrailheadPacks,
  listPendingMutations,
  loadTrailheadPack,
  purgeExpiredTrailheadPacks,
  purgeUnauthorizedTeamCaches,
  removeMutations,
  saveTrailheadPack,
  type CachedTrailheadPack,
  type OfflineMutation,
} from '../trailhead-offline-db';

/**
 * Lightweight, spec-faithful in-memory IndexedDB mock for Vitest/jsdom.
 * Supports objectStore creation, get/getAll/put/delete/clear, and transactions.
 */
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

  const mockIndexedDb = {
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

  return mockIndexedDb;
}

function makePack(
  eventId: string,
  title = 'Tuesday Practice — Eagle Mountain',
): Omit<CachedTrailheadPack, 'eventId' | 'cachedAt'> {
  return {
    generatedAt: '2026-08-18T22:00:00.000Z',
    event: {
      eventId,
      teamId: 'team-lehi-mtb',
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

  it('caches and loads a trailhead pack with rider medical cards', async () => {
    const t0 = 1_700_000_000_000;
    await saveTrailheadPack(makePack('ev-1'), { cachedAt: t0 });

    const loaded = await loadTrailheadPack('ev-1', t0 + 1000);
    expect(loaded).not.toBeNull();
    expect(loaded?.eventId).toBe('ev-1');
    expect(loaded?.cachedAt).toBe(t0);
    expect(loaded?.riders[0].allergies).toBe('Bee stings (carries EpiPen)');
    expect(loaded?.riders[0].emergencyContactPhone).toBe('801-555-0199');
  });

  it('enforces the 24-hour TTL on medical cards and deletes expired packs', async () => {
    const t0 = 1_700_000_000_000;
    await saveTrailheadPack(makePack('ev-ttl'), { cachedAt: t0 });

    // Still valid at exactly 24h
    const atBoundary = await loadTrailheadPack('ev-ttl', t0 + PACK_TTL_MS);
    expect(atBoundary).not.toBeNull();

    // Expired 1ms past 24h -> returns null AND removes record from IndexedDB
    const expired = await loadTrailheadPack('ev-ttl', t0 + PACK_TTL_MS + 1);
    expect(expired).toBeNull();
    expect(
      mockIdb._dumpStore('squadlogic-trailhead-offline', 'packs'),
    ).toHaveLength(0);
  });

  it('actively purges expired packs in listCachedTrailheadPacks and purgeExpiredTrailheadPacks', async () => {
    const t0 = 1_700_000_000_000;
    await saveTrailheadPack(makePack('ev-old'), { cachedAt: t0 });
    await saveTrailheadPack(makePack('ev-fresh'), {
      cachedAt: t0 + PACK_TTL_MS - 10_000,
    });

    const freshList = await listCachedTrailheadPacks(t0 + PACK_TTL_MS + 1);
    expect(freshList.map((p) => p.eventId)).toEqual(['ev-fresh']);
    // Expired pack must be physically deleted from IndexedDB, not just filtered out
    expect(
      mockIdb._dumpStore('squadlogic-trailhead-offline', 'packs'),
    ).toHaveLength(1);

    // Purge remaining pack once it also passes 24h
    const purged = await purgeExpiredTrailheadPacks(t0 + PACK_TTL_MS * 2);
    expect(purged).toBe(1);
    expect(
      mockIdb._dumpStore('squadlogic-trailhead-offline', 'packs'),
    ).toHaveLength(0);
  });

  it('preserves original cachedAt timestamp when updating local attendance offline', async () => {
    const t0 = 1_700_000_000_000;
    const basePack = makePack('ev-preserve');
    await saveTrailheadPack(basePack, { cachedAt: t0 });

    // Simulate offline check-in 20 hours later preserving original cachedAt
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

    // Must still expire 24h after original t0, NOT 24h after check-in
    const expired = await loadTrailheadPack('ev-preserve', t0 + PACK_TTL_MS + 1);
    expect(expired).toBeNull();
  });

  it('queues offline attendance mutations with idempotent clientMutationId in chronological order', async () => {
    // Deliberately choose mutationIds whose lexicographic order is opposite of queuedAt
    const checkIn: OfflineMutation = {
      mutationId: 'zzz-mut-1',
      kind: 'attendance',
      eventId: 'ev-1',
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

    await enqueueMutation(checkOut);
    await enqueueMutation(checkIn);

    const pending = await listPendingMutations();
    expect(pending.map((m) => m.mutationId)).toEqual(['zzz-mut-1', 'aaa-mut-2']);
    expect(pending[0].payload.clientMutationId).toBe('zzz-mut-1');
    expect(pending[1].payload.clientMutationId).toBe('aaa-mut-2');
  });

  it('flushes queued attendance and incident mutations and drains succeeded items', async () => {
    await enqueueMutation({
      mutationId: 'mut-att-1',
      kind: 'attendance',
      eventId: 'ev-1',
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
      teamId: 'team-lehi-mtb',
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

    const result = await flushPendingMutations({
      syncAttendanceBatch,
      submitIncident,
    });

    expect(result).toEqual({ syncedCount: 3, failedCount: 0, remainingCount: 0 });
    expect(syncAttendanceBatch).toHaveBeenCalledTimes(1);
    expect(syncAttendanceBatch).toHaveBeenCalledWith('ev-1', [
      expect.objectContaining({ clientMutationId: 'mut-att-1' }),
      expect.objectContaining({ clientMutationId: 'mut-att-2' }),
    ]);
    expect(submitIncident).toHaveBeenCalledTimes(1);
    expect(submitIncident).toHaveBeenCalledWith(
      'team-lehi-mtb',
      expect.objectContaining({ clientMutationId: 'mut-inc-1' }),
    );
    expect(await listPendingMutations()).toEqual([]);
  });

  it('retains failed mutations for retry while draining succeeded mutations', async () => {
    await enqueueMutation({
      mutationId: 'mut-ok',
      kind: 'attendance',
      eventId: 'ev-ok',
      queuedAt: 1000,
      payload: {
        athleteId: 'ath-1',
        abcdePassed: true,
        checkedInAt: '2026-08-18T23:30:00.000Z',
        clientMutationId: 'mut-ok',
      },
    });
    await enqueueMutation({
      mutationId: 'mut-fail',
      kind: 'incident',
      teamId: 'team-lehi-mtb',
      queuedAt: 1500,
      payload: {
        eventId: 'ev-ok',
        athleteId: 'ath-1',
        occurredAt: '2026-08-19T00:15:00.000Z',
        severity: 'moderate',
        description: 'Flat tire + minor bruise',
        actionTaken: 'Escorted to trailhead',
        clientMutationId: 'mut-fail',
      },
    });

    const result = await flushPendingMutations({
      syncAttendanceBatch: vi.fn().mockResolvedValue(undefined),
      submitIncident: vi.fn().mockRejectedValue(new Error('Network offline')),
    });

    expect(result).toEqual({ syncedCount: 1, failedCount: 1, remainingCount: 1 });
    const remaining = await listPendingMutations();
    expect(remaining.map((m) => m.mutationId)).toEqual(['mut-fail']);
  });

  it('chunks large offline attendance queues into batches of <=100 records', async () => {
    for (let i = 0; i < 105; i++) {
      await enqueueMutation({
        mutationId: `mut-chunk-${i}`,
        kind: 'attendance',
        eventId: 'ev-big',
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
    const result = await flushPendingMutations({
      syncAttendanceBatch: vi.fn(async (_eventId, records) => {
        batchSizes.push(records.length);
      }),
      submitIncident: vi.fn().mockResolvedValue(undefined),
    });

    expect(batchSizes).toEqual([100, 5]);
    expect(result).toEqual({ syncedCount: 105, failedCount: 0, remainingCount: 0 });
  });

  it('wipes all cached medical cards and queued mutations on sign-out via clearAllOfflineData', async () => {
    await saveTrailheadPack(makePack('ev-wipe-1'));
    await saveTrailheadPack(makePack('ev-wipe-2'));
    await enqueueMutation({
      mutationId: 'mut-wipe-1',
      kind: 'attendance',
      eventId: 'ev-wipe-1',
      queuedAt: Date.now(),
      payload: {
        athleteId: 'ath-1',
        abcdePassed: true,
        checkedInAt: '2026-08-18T23:30:00.000Z',
        clientMutationId: 'mut-wipe-1',
      },
    });

    expect(await listCachedTrailheadPacks()).toHaveLength(2);
    expect(await listPendingMutations()).toHaveLength(1);

    await clearAllOfflineData();

    expect(await listCachedTrailheadPacks()).toEqual([]);
    expect(await listPendingMutations()).toEqual([]);
    expect(
      mockIdb._dumpStore('squadlogic-trailhead-offline', 'packs'),
    ).toHaveLength(0);
    expect(
      mockIdb._dumpStore('squadlogic-trailhead-offline', 'outbox'),
    ).toHaveLength(0);
  });

  it('supports direct deleteTrailheadPack and removeMutations helpers', async () => {
    await saveTrailheadPack(makePack('ev-del'));
    await deleteTrailheadPack('ev-del');
    expect(await loadTrailheadPack('ev-del')).toBeNull();

    await enqueueMutation({
      mutationId: 'mut-del-1',
      kind: 'attendance',
      eventId: 'ev-del',
      queuedAt: 1000,
      payload: {
        athleteId: 'ath-1',
        abcdePassed: false,
        clientMutationId: 'mut-del-1',
      },
    });
    await removeMutations([]);
    expect(await listPendingMutations()).toHaveLength(1);
    await removeMutations(['mut-del-1']);
    expect(await listPendingMutations()).toHaveLength(0);
  });

  it('purges unauthorized, mismatched-user, mismatched-org, and untagged Trailhead caches via purgeUnauthorizedTeamCaches', async () => {
    trace("FR-017-AC-6");
    await saveTrailheadPack({
      ...makePack('ev-keep'),
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-b',
      event: { ...makePack('ev-keep').event, teamId: 'team-b' },
    });
    await saveTrailheadPack({
      ...makePack('ev-revoked-team'),
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-a',
      event: { ...makePack('ev-revoked-team').event, teamId: 'team-a' },
    });
    await saveTrailheadPack({
      ...makePack('ev-other-user'),
      userId: 'user-2',
      organizationId: 'org-1',
      teamId: 'team-b',
      event: { ...makePack('ev-other-user').event, teamId: 'team-b' },
    });
    await saveTrailheadPack(makePack('ev-untagged'));

    await enqueueMutation({
      mutationId: 'mut-keep',
      kind: 'incident',
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-b',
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
      kind: 'incident',
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-a',
      queuedAt: 2000,
      payload: {
        athleteId: 'ath-2',
        occurredAt: '2026-08-19T00:16:00.000Z',
        severity: 'minor',
        description: 'Chain drop',
        actionTaken: 'Fixed',
        clientMutationId: 'mut-revoked',
      },
    });

    await purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-b']);

    const remainingPacks = await listCachedTrailheadPacks();
    expect(remainingPacks.map((p) => p.eventId)).toEqual(['ev-keep']);
    const remainingMuts = await listPendingMutations();
    expect(remainingMuts.map((m) => m.mutationId)).toEqual(['mut-keep']);

    // Org-wide allowAllOrgTeams retains all org teams for same (userId, orgId) while purging other users/orgs
    await saveTrailheadPack({
      ...makePack('ev-org-team-c'),
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-c',
      event: { ...makePack('ev-org-team-c').event, teamId: 'team-c' },
    });
    await saveTrailheadPack({
      ...makePack('ev-other-org'),
      userId: 'user-1',
      organizationId: 'org-2',
      teamId: 'team-b',
      event: { ...makePack('ev-other-org').event, teamId: 'team-b' },
    });
    await purgeUnauthorizedTeamCaches('user-1', 'org-1', [], {
      allowAllOrgTeams: true,
    });
    const orgWidePacks = await listCachedTrailheadPacks();
    expect(orgWidePacks.map((p) => p.eventId).sort()).toEqual([
      'ev-keep',
      'ev-org-team-c',
    ]);
  });

  it('degrades gracefully when indexedDB is unavailable', async () => {
    vi.stubGlobal('indexedDB', undefined);
    await expect(saveTrailheadPack(makePack('ev-none'))).resolves.toBeUndefined();
    await expect(loadTrailheadPack('ev-none')).resolves.toBeNull();
    await expect(listCachedTrailheadPacks()).resolves.toEqual([]);
    await expect(listPendingMutations()).resolves.toEqual([]);
    await expect(
      purgeUnauthorizedTeamCaches('user-1', 'org-1', ['team-a']),
    ).resolves.toBeUndefined();
    await expect(clearAllOfflineData()).resolves.toBeUndefined();
  });
});
