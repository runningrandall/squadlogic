import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ChallengeCompletionDynamoRepository } from '../../adapters/challenge-completion-dynamo-repository.js';
import { ChallengeDynamoRepository } from '../../adapters/challenge-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { ChallengeCompletionService } from '../../application/challenge-completion-service.js';
import { ChallengeService } from '../../application/challenge-service.js';
import {
  CreateChallengeSchema,
  UpdateChallengeSchema,
} from '../../domain/challenge.js';
import { CreateChallengeCompletionSchema } from '../../domain/challenge-completion.js';
import { NotFoundError } from '../../lib/errors.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizeTeamAction,
  TEAM_ADMIN_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createChallengeService(): ChallengeService {
  const repository = new ChallengeDynamoRepository();
  const completionRepository = new ChallengeCompletionDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new ChallengeService(repository, eventPublisher, completionRepository);
}

function createChallengeCompletionService(): ChallengeCompletionService {
  const repository = new ChallengeCompletionDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new ChallengeCompletionService(repository, eventPublisher);
}

const CHALLENGE_MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
  'TeamManager',
] as const;

export default async function challengeRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const challengeService = createChallengeService();
  const completionService = createChallengeCompletionService();
  const groupRepo = new GroupDynamoRepository();

  // All challenge routes require org context
  fastify.addHook('preHandler', requireOrgContext());

  fastify.post(
    '/teams/:teamId/challenges',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: CHALLENGE_MANAGER_ROLES,
        cedarAction: 'Create',
      });
      const dto = validate(CreateChallengeSchema.omit({ teamId: true }), request.body);
      const challenge = await challengeService.createChallenge(
        request.organizationId,
        request.params.teamId,
        request.userId,
        dto,
      );
      return created(reply, challenge);
    },
  );

  fastify.get(
    '/teams/:teamId/challenges',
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
      const { cursor, limit } = request.query;
      const result = await challengeService.listChallengesByTeam(
        request.organizationId,
        request.params.teamId,
        {
          cursor,
          limit: limit ? parseInt(limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );

  fastify.get(
    '/teams/:teamId/challenge-stats',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      const stats = await challengeService.getChallengeStats(
        request.organizationId,
        request.params.teamId,
      );
      return success(reply, stats);
    },
  );

  fastify.get(
    '/challenges/:challengeId',
    async (
      request: FastifyRequest<{ Params: { challengeId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const challenge = await challengeService.getChallenge(
        request.organizationId,
        request.params.challengeId,
      );
      await authorizeTeamAction(request, {
        teamId: challenge.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.challengeId,
      });
      return success(reply, challenge);
    },
  );

  fastify.put(
    '/challenges/:challengeId',
    async (
      request: FastifyRequest<{
        Params: { challengeId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, TEAM_ADMIN_ROLES);
      const existing = await challengeService.getChallenge(
        request.organizationId,
        request.params.challengeId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: TEAM_ADMIN_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.challengeId,
      });
      const dto = validate(UpdateChallengeSchema, request.body);
      const challenge = await challengeService.updateChallenge(
        request.organizationId,
        request.params.challengeId,
        dto,
      );
      return success(reply, challenge);
    },
  );

  fastify.delete(
    '/challenges/:challengeId',
    async (
      request: FastifyRequest<{ Params: { challengeId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, TEAM_ADMIN_ROLES);
      const existing = await challengeService.getChallenge(
        request.organizationId,
        request.params.challengeId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: TEAM_ADMIN_ROLES,
        cedarAction: 'Delete',
        resourceId: request.params.challengeId,
      });
      await challengeService.deleteChallenge(
        request.organizationId,
        request.params.challengeId,
      );
      return noContent(reply);
    },
  );

  fastify.post(
    '/challenges/:challengeId/completions',
    async (
      request: FastifyRequest<{
        Params: { challengeId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, CHALLENGE_MANAGER_ROLES);
      const challenge = await challengeService.getChallenge(
        request.organizationId,
        request.params.challengeId,
      );
      await authorizeTeamAction(request, {
        teamId: challenge.teamId,
        allowedRoles: CHALLENGE_MANAGER_ROLES,
        cedarAction: 'Create',
        resourceId: request.params.challengeId,
      });
      const dto = validate(CreateChallengeCompletionSchema, request.body);
      const completion = await completionService.markCompleted(
        request.organizationId,
        request.params.challengeId,
        challenge.teamId,
        request.userId,
        dto,
      );
      return created(reply, completion);
    },
  );

  fastify.get(
    '/challenges/:challengeId/completions',
    async (
      request: FastifyRequest<{
        Params: { challengeId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const challenge = await challengeService.getChallenge(
        request.organizationId,
        request.params.challengeId,
      );
      await authorizeTeamAction(request, {
        teamId: challenge.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.challengeId,
      });
      const { cursor, limit } = request.query;
      const result = await completionService.listByChallenge(
        request.organizationId,
        request.params.challengeId,
        {
          cursor,
          limit: limit ? parseInt(limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );

  fastify.delete(
    '/challenge-completions/:completionId',
    async (
      request: FastifyRequest<{ Params: { completionId: string } }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, TEAM_ADMIN_ROLES);
      const existing = await completionService.getCompletion(
        request.organizationId,
        request.params.completionId,
      );
      await authorizeTeamAction(request, {
        teamId: existing.teamId,
        allowedRoles: TEAM_ADMIN_ROLES,
        cedarAction: 'Delete',
        resourceId: request.params.completionId,
      });
      await completionService.removeCompletion(
        request.organizationId,
        request.params.completionId,
      );
      return noContent(reply);
    },
  );

  // List completions for a specific squad/group
  fastify.get(
    '/groups/:groupId/completions',
    async (
      request: FastifyRequest<{
        Params: { groupId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await assertHasAnyEligibleRole(request, ALL_TEAM_READ_ROLES);
      const group = await groupRepo.getById(
        request.organizationId,
        request.params.groupId,
      );
      if (!group) {
        throw new NotFoundError(`Group ${request.params.groupId} not found`);
      }
      await authorizeTeamAction(request, {
        teamId: group.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.groupId,
      });
      const { cursor, limit } = request.query;
      const result = await completionService.listByGroup(
        request.organizationId,
        request.params.groupId,
        {
          cursor,
          limit: limit ? parseInt(limit, 10) : undefined,
        },
      );
      return success(reply, result);
    },
  );
}
