import type { AttendanceBatchItemDto, AttendanceRecord } from '../domain/attendance.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { AttendanceEntity } from '../entities/attendance.js';
import type { AttendanceRepository } from '../ports/attendance-repository.js';

export class AttendanceDynamoRepository implements AttendanceRepository {
  async upsert(
    organizationId: string,
    eventId: string,
    teamId: string,
    eventDate: string,
    checkedInBy: string,
    item: AttendanceBatchItemDto,
  ): Promise<AttendanceRecord> {
    const result = await AttendanceEntity.put({
      organizationId,
      eventId,
      teamId,
      athleteId: item.athleteId,
      eventDate,
      abcdePassed: item.abcdePassed,
      checkedInBy,
      clientMutationId: item.clientMutationId,
      ...(item.groupId ? { groupId: item.groupId } : {}),
      ...(item.checkedInAt ? { checkedInAt: item.checkedInAt } : {}),
      ...(item.checkedOutAt ? { checkedOutAt: item.checkedOutAt } : {}),
      ...(item.notes !== undefined && { notes: item.notes }),
    }).go();

    return result.data as unknown as AttendanceRecord;
  }

  async getByEventAndAthlete(
    organizationId: string,
    eventId: string,
    athleteId: string,
  ): Promise<AttendanceRecord | null> {
    const result = await AttendanceEntity.get({ organizationId, eventId, athleteId }).go();
    return (result.data as unknown as AttendanceRecord) ?? null;
  }

  async listByEvent(
    organizationId: string,
    eventId: string,
    options?: ListOptions,
  ): Promise<ListResult<AttendanceRecord>> {
    const result = await AttendanceEntity.query
      .primary({ organizationId, eventId })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as AttendanceRecord[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<AttendanceRecord>> {
    const result = await AttendanceEntity.query
      .byAthlete({ organizationId, athleteId })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as AttendanceRecord[],
      cursor: result.cursor ?? undefined,
    };
  }
}
