import type { CreateIncidentDto, Incident, UpdateIncidentDto } from '../domain/incident.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { IncidentEntity } from '../entities/incident.js';
import { NotFoundError } from '../lib/errors.js';
import type { IncidentRepository } from '../ports/incident-repository.js';

export class IncidentDynamoRepository implements IncidentRepository {
  async create(
    incident: CreateIncidentDto & {
      incidentId: string;
      organizationId: string;
      teamId: string;
      reportedBy: string;
    },
  ): Promise<Incident> {
    const result = await IncidentEntity.create({
      incidentId: incident.incidentId,
      organizationId: incident.organizationId,
      teamId: incident.teamId,
      athleteId: incident.athleteId,
      occurredAt: incident.occurredAt,
      severity: incident.severity,
      description: incident.description,
      actionTaken: incident.actionTaken,
      pitzoneFiled: false,
      reportedBy: incident.reportedBy,
      ...(incident.eventId !== undefined && { eventId: incident.eventId }),
      ...(incident.clientMutationId !== undefined && {
        clientMutationId: incident.clientMutationId,
      }),
    }).go();

    return result.data as unknown as Incident;
  }

  async getById(organizationId: string, incidentId: string): Promise<Incident | null> {
    const result = await IncidentEntity.get({ organizationId, incidentId }).go();
    return (result.data as unknown as Incident) ?? null;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<Incident>> {
    const result = await IncidentEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as Incident[],
      cursor: result.cursor ?? undefined,
    };
  }

  async update(
    organizationId: string,
    incidentId: string,
    data: UpdateIncidentDto,
  ): Promise<Incident> {
    const result = await IncidentEntity.patch({ organizationId, incidentId })
      .set(data)
      .go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`Incident ${incidentId} not found`);
    }

    return result.data as unknown as Incident;
  }
}
