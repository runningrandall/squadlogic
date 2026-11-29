import type { ListOptions, ListResult } from '../domain/pagination.js';
import type { RiderActivity } from '../domain/strava-sync.js';

export type UpsertRiderActivityInput = Omit<RiderActivity, 'createdAt' | 'updatedAt'>;

export interface RiderActivityRepository {
  upsert(activity: UpsertRiderActivityInput): Promise<RiderActivity>;
  listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<RiderActivity>>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<RiderActivity>>;
  deleteByAthlete(organizationId: string, athleteId: string): Promise<number>;
}
