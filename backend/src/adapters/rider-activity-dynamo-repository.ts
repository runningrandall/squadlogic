import type { ListOptions, ListResult } from '../domain/pagination.js';
import type { RiderActivity } from '../domain/strava-sync.js';
import { RiderActivityEntity } from '../entities/rider-activity.js';
import type {
  RiderActivityRepository,
  UpsertRiderActivityInput,
} from '../ports/rider-activity-repository.js';

export class RiderActivityDynamoRepository implements RiderActivityRepository {
  async upsert(activity: UpsertRiderActivityInput): Promise<RiderActivity> {
    const result = await RiderActivityEntity.put({
      organizationId: activity.organizationId,
      athleteId: activity.athleteId,
      teamId: activity.teamId,
      externalId: activity.externalId,
      activityDate: activity.activityDate,
      sportType: activity.sportType,
      distanceMeters: activity.distanceMeters,
      elevationGainMeters: activity.elevationGainMeters,
      movingTimeSeconds: activity.movingTimeSeconds,
      ...(activity.elapsedTimeSeconds !== undefined && {
        elapsedTimeSeconds: activity.elapsedTimeSeconds,
      }),
      ...(activity.averageHeartrate !== undefined && {
        averageHeartrate: activity.averageHeartrate,
      }),
      ...(activity.maxHeartrate !== undefined && { maxHeartrate: activity.maxHeartrate }),
      ...(activity.averageWatts !== undefined && { averageWatts: activity.averageWatts }),
      ...(activity.sufferScore !== undefined && { sufferScore: activity.sufferScore }),
      ...(activity.trainingLoad !== undefined && { trainingLoad: activity.trainingLoad }),
      ...(activity.loadSource !== undefined && { loadSource: activity.loadSource }),
    }).go();

    return result.data as unknown as RiderActivity;
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<RiderActivity>> {
    const result = await RiderActivityEntity.query
      .primary({ organizationId, athleteId })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as RiderActivity[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<RiderActivity>> {
    const result = await RiderActivityEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as RiderActivity[],
      cursor: result.cursor ?? undefined,
    };
  }

  async deleteByAthlete(organizationId: string, athleteId: string): Promise<number> {
    const { items } = await this.listByAthlete(organizationId, athleteId, { limit: 200 });
    for (const item of items) {
      await RiderActivityEntity.delete({
        organizationId,
        athleteId,
        activityDate: item.activityDate,
        externalId: item.externalId,
      }).go();
    }
    return items.length;
  }
}
