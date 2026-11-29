import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreatePracticeEventDto,
  PracticeEvent,
  UpdatePracticeEventDto,
} from '../domain/practice-event.js';

export interface PracticeEventRepository {
  create(
    event: CreatePracticeEventDto & {
      eventId: string;
      organizationId: string;
      teamId: string;
    },
  ): Promise<PracticeEvent>;
  getById(organizationId: string, eventId: string): Promise<PracticeEvent | null>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<PracticeEvent>>;
  update(
    organizationId: string,
    eventId: string,
    data: UpdatePracticeEventDto,
  ): Promise<PracticeEvent>;
  delete(organizationId: string, eventId: string): Promise<void>;
}
