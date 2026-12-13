import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { AttendanceDynamoRepository } from '../../adapters/attendance-dynamo-repository.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { LeagueRulesetDynamoRepository } from '../../adapters/league-ruleset-dynamo-repository.js';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { PracticeTemplateDynamoRepository } from '../../adapters/practice-template-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { LeagueRulesetService } from '../../application/league-ruleset-service.js';
import { PracticePlanningService } from '../../application/practice-planning-service.js';
import {
  ApplyTemplateToEventSchema,
  ClonePracticeTemplateSchema,
  CreatePracticeTemplateSchema,
  ListPracticeTemplatesQuerySchema,
  TurnoutForecastQuerySchema,
  UpdatePracticeTemplateSchema,
} from '../../domain/practice-template.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizeTeamAction,
  MANAGER_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createPracticePlanningService(): PracticePlanningService {
  return new PracticePlanningService(
    new PracticeTemplateDynamoRepository(),
    new PracticeEventDynamoRepository(),
    new AttendanceDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
    new AthleteDynamoRepository(),
    new LeagueRulesetService(new LeagueRulesetDynamoRepository()),
    new TeamMemberDynamoRepository(),
  );
}

export default async function practicePlanningRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createPracticePlanningService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/practice-templates',
    async (
      request: FastifyRequest<{
        Querystring: { category?: string; skillLevel?: string };
      }>,
      reply,
    ) => {
      const { representativeTeamId } = await assertHasAnyEligibleRole(
        request,
        ALL_TEAM_READ_ROLES,
      );
      await requirePermission(
        'View',
        'Resource',
        () => 'practice-templates',
        undefined,
        () => representativeTeamId,
      )(request);
      const query = validate(ListPracticeTemplatesQuerySchema, request.query);
      const result = await service.listTemplates(request.organizationId, query);
      return success(reply, result);
    },
  );

  fastify.post(
    '/practice-templates',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const { representativeTeamId } = await assertHasAnyEligibleRole(
        request,
        MANAGER_ROLES,
      );
      await requirePermission(
        'Create',
        'Resource',
        () => 'practice-templates',
        undefined,
        () => representativeTeamId,
      )(request);

      const bodyObj =
        request.body && typeof request.body === 'object'
          ? (request.body as Record<string, unknown>)
          : null;

      if (bodyObj && 'cloneFromTemplateId' in bodyObj && bodyObj.cloneFromTemplateId) {
        const dto = validate(ClonePracticeTemplateSchema, request.body);
        const cloned = await service.cloneTemplate(
          request.organizationId,
          request.userId,
          dto,
        );
        return created(reply, cloned);
      }

      const dto = validate(CreatePracticeTemplateSchema, request.body);
      const template = await service.createTemplate(
        request.organizationId,
        request.userId,
        dto,
      );
      return created(reply, template);
    },
  );

  fastify.patch(
    '/practice-templates/:templateId',
    async (
      request: FastifyRequest<{ Params: { templateId: string }; Body: unknown }>,
      reply,
    ) => {
      const { representativeTeamId } = await assertHasAnyEligibleRole(
        request,
        MANAGER_ROLES,
      );
      await requirePermission(
        'Update',
        'Resource',
        () => request.params.templateId,
        undefined,
        () => representativeTeamId,
      )(request);
      const dto = validate(UpdatePracticeTemplateSchema, request.body);
      const updated = await service.updateTemplate(
        request.organizationId,
        request.params.templateId,
        dto,
      );
      return success(reply, updated);
    },
  );

  fastify.delete(
    '/practice-templates/:templateId',
    async (request: FastifyRequest<{ Params: { templateId: string } }>, reply) => {
      const { representativeTeamId } = await assertHasAnyEligibleRole(
        request,
        MANAGER_ROLES,
      );
      await requirePermission(
        'Update',
        'Resource',
        () => request.params.templateId,
        undefined,
        () => representativeTeamId,
      )(request);
      await service.deleteTemplate(request.organizationId, request.params.templateId);
      return noContent(reply);
    },
  );

  fastify.post(
    '/events/:eventId/apply-template',
    async (
      request: FastifyRequest<{ Params: { eventId: string }; Body: unknown }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, MANAGER_ROLES);
      const event = await service.getEvent(
        request.organizationId,
        request.params.eventId,
      );
      await authorizeTeamAction(request, {
        teamId: event.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.eventId,
      });
      const dto = validate(ApplyTemplateToEventSchema, request.body);
      const updated = await service.applyTemplateToEvent(
        request.organizationId,
        request.params.eventId,
        dto.templateId,
      );
      return success(reply, updated);
    },
  );

  fastify.get(
    '/teams/:teamId/attendance-streaks',
    async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      const report = await service.getTeamAttendanceStreaks(
        request.organizationId,
        request.params.teamId,
      );
      return success(reply, report);
    },
  );

  fastify.get(
    '/teams/:teamId/turnout-forecast',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: { days?: string };
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      const query = validate(TurnoutForecastQuerySchema, request.query);
      const forecast = await service.getTeamTurnoutForecast(
        request.organizationId,
        request.params.teamId,
        query.days,
      );
      return success(reply, forecast);
    },
  );
}
