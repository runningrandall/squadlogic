import { z } from 'zod';

export const SeriesStageSchema = z.enum([
  'region_1',
  'region_2',
  'region_3',
  'region_4',
  'state',
  'other',
]);
export type SeriesStage = z.infer<typeof SeriesStageSchema>;

export const SERIES_STAGE_ORDER: readonly SeriesStage[] = [
  'region_1',
  'region_2',
  'region_3',
  'region_4',
  'state',
  'other',
] as const;

export const RaceResultStatusSchema = z.enum(['finished', 'dns', 'dnf']);
export type RaceResultStatus = z.infer<typeof RaceResultStatusSchema>;

export const RaceResultSourceSchema = z.enum(['manual', 'csv_import', 'lap_tapper']);
export type RaceResultSource = z.infer<typeof RaceResultSourceSchema>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface RaceResult {
  organizationId: string;
  teamId: string;
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  athleteId: string;
  athleteName: string;
  category: string;
  status: RaceResultStatus;
  finishPlace?: number;
  categorySize?: number;
  callUpPosition?: number;
  teamPoints: number;
  totalTimeSeconds?: number;
  lapSplitsSeconds: number[];
  source: RaceResultSource;
  clientMutationId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export const UpsertRaceResultSchema = z.object({
  raceId: z.string().trim().min(1).max(120),
  raceName: z.string().trim().min(1).max(200),
  raceDate: z.string().regex(ISO_DATE_RE, 'raceDate must be YYYY-MM-DD'),
  seasonYear: z.number().int().min(2020).max(2100),
  seriesStage: SeriesStageSchema,
  athleteId: z.string().trim().min(1).max(120),
  athleteName: z.string().trim().min(1).max(200).optional(),
  category: z.string().trim().min(1).max(120),
  status: RaceResultStatusSchema.default('finished'),
  finishPlace: z.number().int().min(1).max(5000).optional(),
  categorySize: z.number().int().min(1).max(5000).optional(),
  callUpPosition: z.number().int().min(1).max(5000).optional(),
  teamPoints: z.number().min(0).max(10000).default(0),
  totalTimeSeconds: z.number().min(0).max(86400).optional(),
  lapSplitsSeconds: z.array(z.number().positive().max(86400)).max(50).default([]),
  source: RaceResultSourceSchema.default('manual'),
  clientMutationId: z.string().trim().min(1).max(120).optional(),
  notes: z.string().max(1000).optional(),
});

export type UpsertRaceResultDto = z.output<typeof UpsertRaceResultSchema>;

export const ImportRaceResultsCsvSchema = z.object({
  raceId: z.string().trim().min(1).max(120),
  raceName: z.string().trim().min(1).max(200),
  raceDate: z.string().regex(ISO_DATE_RE, 'raceDate must be YYYY-MM-DD'),
  seasonYear: z.number().int().min(2020).max(2100),
  seriesStage: SeriesStageSchema,
  csvText: z.string().min(1).max(500_000),
});

export type ImportRaceResultsCsvDto = z.output<typeof ImportRaceResultsCsvSchema>;

export const LapTapperEntrySchema = z.object({
  athleteId: z.string().trim().min(1).max(120),
  athleteName: z.string().trim().min(1).max(200).optional(),
  category: z.string().trim().min(1).max(120).default('Unassigned'),
  status: RaceResultStatusSchema.optional(),
  lapSplitsSeconds: z.array(z.number().positive().max(86400)).max(50).default([]),
  totalTimeSeconds: z.number().min(0).max(86400).optional(),
  clientMutationId: z.string().trim().min(1).max(120),
  notes: z.string().max(1000).optional(),
});

export type LapTapperEntryDto = z.output<typeof LapTapperEntrySchema>;

export const SyncLapTapperBatchSchema = z.object({
  raceId: z.string().trim().min(1).max(120),
  raceName: z.string().trim().min(1).max(200),
  raceDate: z.string().regex(ISO_DATE_RE, 'raceDate must be YYYY-MM-DD'),
  seasonYear: z.number().int().min(2020).max(2100),
  seriesStage: SeriesStageSchema,
  laps: z.array(LapTapperEntrySchema).min(1).max(500),
});

export type SyncLapTapperBatchDto = z.output<typeof SyncLapTapperBatchSchema>;

export interface ParsedCsvRaceRow {
  rowNumber: number;
  athleteId?: string;
  athleteName?: string;
  category: string;
  status: RaceResultStatus;
  finishPlace?: number;
  categorySize?: number;
  callUpPosition?: number;
  teamPoints: number;
  totalTimeSeconds?: number;
  lapSplitsSeconds: number[];
  notes?: string;
}

export interface CsvParseError {
  row: number;
  message: string;
}

export interface RaceSummary {
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  totalEntries: number;
  starters: number;
  finishers: number;
  dnsCount: number;
  dnfCount: number;
  totalTeamPoints: number;
  podiums: number;
}

export interface StageRaceSnapshot {
  raceId: string;
  raceName: string;
  raceDate: string;
  status: RaceResultStatus;
  callUpPosition?: number;
  finishPlace?: number;
  categorySize?: number;
  teamPoints: number;
  totalTimeSeconds?: number;
}

export interface AthleteCallUpProgression {
  athleteId: string;
  athleteName: string;
  category: string;
  totalTeamPoints: number;
  racesCompleted: number;
  bestFinishPlace: number | null;
  firstCallUp: number | null;
  latestCallUp: number | null;
  /** Positive means the rider moved UP in staging (e.g., #20 -> #12 = +8 spots). */
  callUpChange: number | null;
  stages: Partial<Record<SeriesStage, StageRaceSnapshot>>;
}

export function roundSeconds(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeTotalTimeSeconds(
  lapSplitsSeconds: number[],
  explicitTotalSeconds?: number,
): number | undefined {
  if (explicitTotalSeconds !== undefined) {
    return roundSeconds(explicitTotalSeconds);
  }
  if (lapSplitsSeconds.length > 0) {
    const sum = lapSplitsSeconds.reduce((acc, s) => acc + s, 0);
    return roundSeconds(sum);
  }
  return undefined;
}

/**
 * Parses a duration string in `H:MM:SS`, `MM:SS`, `MM:SS.d`, or plain seconds into seconds.
 * Returns `undefined` for empty strings, or `null` when malformed.
 */
export function parseDurationToSeconds(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? roundSeconds(num) : null;
  }

  const parts = trimmed.split(':');
  if (parts.length !== 2 && parts.length !== 3) {
    return null;
  }

  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) {
    return null;
  }

  if (parts.length === 2) {
    const [mins, secs] = nums;
    if (secs >= 60) return null;
    return roundSeconds(mins * 60 + secs);
  }

  const [hours, mins, secs] = nums;
  if (mins >= 60 || secs >= 60) return null;
  return roundSeconds(hours * 3600 + mins * 60 + secs);
}

