/**
 * Zero-dependency IndexedDB offline store for SquadLogic Race Day Feed-Zone / Lap Tapper PWA.
 * Persists cached team start lists, live race clock state, tapped lap split records,
 * and an idempotent pending sync outbox that safely flushes when connectivity returns.
 *
 * Partitioned strictly by (userId, organizationId, teamId) (FR-017-AC-6,
 * FR-017-CON-1) with 24-hour TTL expiration, v2 legacy store purge on upgrade,
 * and non-retryable 401/403/404 outbox quarantine (FR-017-AC-7).
 */

import {
  extractNonRetryableStatus,
  type NonRetryableHttpStatus,
} from './trailhead-offline-db';

export const LAP_TAPPER_DB_NAME = 'squadlogic-lap-tapper-v1';
export const LAP_TAPPER_DB_VERSION = 2;
export const LAP_TAPPER_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSIONS_STORE = 'sessions';
const OUTBOX_STORE = 'outbox';
const QUARANTINE_STORE = 'quarantine';
const SYNC_BATCH_CHUNK_SIZE = 100;

export interface LapTapperScope {
  userId: string;
  organizationId: string;
  teamId: string;
}

export type SeriesStage =
  | 'region_1'
  | 'region_2'
  | 'region_3'
  | 'region_4'
  | 'state'
  | 'other';

export type RiderTapperStatus = 'racing' | 'finished' | 'dnf' | 'dns';
export type SyncableRaceStatus = 'finished' | 'dnf' | 'dns';

export interface LapTapperCachedRider {
  athleteId: string;
  athleteName: string;
  category: string;
  bibNumber?: string | null;
  grade?: number | null;
}

export interface LapTapperRiderProgress {
  status: RiderTapperStatus;
  tapTimestampsMs: number[];
  lapSplitsSeconds: number[];
  totalTimeSeconds?: number;
  lastMutationId?: string;
  notes?: string;
}

export interface LapTapperSession {
  sessionId: string;
  userId: string;
  organizationId: string;
  teamId: string;
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  clockStartedAtMs: number | null;
  riders: LapTapperCachedRider[];
  riderState: Record<string, LapTapperRiderProgress>;
  cachedAt?: number;
  updatedAt: number;
}

export interface LapTapperSyncEntry {
  athleteId: string;
  athleteName?: string;
  category: string;
  status?: SyncableRaceStatus;
  lapSplitsSeconds: number[];
  totalTimeSeconds?: number;
  clientMutationId: string;
  notes?: string;
}

export interface LapTapperOutboxItem {
  mutationId: string;
  userId: string;
  organizationId: string;
  teamId: string;
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  payload: LapTapperSyncEntry;
  queuedAt: number;
}

export interface QuarantinedLapTapperMutation {
  mutationId: string;
  userId: string;
  organizationId: string;
  teamId: string;
  raceId: string;
  raceName: string;
  athleteId: string;
  statusCode: NonRetryableHttpStatus;
  reason: string;
  quarantinedAt: number;
}

export interface LapTapperBatchSyncPayload {
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  laps: LapTapperSyncEntry[];
}

export interface FlushLapTapperResult {
  syncedCount: number;
  failedCount: number;
  quarantinedCount: number;
  remainingCount: number;
  quarantined: QuarantinedLapTapperMutation[];
}

