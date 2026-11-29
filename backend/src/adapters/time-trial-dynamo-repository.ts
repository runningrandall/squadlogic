import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreateTimeTrialDto,
  RecordTimeTrialResultDto,
  TimeTrial,
  TimeTrialResult,
} from '../domain/time-trial.js';
import { TimeTrialResultEntity } from '../entities/time-trial-result.js';
import { TimeTrialEntity } from '../entities/time-trial.js';
import type { TimeTrialRepository } from '../ports/time-trial-repository.js';

export class TimeTrialDynamoRepository implements TimeTrialRepository {
  async create(
    trial: CreateTimeTrialDto & {
      timeTrialId: string;
      organizationId: string;
      teamId: string;
    },
  ): Promise<TimeTrial> {
    const result = await TimeTrialEntity.create({
      timeTrialId: trial.timeTrialId,
      organizationId: trial.organizationId,
      teamId: trial.teamId,
      name: trial.name,
      courseName: trial.courseName,
      date: trial.date,
      laps: trial.laps,
      ...(trial.distanceMiles !== undefined && { distanceMiles: trial.distanceMiles }),
      ...(trial.notes !== undefined && { notes: trial.notes }),
    }).go();

    return result.data as unknown as TimeTrial;
  }

  async getById(organizationId: string, timeTrialId: string): Promise<TimeTrial | null> {
    const result = await TimeTrialEntity.get({ organizationId, timeTrialId }).go();
    return (result.data as unknown as TimeTrial) ?? null;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<TimeTrial>> {
    const result = await TimeTrialEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 50,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as TimeTrial[],
      cursor: result.cursor ?? undefined,
    };
  }

  async delete(organizationId: string, timeTrialId: string): Promise<void> {
    await TimeTrialEntity.delete({ organizationId, timeTrialId }).go();
  }

  async upsertResult(
    organizationId: string,
    timeTrialId: string,
    teamId: string,
    athleteId: string,
    recordedDate: string,
    data: RecordTimeTrialResultDto,
  ): Promise<TimeTrialResult> {
    const result = await TimeTrialResultEntity.put({
      organizationId,
      timeTrialId,
      teamId,
      athleteId,
      recordedDate,
      durationSeconds: data.durationSeconds,
      lapsCompleted: data.lapsCompleted,
      ...(data.notes !== undefined && { notes: data.notes }),
    }).go();

    return result.data as unknown as TimeTrialResult;
  }

  async listResultsByTimeTrial(
    organizationId: string,
    timeTrialId: string,
    options?: ListOptions,
  ): Promise<ListResult<TimeTrialResult>> {
    const result = await TimeTrialResultEntity.query
      .primary({ organizationId, timeTrialId })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as TimeTrialResult[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listResultsByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<TimeTrialResult>> {
    const result = await TimeTrialResultEntity.query
      .byAthlete({ organizationId, athleteId })
      .go({
        limit: options?.limit ?? 50,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as TimeTrialResult[],
      cursor: result.cursor ?? undefined,
    };
  }
}