/**
 * Parses a delimited list of lap splits (semicolon, pipe, or comma separated durations).
 * Returns `null` if any split is invalid or non-positive.
 */
export function parseLapSplits(raw: string): number[] | null {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  const tokens = trimmed
    .split(/[;|,]/)
    .map((t) => t.trim())
    .filter(Boolean);

  const splits: number[] = [];
  for (const token of tokens) {
    const secs = parseDurationToSeconds(token);
    if (secs === null || secs === undefined || secs <= 0) {
      return null;
    }
    splits.push(secs);
  }
  return splits;
}

/**
 * Parses a single RFC-4180 CSV line supporting quoted cells and escaped double-quotes.
 */
export function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  fields.push(current.trim());
  return fields;
}

function normalizeHeader(header: string): string {
  return header.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseOptionalInt(raw: string, min: number): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^-?\d+$/.test(trimmed)) return null;
  const val = parseInt(trimmed, 10);
  if (val < min) return null;
  return val;
}

function parseOptionalFloat(raw: string, min: number): number | null | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const val = Number(trimmed);
  if (!Number.isFinite(val) || val < min) return null;
  return val;
}

export function parseRaceResultsCsv(csvText: string): {
  rows: ParsedCsvRaceRow[];
  errors: CsvParseError[];
} {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return {
      rows: [],
      errors: [{ row: 1, message: 'CSV must include a header row and at least one data row' }],
    };
  }

  const rawHeaders = parseCsvLine(lines[0]);
  const headers = rawHeaders.map(normalizeHeader);

  const findCol = (aliases: string[]): number =>
    headers.findIndex((h) => aliases.includes(h));

  const idxAthleteId = findCol(['athleteid', 'riderid', 'id']);
  const idxAthleteName = findCol(['athletename', 'athlete', 'ridername', 'rider', 'name', 'fullname']);
  const idxFirstName = findCol(['firstname', 'first']);
  const idxLastName = findCol(['lastname', 'last']);
  const idxCategory = findCol(['category', 'racecategory', 'division', 'class']);
  const idxStatus = findCol(['status', 'finishstatus', 'resultstatus']);
  const idxFinishPlace = findCol(['finishplace', 'place', 'rank', 'finish', 'finishposition']);
  const idxCategorySize = findCol(['categorysize', 'fieldsize', 'racers', 'totalracers']);
  const idxCallUp = findCol(['callupposition', 'callup', 'staging', 'stagingposition', 'callupnumber']);
  const idxTeamPoints = findCol(['teampoints', 'points', 'pts']);
  const idxTotalTime = findCol(['totaltime', 'totaltimeseconds', 'time', 'finishtime', 'elapsed']);
  const idxLapSplits = findCol(['lapsplits', 'lapsplitsseconds', 'splits', 'laps']);
  const idxNotes = findCol(['notes', 'note', 'comments']);

  if (idxAthleteId === -1 && idxAthleteName === -1 && (idxFirstName === -1 || idxLastName === -1)) {
    return {
      rows: [],
      errors: [
        {
          row: 1,
          message:
            'CSV header must include athleteName (or firstName + lastName) or athleteId column',
        },
      ],
    };
  }

  const rows: ParsedCsvRaceRow[] = [];
  const errors: CsvParseError[] = [];

  for (let i = 1; i < lines.length; i++) {
    const rowNumber = i + 1;
    const cols = parseCsvLine(lines[i]);
    const cell = (idx: number): string => (idx >= 0 && idx < cols.length ? cols[idx] : '');

    const athleteId = cell(idxAthleteId) || undefined;
    let athleteName = cell(idxAthleteName) || undefined;
    if (!athleteName && idxFirstName >= 0 && idxLastName >= 0) {
      const combined = `${cell(idxFirstName)} ${cell(idxLastName)}`.trim();
      if (combined) athleteName = combined;
    }

    if (!athleteId && !athleteName) {
      errors.push({ row: rowNumber, message: 'Missing athleteId and athleteName' });
      continue;
    }

    const category = cell(idxCategory) || 'Unspecified';

    const rawStatus = cell(idxStatus).toLowerCase();
    let status: RaceResultStatus = 'finished';
    if (rawStatus) {
      if (rawStatus === 'finished' || rawStatus === 'dns' || rawStatus === 'dnf') {
        status = rawStatus;
      } else {
        errors.push({
          row: rowNumber,
          message: `Invalid status "${cell(idxStatus)}" (expected finished, dns, or dnf)`,
        });
        continue;
      }
    }

    const finishPlace = parseOptionalInt(cell(idxFinishPlace), 1);
    if (finishPlace === null) {
      errors.push({ row: rowNumber, message: `Invalid finishPlace "${cell(idxFinishPlace)}"` });
      continue;
    }

    const categorySize = parseOptionalInt(cell(idxCategorySize), 1);
    if (categorySize === null) {
      errors.push({ row: rowNumber, message: `Invalid categorySize "${cell(idxCategorySize)}"` });
      continue;
    }

    const callUpPosition = parseOptionalInt(cell(idxCallUp), 1);
    if (callUpPosition === null) {
      errors.push({ row: rowNumber, message: `Invalid callUpPosition "${cell(idxCallUp)}"` });
      continue;
    }

    const teamPointsParsed = parseOptionalFloat(cell(idxTeamPoints), 0);
    if (teamPointsParsed === null) {
      errors.push({ row: rowNumber, message: `Invalid teamPoints "${cell(idxTeamPoints)}"` });
      continue;
    }

    const totalTimeSeconds = parseDurationToSeconds(cell(idxTotalTime));
    if (totalTimeSeconds === null) {
      errors.push({ row: rowNumber, message: `Invalid totalTime "${cell(idxTotalTime)}"` });
      continue;
    }

    const lapSplitsSeconds = parseLapSplits(cell(idxLapSplits));
    if (lapSplitsSeconds === null) {
      errors.push({ row: rowNumber, message: `Invalid lapSplits "${cell(idxLapSplits)}"` });
      continue;
    }

    const notes = cell(idxNotes) || undefined;

    rows.push({
      rowNumber,
      athleteId,
      athleteName,
      category,
      status,
      finishPlace,
      categorySize,
      callUpPosition,
      teamPoints: teamPointsParsed ?? 0,
      totalTimeSeconds: computeTotalTimeSeconds(lapSplitsSeconds, totalTimeSeconds),
      lapSplitsSeconds,
      notes,
    });
  }

  return { rows, errors };
}

