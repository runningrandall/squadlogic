import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GroupDynamoRepository } from '../../adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from '../../adapters/group-member-dynamo-repository.js';
import { PetitionDynamoRepository } from '../../adapters/petition-dynamo-repository.js';
import { RiderActivityDynamoRepository } from '../../adapters/rider-activity-dynamo-repository.js';
import { SkillAssessmentDynamoRepository } from '../../adapters/skill-assessment-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { TimeTrialDynamoRepository } from '../../adapters/time-trial-dynamo-repository.js';
import { PetitionService } from '../../application/petition-service.js';
import {
  CreatePetitionSchema,
  DecidePetitionSchema,
  ListPetitionsQuerySchema,
  SubmitPetitionSchema,
  UpdatePetitionSchema,
} from '../../domain/petition.js';
import { ForbiddenError } from '../../lib/errors.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, success } from '../../lib/response.js';
import {
  authorizePersonAccess,
  authorizeTeamAction,
  COACH_ROLES,
  MANAGER_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createPetitionService(): PetitionService {
  return new PetitionService(
    new PetitionDynamoRepository(),
    new AthleteDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
    new TimeTrialDynamoRepository(),
    new SkillAssessmentDynamoRepository(),
    new RiderActivityDynamoRepository(),
    new EventBridgePublisher(),
  );
}

export default async function petitionRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createPetitionService();
  const teamMemberRepo = new TeamMemberDynamoRepository();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/teams/:teamId/petitions',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: Record<string, unknown>;
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'View',
      });
      const query = validate(ListPetitionsQuerySchema, request.query);
      const result = await service.listTeamPetitions(
        request.organizationId,
        request.params.teamId,
        query,
      );
      return success(reply, result);
    },
  );

  fastify.post(
    '/teams/:teamId/petitions',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Create',
      });
      const dto = validate(CreatePetitionSchema, request.body);
      if (
        effectiveRole === 'RideLeader' &&
        (dto.submitImmediately || dto.status === 'submitted')
      ) {
        throw new ForbiddenError('RideLeaders may only create draft petitions');
      }
      const petition = await service.createPetition(
        request.organizationId,
        request.params.teamId,
        dto,
        request.userId,
      );
      return created(reply, petition);
    },
  );

  fastify.get(
    '/teams/:teamId/petitions/:petitionId',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; petitionId: string };
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'View',
        resourceId: request.params.petitionId,
      });
      const petition = await service.getPetition(
        request.organizationId,
        request.params.petitionId,
        request.params.teamId,
      );
      return success(reply, petition);
    },
  );

  fastify.patch(
    '/teams/:teamId/petitions/:petitionId',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; petitionId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.petitionId,
      });
      const dto = validate(UpdatePetitionSchema, request.body);
      const petition = await service.updatePetition(
        request.organizationId,
        request.params.petitionId,
        dto,
        request.params.teamId,
      );
      return success(reply, petition);
    },
  );

  fastify.post(
    '/teams/:teamId/petitions/:petitionId/refresh-evidence',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; petitionId: string };
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.petitionId,
      });
      const petition = await service.refreshEvidence(
        request.organizationId,
        request.params.petitionId,
        request.params.teamId,
      );
      return success(reply, petition);
    },
  );

  fastify.post(
    '/teams/:teamId/petitions/:petitionId/submit',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; petitionId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.petitionId,
      });
      const dto = validate(SubmitPetitionSchema, request.body ?? {});
      const petition = await service.submitPetition(
        request.organizationId,
        request.params.petitionId,
        request.userId,
        {
          teamId: request.params.teamId,
          refreshEvidence: dto.refreshEvidence,
        },
      );
      return success(reply, petition);
    },
  );

  fastify.post(
    '/teams/:teamId/petitions/:petitionId/decide',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; petitionId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.petitionId,
      });
      const dto = validate(DecidePetitionSchema, request.body);
      const petition = await service.decidePetition(
        request.organizationId,
        request.params.petitionId,
        dto,
        request.userId,
        request.params.teamId,
      );
      return success(reply, petition);
    },
  );

  fastify.post(
    '/teams/:teamId/petitions/:petitionId/reopen',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; petitionId: string };
      }>,
      reply,
    ) => {
      await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.petitionId,
      });
      const petition = await service.reopenPetition(
        request.organizationId,
        request.params.petitionId,
        request.params.teamId,
      );
      return success(reply, petition);
    },
  );

  fastify.get(
    '/athletes/:athleteId/petitions',
    async (
      request: FastifyRequest<{
        Params: { athleteId: string };
        Querystring: { cursor?: string; limit?: string };
      }>,
      reply,
    ) => {
      await authorizePersonAccess(request, {
        memberId: request.params.athleteId,
        allowedRoles: COACH_ROLES,
        teamMemberRepo,
        cedarAction: 'View',
        resourceId: request.params.athleteId,
      });
      const result = await service.listAthletePetitions(
        request.organizationId,
        request.params.athleteId,
        {
          cursor: request.query.cursor,
          limit: request.query.limit
            ? parseInt(request.query.limit, 10)
            : undefined,
        },
      );
      return success(reply, result);
    },
  );
}
