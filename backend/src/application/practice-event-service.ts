import { randomUUID } from 'node:crypto';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreatePracticeEventDto,
  PracticeEvent,
  UpdatePracticeEventDto,
} from '../domain/practice-event.js';
import { NotFoundError } from '../lib/errors.js';
import { buildIcsCalendar } from '../lib/ics.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { PracticeEventRepository } from '../ports/practice-event-repository.js';

export class PracticeEventService {
  constructor(
    private readonly repository: PracticeEventRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async createEvent(
    organizationId: string,
    teamId: string,
    dto: CreatePracticeEventDto,
  ): Promise<PracticeEvent> {
    const eventId = randomUUID();
    const event = await this.repository.create({
      ...dto,
      eventId,
      organizationId,
      teamId,
    });

    await this.eventPublisher.publish('PracticePublished', {
      organizationId,
      teamId,
      eventId,
      title: event.title,
      startsAt: event.startsAt,
      locationName: event.locationName,
      weatherStatus: event.weatherStatus,
    });

    if (event.weatherStatus !== 'scheduled') {
      await this.eventPublisher.publish('WeatherAlertIssued', {
        organizationId,
        teamId,
        eventId,
        title: event.title,
        weatherStatus: event.weatherStatus,
        weatherNote: event.weatherNote ?? '',
      });
    }

    return event;
  }

  async getEvent(organizationId: string, eventId: string): Promise<PracticeEvent> {
    const event = await this.repository.getById(organizationId, eventId);
    if (!event) {
      throw new NotFoundError(`PracticeEvent ${eventId} not found`);
    }
    return event;
  }

  async listEventsByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<PracticeEvent>> {
    return this.repository.listByTeam(organizationId, teamId, options);
  }

  async updateEvent(
    organizationId: string,
    eventId: string,
    dto: UpdatePracticeEventDto,
  ): Promise<PracticeEvent> {
    const existing = await this.getEvent(organizationId, eventId);
    const updated = await this.repository.update(organizationId, eventId, dto);

    await this.eventPublisher.publish('PracticePublished', {
      organizationId,
      teamId: existing.teamId,
      eventId,
      title: updated.title,
      startsAt: updated.startsAt,
      locationName: updated.locationName,
      weatherStatus: updated.weatherStatus,
    });

    if (
      dto.weatherStatus &&
      dto.weatherStatus !== 'scheduled' &&
      dto.weatherStatus !== existing.weatherStatus
    ) {
      await this.eventPublisher.publish('WeatherAlertIssued', {
        organizationId,
        teamId: existing.teamId,
        eventId,
        title: updated.title,
        weatherStatus: updated.weatherStatus,
        weatherNote: updated.weatherNote ?? '',
      });
    }

    return updated;
  }

  async deleteEvent(organizationId: string, eventId: string): Promise<void> {
    await this.getEvent(organizationId, eventId);
    await this.repository.delete(organizationId, eventId);
  }

  async buildTeamIcsFeed(
    organizationId: string,
    teamId: string,
    calendarName = 'SquadLogic Team Schedule',
  ): Promise<string> {
    const events: PracticeEvent[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.repository.listByTeam(organizationId, teamId, {
        limit: 100,
        cursor,
      });
      events.push(...page.items);
      cursor = page.cursor;
    } while (cursor);

    return buildIcsCalendar(
      calendarName,
      events.map((ev) => {
        const descParts: string[] = [];
        if (ev.weatherNote) descParts.push(`Weather: ${ev.weatherNote}`);
        if (ev.sessionPlan?.skillFocus) descParts.push(`Skill Focus: ${ev.sessionPlan.skillFocus}`);
        if (ev.sessionPlan?.mainSet) descParts.push(`Main Set: ${ev.sessionPlan.mainSet}`);
        if (ev.trailheadUrl) descParts.push(`Trailhead Map: ${ev.trailheadUrl}`);

        return {
          uid: `${ev.eventId}@squadlogic.io`,
          summary: ev.weatherStatus === 'cancelled' ? `[CANCELLED] ${ev.title}` : ev.title,
          startsAt: ev.startsAt,
          endsAt: ev.endsAt,
          location: ev.locationName,
          description: descParts.join('\n') || undefined,
          cancelled: ev.weatherStatus === 'cancelled',
        };
      }),
    );
  }
}
