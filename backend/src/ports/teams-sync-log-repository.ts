import type { ListOptions, ListResult } from '../domain/pagination.js';
import type { TeamsSyncLog } from '../domain/teams-sync.js';

export interface TeamsSyncLogRepository {
  create(log: Omit<TeamsSyncLog, 'createdAt'>): Promise<TeamsSyncLog>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<TeamsSyncLog>>;
}
