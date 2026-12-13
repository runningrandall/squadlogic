import type { FastifyInstance } from 'fastify';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { CognitoIdentityAdapter } from '../../adapters/cognito-identity-adapter.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { UserTeamAccessDynamoRepository } from '../../adapters/user-team-access-dynamo-repository.js';
import { OrgAccessService } from '../../application/org-access-service.js';
import { UpdateOrgRoleSchema } from '../../domain/org-access.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

export interface OrgAccessRoutesOptions {
  service?: OrgAccessService;
}

function createOrgAccessService(): OrgAccessService {
  return new OrgAccessService(
    new CognitoIdentityAdapter(),
    new UserTeamAccessDynamoRepository(),
    new CoachDynamoRepository(),
    new EventBridgePublisher(),
  );
}

export default async function orgAccessRoutes(
  fastify: FastifyInstance,
  options: OrgAccessRoutesOptions = {},
): Promise<void> {
  const service = options.service ?? createOrgAccessService();

  fastify.get(
    '/org-access',
    {
      preHandler: [
        requireOrgContext(),
        requireRole('SuperAdmin', 'OrgAdmin', 'OrgManager'),
        requirePermission('View', 'Resource', () => 'org-access'),
      ],
    },
    async (request, reply) => {
      const items = await service.listOrgAccess(request.organizationId);
      return success(reply, { items });
    },
  );

  fastify.put<{ Params: { userId: string }; Body: unknown }>(
    '/org-access/:userId',
    {
      preHandler: [
        requireOrgContext(),
        requireRole('SuperAdmin', 'OrgAdmin'),
        requirePermission(
          'Update',
          'Resource',
          (req) => (req.params as { userId: string }).userId,
        ),
      ],
    },
    async (request, reply) => {
      const dto = validate(UpdateOrgRoleSchema, request.body);
      const updated = await service.updateOrgRole(
        request.organizationId,
        request.params.userId,
        request.userId,
        dto,
      );
      return success(reply, updated);
    },
  );
}