export function normalizeAthleteLookupName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function sortResultsChronologically<
  T extends Pick<RaceResult, 'raceDate' | 'seriesStage' | 'raceId'>,
>(results: T[]): T[] {
  return [...results].sort((a, b) => {
    const dateCmp = a.raceDate.localeCompare(b.raceDate);
    if (dateCmp !== 0) return dateCmp;
    const stageCmp =
      SERIES_STAGE_ORDER.indexOf(a.seriesStage) - SERIES_STAGE_ORDER.indexOf(b.seriesStage);
    if (stageCmp !== 0) return stageCmp;
    return a.raceId.localeCompare(b.raceId);
  });
}

export function buildRaceSummaries(results: RaceResult[]): RaceSummary[] {
  const byRace = new Map<string, RaceResult[]>();
  for (const r of results) {
    const list = byRace.get(r.raceId) ?? [];
    list.push(r);
    byRace.set(r.raceId, list);
  }

  const summaries: RaceSummary[] = [];
  for (const [raceId, items] of byRace.entries()) {
    const first = items[0];
    let starters = 0;
    let finishers = 0;
    let dnsCount = 0;
    let dnfCount = 0;
    let totalTeamPoints = 0;
    let podiums = 0;

    for (const item of items) {
      if (item.status === 'dns') {
        dnsCount++;
      } else {
        starters++;
        if (item.status === 'finished') {
          finishers++;
          if (item.finishPlace !== undefined && item.finishPlace <= 5) {
            podiums++;
          }
        } else {
          dnfCount++;
        }
      }
      totalTeamPoints += item.teamPoints;
    }

    summaries.push({
      raceId,
      raceName: first.raceName,
      raceDate: first.raceDate,
      seasonYear: first.seasonYear,
      seriesStage: first.seriesStage,
      totalEntries: items.length,
      starters,
      finishers,
      dnsCount,
      dnfCount,
      totalTeamPoints: Math.round(totalTeamPoints * 100) / 100,
      podiums,
    });
  }

  return sortResultsChronologically(summaries);
}

