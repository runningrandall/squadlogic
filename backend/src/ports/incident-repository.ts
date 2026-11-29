import type { CreateIncidentDto, Incident, UpdateIncidentDto } from '../domain/incident.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';

export interface IncidentRepository {
  create(
    incident: CreateIncidentDto & {
      incidentId: string;
      organizationId: string;
      teamId: string;
      reportedBy: string;
    },
  ): Promise<Incident>;
  getById(organizationId: string, incidentId: string): Promise<Incident | null>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<Incident>>;
  update(
    organizationId: string,
    incidentId: string,
    data: UpdateIncidentDto,
  ): Promise<Incident>;
}
