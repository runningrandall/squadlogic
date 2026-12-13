import type { Athlete } from '../domain/athlete.js';
import {
  buildCallUpProgression,
  buildRaceSummaries,
  computeTotalTimeSeconds,
  normalizeAthleteLookupName,
  parseRaceResultsCsv,
  sortResultsChronologically,
  type AthleteCallUpProgression,
  type CsvParseError,
  type ImportRaceResultsCsvDto,
  type RaceResult,
  type RaceSummary,
  type SyncLapTapperBatchDto,
  type UpsertRaceResultDto,
} from '../domain/race-result.js';
import type { RiderActivity } from '../domain/strava-sync.js';
import { computePmcSeries } from '../domain/training-analytics.js';
import { NotFoundError } from '../lib/errors.js';
import { loadTeamActiveMemberIds } from '../lib/team-scoping.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { RaceResultRepository } from '../ports/race-result-repository.js';
import type { RiderActivityRepository } from '../ports/rider-activity-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';

export interface UnmatchedCsvRow {
  row: number;
  athleteId?: string;
  athleteName?: string;
  category: string;
}

export interface CsvImportReport {
  raceId: string;
  imported: number;
  results: RaceResult[];
  unmatchedRows: UnmatchedCsvRow[];
  errors: CsvParseError[];
}

export interface LapTapperSyncReport {
  raceId: string;
  synced: number;
  skipped: number;
  results: RaceResult[];
}

export interface TeamSeasonOverview {
  teamId: string;
  seasonYear: number | null;
  raceId: string | null;
  availableSeasons: number[];
  teamSeasonPoints: number;
  races: RaceSummary[];
  callUpProgression: AthleteCallUpProgression[];
  results: RaceResult[];
}

export interface RaceDayTrainingLoad {
  date: string;
  ctl: number;
  atl: number;
  tsb: number;
}

export interface CorrelatedAthleteRaceResult extends RaceResult {
  /** Positive means rider improved staging vs prior race (e.g., #20 -> #12 = +8). */
  callUpDelta: number | null;
  trainingLoadAtRace: RaceDayTrainingLoad | null;
}

export interface AthleteRaceHistoryWithCorrelation {
  athlete: {
    athleteId: string;
    firstName: string;
    lastName: string;
    stravaConnected: boolean;
  };
  seasonYear: number | null;
  summary: {
    totalRaces: number;
    finishedRaces: number;
    bestFinishPlace: number | null;
    totalTeamPoints: number;
    latestCallUp: number | null;
    seasonCallUpChange: number | null;
  };
  races: CorrelatedAthleteRaceResult[];
}

async function loadAllPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    all.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return all;
}

export class RaceResultService {
  constructor(
    private readonly raceResultRepo: RaceResultRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly activityRepo: RiderActivityRepository,
    private readonly teamMemberRepo?: TeamMemberRepository,
  ) {}

  async upsertResult(
    organizationId: string,
    teamId: string,
    dto: UpsertRaceResultDto,
  ): Promise<RaceResult> {
    let athleteName = dto.athleteName;
    if (!athleteName) {
      const athlete = await this.athleteRepo.getById(organizationId, dto.athleteId);
      if (!athlete) {
        throw new NotFoundError(`Athlete ${dto.athleteId} not found`);
      }
      athleteName = `${athlete.firstName} ${athlete.lastName}`.trim();
    }

    const totalTimeSeconds = computeTotalTimeSeconds(
      dto.lapSplitsSeconds,
      dto.totalTimeSeconds,
    );

    return this.raceResultRepo.upsert({
      organizationId,
      teamId,
      raceId: dto.raceId,
      raceName: dto.raceName,
      raceDate: dto.raceDate,
      seasonYear: dto.seasonYear,
      seriesStage: dto.seriesStage,
      athleteId: dto.athleteId,
      athleteName,
      category: dto.category,
      status: dto.status,
      finishPlace: dto.finishPlace,
      categorySize: dto.categorySize,
      callUpPosition: dto.callUpPosition,
      teamPoints: dto.teamPoints,
      totalTimeSeconds,
      lapSplitsSeconds: dto.lapSplitsSeconds,
      source: dto.source,
      clientMutationId: dto.clientMutationId,
      notes: dto.notes,
    });
  }

  async importResultsCsv(
    organizationId: string,
    teamId: string,
    dto: ImportRaceResultsCsvDto,
  ): Promise<CsvImportReport> {
    const { rows, errors } = parseRaceResultsCsv(dto.csvText);
    if (rows.length === 0) {
      return {
        raceId: dto.raceId,
        imported: 0,
        results: [],
        unmatchedRows: [],
        errors,
      };
    }

    const [orgAthletes, teamMemberIds] = await Promise.all([
      loadAllPages<Athlete>((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, { limit: 200, cursor }),
      ),
      this.teamMemberRepo
        ? loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, teamId)
        : Promise.resolve(null),
    ]);
    const athletes = teamMemberIds
      ? orgAthletes.filter((a) => teamMemberIds.athleteIds.has(a.athleteId))
      : orgAthletes;

