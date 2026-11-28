/**
 * Zero-dependency IndexedDB offline store for SquadLogic Trailhead PWA.
 * Caches TrailheadPacks (including medical cards with 24h auto-expiry) and
 * queues offline attendance / incident mutations for idempotent sync.
 */

const DB_NAME = 'squadlogic-trailhead-offline';
const DB_VERSION = 1;
const PACK_STORE = 'packs';
const OUTBOX_STORE = 'outbox';
const PACK_TTL_MS = 24 * 60 * 60 * 1000;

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

export type OfflineMutation =
  | {
      mutationId: string;
      kind: 'attendance';
      eventId: string;
      payload: CachedAttendance;
      queuedAt: number;
    }
  | {
      mutationId: string;
      kind: 'incident';
      teamId: string;
      payload: {
        eventId?: string;
        athleteId: string;
        occurredAt: string;
        severity: 'minor' | 'moderate' | 'severe';
        description: string;
        actionTaken: string;
        clientMutationId: string;
      };
      queuedAt: number;
    };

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

export async function saveTrailheadPack(pack: Omit<CachedTrailheadPack, 'eventId' | 'cachedAt'>): Promise<void> {
  const db = await openDb();
  const record: CachedTrailheadPack = {
    ...pack,
    eventId: pack.event.eventId,
    cachedAt: Date.now(),
  };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readwrite');
    tx.objectStore(PACK_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadTrailheadPack(eventId: string): Promise<CachedTrailheadPack | null> {
  const db = await openDb();
  const record = await new Promise<CachedTrailheadPack | undefined>((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readonly');
    const req = tx.objectStore(PACK_STORE).get(eventId);
    req.onsuccess = () => resolve(req.result as CachedTrailheadPack | undefined);
    req.onerror = () => reject(req.error);
  });

  if (!record) return null;
  if (Date.now() - record.cachedAt > PACK_TTL_MS) {
    await deleteTrailheadPack(eventId);
    return null;
  }
  return record;
}

export async function listCachedTrailheadPacks(): Promise<CachedTrailheadPack[]> {
  const db = await openDb();
  const all = await new Promise<CachedTrailheadPack[]>((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readonly');
    const req = tx.objectStore(PACK_STORE).getAll();
    req.onsuccess = () => resolve((req.result as CachedTrailheadPack[]) ?? []);
    req.onerror = () => reject(req.error);
  });

  const now = Date.now();
  return all.filter((p) => now - p.cachedAt <= PACK_TTL_MS);
}

export async function deleteTrailheadPack(eventId: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(PACK_STORE, 'readwrite');
    tx.objectStore(PACK_STORE).delete(eventId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function enqueueMutation(mutation: OfflineMutation): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).put(mutation);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listPendingMutations(): Promise<OfflineMutation[]> {
  const db = await openDb();
  return new Promise<OfflineMutation[]>((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readonly');
    const req = tx.objectStore(OUTBOX_STORE).getAll();
    req.onsuccess = () => resolve((req.result as OfflineMutation[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

export async function removeMutations(mutationIds: string[]): Promise<void> {
  if (mutationIds.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    const store = tx.objectStore(OUTBOX_STORE);
    for (const id of mutationIds) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearAllOfflineData(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([PACK_STORE, OUTBOX_STORE], 'readwrite');
      tx.objectStore(PACK_STORE).clear();
      tx.objectStore(OUTBOX_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore IndexedDB cleanup errors in unsupported/private environments
  }
}
