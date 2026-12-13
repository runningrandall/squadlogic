/**
 * Zero-dependency IndexedDB offline store for SquadLogic Trailhead PWA.
 * Caches TrailheadPacks (including medical cards with 24h auto-expiry) and
 * queues offline attendance / incident mutations for idempotent sync.
 *
 * Partitioned strictly by (userId, organizationId, teamId) (FR-017-AC-6,
 * FR-017-CON-1) with automatic legacy store purge on v2 schema upgrade and
 * non-retryable 401/403/404 outbox quarantine (FR-017-AC-7).
 */

export const TRAILHEAD_DB_NAME = 'squadlogic-trailhead-offline';
export const TRAILHEAD_DB_VERSION = 2;
const PACK_STORE = 'packs';
const OUTBOX_STORE = 'outbox';
const QUARANTINE_STORE = 'quarantine';
export const PACK_TTL_MS = 24 * 60 * 60 * 1000;
const ATTENDANCE_BATCH_CHUNK_SIZE = 100;

export interface OfflineScope {
  userId: string;
  organizationId: string;
  teamId: string;
}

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
  storageKey: string;
  eventId: string;
  userId: string;
  organizationId: string;
  teamId: string;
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

export type SaveTrailheadPackInput = Omit<
  CachedTrailheadPack,
  'storageKey' | 'eventId' | 'cachedAt'
>;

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
      userId: string;
      organizationId: string;
      teamId: string;
      payload: CachedAttendance;
      queuedAt: number;
    }
  | {
      mutationId: string;
      kind: 'incident';
      teamId: string;
      userId: string;
      organizationId: string;
      payload: OfflineIncidentPayload;
      queuedAt: number;
    };

export type NonRetryableHttpStatus = 401 | 403 | 404;

export interface QuarantinedTrailheadMutation {
  mutationId: string;
  kind: 'attendance' | 'incident';
  userId: string;
  organizationId: string;
  teamId: string;
  eventId?: string;
  statusCode: NonRetryableHttpStatus;
  reason: string;
  quarantinedAt: number;
}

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
  quarantinedCount: number;
  remainingCount: number;
  quarantined: QuarantinedTrailheadMutation[];
}

function isValidScope(scope: Partial<OfflineScope> | null | undefined): scope is OfflineScope {
  return Boolean(
    scope &&
      typeof scope.userId === 'string' &&
      scope.userId.length > 0 &&
      typeof scope.organizationId === 'string' &&
      scope.organizationId.length > 0 &&
      typeof scope.teamId === 'string' &&
      scope.teamId.length > 0,
  );
}

function assertValidScope(scope: Partial<OfflineScope>, context: string): OfflineScope {
  if (!isValidScope(scope)) {
    throw new Error(
      `${context} requires non-empty (userId, organizationId, teamId) scope`,
    );
  }
  return scope;
}

function matchesScope(
  record: { userId?: string; organizationId?: string; teamId?: string },
  scope: OfflineScope,
): boolean {
  return (
    record.userId === scope.userId &&
    record.organizationId === scope.organizationId &&
    record.teamId === scope.teamId
  );
}

export function makeTrailheadPackKey(scope: OfflineScope, eventId: string): string {
  assertValidScope(scope, 'makeTrailheadPackKey');
  return `${scope.userId}::${scope.organizationId}::${scope.teamId}::${eventId}`;
}

export function extractNonRetryableStatus(err: unknown): NonRetryableHttpStatus | null {
  if (err && typeof err === 'object') {
    const candidate =
      (err as { status?: unknown }).status ??
      (err as { statusCode?: unknown }).statusCode ??
      (err as { response?: { status?: unknown } }).response?.status;
    if (candidate === 401 || candidate === 403 || candidate === 404) {
      return candidate;
    }
  }
  if (err instanceof Error) {
    const match = err.message.match(/\b(401|403|404)\b/);
    if (match) {
      return Number(match[1]) as NonRetryableHttpStatus;
    }
    if (/forbidden/i.test(err.message)) return 403;
    if (/unauthorized/i.test(err.message)) return 401;
  }
  return null;
}

