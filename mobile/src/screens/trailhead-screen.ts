/**
 * Mobile Trailhead Check-In screen controller (`FR-030`, `FR-030-AC-3`, `FR-030-AC-4`).
 *
 * - Strictly requires `isFieldOpsRole(effectiveRole)` (`RideLeader`+); throws
 *   `ForbiddenScreenError` for `Parent`, `Athlete`, `TeamUser`, `OrgUser`, or `undefined`.
 * - Caches trailhead roster/pack offline via `OfflineStoreEngine` (`kind: 'trailhead'`,
 *   24h TTL, scoped to `(userId, organizationId, teamId)`).
 * - Enqueues attendance check-in/check-out mutations offline-first and replays on
 *   reconnect, exposing quarantined `401`/`403`/`404` mutations cleanly without silent loss.
 * - Gates youth athlete medical & emergency cards behind `BiometricMedicalGate`
 *   (`Face ID` / `Touch ID` / OS passcode fallback), auto-relocking on background or team switch.
 */

import {
  type AttendanceBatchItemInput,
  type AttendanceBatchSyncResult,
  type CachedOfflinePack,
  type OfflineScope,
  type OfflineStoreEngine,
  type QuarantinedOfflineMutation,
  type QueuedOfflineMutation,
  type ReplayMutationsResult,
  type SquadLogicApiClient,
  type TrailheadMedicalCard,
  type TrailheadPack,
  type UserRole,
} from '@squadlogic/shared';
import type {
  AppLifecycleState,
  BiometricMedicalGate,
} from '../adapters/biometric-medical-gate.js';
import { assertFieldOpsScreenAccess } from '../navigation/tabs.js';
import { MOBILE_TOUCH_TARGETS } from '../theme/theme.js';

export type TrailheadScreenApiClient = Pick<
  SquadLogicApiClient,
  'getTrailheadPack' | 'submitAttendance'
>;

export interface TrailheadAttendanceMutationPayload {
  eventId: string;
  record: AttendanceBatchItemInput;
}

export interface TrailheadAttendanceInput {
  athleteId: string;
  groupId?: string | null;
  abcdePassed?: boolean;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  clientMutationId?: string;
  notes?: string;
}

export interface TrailheadPackLoadResult {
  pack: TrailheadPack;
  source: 'network' | 'cache';
  cachedAt: number;
  expiresAt: number;
}

export interface TrailheadQuarantineBanner {
  readonly count: number;
  readonly hasBanner: boolean;
  readonly items: QuarantinedOfflineMutation<TrailheadAttendanceMutationPayload>[];
}

export interface TrailheadReplayResult {
  readonly result: ReplayMutationsResult;
  readonly quarantinedBanner: TrailheadQuarantineBanner;
}

export interface TrailheadScreenControllerDeps {
  scope: OfflineScope;
  effectiveRole: UserRole | undefined | null;
  apiClient: TrailheadScreenApiClient;
  offlineStore: OfflineStoreEngine;
  biometricGate: BiometricMedicalGate;
  now?: () => number;
  generateMutationId?: () => string;
}

export class TrailheadScreenController {
  readonly scope: OfflineScope;
  readonly effectiveRole: UserRole | undefined | null;
  readonly minTouchTargetPt: number = MOBILE_TOUCH_TARGETS.glovedAction;

  private readonly apiClient: TrailheadScreenApiClient;
  private readonly offlineStore: OfflineStoreEngine;
  private readonly biometricGate: BiometricMedicalGate;
  private readonly now: () => number;
  private readonly generateMutationId: () => string;

  private activePack: TrailheadPack | null = null;
  private activeEventId: string | null = null;
  private quarantinedMutations: QuarantinedOfflineMutation<TrailheadAttendanceMutationPayload>[] =
    [];
  private mutationCounter = 0;

  constructor(deps: TrailheadScreenControllerDeps) {
    assertFieldOpsScreenAccess('trailhead', deps.effectiveRole);
    this.scope = { ...deps.scope };
    this.effectiveRole = deps.effectiveRole;
    this.apiClient = deps.apiClient;
    this.offlineStore = deps.offlineStore;
    this.biometricGate = deps.biometricGate;
    this.now = deps.now ?? (() => Date.now());
    this.generateMutationId =
      deps.generateMutationId ??
      (() => {
        this.mutationCounter += 1;
        return `th-${this.now().toString(36)}-${String(this.mutationCounter).padStart(4, '0')}`;
      });
  }

  getQuarantinedCount(): number {
    return this.quarantinedMutations.length;
  }

  getCachedQuarantinedMutations(): QuarantinedOfflineMutation<TrailheadAttendanceMutationPayload>[] {
    return [...this.quarantinedMutations];
  }

