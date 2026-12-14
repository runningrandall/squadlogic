/**
 * Mobile Schedule screen controller (`FR-030`, `FR-030-AC-4`).
 *
 * - Loads team practice events (`listTeamEvents`) and race events (`listRaceEvents`)
 * - Splits events and races cleanly into upcoming vs. past buckets
 * - Exposes quick deep-link targets into Trailhead Check-In and Lap Tapper
 *   ONLY when `isFieldOpsRole(effectiveRole)` is true
 */

import {
  isFieldOpsRole,
  type MobileDeepLinkTarget,
  type PracticeEvent,
  type RaceSummary,
  type SquadLogicApiClient,
  type TeamRaceSeasonOverview,
  type UserRole,
} from '@squadlogic/shared';

export type ScheduleScreenApiClient = Pick<
  SquadLogicApiClient,
  'listTeamEvents' | 'listRaceEvents'
>;

export interface ScheduleScreenControllerDeps {
  teamId: string;
  effectiveRole: UserRole | undefined | null;
  apiClient: ScheduleScreenApiClient;
  now?: () => number;
}

export interface ScheduleEventItem {
  readonly event: PracticeEvent;
  readonly trailheadTarget: MobileDeepLinkTarget | null;
}

export interface ScheduleRaceItem {
  readonly race: RaceSummary;
  readonly lapTapperTarget: MobileDeepLinkTarget | null;
}

export interface ScheduleSnapshot {
  readonly teamId: string;
  readonly canOpenFieldOps: boolean;
  readonly upcomingEvents: ScheduleEventItem[];
  readonly pastEvents: ScheduleEventItem[];
  readonly upcomingRaces: ScheduleRaceItem[];
  readonly pastRaces: ScheduleRaceItem[];
  readonly raceOverview: TeamRaceSeasonOverview;
}

function parseEventCutoffMs(event: PracticeEvent): number {
  const endMs = Date.parse(event.endsAt);
  if (Number.isFinite(endMs)) {
    return endMs;
  }
  const startMs = Date.parse(event.startsAt);
  return Number.isFinite(startMs) ? startMs : 0;
}

function parseRaceCutoffMs(raceDate: string): number {
  if (/^\d{4}-\d{2}-\d{2}$/.test(raceDate)) {
    return Date.parse(`${raceDate}T23:59:59.999Z`);
  }
  const parsed = Date.parse(raceDate);
  return Number.isFinite(parsed) ? parsed : 0;
}

export class ScheduleScreenController {
  readonly teamId: string;
  readonly effectiveRole: UserRole | undefined | null;
  private readonly apiClient: ScheduleScreenApiClient;
  private readonly now: () => number;

  constructor(deps: ScheduleScreenControllerDeps) {
    const teamId = deps.teamId.trim();
    if (!teamId) {
      throw new Error('ScheduleScreenController requires a non-empty teamId.');
    }
    this.teamId = teamId;
    this.effectiveRole = deps.effectiveRole;
    this.apiClient = deps.apiClient;
    this.now = deps.now ?? (() => Date.now());
  }

  canOpenFieldOps(): boolean {
    return isFieldOpsRole(this.effectiveRole);
  }

  getTrailheadTarget(eventId: string): MobileDeepLinkTarget | null {
    if (!this.canOpenFieldOps()) {
      return null;
    }
    return {
      screen: 'trailhead',
      params: {
        teamId: this.teamId,
        eventId,
      },
    };
  }

  getLapTapperTarget(raceId: string): MobileDeepLinkTarget | null {
    if (!this.canOpenFieldOps()) {
      return null;
    }
    return {
      screen: 'lap-tapper',
      params: {
        teamId: this.teamId,
        eventId: raceId,
      },
    };
  }

  async loadSchedule(options?: {
    seasonYear?: number;
    limit?: number;
    nowMs?: number;
  }): Promise<ScheduleSnapshot> {
    const [eventsPage, raceOverview] = await Promise.all([
      this.apiClient.listTeamEvents(this.teamId, { limit: options?.limit }),
      this.apiClient.listRaceEvents(this.teamId, {
        seasonYear: options?.seasonYear,
      }),
    ]);

    const referenceNow = options?.nowMs ?? this.now();
    const fieldOpsAllowed = this.canOpenFieldOps();

    const upcomingEventsRaw: PracticeEvent[] = [];
    const pastEventsRaw: PracticeEvent[] = [];

    for (const event of eventsPage.items) {
      if (parseEventCutoffMs(event) >= referenceNow) {
        upcomingEventsRaw.push(event);
      } else {
        pastEventsRaw.push(event);
      }
    }

    upcomingEventsRaw.sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
    );
    pastEventsRaw.sort(
      (a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt),
    );

    const upcomingRacesRaw: RaceSummary[] = [];
    const pastRacesRaw: RaceSummary[] = [];

    for (const race of raceOverview.races) {
      if (parseRaceCutoffMs(race.raceDate) >= referenceNow) {
        upcomingRacesRaw.push(race);
      } else {
        pastRacesRaw.push(race);
      }
    }

    upcomingRacesRaw.sort(
      (a, b) => parseRaceCutoffMs(a.raceDate) - parseRaceCutoffMs(b.raceDate),
    );
    pastRacesRaw.sort(
      (a, b) => parseRaceCutoffMs(b.raceDate) - parseRaceCutoffMs(a.raceDate),
    );

    return {
      teamId: this.teamId,
      canOpenFieldOps: fieldOpsAllowed,
      upcomingEvents: upcomingEventsRaw.map((event) => ({
        event,
        trailheadTarget: this.getTrailheadTarget(event.eventId),
      })),
      pastEvents: pastEventsRaw.map((event) => ({
        event,
        trailheadTarget: this.getTrailheadTarget(event.eventId),
      })),
      upcomingRaces: upcomingRacesRaw.map((race) => ({
        race,
        lapTapperTarget: this.getLapTapperTarget(race.raceId),
      })),
      pastRaces: pastRacesRaw.map((race) => ({
        race,
        lapTapperTarget: this.getLapTapperTarget(race.raceId),
      })),
      raceOverview,
    };
  }
}
