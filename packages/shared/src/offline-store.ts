/**
 * Hexagonal, tenant-partitioned offline storage engine for SquadLogic mobile & web.
 *
 * Enforces:
 * - Strict `(userId, organizationId, teamId)` isolation across cached packs and outbox queues
 * - 24-hour TTL expiration on cached packs (`trailhead`, `lap_tapper`)
 * - Non-retryable `401`/`403`/`404` outbox quarantine (excluded from future replays, never silent loss)
 * - Transient error preservation for retry on reconnect
 * - `purgeUnauthorizedTeams` and `wipeAll` cleanup on membership change, sign-out, or account deletion
 */

export const OFFLINE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const OFFLINE_KEY_PREFIX = 'squadlogic:offline:v1:';

export type OfflinePackKind = 'trailhead' | 'lap_tapper';
export type QuarantineStatusCode = 401 | 403 | 404;

export interface KeyValueStorageAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  getAllKeys(): Promise<string[]>;
}

/** Zero-dependency in-memory adapter for unit tests and ephemeral environments. */
export class InMemoryKeyValueStorage implements KeyValueStorageAdapter {
  private readonly store = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.store.delete(key);
  }

  async getAllKeys(): Promise<string[]> {
    return Array.from(this.store.keys());
  }
}

export interface OfflineScope {
  userId: string;
  organizationId: string;
  teamId: string;
}

export interface CachedOfflinePack<T = unknown> {
  kind: OfflinePackKind;
  packId: string;
  scope: OfflineScope;
  cachedAt: number;
  expiresAt: number;
  data: T;
}

export interface QueuedOfflineMutation<TPayload = unknown> {
  id: string;
  kind: string;
  scope: OfflineScope;
  payload: TPayload;
  createdAt: number;
  attempts: number;
  lastAttemptAt?: number;
  lastError?: string;
}

export interface QuarantinedOfflineMutation<TPayload = unknown>
  extends QueuedOfflineMutation<TPayload> {
  statusCode: QuarantineStatusCode;
  quarantinedAt: number;
  reason: string;
}

export interface EnqueueMutationInput<TPayload = unknown> {
  id?: string;
  kind: string;
  payload: TPayload;
  createdAt?: number;
}

export interface ReplayMutationsResult {
  succeeded: number;
  quarantined: number;
  failedTransient: number;
  remaining: number;
  quarantinedIds: string[];
}

export interface PurgeUnauthorizedTeamsOptions {
  allowAllOrgTeams?: boolean;
}

export interface OfflineStoreEngineOptions {
  ttlMs?: number;
  now?: () => number;
}

type OfflineNamespace = 'pack' | 'outbox' | 'quarantine';

interface ParsedOfflineKey {
  namespace: OfflineNamespace;
  userId: string;
  organizationId: string;
  teamId: string;
  rest: string[];
}

function assertNonEmptySegment(name: string, value: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) {
    throw new Error(`OfflineStoreEngine requires a non-empty ${name}`);
  }
  return trimmed;
}

function normalizeScope(scope: OfflineScope): OfflineScope {
  return {
    userId: assertNonEmptySegment('userId', scope.userId),
    organizationId: assertNonEmptySegment('organizationId', scope.organizationId),
    teamId: assertNonEmptySegment('teamId', scope.teamId),
  };
}

function enc(segment: string): string {
  return encodeURIComponent(segment);
}

