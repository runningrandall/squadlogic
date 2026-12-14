import { describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  InMemoryKeyValueStorage,
  OFFLINE_CACHE_TTL_MS,
  OfflineStoreEngine,
  type OfflineScope,
} from '../index.js';
import { trace } from '../test-utils/trace.js';

describe('OfflineStoreEngine', () => {
  const scopeAliceTeamA: OfflineScope = {
    userId: 'user:alice',
    organizationId: 'org-1',
    teamId: 'team-a',
  };
  const scopeAliceTeamB: OfflineScope = {
    userId: 'user:alice',
    organizationId: 'org-1',
    teamId: 'team-b',
  };
  const scopeBobTeamA: OfflineScope = {
    userId: 'user:bob',
    organizationId: 'org-1',
    teamId: 'team-a',
  };
  const scopeAliceOrg2TeamA: OfflineScope = {
    userId: 'user:alice',
    organizationId: 'org-2',
    teamId: 'team-a',
  };

  it('strictly isolates cached packs and queued mutations by (userId, organizationId, teamId)', async () => {
    trace("FR-030-AC-2");

    const storage = new InMemoryKeyValueStorage();
    const engine = new OfflineStoreEngine(storage, { now: () => 1_700_000_000_000 });

    await engine.savePack(scopeAliceTeamA, 'trailhead', 'ev-1', {
      title: 'Corner Canyon Practice',
      riders: ['ath-1'],
    });
    await engine.savePack(scopeAliceTeamA, 'lap_tapper', 'race-1', {
      raceName: 'Soldier Hollow',
    });
    await engine.enqueueMutation(scopeAliceTeamA, {
      id: 'mut-1',
      kind: 'attendance',
      payload: { athleteId: 'ath-1' },
    });

    // Authorized scope sees its own packs & outbox
    const pack = await engine.getPack<{ title: string }>(
      scopeAliceTeamA,
      'trailhead',
      'ev-1',
    );
    expect(pack?.data.title).toBe('Corner Canyon Practice');
    expect(await engine.listPacks(scopeAliceTeamA)).toHaveLength(2);
    expect(await engine.listPacks(scopeAliceTeamA, 'lap_tapper')).toHaveLength(1);
    expect(await engine.listPendingMutations(scopeAliceTeamA)).toHaveLength(1);

    // Different team, different user, and different org cannot see Alice's Team A data
    expect(await engine.getPack(scopeAliceTeamB, 'trailhead', 'ev-1')).toBeNull();
    expect(await engine.getPack(scopeBobTeamA, 'trailhead', 'ev-1')).toBeNull();
    expect(await engine.getPack(scopeAliceOrg2TeamA, 'trailhead', 'ev-1')).toBeNull();

    expect(await engine.listPendingMutations(scopeAliceTeamB)).toEqual([]);
    expect(await engine.listPendingMutations(scopeBobTeamA)).toEqual([]);
    expect(await engine.listPendingMutations(scopeAliceOrg2TeamA)).toEqual([]);

    // Rejects blank scope keys to prevent unscoped writes
    await expect(
      engine.savePack(
        { userId: ' ', organizationId: 'org-1', teamId: 'team-a' },
        'trailhead',
        'ev-1',
        {},
      ),
    ).rejects.toThrow(/non-empty userId/i);
  });

  it('enforces 24-hour TTL expiration on cached pack reads and deletes expired entries', async () => {
    trace("FR-030-AC-2");

    let currentTime = 1_700_000_000_000;
    const storage = new InMemoryKeyValueStorage();
    const engine = new OfflineStoreEngine(storage, { now: () => currentTime });

    expect(OFFLINE_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);

    await engine.savePack(scopeAliceTeamA, 'trailhead', 'ev-ttl', {
      medicalCards: [{ athleteId: 'ath-1', allergies: 'Bee stings' }],
    });

    // Valid just before 24h boundary
    currentTime += OFFLINE_CACHE_TTL_MS - 1;
    expect(
      await engine.getPack(scopeAliceTeamA, 'trailhead', 'ev-ttl'),
    ).not.toBeNull();

    // Expired at 24h boundary -> deleted and returns null
    currentTime += 1;
    expect(await engine.getPack(scopeAliceTeamA, 'trailhead', 'ev-ttl')).toBeNull();
    expect(await storage.getAllKeys()).toEqual([]);

    // listPacks also sweeps expired packs
    await engine.savePack(scopeAliceTeamA, 'lap_tapper', 'race-ttl', { laps: [] });
    currentTime += OFFLINE_CACHE_TTL_MS + 1000;
    expect(await engine.listPacks(scopeAliceTeamA)).toEqual([]);
    expect(await storage.getAllKeys()).toEqual([]);
  });

  it('replays outbox in FIFO order, quarantines 401/403/404 failures, and preserves transient 5xx/network errors', async () => {
    trace("FR-030-AC-2");

    let currentTime = 1_700_000_000_000;
    const storage = new InMemoryKeyValueStorage();
    const engine = new OfflineStoreEngine(storage, { now: () => currentTime });

    await engine.enqueueMutation(scopeAliceTeamA, {
      id: 'm1-ok',
      kind: 'attendance',
      payload: { seq: 1 },
      createdAt: currentTime + 1,
    });
    await engine.enqueueMutation(scopeAliceTeamA, {
      id: 'm2-401',
      kind: 'attendance',
      payload: { seq: 2 },
      createdAt: currentTime + 2,
    });
    await engine.enqueueMutation(scopeAliceTeamA, {
      id: 'm3-403',
      kind: 'attendance',
      payload: { seq: 3 },
      createdAt: currentTime + 3,
    });
    await engine.enqueueMutation(scopeAliceTeamA, {
      id: 'm4-404',
      kind: 'lap_tapper',
      payload: { seq: 4 },
      createdAt: currentTime + 4,
    });
    await engine.enqueueMutation(scopeAliceTeamA, {
      id: 'm5-503',
      kind: 'lap_tapper',
      payload: { seq: 5 },
      createdAt: currentTime + 5,
    });

    const attemptedOrder: string[] = [];
    const sender = vi.fn(async (mutation: { id: string }) => {
      attemptedOrder.push(mutation.id);
      if (mutation.id === 'm2-401') {
        throw new ApiClientError('Unauthorized', 401);
      }
      if (mutation.id === 'm3-403') {
        throw new ApiClientError('Forbidden for revoked team', 403);
      }
      if (mutation.id === 'm4-404') {
        throw new ApiClientError('Event deleted', 404);
      }
      if (mutation.id === 'm5-503') {
        throw new ApiClientError('Service unavailable', 503);
      }
    });

    currentTime += 5000;
    const result = await engine.replayPendingMutations(scopeAliceTeamA, sender);

    expect(attemptedOrder).toEqual([
      'm1-ok',
      'm2-401',
      'm3-403',
      'm4-404',
      'm5-503',
    ]);
    expect(result).toEqual({
      succeeded: 1,
      quarantined: 3,
      failedTransient: 1,
      remaining: 1,
      quarantinedIds: ['m2-401', 'm3-403', 'm4-404'],
    });

    // Only transient 503 mutation remains pending
    const pendingAfter = await engine.listPendingMutations(scopeAliceTeamA);
    expect(pendingAfter.map((m) => m.id)).toEqual(['m5-503']);
    expect(pendingAfter[0]!.attempts).toBe(1);

    // Non-retryable 401/403/404 mutations are quarantined with metadata
    const quarantined = await engine.listQuarantinedMutations(scopeAliceTeamA);
    expect(quarantined.map((q) => ({ id: q.id, statusCode: q.statusCode }))).toEqual([
      { id: 'm2-401', statusCode: 401 },
      { id: 'm3-403', statusCode: 403 },
      { id: 'm4-404', statusCode: 404 },
    ]);
    expect(quarantined[1]!.reason).toBe('Forbidden for revoked team');
    expect(quarantined[1]!.quarantinedAt).toBe(currentTime);

    // Subsequent replay ONLY retries m5-503 and never re-sends quarantined items
    const secondRunIds: string[] = [];
    const secondResult = await engine.replayPendingMutations(
      scopeAliceTeamA,
      async (m) => {
        secondRunIds.push(m.id);
      },
    );
    expect(secondRunIds).toEqual(['m5-503']);
    expect(secondResult.succeeded).toBe(1);
    expect(await engine.listPendingMutations(scopeAliceTeamA)).toEqual([]);

    // Dismissing a quarantined mutation removes it cleanly
    expect(await engine.dismissQuarantinedMutation(scopeAliceTeamA, 'm3-403')).toBe(
      true,
    );
    expect(await engine.dismissQuarantinedMutation(scopeAliceTeamA, 'm3-403')).toBe(
      false,
    );
    expect(
      (await engine.listQuarantinedMutations(scopeAliceTeamA)).map((q) => q.id),
    ).toEqual(['m2-401', 'm4-404']);
  });

  it('purges unauthorized teams, cross-user/org caches, and supports full wipeAll without touching unrelated keys', async () => {
    trace("FR-030-AC-2");

    const storage = new InMemoryKeyValueStorage();
    await storage.setItem('theme-preference', 'dark');

    const engine = new OfflineStoreEngine(storage, { now: () => 1_700_000_000_000 });

    await engine.savePack(scopeAliceTeamA, 'trailhead', 'ev-a', { ok: true });
    await engine.savePack(scopeAliceTeamB, 'trailhead', 'ev-b', { ok: true });
    await engine.savePack(scopeBobTeamA, 'trailhead', 'ev-bob', { ok: true });
    await engine.savePack(scopeAliceOrg2TeamA, 'trailhead', 'ev-org2', { ok: true });
    await engine.enqueueMutation(scopeAliceTeamB, {
      id: 'mut-b',
      kind: 'attendance',
      payload: {},
    });

    // Alice now only has active access to team-a in org-1
    const purged = await engine.purgeUnauthorizedTeams('user:alice', 'org-1', [
      'team-a',
    ]);
    expect(purged).toBe(4);

    // Alice's team-a pack survives; team-b, Bob, and org-2 are gone
    expect(await engine.getPack(scopeAliceTeamA, 'trailhead', 'ev-a')).not.toBeNull();
    expect(await engine.getPack(scopeAliceTeamB, 'trailhead', 'ev-b')).toBeNull();
    expect(await engine.listPendingMutations(scopeAliceTeamB)).toEqual([]);
    expect(await engine.getPack(scopeBobTeamA, 'trailhead', 'ev-bob')).toBeNull();
    expect(
      await engine.getPack(scopeAliceOrg2TeamA, 'trailhead', 'ev-org2'),
    ).toBeNull();
    expect(await storage.getItem('theme-preference')).toBe('dark');

    // Org-wide staff retain all teams in their org when allowAllOrgTeams is true
    await engine.savePack(scopeAliceTeamB, 'lap_tapper', 'race-b', { ok: true });
    await engine.savePack(scopeBobTeamA, 'trailhead', 'ev-bob-2', { ok: true });
    const orgWidePurged = await engine.purgeUnauthorizedTeams(
      'user:alice',
      'org-1',
      [],
      { allowAllOrgTeams: true },
    );
    expect(orgWidePurged).toBe(1); // Only Bob's entry purged
    expect(
      await engine.getPack(scopeAliceTeamB, 'lap_tapper', 'race-b'),
    ).not.toBeNull();

    // Full wipeAll on sign-out / account deletion clears all SquadLogic offline keys
    const wiped = await engine.wipeAll();
    expect(wiped).toBe(2);
    expect(await engine.getPack(scopeAliceTeamA, 'trailhead', 'ev-a')).toBeNull();
    expect(await engine.getPack(scopeAliceTeamB, 'lap_tapper', 'race-b')).toBeNull();
    expect(await storage.getItem('theme-preference')).toBe('dark');
  });
});
