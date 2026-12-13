import { randomUUID } from 'node:crypto';
import type { CreateIncidentDto, Incident, UpdateIncidentDto } from '../domain/incident.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { NotFoundError } from '../lib/errors.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { IncidentRepository } from '../ports/incident-repository.js';

export class IncidentService {
  constructor(
    private readonly repository: IncidentRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async reportIncident(
    organizationId: string,
    teamId: string,
    reportedBy: string,
    dto: CreateIncidentDto,
  ): Promise<Incident> {
    const incidentId = randomUUID();
    const incident = await this.repository.create({
      ...dto,
      incidentId,
      organizationId,
      teamId,
      reportedBy,
    });

    await this.eventPublisher.publish('IncidentReported', {
      organizationId,
      teamId,
      incidentId,
      athleteId: incident.athleteId,
      severity: incident.severity,
    });

    return incident;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<Incident>> {
    return this.repository.listByTeam(organizationId, teamId, options);
  }

  async getIncident(
    organizationId: string,
    incidentId: string,
  ): Promise<Incident> {
    const existing = await this.repository.getById(organizationId, incidentId);
    if (!existing) {
      throw new NotFoundError(`Incident ${incidentId} not found`);
    }
    return existing;
  }

  async updateIncident(
    organizationId: string,
    incidentId: string,
    dto: UpdateIncidentDto,
  ): Promise<Incident> {
    const existing = await this.repository.getById(organizationId, incidentId);
    if (!existing) {
      throw new NotFoundError(`Incident ${incidentId} not found`);
    }
    return this.repository.update(organizationId, incidentId, dto);
  }
}
