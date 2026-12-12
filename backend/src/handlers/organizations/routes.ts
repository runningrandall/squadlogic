import type { FastifyInstance } from 'fastify';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { OrganizationDynamoRepository } from '../../adapters/organization-dynamo-repository.js';
import { OrganizationService } from '../../application/organization-service.js';
import {
  CreateOrganizationSchema,
  UpdateOrganizationSchema,
} from '../../domain/organization.js';
import { created, noContent, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';
import { requireRole } from '../../lib/middleware.js';
import { requirePermission } from '../../lib/authorize.js';

function createOrganizationService(): OrganizationService {
  const repository = new OrganizationDynamoRepository();
  const eventPublisher = new EventBridgePublisher();
  return new OrganizationService(repository, eventPublisher);
}

export default async function organizationRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createOrganizationService();

  // All organization routes require SuperAdmin
  fastify.addHook('preHandler', requireRole('SuperAdmin'));

  fastify.post<{ Body: unknown }>(
    '/organizations',
    { preHandler: requirePermission('Create', 'Resource', () => 'organizations') },
    async (request, reply) => {
      const dto = validate(CreateOrganizationSchema, request.body);
      const organization = await service.createOrganization(dto);
      return created(reply, organization);
    },
  );

  fastify.get<{ Querystring: { cursor?: string; limit?: string } }>(
    '/organizations',
    { preHandler: requirePermission('View', 'Resource', () => 'organizations') },
    async (request, reply) => {
      const { cursor, limit } = request.query;
      const result = await service.listOrganizations({
        cursor,
        limit: limit ? parseInt(limit, 10) : undefined,
      });
      return success(reply, result);
    },
  );

  fastify.get<{ Params: { id: string } }>(
    '/organizations/:id',
    {
      preHandler: requirePermission(
        'View',
        'Resource',
        (req) => (req.params as { id: string }).id,
        (req) => (req.params as { id: string }).id,
      ),
    },
    async (request, reply) => {
      const organization = await service.getOrganization(
        request.params.id,
      );
      return success(reply, organization);
    },
  );

  fastify.put<{ Params: { id: string }; Body: unknown }>(
    '/organizations/:id',
    {
      preHandler: requirePermission(
        'Update',
        'Resource',
        (req) => (req.params as { id: string }).id,
        (req) => (req.params as { id: string }).id,
      ),
    },
    async (request, reply) => {
      const dto = validate(UpdateOrganizationSchema, request.body);
      const organization = await service.updateOrganization(
        request.params.id,
        dto,
      );
      return success(reply, organization);
    },
  );

  fastify.delete<{ Params: { id: string } }>(
    '/organizations/:id',
    {
      preHandler: requirePermission(
        'Delete',
        'Resource',
        (req) => (req.params as { id: string }).id,
        (req) => (req.params as { id: string }).id,
      ),
    },
    async (request, reply) => {
      await service.deleteOrganization(request.params.id);
      return noContent(reply);
    },
  );
}
