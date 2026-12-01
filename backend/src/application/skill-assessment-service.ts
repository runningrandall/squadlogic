import { randomUUID } from 'node:crypto';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import {
  computeAverageSkillScore,
  type CreateSkillAssessmentDto,
  type SkillAssessment,
} from '../domain/skill-assessment.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { SkillAssessmentRepository } from '../ports/skill-assessment-repository.js';

export class SkillAssessmentService {
  constructor(
    private readonly repository: SkillAssessmentRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async recordAssessment(
    organizationId: string,
    teamId: string,
    assessedBy: string,
    dto: CreateSkillAssessmentDto,
  ): Promise<SkillAssessment> {
    const assessmentId = randomUUID();
    const averageScore = computeAverageSkillScore(dto.scores);

    const assessment = await this.repository.create({
      ...dto,
      assessmentId,
      organizationId,
      teamId,
      averageScore,
      assessedBy,
    });

    await this.eventPublisher.publish('SkillAssessmentRecorded', {
      organizationId,
      teamId,
      athleteId: dto.athleteId,
      assessmentId,
      averageScore,
    });

    return assessment;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<SkillAssessment>> {
    return this.repository.listByTeam(organizationId, teamId, options);
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<SkillAssessment>> {
    return this.repository.listByAthlete(organizationId, athleteId, options);
  }

  async deleteAssessment(
    organizationId: string,
    athleteId: string,
    assessedAt: string,
    assessmentId: string,
  ): Promise<void> {
    await this.repository.delete(organizationId, athleteId, assessedAt, assessmentId);
  }
}
