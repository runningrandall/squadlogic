import { randomUUID } from 'node:crypto';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  AthleteTimeTrialHistoryEntry,
  CreateTimeTrialDto,
  RankedTimeTrialResult,
  RecordTimeTrialResultDto,
  TimeTrial,
  TimeTrialResult,
} from '../domain/time-trial.js';
import { NotFoundError } from '../lib/errors.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { TimeTrialRepository } from '../ports/time-trial-repository.js';

export class TimeTrialService {
  constructor(
    private readonly repository: TimeTrialRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async createTimeTrial(
    organizationId: string,
    teamId: string,
    dto: CreateTimeTrialDto,
  ): Promise<TimeTrial> {
    const timeTrialId = randomUUID();
    const trial = await this.repository.create({
      ...dto,
      timeTrialId,
      organizationId,
      teamId,
    });

    await this.eventPublisher.publish('TimeTrialCreated', {
      organizationId,
      teamId,
      timeTrialId,
      name: trial.name,
      date: trial.date,
    });

    return trial;
  }

  async getTimeTrial(organizationId: string, timeTrialId: string): Promise<TimeTrial> {
    const trial = await this.repository.getById(organizationId, timeTrialId);
    if (!trial) {
      throw new NotFoundError(`TimeTrial ${timeTrialId} not found`);
    }
    return trial;
  }

  async listTimeTrialsByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<TimeTrial>> {
    return this.repository.listByTeam(organizationId, teamId, options);
  }

  async deleteTimeTrial(organizationId: string, timeTrialId: string): Promise<void> {
    const existing = await this.repository.getById(organizationId, timeTrialId);
    if (!existing) {
      throw new NotFoundError(`TimeTrial ${timeTrialId} not found`);
    }
    await this.repository.delete(organizationId, timeTrialId);
  }

  async recordResult(
    organizationId: string,
    timeTrialId: string,
    athleteId: string,
    dto: RecordTimeTrialResultDto,
  ): Promise<TimeTrialResult> {
    const trial = await this.getTimeTrial(organizationId, timeTrialId);
    const result = await this.repository.upsertResult(
      organizationId,
      timeTrialId,
      trial.teamId,
      athleteId,
      trial.date,
      dto,
    );

    await this.eventPublisher.publish('TimeTrialResultRecorded', {
      organizationId,
      teamId: trial.teamId,
      timeTrialId,
      athleteId,
      durationSeconds: result.durationSeconds,
    });

    return result;
  }

  async listRankedResults(
    organizationId: string,
    timeTrialId: string,
  ): Promise<RankedTimeTrialResult[]> {
    await this.getTimeTrial(organizationId, timeTrialId);
    const { items } = await this.repository.listResultsByTimeTrial(organizationId, timeTrialId, {
      limit: 200,
    });

    const sorted = [...items].sort((a, b) => a.durationSeconds - b.durationSeconds);
    const leaderSeconds = sorted[0]?.durationSeconds ?? 0;

    return sorted.map((item, idx) => ({
      ...item,
      rank: idx + 1,
      deltaFromLeaderSeconds: Number((item.durationSeconds - leaderSeconds).toFixed(2)),
    }));
  }

  async listAthleteHistory(
    organizationId: string,
    athleteId: string,
  ): Promise<AthleteTimeTrialHistoryEntry[]> {
    const { items } = await this.repository.listResultsByAthlete(organizationId, athleteId, {
      limit: 100,
    });
    const sorted = [...items].sort((a, b) => a.recordedDate.localeCompare(b.recordedDate));

    return sorted.map((item, idx) => ({
      ...item,
      deltaFromPreviousSeconds:
        idx === 0
          ? null
          : Number((item.durationSeconds - sorted[idx - 1].durationSeconds).toFixed(2)),
    }));
  }
}