function isValidScope(
  scope: Partial<LapTapperScope> | null | undefined,
): scope is LapTapperScope {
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

function assertValidScope(scope: Partial<LapTapperScope>, context: string): LapTapperScope {
  if (!isValidScope(scope)) {
    throw new Error(
      `${context} requires non-empty (userId, organizationId, teamId) scope`,
    );
  }
  return scope;
}

function matchesScope(
  record: { userId?: string; organizationId?: string; teamId?: string },
  scope: LapTapperScope,
): boolean {
  return (
    record.userId === scope.userId &&
    record.organizationId === scope.organizationId &&
    record.teamId === scope.teamId
  );
}

function getSessionCachedAt(session: LapTapperSession): number {
  return session.cachedAt ?? session.updatedAt;
}

function formatQuarantineReason(statusCode: NonRetryableHttpStatus, err: unknown): string {
  const detail = err instanceof Error && err.message ? err.message : '';
  if (statusCode === 401) {
    return detail || 'Session expired (HTTP 401). Sign in again before syncing.';
  }
  if (statusCode === 403) {
    return detail || 'Permission denied for this team (HTTP 403 Forbidden).';
  }
  return detail || 'Target team or race record was not found (HTTP 404).';
}

export function makeLapTapperSessionId(
  scope: LapTapperScope,
  raceId: string,
): string {
  assertValidScope(scope, 'makeLapTapperSessionId');
  return `${scope.userId}::${scope.organizationId}::${scope.teamId}::${raceId}`;
}

export function generateLapMutationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `lap-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function roundSplitSeconds(seconds: number): number {
  return Math.max(0.1, Math.round(seconds * 100) / 100);
}

export function computeLapSplitFromClock(
  clockStartedAtMs: number,
  previousTapTimestampsMs: number[],
  tapTimestampMs: number,
): { splitSeconds: number; totalSeconds: number } {
  const prevMs =
    previousTapTimestampsMs.length > 0
      ? previousTapTimestampsMs[previousTapTimestampsMs.length - 1]
      : clockStartedAtMs;
  const splitSeconds = roundSplitSeconds((tapTimestampMs - prevMs) / 1000);
  const totalSeconds = roundSplitSeconds((tapTimestampMs - clockStartedAtMs) / 1000);
  return { splitSeconds, totalSeconds };
}

export function formatRaceClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(clamped / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(LAP_TAPPER_DB_NAME, LAP_TAPPER_DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = req.result;
      const oldVersion =
        typeof (event as IDBVersionChangeEvent)?.oldVersion === 'number'
          ? (event as IDBVersionChangeEvent).oldVersion
          : 0;

      // Purge untagged v1 legacy stores during upgrade (FR-017-AC-6, FR-017-CON-1)
      if (oldVersion < LAP_TAPPER_DB_VERSION) {
        if (
          db.objectStoreNames.contains(SESSIONS_STORE) &&
          typeof db.deleteObjectStore === 'function'
        ) {
          db.deleteObjectStore(SESSIONS_STORE);
        }
        if (
          db.objectStoreNames.contains(OUTBOX_STORE) &&
          typeof db.deleteObjectStore === 'function'
        ) {
          db.deleteObjectStore(OUTBOX_STORE);
        }
        if (
          db.objectStoreNames.contains(QUARANTINE_STORE) &&
          typeof db.deleteObjectStore === 'function'
        ) {
          db.deleteObjectStore(QUARANTINE_STORE);
        }
      }

      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'sessionId' });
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

export async function saveLapTapperSession(session: LapTapperSession): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const scope = assertValidScope(
    {
      userId: session.userId,
      organizationId: session.organizationId,
      teamId: session.teamId,
    },
    'saveLapTapperSession',
  );
  const now = Date.now();
  const updatedAt = session.updatedAt || now;
  const cachedAt = session.cachedAt ?? updatedAt;
  const record: LapTapperSession = {
    ...session,
    userId: scope.userId,
    organizationId: scope.organizationId,
    teamId: scope.teamId,
    sessionId: makeLapTapperSessionId(scope, session.raceId),
    cachedAt,
    updatedAt,
  };
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readwrite');
        tx.objectStore(SESSIONS_STORE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function loadLapTapperSession(
  scope: LapTapperScope,
  raceId: string,
  now = Date.now(),
): Promise<LapTapperSession | null> {
  if (typeof indexedDB === 'undefined') return null;
  if (!isValidScope(scope) || !raceId) return null;

  const sessionId = raceId.includes('::')
    ? raceId
    : makeLapTapperSessionId(scope, raceId);

  const record = await withDb(
    (db) =>
      new Promise<LapTapperSession | undefined>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readonly');
        const req = tx.objectStore(SESSIONS_STORE).get(sessionId);
        req.onsuccess = () => resolve(req.result as LapTapperSession | undefined);
        req.onerror = () => reject(req.error);
      }),
  );

  if (!record || !matchesScope(record, scope)) return null;
  if (now - getSessionCachedAt(record) > LAP_TAPPER_SESSION_TTL_MS) {
    await deleteLapTapperSession(scope, record.raceId);
    return null;
  }
  return record;
}

export async function listLapTapperSessions(
  scope: LapTapperScope,
  now = Date.now(),
): Promise<LapTapperSession[]> {
  if (typeof indexedDB === 'undefined') return [];
  if (!isValidScope(scope)) return [];

  const all = await withDb(
    (db) =>
      new Promise<LapTapperSession[]>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readonly');
        const req = tx.objectStore(SESSIONS_STORE).getAll();
        req.onsuccess = () => resolve((req.result as LapTapperSession[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );

  const fresh: LapTapperSession[] = [];
  const expiredIds: string[] = [];
  for (const session of all) {
    if (now - getSessionCachedAt(session) > LAP_TAPPER_SESSION_TTL_MS) {
      expiredIds.push(session.sessionId);
    } else if (matchesScope(session, scope)) {
      fresh.push(session);
    }
  }

  if (expiredIds.length > 0) {
    await withDb(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(SESSIONS_STORE, 'readwrite');
          const store = tx.objectStore(SESSIONS_STORE);
          for (const id of expiredIds) store.delete(id);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }),
    );
  }

  return fresh.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function purgeExpiredLapTapperSessions(
  now = Date.now(),
): Promise<number> {
  if (typeof indexedDB === 'undefined') return 0;
  const all = await withDb(
    (db) =>
      new Promise<LapTapperSession[]>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readonly');
        const req = tx.objectStore(SESSIONS_STORE).getAll();
        req.onsuccess = () => resolve((req.result as LapTapperSession[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );

  const expiredIds = all
    .filter((s) => now - getSessionCachedAt(s) > LAP_TAPPER_SESSION_TTL_MS)
    .map((s) => s.sessionId);

  if (expiredIds.length === 0) return 0;

  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readwrite');
        const store = tx.objectStore(SESSIONS_STORE);
        for (const id of expiredIds) store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );

  return expiredIds.length;
}

export async function deleteLapTapperSession(
  scope: LapTapperScope,
  raceId: string,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  if (!isValidScope(scope) || !raceId) return;
  const sessionId = raceId.includes('::')
    ? raceId
    : makeLapTapperSessionId(scope, raceId);
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readwrite');
        tx.objectStore(SESSIONS_STORE).delete(sessionId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function enqueueLapTapperMutation(
  item: LapTapperOutboxItem,
): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  assertValidScope(
    {
      userId: item.userId,
      organizationId: item.organizationId,
      teamId: item.teamId,
    },
    'enqueueLapTapperMutation',
  );
  await withDb(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readwrite');
        tx.objectStore(OUTBOX_STORE).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      }),
  );
}

export async function listPendingLapTapperMutations(
  scope: LapTapperScope,
): Promise<LapTapperOutboxItem[]> {
  if (typeof indexedDB === 'undefined') return [];
  if (!isValidScope(scope)) return [];

  const all = await withDb(
    (db) =>
      new Promise<LapTapperOutboxItem[]>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readonly');
        const req = tx.objectStore(OUTBOX_STORE).getAll();
        req.onsuccess = () => resolve((req.result as LapTapperOutboxItem[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
  return all
    .filter((item) => matchesScope(item, scope))
    .sort((a, b) => a.queuedAt - b.queuedAt);
}

export async function removeLapTapperMutations(mutationIds: string[]): Promise<void> {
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

async function quarantineLapTapperMutations(
  items: QuarantinedLapTapperMutation[],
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

export async function listQuarantinedLapTapperMutations(
  scope: LapTapperScope,
): Promise<QuarantinedLapTapperMutation[]> {
  if (typeof indexedDB === 'undefined') return [];
  if (!isValidScope(scope)) return [];

  const all = await withDb(
    (db) =>
      new Promise<QuarantinedLapTapperMutation[]>((resolve, reject) => {
        const tx = db.transaction(QUARANTINE_STORE, 'readonly');
        const req = tx.objectStore(QUARANTINE_STORE).getAll();
        req.onsuccess = () =>
          resolve((req.result as QuarantinedLapTapperMutation[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
  return all
    .filter((item) => matchesScope(item, scope))
    .sort((a, b) => b.quarantinedAt - a.quarantinedAt);
}

export async function dismissQuarantinedLapTapperMutations(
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

export async function flushLapTapperOutbox(
  scope: LapTapperScope,
  syncBatch: (teamId: string, batch: LapTapperBatchSyncPayload) => Promise<void>,
): Promise<FlushLapTapperResult> {
  if (!isValidScope(scope)) {
    return {
      syncedCount: 0,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    };
  }

  const pending = await listPendingLapTapperMutations(scope).catch(() => []);
  if (pending.length === 0) {
    return {
      syncedCount: 0,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    };
  }

  const grouped = new Map<
    string,
    {
      teamId: string;
      meta: Omit<LapTapperBatchSyncPayload, 'laps'>;
      items: LapTapperOutboxItem[];
    }
  >();

  for (const item of pending) {
    const key = makeLapTapperSessionId(
      {
        userId: item.userId,
        organizationId: item.organizationId,
        teamId: item.teamId,
      },
      item.raceId,
    );
    const bucket = grouped.get(key) ?? {
      teamId: item.teamId,
      meta: {
        raceId: item.raceId,
        raceName: item.raceName,
        raceDate: item.raceDate,
        seasonYear: item.seasonYear,
        seriesStage: item.seriesStage,
      },
      items: [],
    };
    bucket.meta = {
      raceId: item.raceId,
      raceName: item.raceName,
      raceDate: item.raceDate,
      seasonYear: item.seasonYear,
      seriesStage: item.seriesStage,
    };
    bucket.items.push(item);
    grouped.set(key, bucket);
  }

  const syncedIds: string[] = [];
  const quarantinedItems: QuarantinedLapTapperMutation[] = [];
  let failedCount = 0;

  for (const bucket of grouped.values()) {
    for (let offset = 0; offset < bucket.items.length; offset += SYNC_BATCH_CHUNK_SIZE) {
      const itemChunk = bucket.items.slice(offset, offset + SYNC_BATCH_CHUNK_SIZE);
      const lapChunk = itemChunk.map((i) => i.payload);
      const idChunk = itemChunk.map((i) => i.mutationId);
      try {
        await syncBatch(bucket.teamId, {
          ...bucket.meta,
          laps: lapChunk,
        });
        syncedIds.push(...idChunk);
      } catch (err) {
        const statusCode = extractNonRetryableStatus(err);
        if (statusCode) {
          const now = Date.now();
          const reason = formatQuarantineReason(statusCode, err);
          for (const item of itemChunk) {
            quarantinedItems.push({
              mutationId: item.mutationId,
              userId: item.userId,
              organizationId: item.organizationId,
              teamId: item.teamId,
              raceId: item.raceId,
              raceName: item.raceName,
              athleteId: item.payload.athleteId,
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
    await removeLapTapperMutations(syncedIds);
  }
  if (quarantinedItems.length > 0) {
    await quarantineLapTapperMutations(quarantinedItems);
  }

  const remaining = await listPendingLapTapperMutations(scope).catch(() => []);
  return {
    syncedCount: syncedIds.length,
    failedCount,
    quarantinedCount: quarantinedItems.length,
    remainingCount: remaining.length,
    quarantined: quarantinedItems,
  };
}

export interface PurgeLapTapperCachesOptions {
  allowAllOrgTeams?: boolean;
  now?: number;
}

/**
 * Purges cached Lap Tapper sessions, queued outbox mutations, and quarantined
 * items belonging to untagged legacy records, mismatched userId/organizationId,
 * revoked teamIds, or expired (>24h) sessions (FR-017-AC-6, FR-017-CON-1).
 * Safe in SSR / jsdom / no-IndexedDB environments.
 */
export async function purgeUnauthorizedTeamCaches(
  userId: string,
  organizationId: string,
  activeTeamIds: string[],
  options?: PurgeLapTapperCachesOptions,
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
      const [sessions, outboxItems, quarantined] = await Promise.all([
        new Promise<LapTapperSession[]>((resolve, reject) => {
          const tx = db.transaction(SESSIONS_STORE, 'readonly');
          const req = tx.objectStore(SESSIONS_STORE).getAll();
          req.onsuccess = () =>
            resolve((req.result as LapTapperSession[]) ?? []);
          req.onerror = () => reject(req.error);
        }),
        new Promise<LapTapperOutboxItem[]>((resolve, reject) => {
          const tx = db.transaction(OUTBOX_STORE, 'readonly');
          const req = tx.objectStore(OUTBOX_STORE).getAll();
          req.onsuccess = () =>
            resolve((req.result as LapTapperOutboxItem[]) ?? []);
          req.onerror = () => reject(req.error);
        }),
        new Promise<QuarantinedLapTapperMutation[]>((resolve, reject) => {
          const tx = db.transaction(QUARANTINE_STORE, 'readonly');
          const req = tx.objectStore(QUARANTINE_STORE).getAll();
          req.onsuccess = () =>
            resolve((req.result as QuarantinedLapTapperMutation[]) ?? []);
          req.onerror = () => reject(req.error);
        }),
      ]);

      const sessionIdsToDelete = sessions
        .filter(
          (session) =>
            now - getSessionCachedAt(session) > LAP_TAPPER_SESSION_TTL_MS ||
            !isAuthorized({
              userId: session.userId,
              organizationId: session.organizationId,
              teamId: session.teamId,
            }),
        )
        .map((session) => session.sessionId);

      const mutationIdsToDelete = outboxItems
        .filter(
          (item) =>
            !isAuthorized({
              userId: item.userId,
              organizationId: item.organizationId,
              teamId: item.teamId,
            }),
        )
        .map((item) => item.mutationId);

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
        sessionIdsToDelete.length === 0 &&
        mutationIdsToDelete.length === 0 &&
        quarantinedIdsToDelete.length === 0
      ) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(
          [SESSIONS_STORE, OUTBOX_STORE, QUARANTINE_STORE],
          'readwrite',
        );
        const sessionsStore = tx.objectStore(SESSIONS_STORE);
        const outboxStore = tx.objectStore(OUTBOX_STORE);
        const quarantineStore = tx.objectStore(QUARANTINE_STORE);
        for (const id of sessionIdsToDelete) sessionsStore.delete(id);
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

export async function clearAllLapTapperData(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    await withDb(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(
            [SESSIONS_STORE, OUTBOX_STORE, QUARANTINE_STORE],
            'readwrite',
          );
          tx.objectStore(SESSIONS_STORE).clear();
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

export async function clearLapTapperOfflineData(): Promise<void> {
  await clearAllLapTapperData();
}
