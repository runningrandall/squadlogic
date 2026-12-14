/**
 * Mobile Race Day Lap Tapper screen controller (`FR-030`, `FR-030-AC-3`, `FR-030-AC-4`).
 *
 * - Strictly requires `isFieldOpsRole(effectiveRole)` (`RideLeader`+); throws
 *   `ForbiddenScreenError` for non-field-ops roles.
 * - Enforces large gloved touch target metadata (`minTouchTargetPt: 56` from theme).
 * - Caches active race-day pack offline (`kind: 'lap_tapper'`, 24h TTL).
 * - Records lap splits offline-first into `OfflineStoreEngine` outbox, triggers
 *   `lapHaptics.onLapTap()` on every tap and `lapHaptics.onLapUndo()` on undo,
 *   and triggers `lapHaptics.onSyncSuccess()` or `lapHaptics.onQuarantineWarning()`
 *   when replaying splits online.
 */

import {
  type CachedOfflinePack,
  type LapTapperSyncReport,
  type OfflineScope,
  type OfflineStoreEngine,
  type QuarantinedOfflineMutation,
  type QueuedOfflineMutation,
  type ReplayMutationsResult,
  type SeriesStage,
  type SquadLogicApiClient,
  type SubmitRaceLapInput,
  type TeamRaceSeasonOverview,
  type UserRole,
} from '@squadlogic/shared';
import type { LapHaptics } from '../adapters/lap-haptics.js';
import { assertFieldOpsScreenAccess } from '../navigation/tabs.js';
import { MOBILE_TOUCH_TARGETS } from '../theme/theme.js';

export type LapTapperScreenApiClient = Pick<
  SquadLogicApiClient,
  'listRaceEvents' | 'submitRaceLap'
>;

export interface LapTapperRaceMetadata {
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
}

export interface LapTapperRacePack {
  race: LapTapperRaceMetadata;
  overview: TeamRaceSeasonOverview;
  cachedAtIso: string;
}

export interface LapTapperMutationPayload {
  raceEventId: string;
  submission: SubmitRaceLapInput;
}

export interface RecordLapTapInput {
  race: LapTapperRaceMetadata;
  athleteId: string;
  athleteName?: string;
  category?: string;
  lapSplitSeconds: number;
  notes?: string;
  clientMutationId?: string;
}

export interface RecordLapTapResult {
  readonly mutation: QueuedOfflineMutation<LapTapperMutationPayload>;
  readonly lapNumber: number;
  readonly lapSplitsSeconds: number[];
  readonly totalTimeSeconds: number;
  readonly minTouchTargetPt: number;
}

export interface UndoLapTapResult {
  readonly undoneSplitSeconds: number | null;
  readonly lapSplitsSeconds: number[];
  readonly mutation: QueuedOfflineMutation<LapTapperMutationPayload> | null;
}

export interface LapTapperQuarantineBanner {
  readonly count: number;
  readonly hasBanner: boolean;
  readonly items: QuarantinedOfflineMutation<LapTapperMutationPayload>[];
}

export interface LapTapperReplayResult {
  readonly result: ReplayMutationsResult;
  readonly quarantinedBanner: LapTapperQuarantineBanner;
}

export interface LapTapperScreenControllerDeps {
  scope: OfflineScope;
  effectiveRole: UserRole | undefined | null;
  apiClient: LapTapperScreenApiClient;
  offlineStore: OfflineStoreEngine;
  lapHaptics: LapHaptics;
  now?: () => number;
  generateMutationId?: () => string;
}

export class LapTapperScreenController {
  readonly scope: OfflineScope;
  readonly effectiveRole: UserRole | undefined | null;
  readonly minTouchTargetPt: number = MOBILE_TOUCH_TARGETS.glovedAction;

  private readonly apiClient: LapTapperScreenApiClient;
  private readonly offlineStore: OfflineStoreEngine;
  private readonly lapHaptics: LapHaptics;
  private readonly now: () => number;
  private readonly generateMutationId: () => string;