function dec(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

function buildScopePrefix(namespace: OfflineNamespace, scope: OfflineScope): string {
  const normalized = normalizeScope(scope);
  return `${OFFLINE_KEY_PREFIX}${namespace}:${enc(normalized.userId)}:${enc(normalized.organizationId)}:${enc(normalized.teamId)}:`;
}

function buildPackKey(
  scope: OfflineScope,
  kind: OfflinePackKind,
  packId: string,
): string {
  const safePackId = assertNonEmptySegment('packId', packId);
  return `${buildScopePrefix('pack', scope)}${enc(kind)}:${enc(safePackId)}`;
}

function buildOutboxKey(scope: OfflineScope, mutationId: string): string {
  const safeId = assertNonEmptySegment('mutationId', mutationId);
  return `${buildScopePrefix('outbox', scope)}${enc(safeId)}`;
}

function buildQuarantineKey(scope: OfflineScope, mutationId: string): string {
  const safeId = assertNonEmptySegment('mutationId', mutationId);
  return `${buildScopePrefix('quarantine', scope)}${enc(safeId)}`;
}

function parseOfflineKey(key: string): ParsedOfflineKey | null {
  if (!key.startsWith(OFFLINE_KEY_PREFIX)) {
    return null;
  }
  const suffix = key.slice(OFFLINE_KEY_PREFIX.length);
  const parts = suffix.split(':');
  if (parts.length < 5) {
    return null;
  }
  const [rawNamespace, rawUserId, rawOrgId, rawTeamId, ...rest] = parts;
  if (
    rawNamespace !== 'pack' &&
    rawNamespace !== 'outbox' &&
    rawNamespace !== 'quarantine'
  ) {
    return null;
  }
  const userId = dec(rawUserId!);
  const organizationId = dec(rawOrgId!);
  const teamId = dec(rawTeamId!);
  if (!userId || !organizationId || !teamId) {
    return null;
  }
  return {
    namespace: rawNamespace,
    userId,
    organizationId,
    teamId,
    rest,
  };
}

function extractHttpStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const record = error as Record<string, unknown>;
  if (typeof record.status === 'number' && Number.isFinite(record.status)) {
    return record.status;
  }
  if (typeof record.statusCode === 'number' && Number.isFinite(record.statusCode)) {
    return record.statusCode;
  }
  return undefined;
}

function isQuarantineStatus(status: number | undefined): status is QuarantineStatusCode {
  return status === 401 || status === 403 || status === 404;
}

function extractErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }
  return 'Offline mutation replay failed';
}

function matchesScope(actual: OfflineScope | undefined, expected: OfflineScope): boolean {
  return (
    actual !== undefined &&
    actual.userId === expected.userId &&
    actual.organizationId === expected.organizationId &&
    actual.teamId === expected.teamId
  );
}

export class OfflineStoreEngine {
  private readonly storage: KeyValueStorageAdapter;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private mutationSeq = 0;

  constructor(
    storage: KeyValueStorageAdapter,
    options: OfflineStoreEngineOptions = {},
  ) {
    this.storage = storage;
    this.ttlMs = options.ttlMs ?? OFFLINE_CACHE_TTL_MS;
    this.now = options.now ?? (() => Date.now());
  }

  // ── Cached Packs (24h TTL, strictly partitioned) ───────────────────────────

  async savePack<T>(
    scope: OfflineScope,
    kind: OfflinePackKind,
    packId: string,
    data: T,
  ): Promise<CachedOfflinePack<T>> {
    const normalized = normalizeScope(scope);
    const safePackId = assertNonEmptySegment('packId', packId);
    const cachedAt = this.now();
    const record: CachedOfflinePack<T> = {
      kind,
      packId: safePackId,
      scope: normalized,
      cachedAt,
      expiresAt: cachedAt + this.ttlMs,
      data,
    };
    const key = buildPackKey(normalized, kind, safePackId);
    await this.storage.setItem(key, JSON.stringify(record));
    return record;
  }

  async getPack<T>(
    scope: OfflineScope,
    kind: OfflinePackKind,
    packId: string,
  ): Promise<CachedOfflinePack<T> | null> {
    const normalized = normalizeScope(scope);
    const key = buildPackKey(normalized, kind, packId);
    const raw = await this.storage.getItem(key);
    if (raw === null) {
      return null;
    }

    let parsed: CachedOfflinePack<T>;
    try {
      parsed = JSON.parse(raw) as CachedOfflinePack<T>;
    } catch {
      await this.storage.removeItem(key);
      return null;
    }

    if (
      !parsed ||
      typeof parsed.cachedAt !== 'number' ||
      !matchesScope(parsed.scope, normalized)
    ) {
      await this.storage.removeItem(key);
      return null;
    }

    const currentTime = this.now();
    const expiresAt =
      typeof parsed.expiresAt === 'number'
        ? parsed.expiresAt
        : parsed.cachedAt + this.ttlMs;

    if (currentTime >= expiresAt || currentTime - parsed.cachedAt >= this.ttlMs) {
      await this.storage.removeItem(key);
      return null;
    }

    return parsed;
  }