function formatQuarantineReason(statusCode: NonRetryableHttpStatus, err: unknown): string {
  const detail = err instanceof Error && err.message ? err.message : '';
  if (statusCode === 401) {
    return detail || 'Session expired (HTTP 401). Sign in again before retrying.';
  }
  if (statusCode === 403) {
    return detail || 'Permission denied for this team (HTTP 403 Forbidden).';
  }
  return detail || 'Target practice or team record was not found (HTTP 404).';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(TRAILHEAD_DB_NAME, TRAILHEAD_DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion =
        typeof (event as IDBVersionChangeEvent)?.oldVersion === 'number'
          ? (event as IDBVersionChangeEvent).oldVersion
          : 0;

      // Purge untagged v1 legacy stores during upgrade so zero pre-partitioned
      // medical cards or outbox items survive (FR-017-AC-6, FR-017-CON-1).
      if (oldVersion < TRAILHEAD_DB_VERSION) {
        if (db.objectStoreNames.contains(PACK_STORE) && typeof db.deleteObjectStore === 'function') {
          db.deleteObjectStore(PACK_STORE);
        }
        if (db.objectStoreNames.contains(OUTBOX_STORE) && typeof db.deleteObjectStore === 'function') {
          db.deleteObjectStore(OUTBOX_STORE);
        }
        if (
          db.objectStoreNames.contains(QUARANTINE_STORE) &&
          typeof db.deleteObjectStore === 'function'
        ) {
          db.deleteObjectStore(QUARANTINE_STORE);
        }
      }

      if (!db.objectStoreNames.contains(PACK_STORE)) {
        db.createObjectStore(PACK_STORE, { keyPath: 'storageKey' });
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        db.createObjectStore(OUTBOX_STORE, { keyPath: 'mutationId' });
      }
      if (!db.objectStoreNames.contains(QUARANTINE_STORE)) {
        db.createObjectStore(QUARANTINE_STORE, { keyPath: 'mutationId' });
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
  pack: SaveTrailheadPackInput,
  options?: { cachedAt?: number },
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const scope = assertValidScope(
    {
      userId: pack.userId,
      organizationId: pack.organizationId,
      teamId: pack.teamId,
    },
    'saveTrailheadPack',
  );
  const eventId = pack.event.eventId;
  const record: CachedTrailheadPack = {
    ...pack,
    userId: scope.userId,
    organizationId: scope.organizationId,
    teamId: scope.teamId,
    storageKey: makeTrailheadPackKey(scope, eventId),
    eventId,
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
  scope: OfflineScope,
  eventId: string,
  now = Date.now(),
): Promise<CachedTrailheadPack | null> {
  if (typeof indexedDB === 'undefined') return null;
  if (!isValidScope(scope) || !eventId) return null;

  const storageKey = makeTrailheadPackKey(scope, eventId);
  const record = await withDb(
    (db) =>
      new Promise<CachedTrailheadPack | undefined>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readonly');
        const req = tx.objectStore(PACK_STORE).get(storageKey);
        req.onsuccess = () => resolve(req.result as CachedTrailheadPack | undefined);
        req.onerror = () => reject(req.error);
      }),
  );

  if (!record || !matchesScope(record, scope)) return null;
  if (now - record.cachedAt > PACK_TTL_MS) {
    await deleteTrailheadPack(scope, eventId);
    return null;
  }
  return record;
}

export async function listCachedTrailheadPacks(
  scope: OfflineScope,
  now = Date.now(),
): Promise<CachedTrailheadPack[]> {
  if (typeof indexedDB === 'undefined') return [];
  if (!isValidScope(scope)) return [];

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
  const expiredKeys: string[] = [];
  for (const pack of all) {
    if (now - pack.cachedAt > PACK_TTL_MS) {
      expiredKeys.push(pack.storageKey);
    } else if (matchesScope(pack, scope)) {
      fresh.push(pack);
    }
  }

  if (expiredKeys.length > 0) {
    await withDb(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(PACK_STORE, 'readwrite');
          const store = tx.objectStore(PACK_STORE);
          for (const key of expiredKeys) store.delete(key);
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

  const expiredKeys = all
    .filter((pack) => now - pack.cachedAt > PACK_TTL_MS)
    .map((pack) => pack.storageKey);

  if (expiredKeys.length === 0) return 0;

  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readwrite');
        const store = tx.objectStore(PACK_STORE);
        for (const key of expiredKeys) store.delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );

  return expiredKeys.length;
}

export async function deleteTrailheadPack(
  scope: OfflineScope,
  eventId: string,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  if (!isValidScope(scope) || !eventId) return;
  const storageKey = makeTrailheadPackKey(scope, eventId);
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PACK_STORE, 'readwrite');
        tx.objectStore(PACK_STORE).delete(storageKey);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function enqueueMutation(mutation: OfflineMutation): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  assertValidScope(
    {
      userId: mutation.userId,
      organizationId: mutation.organizationId,
      teamId: mutation.teamId,
    },
    'enqueueMutation',
  );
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

export async function listPendingMutations(
  scope: OfflineScope,
): Promise<OfflineMutation[]> {
  if (typeof indexedDB === 'undefined') return [];
  if (!isValidScope(scope)) return [];

  const all = await withDb(
    (db) =>
      new Promise<OfflineMutation[]>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readonly');
        const req = tx.objectStore(OUTBOX_STORE).getAll();
        req.onsuccess = () => resolve((req.result as OfflineMutation[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
  return all
    .filter((mut) => matchesScope(mut, scope))
    .sort((a, b) => a.queuedAt - b.queuedAt);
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

async function quarantineMutations(
  items: QuarantinedTrailheadMutation[],
): Promise<void> {
  if (items.length === 0 || typeof indexedDB === 'undefined') return;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction([OUTBOX_STORE, QUARANTINE_STORE], 'readwrite');
        const outboxStore = tx.objectStore(OUTBOX_STORE);
        const quarantineStore = tx.objectStore(QUARANTINE_STORE);
        for (const item of items) {
          outboxStore.delete(item.mutationId);
          quarantineStore.put(item);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function listQuarantinedMutations(
  scope: OfflineScope,
): Promise<QuarantinedTrailheadMutation[]> {
  if (typeof indexedDB === 'undefined') return [];
  if (!isValidScope(scope)) return [];

  const all = await withDb(
    (db) =>
      new Promise<QuarantinedTrailheadMutation[]>((resolve, reject) => {
        const tx = db.transaction(QUARANTINE_STORE, 'readonly');
        const req = tx.objectStore(QUARANTINE_STORE).getAll();
        req.onsuccess = () =>
          resolve((req.result as QuarantinedTrailheadMutation[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
  return all
    .filter((item) => matchesScope(item, scope))
    .sort((a, b) => b.quarantinedAt - a.quarantinedAt);
}

export async function dismissQuarantinedMutations(
  mutationIds: string[],
): Promise<void> {
  if (mutationIds.length === 0 || typeof indexedDB === 'undefined') return;
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(QUARANTINE_STORE, 'readwrite');
        const store = tx.objectStore(QUARANTINE_STORE);
        for (const id of mutationIds) store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function flushPendingMutations(
  scope: OfflineScope,
  handlers: FlushOutboxHandlers,
): Promise<FlushOutboxResult> {
  if (!isValidScope(scope)) {
    return {
      syncedCount: 0,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    };
  }

  const pending = await listPendingMutations(scope).catch(() => []);
  if (pending.length === 0) {
    return {
      syncedCount: 0,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    };
  }

  const syncedIds: string[] = [];
  const quarantinedItems: QuarantinedTrailheadMutation[] = [];
  let failedCount = 0;

  const attendanceByEvent = new Map<
    string,
    {
      eventId: string;
      mutations: Extract<OfflineMutation, { kind: 'attendance' }>[];
    }
  >();

  for (const mut of pending) {
    if (mut.kind === 'attendance') {
      const bucketKey = `${mut.userId}::${mut.organizationId}::${mut.teamId}::${mut.eventId}`;
      const bucket = attendanceByEvent.get(bucketKey) ?? {
        eventId: mut.eventId,
        mutations: [],
      };
      bucket.mutations.push(mut);
      attendanceByEvent.set(bucketKey, bucket);
    } else {
      try {
        await handlers.submitIncident(mut.teamId, mut.payload);
        syncedIds.push(mut.mutationId);
      } catch (err) {
        const statusCode = extractNonRetryableStatus(err);
        if (statusCode) {
          quarantinedItems.push({
            mutationId: mut.mutationId,
            kind: 'incident',
            userId: mut.userId,
            organizationId: mut.organizationId,
            teamId: mut.teamId,
            eventId: mut.payload.eventId,
            statusCode,
            reason: formatQuarantineReason(statusCode, err),
            quarantinedAt: Date.now(),
          });
        } else {
          failedCount += 1;
        }
      }
    }
  }

  for (const bucket of attendanceByEvent.values()) {
    for (
      let offset = 0;
      offset < bucket.mutations.length;
      offset += ATTENDANCE_BATCH_CHUNK_SIZE
    ) {
      const mutChunk = bucket.mutations.slice(
        offset,
        offset + ATTENDANCE_BATCH_CHUNK_SIZE,
      );
      const recordChunk = mutChunk.map((m) => m.payload);
      const idChunk = mutChunk.map((m) => m.mutationId);
      try {
        await handlers.syncAttendanceBatch(bucket.eventId, recordChunk);
        syncedIds.push(...idChunk);
      } catch (err) {
        const statusCode = extractNonRetryableStatus(err);
        if (statusCode) {
          const now = Date.now();
          const reason = formatQuarantineReason(statusCode, err);
          for (const m of mutChunk) {
            quarantinedItems.push({
              mutationId: m.mutationId,
              kind: 'attendance',
              userId: m.userId,
              organizationId: m.organizationId,
              teamId: m.teamId,
              eventId: m.eventId,
              statusCode,
              reason,
              quarantinedAt: now,
            });
          }
        } else {
          failedCount += idChunk.length;
        }
      }
    }
  }

  if (syncedIds.length > 0) {
    await removeMutations(syncedIds);
  }
  if (quarantinedItems.length > 0) {
    await quarantineMutations(quarantinedItems);
  }

  const remaining = await listPendingMutations(scope).catch(() => []);
  return {
    syncedCount: syncedIds.length,
    failedCount,
    quarantinedCount: quarantinedItems.length,
    remainingCount: remaining.length,
    quarantined: quarantinedItems,
  };
}

export interface PurgeTeamCachesOptions {
  allowAllOrgTeams?: boolean;
  now?: number;
}

/**
 * Purges cached Trailhead packs, queued outbox mutations, and quarantined items
 * belonging to untagged legacy records, mismatched userId/organizationId,
 * revoked teamIds, or expired packs (FR-017-AC-6, FR-017-CON-1).
 * Safe in SSR / jsdom / no-IndexedDB environments.
 */
export async function purgeUnauthorizedTeamCaches(
  userId: string,
  organizationId: string,
  activeTeamIds: string[],
  options?: PurgeTeamCachesOptions,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const allowAllOrgTeams = Boolean(options?.allowAllOrgTeams);
  const now = options?.now ?? Date.now();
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
      const [packs, mutations, quarantined] = await Promise.all([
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
        new Promise<QuarantinedTrailheadMutation[]>((resolve, reject) => {
          const tx = db.transaction(QUARANTINE_STORE, 'readonly');
          const req = tx.objectStore(QUARANTINE_STORE).getAll();
          req.onsuccess = () =>
            resolve((req.result as QuarantinedTrailheadMutation[]) ?? []);
          req.onerror = () => reject(req.error);
        }),
      ]);

      const packKeysToDelete = packs
        .filter(
          (pack) =>
            now - pack.cachedAt > PACK_TTL_MS ||
            !isAuthorized({
              userId: pack.userId,
              organizationId: pack.organizationId,
              teamId: pack.teamId,
            }),
        )
        .map((pack) => pack.storageKey);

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

      const quarantinedIdsToDelete = quarantined
        .filter(
          (item) =>
            !isAuthorized({
              userId: item.userId,
              organizationId: item.organizationId,
              teamId: item.teamId,
            }),
        )
        .map((item) => item.mutationId);

      if (
        packKeysToDelete.length === 0 &&
        mutationIdsToDelete.length === 0 &&
        quarantinedIdsToDelete.length === 0
      ) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(
          [PACK_STORE, OUTBOX_STORE, QUARANTINE_STORE],
          'readwrite',
        );
        const packStore = tx.objectStore(PACK_STORE);
        const outboxStore = tx.objectStore(OUTBOX_STORE);
        const quarantineStore = tx.objectStore(QUARANTINE_STORE);
        for (const key of packKeysToDelete) packStore.delete(key);
        for (const id of mutationIdsToDelete) outboxStore.delete(id);
        for (const id of quarantinedIdsToDelete) quarantineStore.delete(id);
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
          const tx = db.transaction(
            [PACK_STORE, OUTBOX_STORE, QUARANTINE_STORE],
            'readwrite',
          );
          tx.objectStore(PACK_STORE).clear();
          tx.objectStore(OUTBOX_STORE).clear();
          tx.objectStore(QUARANTINE_STORE).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }),
    );
  } catch {
    // Ignore IndexedDB cleanup errors in unsupported/private environments
  }
}
