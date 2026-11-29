import type { AttendanceBatchItemDto, AttendanceRecord } from '../domain/attendance.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';

export interface AttendanceRepository {
  upsert(
    organizationId: string,
    eventId: string,
    teamId: string,
    eventDate: string,
    checkedInBy: string,
    item: AttendanceBatchItemDto,
  ): Promise<AttendanceRecord>;
  getByEventAndAthlete(
    organizationId: string,
    eventId: string,
    athleteId: string,
  ): Promise<AttendanceRecord | null>;
  listByEvent(
    organizationId: string,
    eventId: string,
    options?: ListOptions,
  ): Promise<ListResult<AttendanceRecord>>;
  listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<AttendanceRecord>>;
}
