import type { AthleteGoal } from '../domain/athlete-goal.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';

export type UpsertAthleteGoalInput = Omit<AthleteGoal, 'createdAt' | 'updatedAt'>;

export interface AthleteGoalRepository {
  upsert(goal: UpsertAthleteGoalInput): Promise<AthleteGoal>;
  getByAthleteAndSeason(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
  ): Promise<AthleteGoal | null>;
  listBySeason(
    organizationId: string,
    seasonYear: number,
    options?: ListOptions,
  ): Promise<ListResult<AthleteGoal>>;
  listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<AthleteGoal>>;
  delete(organizationId: string, seasonYear: number, athleteId: string): Promise<void>;
}
