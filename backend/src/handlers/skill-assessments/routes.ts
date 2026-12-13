import type { FastifyInstance, FastifyRequest } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { SkillAssessmentDynamoRepository } from '../../adapters/skill-assessment-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { SkillAssessmentService } from '../../application/skill-assessment-service.js';
import { CreateSkillAssessmentSchema } from '../../domain/skill-assessment.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  authorizePersonAccess,
  authorizeTeamAction,
  COACH_ROLES,
  TEAM_ADMIN_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createSkillAssessmentService(): SkillAssessmentService {
  return new SkillAssessmentService(
    new SkillAssessmentDynamoRepository(),
    new EventBridgePublisher(),
  );
}

export default async function skillAssessmentRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createSkillAssessmentService();
  const teamMemberRepo = new TeamMemberDynamoRepository();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams/:teamId/skill-assessments',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Create',
      });
      const dto = validate(CreateSkillAssessmentSchema, request.body);
      const assessment = await service.recordAssessment(
        request.organizationId,
        request.params.teamId,
        request.userId,
        dto,
      );
      return created(reply, assessment);
    },
  );

  fastify.get(
    '/teams/:teamId/skill-assessments',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      const result = await service.listByTeam(
        request.organizationId,
        request.params.teamId,
        {
          cursor: request.query.cursor,
          limit: request.query.limit ? parseInt(request.query.limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );

  fastify.get(
    '/athletes/:athleteId/skill-assessments',
    async (
      request: FastifyRequest<{
        Params: { athleteId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
      const result = await service.listByAthlete(
        request.organizationId,
        request.params.athleteId,
        {
          cursor: request.query.cursor,
          limit: request.query.limit ? parseInt(request.query.limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );

  fastify.delete(
    '/athletes/:athleteId/skill-assessments/:assessedAt/:assessmentId',
    async (
      request: FastifyRequest<{
        Params: { athleteId: string; assessedAt: string; assessmentId: string };
      }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: TEAM_ADMIN_ROLES,
        teamMemberRepo,
        cedarAction: 'Delete',
        resourceId: request.params.assessmentId,
      });
      await service.deleteAssessment(
        request.organizationId,
        request.params.athleteId,
        request.params.assessedAt,
        request.params.assessmentId,
      );
      return noContent(reply);
    },
  );
}
