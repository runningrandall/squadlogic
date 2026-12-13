import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { S3LogoStorageAdapter } from '../../adapters/s3-logo-storage-adapter.js';
import { TeamBrandingDynamoRepository } from '../../adapters/team-branding-dynamo-repository.js';
import { TeamBrandingService } from '../../application/team-branding-service.js';
import { CreateBrandingSchema } from '../../domain/team-branding.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';
import type { LogoStoragePort } from '../../ports/logo-storage.js';

const ORG_BRAND_WRITE_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
] as const;

function createBrandingService(): TeamBrandingService {
  const repository = new TeamBrandingDynamoRepository();
  return new TeamBrandingService(repository);
}

export default async function brandingRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createBrandingService();
  const logoStorage: LogoStoragePort = new S3LogoStorageAdapter();

  fastify.addHook('preHandler', requireOrgContext());

  // GET /branding — get current organization's branding config
  fastify.get(
    '/branding',
    async (request: FastifyRequest, reply) => {
      const branding = await service.getBranding(request.organizationId);

      if (!branding) {
        return success(reply, {
          configured: false,
          ...service.getDefaults(),
        });
      }

      return success(reply, { configured: true, ...branding });
    },
  );

  // PUT /branding — create or update organization branding (org admins/managers only)
  fastify.put<{ Body: unknown }>(
    '/branding',
    { preHandler: requireRole(...ORG_BRAND_WRITE_ROLES) },
    async (request, reply) => {
      const dto = validate(CreateBrandingSchema, request.body);
      const branding = await service.createOrUpdateBranding(request.organizationId, dto);
      return success(reply, branding);
    },
  );

  // POST /branding/logo/upload-url — get a presigned S3 upload URL (org admins/managers only)
  fastify.post<{ Body: { mimeType: string; sizeBytes: number; filename: string } }>(
    '/branding/logo/upload-url',
    { preHandler: requireRole(...ORG_BRAND_WRITE_ROLES) },
    async (request, reply) => {
      const { mimeType, sizeBytes, filename } = request.body as {
        mimeType: string;
        sizeBytes: number;
        filename: string;
      };

      // Validate before generating presigned URL
      service.validateLogoFile(mimeType, sizeBytes);

      const ext = filename.split('.').pop() ?? 'png';
      const key = `logos/${request.organizationId}/${randomUUID()}.${ext}`;

      const result = await logoStorage.createPresignedUploadUrl({ key, mimeType });
      return success(reply, result);
    },
  );

  // POST /branding/logo — confirm upload and set logo URL (org admins/managers only)
  fastify.post<{ Body: { logoUrl: string } }>(
    '/branding/logo',
    { preHandler: requireRole(...ORG_BRAND_WRITE_ROLES) },
    async (request, reply) => {
      const { logoUrl } = request.body as { logoUrl: string };

      if (!logoUrl) {
        throw new ValidationError('logoUrl is required.');
      }

      const branding = await service.updateLogo(request.organizationId, logoUrl);
      return success(reply, branding);
    },
  );

  // DELETE /branding/logo — remove logo and delete from S3 (org admins/managers only)
  fastify.delete(
    '/branding/logo',
    { preHandler: requireRole(...ORG_BRAND_WRITE_ROLES) },
    async (request: FastifyRequest, reply) => {
      const existing = await service.getBranding(request.organizationId);

      // Delete from S3 if a logo exists
      if (existing?.logoUrl) {
        await logoStorage.deleteLogoByUrl(existing.logoUrl);
      }

      const branding = await service.updateLogo(request.organizationId, null);
      return success(reply, branding);
    },
  );
}
