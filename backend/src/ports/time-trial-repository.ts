import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreateTimeTrialDto,
  RecordTimeTrialResultDto,
  TimeTrial,
  TimeTrialResult,
} from '../domain/time-trial.js';

export interface TimeTrialRepository {
  create(
    trial: CreateTimeTrialDto & {
      timeTrialId: string;
      organizationId: string;
      teamId: string;
    },
  ): Promise<TimeTrial>;
  getById(organizationId: string, timeTrialId: string): Promise<TimeTrial | null>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<TimeTrial>>;
  delete(organizationId: string, timeTrialId: string): Promise<void>;
  upsertResult(
    organizationId: string,
    timeTrialId: string,
    teamId: string,
    athleteId: string,
    recordedDate: string,
    data: RecordTimeTrialResultDto,
  ): Promise<TimeTrialResult>;
  listResultsByTimeTrial(
    organizationId: string,
    timeTrialId: string,
    options?: ListOptions,
  ): Promise<ListResult<TimeTrialResult>>;
  listResultsByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<TimeTrialResult>>;
}