  async listPacks<T>(
    scope: OfflineScope,
    kind?: OfflinePackKind,
  ): Promise<CachedOfflinePack<T>[]> {
    const normalized = normalizeScope(scope);
    const prefix = kind
      ? `${buildScopePrefix('pack', normalized)}${enc(kind)}:`
      : buildScopePrefix('pack', normalized);
    const keys = await this.storage.getAllKeys();
    const matchingKeys = keys.filter((k) => k.startsWith(prefix));
    const results: CachedOfflinePack<T>[] = [];
    const currentTime = this.now();

    for (const key of matchingKeys) {
      const raw = await this.storage.getItem(key);
      if (raw === null) continue;
      let parsed: CachedOfflinePack<T>;
      try {
        parsed = JSON.parse(raw) as CachedOfflinePack<T>;
      } catch {
        await this.storage.removeItem(key);
        continue;
      }

      const expiresAt =
        typeof parsed.expiresAt === 'number'
          ? parsed.expiresAt
          : parsed.cachedAt + this.ttlMs;

      if (
        !matchesScope(parsed.scope, normalized) ||
        currentTime >= expiresAt ||
        currentTime - parsed.cachedAt >= this.ttlMs
      ) {
        await this.storage.removeItem(key);
        continue;
      }

      results.push(parsed);
    }

    return results.sort((a, b) => b.cachedAt - a.cachedAt);
  }

  async removePack(
    scope: OfflineScope,
    kind: OfflinePackKind,
    packId: string,
  ): Promise<void> {
    const key = buildPackKey(scope, kind, packId);
    await this.storage.removeItem(key);
  }

  // ── Outbox Queue & Non-Retryable Quarantine ────────────────────────────────

  async enqueueMutation<TPayload>(
    scope: OfflineScope,
    input: EnqueueMutationInput<TPayload>,
  ): Promise<QueuedOfflineMutation<TPayload>> {
    const normalized = normalizeScope(scope);
    const kind = assertNonEmptySegment('kind', input.kind);
    const createdAt = input.createdAt ?? this.now();
    this.mutationSeq += 1;
    const id = input.id
      ? assertNonEmptySegment('id', input.id)
      : `${createdAt.toString(36).padStart(10, '0')}-${String(this.mutationSeq).padStart(6, '0')}`;

    const mutation: QueuedOfflineMutation<TPayload> = {
      id,
      kind,
      scope: normalized,
      payload: input.payload,
      createdAt,
      attempts: 0,
    };

    const key = buildOutboxKey(normalized, id);
    await this.storage.setItem(key, JSON.stringify(mutation));
    return mutation;
  }

