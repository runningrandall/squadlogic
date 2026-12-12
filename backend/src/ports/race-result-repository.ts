import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  RaceResult,
  RaceResultSource,
  RaceResultStatus,
  SeriesStage,
} from '../domain/race-result.js';

export interface UpsertRaceResultRecord {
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
}

export interface RaceResultRepository {
  upsert(record: UpsertRaceResultRecord): Promise<RaceResult>;
  getByRaceAndAthlete(
    organizationId: string,
    raceId: string,
    athleteId: string,
  ): Promise<RaceResult | null>;
  listByRace(
    organizationId: string,
    raceId: string,
    options?: ListOptions,
  ): Promise<ListResult<RaceResult>>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<RaceResult>>;
  listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<RaceResult>>;
  delete(organizationId: string, raceId: string, athleteId: string): Promise<void>;
}