export function buildCallUpProgression(results: RaceResult[]): AthleteCallUpProgression[] {
  const byAthlete = new Map<string, RaceResult[]>();
  for (const r of results) {
    const list = byAthlete.get(r.athleteId) ?? [];
    list.push(r);
    byAthlete.set(r.athleteId, list);
  }

  const progressions: AthleteCallUpProgression[] = [];

  for (const [athleteId, rawItems] of byAthlete.entries()) {
    const items = sortResultsChronologically(rawItems);
    const latest = items[items.length - 1];
    const stages: Partial<Record<SeriesStage, StageRaceSnapshot>> = {};

    let totalTeamPoints = 0;
    let racesCompleted = 0;
    let bestFinishPlace: number | null = null;
    const callUps: number[] = [];

    for (const item of items) {
      totalTeamPoints += item.teamPoints;
      if (item.status === 'finished') {
        racesCompleted++;
        if (
          item.finishPlace !== undefined &&
          (bestFinishPlace === null || item.finishPlace < bestFinishPlace)
        ) {
          bestFinishPlace = item.finishPlace;
        }
      }
      if (item.callUpPosition !== undefined) {
        callUps.push(item.callUpPosition);
      }
      stages[item.seriesStage] = {
        raceId: item.raceId,
        raceName: item.raceName,
        raceDate: item.raceDate,
        status: item.status,
        callUpPosition: item.callUpPosition,
        finishPlace: item.finishPlace,
        categorySize: item.categorySize,
        teamPoints: item.teamPoints,
        totalTimeSeconds: item.totalTimeSeconds,
      };
    }

    const firstCallUp = callUps.length > 0 ? callUps[0] : null;
    const latestCallUp = callUps.length > 0 ? callUps[callUps.length - 1] : null;
    const callUpChange =
      firstCallUp !== null && latestCallUp !== null && callUps.length >= 2
        ? firstCallUp - latestCallUp
        : null;

    progressions.push({
      athleteId,
      athleteName: latest.athleteName,
      category: latest.category,
      totalTeamPoints: Math.round(totalTeamPoints * 100) / 100,
      racesCompleted,
      bestFinishPlace,
      firstCallUp,
      latestCallUp,
      callUpChange,
      stages,
    });
  }

  return progressions.sort(
    (a, b) =>
      b.totalTeamPoints - a.totalTeamPoints || a.athleteName.localeCompare(b.athleteName),
  );
}