  private readonly splitsByAthleteKey = new Map<string, number[]>();
  private quarantinedMutations: QuarantinedOfflineMutation<LapTapperMutationPayload>[] =
    [];
  private mutationCounter = 0;

  constructor(deps: LapTapperScreenControllerDeps) {
    assertFieldOpsScreenAccess('lap-tapper', deps.effectiveRole);
    this.scope = { ...deps.scope };
    this.effectiveRole = deps.effectiveRole;
    this.apiClient = deps.apiClient;
    this.offlineStore = deps.offlineStore;
    this.lapHaptics = deps.lapHaptics;
    this.now = deps.now ?? (() => Date.now());
    this.generateMutationId =
      deps.generateMutationId ??
      (() => {
        this.mutationCounter += 1;
        return `lap-${this.now().toString(36)}-${String(this.mutationCounter).padStart(4, '0')}`;
      });
  }

  private athleteSplitKey(raceId: string, athleteId: string): string {
    return `${raceId}::${athleteId}`;
  }

  getAthleteSplits(raceId: string, athleteId: string): number[] {
    return [...(this.splitsByAthleteKey.get(this.athleteSplitKey(raceId, athleteId)) ?? [])];
  }

  getQuarantinedCount(): number {
    return this.quarantinedMutations.length;
  }

  async refreshQuarantinedBanner(): Promise<LapTapperQuarantineBanner> {
    const items =
      await this.offlineStore.listQuarantinedMutations<LapTapperMutationPayload>(
        this.scope,
      );
    this.quarantinedMutations = items;
    return {
      count: items.length,
      hasBanner: items.length > 0,
      items: [...items],
    };
  }

  async dismissQuarantined(mutationId: string): Promise<boolean> {
    const dismissed = await this.offlineStore.dismissQuarantinedMutation(
      this.scope,
      mutationId,
    );
    await this.refreshQuarantinedBanner();
    return dismissed;
  }

  async loadRacePack(
    race: LapTapperRaceMetadata,
    options?: { preferOffline?: boolean },
  ): Promise<{
    pack: LapTapperRacePack;
    source: 'network' | 'cache';
    cachedAt: number;
    expiresAt: number;
  }> {
    if (!options?.preferOffline) {
      try {
        const overview = await this.apiClient.listRaceEvents(
          this.scope.teamId,
          {
            seasonYear: race.seasonYear,
            raceId: race.raceId,
          },
        );
        const pack: LapTapperRacePack = {
          race,
          overview,
          cachedAtIso: new Date(this.now()).toISOString(),
        };
        const cached = await this.offlineStore.savePack(
          this.scope,
          'lap_tapper',
          race.raceId,
          pack,
        );
        await this.refreshQuarantinedBanner();
        return {
          pack,
          source: 'network',
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
        };
      } catch (networkError: unknown) {
        const cached = await this.getCachedRacePack(race.raceId);
        if (cached) {
          await this.refreshQuarantinedBanner();
          return {
            pack: cached.data,
            source: 'cache',
            cachedAt: cached.cachedAt,
            expiresAt: cached.expiresAt,
          };
        }
        throw networkError;
      }
    }

    const cached = await this.getCachedRacePack(race.raceId);
    if (!cached) {
      throw new Error(
        `No unexpired offline Lap Tapper pack cached for race "${race.raceId}".`,
      );
    }
    await this.refreshQuarantinedBanner();
    return {
      pack: cached.data,
      source: 'cache',
      cachedAt: cached.cachedAt,
      expiresAt: cached.expiresAt,
    };
  }

  getCachedRacePack(
    raceId: string,
  ): Promise<CachedOfflinePack<LapTapperRacePack> | null> {
    return this.offlineStore.getPack<LapTapperRacePack>(
      this.scope,
      'lap_tapper',
      raceId,
    );
  }

