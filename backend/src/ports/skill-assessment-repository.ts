import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  CreateSkillAssessmentDto,
  SkillAssessment,
} from '../domain/skill-assessment.js';

export interface SkillAssessmentRepository {
  create(
    assessment: CreateSkillAssessmentDto & {
      assessmentId: string;
      organizationId: string;
      teamId: string;
      averageScore: number;
      assessedBy: string;
    },
  ): Promise<SkillAssessment>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<SkillAssessment>>;
  listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<SkillAssessment>>;
  delete(
    organizationId: string,
    athleteId: string,
    assessedAt: string,
    assessmentId: string,
  ): Promise<void>;
}