  async refreshQuarantinedBanner(): Promise<TrailheadQuarantineBanner> {
    const items =
      await this.offlineStore.listQuarantinedMutations<TrailheadAttendanceMutationPayload>(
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

  async loadPack(
    eventId: string,
    options?: { preferOffline?: boolean },
  ): Promise<TrailheadPackLoadResult> {
    if (!options?.preferOffline) {
      try {
        const pack = await this.apiClient.getTrailheadPack(
          this.scope.teamId,
          eventId,
        );
        const cached = await this.offlineStore.savePack(
          this.scope,
          'trailhead',
          eventId,
          pack,
        );
        this.activePack = pack;
        this.activeEventId = eventId;
        await this.refreshQuarantinedBanner();
        return {
          pack,
          source: 'network',
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
        };
      } catch (networkError: unknown) {
        const cached = await this.getCachedPack(eventId);
        if (cached) {
          this.activePack = cached.data;
          this.activeEventId = eventId;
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

    const cached = await this.getCachedPack(eventId);
    if (!cached) {
      throw new Error(
        `No unexpired offline Trailhead pack cached for event "${eventId}".`,
      );
    }

    this.activePack = cached.data;
    this.activeEventId = eventId;
    await this.refreshQuarantinedBanner();
    return {
      pack: cached.data,
      source: 'cache',
      cachedAt: cached.cachedAt,
      expiresAt: cached.expiresAt,
    };
  }

  getCachedPack(
    eventId: string,
  ): Promise<CachedOfflinePack<TrailheadPack> | null> {
    return this.offlineStore.getPack<TrailheadPack>(
      this.scope,
      'trailhead',
      eventId,
    );
  }

  async enqueueAttendanceMutation(
    eventId: string,
    input: TrailheadAttendanceInput,
  ): Promise<QueuedOfflineMutation<TrailheadAttendanceMutationPayload>> {
    const clientMutationId =
      input.clientMutationId ?? this.generateMutationId();
    const record: AttendanceBatchItemInput = {
      athleteId: input.athleteId,
      ...(input.groupId !== undefined ? { groupId: input.groupId } : {}),
      ...(input.abcdePassed !== undefined
        ? { abcdePassed: input.abcdePassed }
        : {}),
      ...(input.checkedInAt !== undefined
        ? { checkedInAt: input.checkedInAt }
        : {}),
      ...(input.checkedOutAt !== undefined
        ? { checkedOutAt: input.checkedOutAt }
        : {}),
      clientMutationId,
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
    };

    return this.offlineStore.enqueueMutation<TrailheadAttendanceMutationPayload>(
      this.scope,
      {
        id: clientMutationId,
        kind: 'trailhead_attendance',
        payload: {
          eventId,
          record,
        },
      },
    );
  }

  async checkInAthlete(
    eventId: string,
    input: Omit<TrailheadAttendanceInput, 'checkedInAt'> & {
      checkedInAt?: string;
    },
    options?: { isOnline?: boolean },
  ): Promise<{
    mutation: QueuedOfflineMutation<TrailheadAttendanceMutationPayload>;
    replay?: TrailheadReplayResult;
  }> {
    const mutation = await this.enqueueAttendanceMutation(eventId, {
      ...input,
      checkedInAt: input.checkedInAt ?? new Date(this.now()).toISOString(),
    });

    if (options?.isOnline) {
      const replay = await this.replayOutbox();
      return { mutation, replay };
    }

    return { mutation };
  }

  async checkOutAthlete(
    eventId: string,
    input: Omit<TrailheadAttendanceInput, 'checkedOutAt'> & {
      checkedOutAt?: string;
    },
    options?: { isOnline?: boolean },
  ): Promise<{
    mutation: QueuedOfflineMutation<TrailheadAttendanceMutationPayload>;
    replay?: TrailheadReplayResult;
  }> {
    const mutation = await this.enqueueAttendanceMutation(eventId, {
      ...input,
      checkedOutAt: input.checkedOutAt ?? new Date(this.now()).toISOString(),
    });

    if (options?.isOnline) {
      const replay = await this.replayOutbox();
      return { mutation, replay };
    }

    return { mutation };
  }

  async replayOutbox(): Promise<TrailheadReplayResult> {
    const result =
      await this.offlineStore.replayPendingMutations<TrailheadAttendanceMutationPayload>(
        this.scope,
        async (mutation) => {
          const syncResult: AttendanceBatchSyncResult =
            await this.apiClient.submitAttendance(
              this.scope.teamId,
              mutation.payload.eventId,
              { records: [mutation.payload.record] },
            );
          void syncResult;
        },
      );

    const quarantinedBanner = await this.refreshQuarantinedBanner();
    return {
      result,
      quarantinedBanner,
    };
  }

  // ── Face ID / Biometric Youth Athlete Medical Cards ────────────────────────

  unlockMedicalCards(): Promise<boolean> {
    return this.biometricGate.unlock({
      userId: this.scope.userId,
      teamId: this.scope.teamId,
    });
  }

  isMedicalCardsUnlocked(): boolean {
    return this.biometricGate.isUnlocked({
      userId: this.scope.userId,
      teamId: this.scope.teamId,
    });
  }

  async revealAthleteMedicalCard(
    athleteId: string,
    eventId?: string,
  ): Promise<TrailheadMedicalCard> {
    return this.biometricGate.readProtectedMedicalCard(
      { userId: this.scope.userId, teamId: this.scope.teamId },
      async () => {
        const targetEventId = eventId ?? this.activeEventId;
        let pack = this.activePack;
        if (targetEventId && (!pack || pack.event.eventId !== targetEventId)) {
          const cached = await this.getCachedPack(targetEventId);
          pack = cached?.data ?? null;
        }
        if (!pack) {
          throw new Error(
            'No Trailhead pack is loaded or cached for medical card lookup.',
          );
        }
        const card = pack.riders.find((rider) => rider.athleteId === athleteId);
        if (!card) {
          throw new Error(
            `Athlete "${athleteId}" was not found in the active Trailhead pack.`,
          );
        }
        return { ...card };
      },
    );
  }

  onBackground(): void {
    this.biometricGate.onAppStateChange('background');
  }

  onAppStateChange(nextState: AppLifecycleState): void {
    this.biometricGate.onAppStateChange(nextState);
  }

  onTeamSwitch(newTeamId: string): void {
    this.biometricGate.onTeamSwitch(newTeamId);
    this.activePack = null;
    this.activeEventId = null;
  }
}
