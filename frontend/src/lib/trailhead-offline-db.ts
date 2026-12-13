/**
 * Zero-dependency IndexedDB offline store for SquadLogic Trailhead PWA.
 * Caches TrailheadPacks (including medical cards with 24h auto-expiry) and
 * queues offline attendance / incident mutations for idempotent sync.
 */

const DB_NAME = 'squadlogic-trailhead-offline';
const DB_VERSION = 1;
const PACK_STORE = 'packs';
const OUTBOX_STORE = 'outbox';
export const PACK_TTL_MS = 24 * 60 * 60 * 1000;
const ATTENDANCE_BATCH_CHUNK_SIZE = 100;

export interface CachedTrailheadMedicalCard {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade: number | null;
  groupId: string | null;
  groupName: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  allergies: string | null;
  medicalConditions: string | null;
  medications: string | null;
  dietaryNotes: string | null;
}

export interface CachedAttendance {
  athleteId: string;
  groupId?: string | null;
  abcdePassed: boolean;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  clientMutationId: string;
  notes?: string | null;
}

export interface CachedTrailheadPack {
  eventId: string;
  userId?: string;
  organizationId?: string;
  teamId?: string;
  cachedAt: number;
  generatedAt: string;
  event: {
    eventId: string;
    teamId: string;
    title: string;
    startsAt: string;
    endsAt: string;
    locationName: string;
    weatherStatus: string;
    sessionPlan?: {
      warmup: string;
      skillFocus: string;
      mainSet: string;
      coachNotes: string;
    } | null;
  };
  groups: { groupId: string; name: string }[];
  riders: CachedTrailheadMedicalCard[];
  attendance: CachedAttendance[];
}

export type OfflineIncidentPayload = {
  eventId?: string;
  athleteId: string;
  occurredAt: string;
  severity: 'minor' | 'moderate' | 'severe';
  description: string;
  actionTaken: string;
  clientMutationId: string;
};

export type OfflineMutation =
  | {
      mutationId: string;
      kind: 'attendance';
      eventId: string;
      userId?: string;
      organizationId?: string;
      teamId?: string;
      payload: CachedAttendance;
      queuedAt: number;
    }
  | {
      mutationId: string;
      kind: 'incident';
      teamId: string;
      userId?: string;
      organizationId?: string;
      payload: OfflineIncidentPayload;
      queuedAt: number;
    };

export interface FlushOutboxHandlers {
  syncAttendanceBatch: (
    eventId: string,
    records: CachedAttendance[],
  ) => Promise<void>;
  submitIncident: (
    teamId: string,
    payload: OfflineIncidentPayload,
  ) => Promise<void>;
}

