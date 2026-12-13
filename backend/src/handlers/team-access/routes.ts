import type { FastifyInstance } from 'fastify';
import { CognitoIdentityAdapter } from '../../adapters/cognito-identity-adapter.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { UserTeamAccessDynamoRepository } from '../../adapters/user-team-access-dynamo-repository.js';
import { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import { UpsertTeamAccessSchema } from '../../domain/user-team-access.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext, requireTeamRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

export interface TeamAccessRoutesOptions {
  service?: TeamAuthorizationService;
}

const ACCESS_MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

function createTeamAuthorizationService(): TeamAuthorizationService {
  return new TeamAuthorizationService(
    new UserTeamAccessDynamoRepository(),
    new TeamDynamoRepository(),
    new CognitoIdentityAdapter(),
  );
}

export default async function teamAccessRoutes(
  fastify: FastifyInstance,
  options: TeamAccessRoutesOptions = {},
): Promise<void> {
  const service = options.service ?? createTeamAuthorizationService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get<{
    Params: { teamId: string };
    Querystring: { includeRevoked?: string };
  }>(
    '/teams/:teamId/access',
    {
      preHandler: [
        requireTeamRole(...ACCESS_MANAGER_ROLES),
        requirePermission(
          'View',
          'Team',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const includeRevoked = request.query.includeRevoked === 'true';
      const items = await service.listTeamAccess(
        request.organizationId,
        request.params.teamId,
        { includeRevoked },
      );
      return success(reply, { items });
    },
  );

  fastify.put<{
    Params: { teamId: string; userId: string };
    Body: unknown;
  }>(
    '/teams/:teamId/access/:userId',
    {
      preHandler: [
        requireTeamRole(...ACCESS_MANAGER_ROLES),
        requirePermission(
          'Update',
          'Team',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const dto = validate(UpsertTeamAccessSchema, request.body);
      const access = await request.resolveTeamAccess();
      const record = await service.upsertTeamAccess(
        request.organizationId,
        request.params.teamId,
        request.params.userId,
        request.userId,
        access,
        dto,
      );
      return success(reply, record);
    },
  );

  fastify.delete<{
    Params: { teamId: string; userId: string };
    Querystring: { cognitoUsername?: string };
  }>(
    '/teams/:teamId/access/:userId',
    {
      preHandler: [
        requireTeamRole(...ACCESS_MANAGER_ROLES),
        requirePermission(
          'Update',
          'Team',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const access = await request.resolveTeamAccess();
      const record = await service.revokeTeamAccess(
        request.organizationId,
        request.params.teamId,
        request.params.userId,
        request.userId,
        access,
        { cognitoUsername: request.query.cognitoUsername },
      );
      return success(reply, record);
    },
  );
}