  async recordLapTap(input: RecordLapTapInput): Promise<RecordLapTapResult> {
    if (!Number.isFinite(input.lapSplitSeconds) || input.lapSplitSeconds <= 0) {
      throw new Error('Lap split seconds must be a positive finite number.');
    }

    const key = this.athleteSplitKey(input.race.raceId, input.athleteId);
    const updatedSplits = [
      ...(this.splitsByAthleteKey.get(key) ?? []),
      input.lapSplitSeconds,
    ];
    this.splitsByAthleteKey.set(key, updatedSplits);

    const totalTimeSeconds = updatedSplits.reduce((sum, s) => sum + s, 0);
    const clientMutationId =
      input.clientMutationId ?? this.generateMutationId();

    const submission: SubmitRaceLapInput = {
      raceId: input.race.raceId,
      raceName: input.race.raceName,
      raceDate: input.race.raceDate,
      seasonYear: input.race.seasonYear,
      seriesStage: input.race.seriesStage,
      laps: [
        {
          athleteId: input.athleteId,
          ...(input.athleteName ? { athleteName: input.athleteName } : {}),
          ...(input.category ? { category: input.category } : {}),
          status: 'finished',
          lapSplitsSeconds: [...updatedSplits],
          totalTimeSeconds,
          clientMutationId,
          ...(input.notes ? { notes: input.notes } : {}),
        },
      ],
    };

    const mutation =
      await this.offlineStore.enqueueMutation<LapTapperMutationPayload>(
        this.scope,
        {
          id: clientMutationId,
          kind: 'lap_tapper_split',
          payload: {
            raceEventId: input.race.raceId,
            submission,
          },
        },
      );

    await this.lapHaptics.onLapTap();

    return {
      mutation,
      lapNumber: updatedSplits.length,
      lapSplitsSeconds: [...updatedSplits],
      totalTimeSeconds,
      minTouchTargetPt: this.minTouchTargetPt,
    };
  }

  async undoLastLap(
    race: LapTapperRaceMetadata,
    athleteId: string,
  ): Promise<UndoLapTapResult> {
    const key = this.athleteSplitKey(race.raceId, athleteId);
    const currentSplits = [...(this.splitsByAthleteKey.get(key) ?? [])];
    if (currentSplits.length === 0) {
      await this.lapHaptics.onLapUndo();
      return {
        undoneSplitSeconds: null,
        lapSplitsSeconds: [],
        mutation: null,
      };
    }

    const undoneSplitSeconds = currentSplits.pop() ?? null;
    this.splitsByAthleteKey.set(key, currentSplits);

    const totalTimeSeconds = currentSplits.reduce((sum, s) => sum + s, 0);
    const clientMutationId = this.generateMutationId();

    const submission: SubmitRaceLapInput = {
      raceId: race.raceId,
      raceName: race.raceName,
      raceDate: race.raceDate,
      seasonYear: race.seasonYear,
      seriesStage: race.seriesStage,
      laps: [
        {
          athleteId,
          lapSplitsSeconds: [...currentSplits],
          ...(currentSplits.length > 0 ? { totalTimeSeconds } : {}),
          clientMutationId,
        },
      ],
    };

    const mutation =
      await this.offlineStore.enqueueMutation<LapTapperMutationPayload>(
        this.scope,
        {
          id: clientMutationId,
          kind: 'lap_tapper_undo',
          payload: {
            raceEventId: race.raceId,
            submission,
          },
        },
      );

    await this.lapHaptics.onLapUndo();

    return {
      undoneSplitSeconds,
      lapSplitsSeconds: [...currentSplits],
      mutation,
    };
  }

  async replayOutbox(): Promise<LapTapperReplayResult> {
    const result =
      await this.offlineStore.replayPendingMutations<LapTapperMutationPayload>(
        this.scope,
        async (mutation) => {
          const report: LapTapperSyncReport =
            await this.apiClient.submitRaceLap(
              this.scope.teamId,
              mutation.payload.raceEventId,
              mutation.payload.submission,
            );
          void report;
        },
      );

    if (result.quarantined > 0) {
      await this.lapHaptics.onQuarantineWarning();
    } else if (result.succeeded > 0) {
      await this.lapHaptics.onSyncSuccess();
    }

    const quarantinedBanner = await this.refreshQuarantinedBanner();
    return {
      result,
      quarantinedBanner,
    };
  }
}