    const byId = new Map<string, Athlete>();
    const byName = new Map<string, Athlete>();
    for (const athlete of athletes) {
      byId.set(athlete.athleteId, athlete);
      byName.set(
        normalizeAthleteLookupName(`${athlete.firstName} ${athlete.lastName}`),
        athlete,
      );
      byName.set(
        normalizeAthleteLookupName(`${athlete.lastName}, ${athlete.firstName}`),
        athlete,
      );
    }

    const results: RaceResult[] = [];
    const unmatchedRows: UnmatchedCsvRow[] = [];

    for (const row of rows) {
      const matched =
        (row.athleteId ? byId.get(row.athleteId) : undefined) ??
        (row.athleteName ? byName.get(normalizeAthleteLookupName(row.athleteName)) : undefined);

      if (!matched) {
        unmatchedRows.push({
          row: row.rowNumber,
          athleteId: row.athleteId,
          athleteName: row.athleteName,
          category: row.category,
        });
        continue;
      }

      const saved = await this.raceResultRepo.upsert({
        organizationId,
        teamId,
        raceId: dto.raceId,
        raceName: dto.raceName,
        raceDate: dto.raceDate,
        seasonYear: dto.seasonYear,
        seriesStage: dto.seriesStage,
        athleteId: matched.athleteId,
        athleteName: `${matched.firstName} ${matched.lastName}`.trim(),
        category: row.category,
        status: row.status,
        finishPlace: row.finishPlace,
        categorySize: row.categorySize,
        callUpPosition: row.callUpPosition,
        teamPoints: row.teamPoints,
        totalTimeSeconds: row.totalTimeSeconds,
        lapSplitsSeconds: row.lapSplitsSeconds,
        source: 'csv_import',
        notes: row.notes,
      });

      results.push(saved);
    }