  async listPendingMutations<TPayload = unknown>(
    scope: OfflineScope,
  ): Promise<QueuedOfflineMutation<TPayload>[]> {
    const normalized = normalizeScope(scope);
    const prefix = buildScopePrefix('outbox', normalized);
    const keys = await this.storage.getAllKeys();
    const matchingKeys = keys.filter((k) => k.startsWith(prefix));
    const items: QueuedOfflineMutation<TPayload>[] = [];

    for (const key of matchingKeys) {
      const raw = await this.storage.getItem(key);
      if (raw === null) continue;
      try {
        const parsed = JSON.parse(raw) as QueuedOfflineMutation<TPayload>;
        if (matchesScope(parsed.scope, normalized)) {
          items.push(parsed);
        }
      } catch {
        await this.storage.removeItem(key);
      }
    }

    return items.sort(
      (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    );
  }

  async listQuarantinedMutations<TPayload = unknown>(
    scope: OfflineScope,
  ): Promise<QuarantinedOfflineMutation<TPayload>[]> {
    const normalized = normalizeScope(scope);
    const prefix = buildScopePrefix('quarantine', normalized);
    const keys = await this.storage.getAllKeys();
    const matchingKeys = keys.filter((k) => k.startsWith(prefix));
    const items: QuarantinedOfflineMutation<TPayload>[] = [];

    for (const key of matchingKeys) {
      const raw = await this.storage.getItem(key);
      if (raw === null) continue;
      try {
        const parsed = JSON.parse(raw) as QuarantinedOfflineMutation<TPayload>;
        if (matchesScope(parsed.scope, normalized)) {
          items.push(parsed);
        }
      } catch {
        await this.storage.removeItem(key);
      }
    }

    return items.sort(
      (a, b) => a.quarantinedAt - b.quarantinedAt || a.id.localeCompare(b.id),
    );
  }

  async dismissQuarantinedMutation(
    scope: OfflineScope,
    mutationId: string,
  ): Promise<boolean> {
    const key = buildQuarantineKey(scope, mutationId);
    const existing = await this.storage.getItem(key);
    if (existing === null) {
      return false;
    }
    await this.storage.removeItem(key);
    return true;
  }

  async replayPendingMutations<TPayload = unknown>(
    scope: OfflineScope,
    sender: (mutation: QueuedOfflineMutation<TPayload>) => Promise<void>,
  ): Promise<ReplayMutationsResult> {
    const normalized = normalizeScope(scope);
    const pending = await this.listPendingMutations<TPayload>(normalized);

    let succeeded = 0;
    let quarantined = 0;
    let failedTransient = 0;
    const quarantinedIds: string[] = [];

    for (const mutation of pending) {
      const outboxKey = buildOutboxKey(normalized, mutation.id);
      const attemptTime = this.now();

      try {
        await sender(mutation);
        await this.storage.removeItem(outboxKey);
        succeeded += 1;
      } catch (error) {
        const status = extractHttpStatus(error);
        const reason = extractErrorMessage(error);

        if (isQuarantineStatus(status)) {
          const quarantinedRecord: QuarantinedOfflineMutation<TPayload> = {
            ...mutation,
            attempts: mutation.attempts + 1,
            lastAttemptAt: attemptTime,
            lastError: reason,
            statusCode: status,
            quarantinedAt: attemptTime,
            reason,
          };
          const quarantineKey = buildQuarantineKey(normalized, mutation.id);
          await this.storage.setItem(
            quarantineKey,
            JSON.stringify(quarantinedRecord),
          );
          await this.storage.removeItem(outboxKey);
          quarantined += 1;
          quarantinedIds.push(mutation.id);
        } else {
          const retriedRecord: QueuedOfflineMutation<TPayload> = {
            ...mutation,
            attempts: mutation.attempts + 1,
            lastAttemptAt: attemptTime,
            lastError: reason,
          };
          await this.storage.setItem(outboxKey, JSON.stringify(retriedRecord));
          failedTransient += 1;
        }
      }
    }

    return {
      succeeded,
      quarantined,
      failedTransient,
      remaining: failedTransient,
      quarantinedIds,
    };
  }

  // ── Cross-User / Unauthorized-Team Purge & Full Wipe ───────────────────────

  async purgeUnauthorizedTeams(
    userId: string,
    organizationId: string,
    activeTeamIds: readonly string[],
    options?: PurgeUnauthorizedTeamsOptions,
  ): Promise<number> {
    const safeUserId = assertNonEmptySegment('userId', userId);
    const safeOrgId = assertNonEmptySegment('organizationId', organizationId);
    const activeTeamSet = new Set(activeTeamIds);
    const allowAllOrgTeams = options?.allowAllOrgTeams === true;

    const keys = await this.storage.getAllKeys();
    let removed = 0;

    for (const key of keys) {
      if (!key.startsWith(OFFLINE_KEY_PREFIX)) {
        continue;
      }
      const parsed = parseOfflineKey(key);
      if (!parsed) {
        await this.storage.removeItem(key);
        removed += 1;
        continue;
      }

      const sameUser = parsed.userId === safeUserId;
      const sameOrg = parsed.organizationId === safeOrgId;
      const authorizedTeam = allowAllOrgTeams || activeTeamSet.has(parsed.teamId);

      if (!sameUser || !sameOrg || !authorizedTeam) {
        await this.storage.removeItem(key);
        removed += 1;
      }
    }

    return removed;
  }

  async wipeAll(): Promise<number> {
    const keys = await this.storage.getAllKeys();
    let removed = 0;
    for (const key of keys) {
      if (key.startsWith(OFFLINE_KEY_PREFIX)) {
        await this.storage.removeItem(key);
        removed += 1;
      }
    }
    return removed;
  }
}
