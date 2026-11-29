import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreateSkillAssessmentDto,
  SkillAssessment,
} from '../domain/skill-assessment.js';
import { SkillAssessmentEntity } from '../entities/skill-assessment.js';
import type { SkillAssessmentRepository } from '../ports/skill-assessment-repository.js';

export class SkillAssessmentDynamoRepository implements SkillAssessmentRepository {
  async create(
    assessment: CreateSkillAssessmentDto & {
      assessmentId: string;
      organizationId: string;
      teamId: string;
      averageScore: number;
      assessedBy: string;
    },
  ): Promise<SkillAssessment> {
    const result = await SkillAssessmentEntity.create({
      assessmentId: assessment.assessmentId,
      organizationId: assessment.organizationId,
      teamId: assessment.teamId,
      athleteId: assessment.athleteId,
      assessedAt: assessment.assessedAt,
      label: assessment.label,
      scores: assessment.scores,
      averageScore: assessment.averageScore,
      assessedBy: assessment.assessedBy,
      ...(assessment.notes !== undefined && { notes: assessment.notes }),
    }).go();

    return result.data as unknown as SkillAssessment;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<SkillAssessment>> {
    const result = await SkillAssessmentEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as SkillAssessment[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<SkillAssessment>> {
    const result = await SkillAssessmentEntity.query
      .primary({ organizationId, athleteId })
      .go({
        limit: options?.limit ?? 50,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as SkillAssessment[],
      cursor: result.cursor ?? undefined,
    };
  }

  async delete(
    organizationId: string,
    athleteId: string,
    assessedAt: string,
    assessmentId: string,
  ): Promise<void> {
    await SkillAssessmentEntity.delete({
      organizationId,
      athleteId,
      assessedAt,
      assessmentId,
    }).go();
  }
}
