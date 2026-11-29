import type { ListOptions, ListResult } from '../domain/pagination.js';
import type { TeamsSyncLog } from '../domain/teams-sync.js';
import { TeamsSyncLogEntity } from '../entities/teams-sync-log.js';
import type { TeamsSyncLogRepository } from '../ports/teams-sync-log-repository.js';

const NINETY_DAYS_SECONDS = 90 * 24 * 60 * 60;

export class TeamsSyncLogDynamoRepository implements TeamsSyncLogRepository {
  async create(log: Omit<TeamsSyncLog, 'createdAt'>): Promise<TeamsSyncLog> {
    const ttl = log.ttl ?? Math.floor(Date.now() / 1000) + NINETY_DAYS_SECONDS;
    const result = await TeamsSyncLogEntity.create({
      syncId: log.syncId,
      organizationId: log.organizationId,
      teamId: log.teamId,
      action: log.action,
      status: log.status,
      summary: log.summary,
      ttl,
      ...(log.details !== undefined && { details: log.details }),
    }).go();

    return result.data as unknown as TeamsSyncLog;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<TeamsSyncLog>> {
    const result = await TeamsSyncLogEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 50,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as TeamsSyncLog[],
      cursor: result.cursor ?? undefined,
    };
  }
}
