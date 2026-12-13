/**
 * Zero-dependency IndexedDB offline store for SquadLogic Race Day Feed-Zone / Lap Tapper PWA.
 * Persists cached team start lists, live race clock state, tapped lap split records,
 * and an idempotent pending sync outbox that safely flushes when connectivity returns.
 */

export const LAP_TAPPER_DB_NAME = 'squadlogic-lap-tapper-v1';
const DB_VERSION = 1;
const SESSIONS_STORE = 'sessions';
const OUTBOX_STORE = 'outbox';
const SYNC_BATCH_CHUNK_SIZE = 100;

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
  userId?: string;
  organizationId?: string;
  teamId: string;
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  clockStartedAtMs: number | null;
  riders: LapTapperCachedRider[];
  riderState: Record<string, LapTapperRiderProgress>;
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
  userId?: string;
  organizationId?: string;
  teamId: string;
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  payload: LapTapperSyncEntry;
  queuedAt: number;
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
  remainingCount: number;
}

export function makeLapTapperSessionId(teamId: string, raceId: string): string {
  return `${teamId}::${raceId}`;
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
    const req = indexedDB.open(LAP_TAPPER_DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        db.createObjectStore(SESSIONS_STORE, { keyPath: 'sessionId' });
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

export async function saveLapTapperSession(session: LapTapperSession): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const record: LapTapperSession = {
    ...session,
    updatedAt: session.updatedAt || Date.now(),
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
  sessionId: string,
): Promise<LapTapperSession | null> {
  if (typeof indexedDB === 'undefined') return null;
  const record = await withDb(
    (db) =>
      new Promise<LapTapperSession | undefined>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readonly');
        const req = tx.objectStore(SESSIONS_STORE).get(sessionId);
        req.onsuccess = () => resolve(req.result as LapTapperSession | undefined);
        req.onerror = () => reject(req.error);
      }),
  );
  return record ?? null;
}

export async function listLapTapperSessions(): Promise<LapTapperSession[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await withDb(
    (db) =>
      new Promise<LapTapperSession[]>((resolve, reject) => {
        const tx = db.transaction(SESSIONS_STORE, 'readonly');
        const req = tx.objectStore(SESSIONS_STORE).getAll();
        req.onsuccess = () => resolve((req.result as LapTapperSession[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteLapTapperSession(sessionId: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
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

export async function listPendingLapTapperMutations(): Promise<LapTapperOutboxItem[]> {
  if (typeof indexedDB === 'undefined') return [];
  const all = await withDb(
    (db) =>
      new Promise<LapTapperOutboxItem[]>((resolve, reject) => {
        const tx = db.transaction(OUTBOX_STORE, 'readonly');
        const req = tx.objectStore(OUTBOX_STORE).getAll();
        req.onsuccess = () => resolve((req.result as LapTapperOutboxItem[]) ?? []);
        req.onerror = () => reject(req.error);
      }),
  );
  return all.sort((a, b) => a.queuedAt - b.queuedAt);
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

export async function flushLapTapperOutbox(
  syncBatch: (teamId: string, batch: LapTapperBatchSyncPayload) => Promise<void>,
): Promise<FlushLapTapperResult> {
  const pending = await listPendingLapTapperMutations().catch(() => []);
  if (pending.length === 0) {
    return { syncedCount: 0, failedCount: 0, remainingCount: 0 };
  }

  const grouped = new Map<
    string,
    {
      teamId: string;
      meta: Omit<LapTapperBatchSyncPayload, 'laps'>;
      mutationIds: string[];
      laps: LapTapperSyncEntry[];
    }
  >();

  for (const item of pending) {
    const key = makeLapTapperSessionId(item.teamId, item.raceId);
    const bucket = grouped.get(key) ?? {
      teamId: item.teamId,
      meta: {
        raceId: item.raceId,
        raceName: item.raceName,
        raceDate: item.raceDate,
        seasonYear: item.seasonYear,
        seriesStage: item.seriesStage,
      },
      mutationIds: [],
      laps: [],
    };
    bucket.meta = {
      raceId: item.raceId,
      raceName: item.raceName,
      raceDate: item.raceDate,
      seasonYear: item.seasonYear,
      seriesStage: item.seriesStage,
    };
    bucket.mutationIds.push(item.mutationId);
    bucket.laps.push(item.payload);
    grouped.set(key, bucket);
  }

  const syncedIds: string[] = [];
  let failedCount = 0;

  for (const bucket of grouped.values()) {
    for (let offset = 0; offset < bucket.laps.length; offset += SYNC_BATCH_CHUNK_SIZE) {
      const lapChunk = bucket.laps.slice(offset, offset + SYNC_BATCH_CHUNK_SIZE);
      const idChunk = bucket.mutationIds.slice(offset, offset + SYNC_BATCH_CHUNK_SIZE);
      try {
        await syncBatch(bucket.teamId, {
          ...bucket.meta,
          laps: lapChunk,
        });
        syncedIds.push(...idChunk);
      } catch {
        failedCount += idChunk.length;
      }
    }
  }

  if (syncedIds.length > 0) {
    await removeLapTapperMutations(syncedIds);
  }

  const remaining = await listPendingLapTapperMutations().catch(() => []);
  return {
    syncedCount: syncedIds.length,
    failedCount,
    remainingCount: remaining.length,
  };
}

export interface PurgeLapTapperCachesOptions {
  allowAllOrgTeams?: boolean;
}

/**
 * Purges cached Lap Tapper sessions and queued outbox mutations belonging to
 * untagged legacy records, mismatched userId/organizationId, or revoked teamIds
 * (FR-017-AC-6). Safe in SSR / jsdom / no-IndexedDB environments.
 */
export async function purgeUnauthorizedTeamCaches(
  userId: string,
  organizationId: string,
  activeTeamIds: string[],
  options?: PurgeLapTapperCachesOptions,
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
      const [sessions, outboxItems] = await Promise.all([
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
      ]);

      const sessionIdsToDelete = sessions
        .filter(
          (session) =>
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

      if (sessionIdsToDelete.length === 0 && mutationIdsToDelete.length === 0) {
        return;
      }

      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction([SESSIONS_STORE, OUTBOX_STORE], 'readwrite');
        const sessionsStore = tx.objectStore(SESSIONS_STORE);
        const outboxStore = tx.objectStore(OUTBOX_STORE);
        for (const id of sessionIdsToDelete) sessionsStore.delete(id);
        for (const id of mutationIdsToDelete) outboxStore.delete(id);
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
          const tx = db.transaction([SESSIONS_STORE, OUTBOX_STORE], 'readwrite');
          tx.objectStore(SESSIONS_STORE).clear();
          tx.objectStore(OUTBOX_STORE).clear();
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