export interface FlushOutboxResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PACK_STORE)) {
        db.createObjectStore(PACK_STORE, { keyPath: 'eventId' });
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        db.createObjectStore(OUTBOX_STORE, { keyPath: 'mutationId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openDb();
  try {
    return await fn(db);
  } finally {
    if (typeof db.close === 'function') {
      db.close();
    }
  }
}

export async function saveTrailheadPack(
  pack: Omit<CachedTrailheadPack, 'eventId' | 'cachedAt'>,
  options?: { cachedAt?: number },
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const record: CachedTrailheadPack = {
    ...pack,
    eventId: pack.event.eventId,
    cachedAt: options?.cachedAt ?? Date.now(),
  };
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readwrite');
        tx.objectStore(PACK_STORE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function loadTrailheadPack(
  eventId: string,
  now = Date.now(),
): Promise<CachedTrailheadPack | null> {
  if (typeof indexedDB === 'undefined') return null;
  const record = await withDb(
    (db) =>
      new Promise<CachedTrailheadPack | undefined>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readonly');
        const req = tx.objectStore(PACK_STORE).get(eventId);
        req.onsuccess = () => resolve(req.result as CachedTrailheadPack | undefined);
        req.onerror = () => reject(req.error);
      }),
  );

  if (!record) return null;
  if (now - record.cachedAt > PACK_TTL_MS) {
    await deleteTrailheadPack(eventId);
    return null;
  }
  return record;
}

export async function listCachedTrailheadPacks(
  now = Date.now(),
): Promise<CachedTrailheadPack[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await withDb(
    (db) =>
      new Promise<CachedTrailheadPack[]>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readonly');
        const req = tx.objectStore(PACK_STORE).getAll();
        req.onsuccess = () => resolve((req.result as CachedTrailheadPack[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );

  const fresh: CachedTrailheadPack[] = [];
  const expiredIds: string[] = [];
  for (const pack of all) {
    if (now - pack.cachedAt > PACK_TTL_MS) {
      expiredIds.push(pack.eventId);
    } else {
      fresh.push(pack);
    }
  }

  if (expiredIds.length > 0) {
    await withDb(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(PACK_STORE, 'readwrite');
          const store = tx.objectStore(PACK_STORE);
          for (const id of expiredIds) store.delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }),
    );
  }

  return fresh;
}

export async function purgeExpiredTrailheadPacks(
  now = Date.now(),
): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  const all = await withDb(
    (db) =>
      new Promise<CachedTrailheadPack[]>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readonly');
        const req = tx.objectStore(PACK_STORE).getAll();
        req.onsuccess = () => resolve((req.result as CachedTrailheadPack[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );

  const expiredIds = all
    .filter((pack) => now - pack.cachedAt > PACK_TTL_MS)
    .map((pack) => pack.eventId);

  if (expiredIds.length === 0) return 0;

  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readwrite');
        const store = tx.objectStore(PACK_STORE);
        for (const id of expiredIds) store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );

  return expiredIds.length;
}

export async function deleteTrailheadPack(eventId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readwrite');
        tx.objectStore(PACK_STORE).delete(eventId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function enqueueMutation(mutation: OfflineMutation): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readwrite');
        tx.objectStore(OUTBOX_STORE).put(mutation);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function listPendingMutations(): Promise<OfflineMutation[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await withDb(
    (db) =>
      new Promise<OfflineMutation[]>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readonly');
        const req = tx.objectStore(OUTBOX_STORE).getAll();
        req.onsuccess = () => resolve((req.result as OfflineMutation[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
  return all.sort((a, b) => a.queuedAt - b.queuedAt);
}

export async function removeMutations(mutationIds: string[]): Promise<void> {
  if (mutationIds.length === 0 || typeof indexedDB === 'undefined') return;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readwrite');
        const store = tx.objectStore(OUTBOX_STORE);
        for (const id of mutationIds) store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function flushPendingMutations(
  handlers: FlushOutboxHandlers,
): Promise<FlushOutboxResult> {
  const pending = await listPendingMutations().catch(() => []);
  if (pending.length === 0) {
    return { syncedCount: 0, failedCount: 0, remainingCount: 0 };
  }

  const syncedIds: string[] = [];
  let failedCount = 0;

  const attendanceByEvent = new Map<
    string,
    { mutationIds: string[]; records: CachedAttendance[] }
  >();

  for (const mut of pending) {
    if (mut.kind === 'attendance') {
      const bucket = attendanceByEvent.get(mut.eventId) ?? {
        mutationIds: [],
        records: [],
      };
      bucket.mutationIds.push(mut.mutationId);
      bucket.records.push(mut.payload);
      attendanceByEvent.set(mut.eventId, bucket);
    } else {
      try {
        await handlers.submitIncident(mut.teamId, mut.payload);
        syncedIds.push(mut.mutationId);
      } catch {
        failedCount += 1;
      }
    }
  }

  for (const [eventId, bucket] of attendanceByEvent.entries()) {
    for (
      let offset = 0;
      offset < bucket.records.length;
      offset += ATTENDANCE_BATCH_CHUNK_SIZE
    ) {
      const recordChunk = bucket.records.slice(
        offset,
        offset + ATTENDANCE_BATCH_CHUNK_SIZE,
      );
      const idChunk = bucket.mutationIds.slice(
        offset,
        offset + ATTENDANCE_BATCH_CHUNK_SIZE,
      );
      try {
        await handlers.syncAttendanceBatch(eventId, recordChunk);
        syncedIds.push(...idChunk);
      } catch {
        failedCount += idChunk.length;
      }
    }
  }

  if (syncedIds.length > 0) {
    await removeMutations(syncedIds);
  }

  const remaining = await listPendingMutations().catch(() => []);
  return {
    syncedCount: syncedIds.length,
    failedCount,
    remainingCount: remaining.length,
  };
}

export interface PurgeTeamCachesOptions {
  allowAllOrgTeams?: boolean;
}

/**
 * Purges cached Trailhead packs and queued outbox mutations belonging to
 * untagged legacy records, mismatched userId/organizationId, or revoked teamIds
 * (FR-017-AC-6). Safe in SSR / jsdom / no-IndexedDB environments.
 */
export async function purgeUnauthorizedTeamCaches(
  userId: string,
  organizationId: string,
  activeTeamIds: string[],
  options?: PurgeTeamCachesOptions,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const allowAllOrgTeams = Boolean(options?.allowAllOrgTeams);
  const allowedTeams = new Set(activeTeamIds);

  const isAuthorized = (record: {
    userId?: string;
    organizationId?: string;
    teamId?: string;
  }): boolean => {
    if (!userId || !organizationId) return false;
    if (record.userId !== userId || record.organizationId !== organizationId) {
      return false;
    }
    if (!record.teamId) return false;
    return allowAllOrgTeams || allowedTeams.has(record.teamId);
  };

  try {
    await withDb(async (db) => {
      const [packs, mutations] = await Promise.all([
        new Promise<CachedTrailheadPack[]>((resolve, reject) => {
          const tx = db.transaction(PACK_STORE, 'readonly');
          const req = tx.objectStore(PACK_STORE).getAll();
          req.onsuccess = () =>
            resolve((req.result as CachedTrailheadPack[]) ?? []);
          req.onerror = () => reject(req.error);
        }),
        new Promise<OfflineMutation[]>((resolve, reject) => {
          const tx = db.transaction(OUTBOX_STORE, 'readonly');
          const req = tx.objectStore(OUTBOX_STORE).getAll();
          req.onsuccess = () =>
            resolve((req.result as OfflineMutation[]) ?? []);
          req.onerror = () => reject(req.error);
        }),
      ]);

      const packIdsToDelete = packs
        .filter(
          (pack) =>
            !isAuthorized({
              userId: pack.userId,
              organizationId: pack.organizationId,
              teamId: pack.teamId ?? pack.event?.teamId,
            }),
        )
        .map((pack) => pack.eventId);

      const mutationIdsToDelete = mutations
        .filter(
          (mut) =>
            !isAuthorized({
              userId: mut.userId,
              organizationId: mut.organizationId,
              teamId: mut.teamId,
            }),
        )
        .map((mut) => mut.mutationId);

      if (packIdsToDelete.length === 0 && mutationIdsToDelete.length === 0) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([PACK_STORE, OUTBOX_STORE], 'readwrite');
        const packStore = tx.objectStore(PACK_STORE);
        const outboxStore = tx.objectStore(OUTBOX_STORE);
        for (const id of packIdsToDelete) packStore.delete(id);
        for (const id of mutationIdsToDelete) outboxStore.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    // Ignore IndexedDB cleanup errors in unsupported/private environments
  }
}

export async function clearAllOfflineData(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await withDb(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction([PACK_STORE, OUTBOX_STORE], 'readwrite');
          tx.objectStore(PACK_STORE).clear();
          tx.objectStore(OUTBOX_STORE).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }),
    );
  } catch {
    // Ignore IndexedDB cleanup errors in unsupported/private environments
  }
}