    return {
      raceId: dto.raceId,
      imported: results.length,
      results,
      unmatchedRows,
      errors,
    };
  }

  async syncLapTapperBatch(
    organizationId: string,
    teamId: string,
    dto: SyncLapTapperBatchDto,
  ): Promise<LapTapperSyncReport> {
    const existingCache = new Map<string, RaceResult | null>();
    const results: RaceResult[] = [];
    let synced = 0;
    let skipped = 0;

    for (const entry of dto.laps) {
      let existing = existingCache.get(entry.athleteId);
      if (existing === undefined) {
        existing = await this.raceResultRepo.getByRaceAndAthlete(
          organizationId,
          dto.raceId,
          entry.athleteId,
        );
        existingCache.set(entry.athleteId, existing);
      }

      if (existing && existing.clientMutationId === entry.clientMutationId) {
        skipped++;
        results.push(existing);
        continue;
      }

      let athleteName = entry.athleteName ?? existing?.athleteName;
      if (!athleteName) {
        const athlete = await this.athleteRepo.getById(organizationId, entry.athleteId);
        athleteName = athlete
          ? `${athlete.firstName} ${athlete.lastName}`.trim()
          : entry.athleteId;
      }

      const status = entry.status ?? existing?.status ?? 'finished';
      const lapSplitsSeconds =
        entry.lapSplitsSeconds.length > 0
          ? entry.lapSplitsSeconds
          : status === 'dns'
            ? []
            : (existing?.lapSplitsSeconds ?? []);

      const totalTimeSeconds =
        status === 'dns'
          ? undefined
          : computeTotalTimeSeconds(
              lapSplitsSeconds,
              entry.totalTimeSeconds ??
                (lapSplitsSeconds.length === 0 ? existing?.totalTimeSeconds : undefined),
            );

      const category =
        entry.category !== 'Unassigned'
          ? entry.category
          : (existing?.category ?? entry.category);

      const saved = await this.raceResultRepo.upsert({
        organizationId,
        teamId,
        raceId: dto.raceId,
        raceName: dto.raceName,
        raceDate: dto.raceDate,
        seasonYear: dto.seasonYear,
        seriesStage: dto.seriesStage,
        athleteId: entry.athleteId,
        athleteName,
        category,
        status,
        finishPlace: existing?.finishPlace,
        categorySize: existing?.categorySize,
        callUpPosition: existing?.callUpPosition,
        teamPoints: existing?.teamPoints ?? 0,
        totalTimeSeconds,
        lapSplitsSeconds,
        source: 'lap_tapper',
        clientMutationId: entry.clientMutationId,
        notes: entry.notes ?? existing?.notes,
      });

      existingCache.set(entry.athleteId, saved);
      synced++;
      results.push(saved);
    }

    return {
      raceId: dto.raceId,
      synced,
      skipped,
      results,
    };
  }

  async getTeamSeasonOverview(
    organizationId: string,
    teamId: string,
    options?: { seasonYear?: number; raceId?: string },
  ): Promise<TeamSeasonOverview> {
    const rawResults = options?.raceId
      ? (
          await loadAllPages<RaceResult>((cursor) =>
            this.raceResultRepo.listByRace(organizationId, options.raceId!, {
              limit: 200,
              cursor,
            }),
          )
        ).filter((r) => r.teamId === teamId)
      : await loadAllPages<RaceResult>((cursor) =>
          this.raceResultRepo.listByTeam(organizationId, teamId, { limit: 200, cursor }),
        );

    const availableSeasons = Array.from(
      new Set(rawResults.map((r) => r.seasonYear)),
    ).sort((a, b) => b - a);

    const filtered = sortResultsChronologically(
      options?.seasonYear !== undefined
        ? rawResults.filter((r) => r.seasonYear === options.seasonYear)
        : rawResults,
    );

    const races = buildRaceSummaries(filtered);
    const callUpProgression = buildCallUpProgression(filtered);
    const teamSeasonPoints =
      Math.round(races.reduce((sum, r) => sum + r.totalTeamPoints, 0) * 100) / 100;

    return {
      teamId,
      seasonYear: options?.seasonYear ?? null,
      raceId: options?.raceId ?? null,
      availableSeasons,
      teamSeasonPoints,
      races,
      callUpProgression,
      results: filtered,
    };
  }

  async getAthleteRaceHistoryWithCorrelation(
    organizationId: string,
    athleteId: string,
    seasonYear?: number,
  ): Promise<AthleteRaceHistoryWithCorrelation> {
    const athlete = await this.athleteRepo.getById(organizationId, athleteId);
    if (!athlete) {
      throw new NotFoundError(`Athlete ${athleteId} not found`);
    }

    const [rawResults, activities] = await Promise.all([
      loadAllPages<RaceResult>((cursor) =>
        this.raceResultRepo.listByAthlete(organizationId, athleteId, { limit: 200, cursor }),
      ),
      loadAllPages<RiderActivity>((cursor) =>
        this.activityRepo.listByAthlete(organizationId, athleteId, { limit: 200, cursor }),
      ),
    ]);

    const filtered = sortResultsChronologically(
      seasonYear !== undefined
        ? rawResults.filter((r) => r.seasonYear === seasonYear)
        : rawResults,
    );

    const pmcByDate = new Map<string, RaceDayTrainingLoad>();
    if (activities.length > 0 && filtered.length > 0) {
      const startDate = filtered[0].raceDate;
      const endDate = filtered[filtered.length - 1].raceDate;
      const pmcSeries = computePmcSeries(activities, startDate, endDate);
      for (const point of pmcSeries) {
        pmcByDate.set(point.date, {
          date: point.date,
          ctl: point.fitnessCtl,
          atl: point.fatigueAtl,
          tsb: point.formTsb,
        });
      }
    }

    let prevCallUp: number | null = null;
    let firstCallUp: number | null = null;
    let latestCallUp: number | null = null;
    let bestFinishPlace: number | null = null;
    let totalTeamPoints = 0;
    let finishedRaces = 0;

    const races: CorrelatedAthleteRaceResult[] = filtered.map((result) => {
      let callUpDelta: number | null = null;
      if (result.callUpPosition !== undefined) {
        if (firstCallUp === null) {
          firstCallUp = result.callUpPosition;
        }
        if (prevCallUp !== null) {
          callUpDelta = prevCallUp - result.callUpPosition;
        }
        prevCallUp = result.callUpPosition;
        latestCallUp = result.callUpPosition;
      }

      if (result.status === 'finished') {
        finishedRaces++;
        if (
          result.finishPlace !== undefined &&
          (bestFinishPlace === null || result.finishPlace < bestFinishPlace)
        ) {
          bestFinishPlace = result.finishPlace;
        }
      }
      totalTeamPoints += result.teamPoints;

      return {
        ...result,
        callUpDelta,
        trainingLoadAtRace: pmcByDate.get(result.raceDate) ?? null,
      };
    });

    const seasonCallUpChange =
      firstCallUp !== null && latestCallUp !== null && races.filter((r) => r.callUpPosition !== undefined).length >= 2
        ? firstCallUp - latestCallUp
        : null;

    return {
      athlete: {
        athleteId: athlete.athleteId,
        firstName: athlete.firstName,
        lastName: athlete.lastName,
        stravaConnected: Boolean(athlete.stravaAthleteId),
      },
      seasonYear: seasonYear ?? null,
      summary: {
        totalRaces: races.length,
        finishedRaces,
        bestFinishPlace,
        totalTeamPoints: Math.round(totalTeamPoints * 100) / 100,
        latestCallUp,
        seasonCallUpChange,
      },
      races,
    };
  }

  async deleteResult(
    organizationId: string,
    teamId: string,
    raceId: string,
    athleteId: string,
  ): Promise<void> {
    const existing = await this.raceResultRepo.getByRaceAndAthlete(
      organizationId,
      raceId,
      athleteId,
    );
    if (!existing || existing.teamId !== teamId) {
      throw new NotFoundError(`Race result for athlete ${athleteId} in race ${raceId} not found`);
    }
    await this.raceResultRepo.delete(organizationId, raceId, athleteId);
  }
}
