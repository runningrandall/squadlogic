import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreatePracticeEventDto,
  PracticeEvent,
  UpdatePracticeEventDto,
} from '../domain/practice-event.js';
import { PracticeEventEntity } from '../entities/practice-event.js';
import { NotFoundError } from '../lib/errors.js';
import type { PracticeEventRepository } from '../ports/practice-event-repository.js';

export class PracticeEventDynamoRepository implements PracticeEventRepository {
  async create(
    event: CreatePracticeEventDto & {
      eventId: string;
      organizationId: string;
      teamId: string;
    },
  ): Promise<PracticeEvent> {
    const result = await PracticeEventEntity.create({
      eventId: event.eventId,
      organizationId: event.organizationId,
      teamId: event.teamId,
      type: event.type,
      title: event.title,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      locationName: event.locationName,
      trailSyncBooked: event.trailSyncBooked,
      weatherStatus: event.weatherStatus,
      ...(event.trailheadUrl !== undefined && { trailheadUrl: event.trailheadUrl }),
      ...(event.weatherNote !== undefined && { weatherNote: event.weatherNote }),
      ...(event.sessionPlan !== undefined && { sessionPlan: event.sessionPlan }),
    }).go();

    return result.data as unknown as PracticeEvent;
  }

  async getById(organizationId: string, eventId: string): Promise<PracticeEvent | null> {
    const result = await PracticeEventEntity.get({ organizationId, eventId }).go();
    return (result.data as unknown as PracticeEvent) ?? null;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<PracticeEvent>> {
    const result = await PracticeEventEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as PracticeEvent[],
      cursor: result.cursor ?? undefined,
    };
  }

  async update(
    organizationId: string,
    eventId: string,
    data: UpdatePracticeEventDto,
  ): Promise<PracticeEvent> {
    const result = await PracticeEventEntity.patch({ organizationId, eventId })
      .set(data)
      .go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`PracticeEvent ${eventId} not found`);
    }

    return result.data as unknown as PracticeEvent;
  }

  async delete(organizationId: string, eventId: string): Promise<void> {
    await PracticeEventEntity.delete({ organizationId, eventId }).go();
  }
}
