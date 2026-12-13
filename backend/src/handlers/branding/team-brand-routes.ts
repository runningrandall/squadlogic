import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomUUID } from 'node:crypto';
import { CalendarTokenDynamoRepository } from '../../adapters/calendar-token-dynamo-repository.js';
import { DynamoRateLimiterAdapter } from '../../adapters/dynamo-rate-limiter-adapter.js';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { S3LogoStorageAdapter } from '../../adapters/s3-logo-storage-adapter.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { TeamBrandProfileService } from '../../application/team-brand-profile-service.js';
import {
  BrandLogoConfirmSchema,
  BrandLogoDirectUploadSchema,
  BrandLogoUploadUrlSchema,
  UpsertTeamBrandProfileSchema,
} from '../../domain/team-brand-profile.js';
import { requirePermission } from '../../lib/authorize.js';
import { requireOrgContext, requireTeamRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';
import type { LogoStoragePort } from '../../ports/logo-storage.js';
import type { RateLimiterPort } from '../../ports/rate-limiter.js';

const BRAND_READER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Athlete',
] as const;

const BRAND_EDITOR_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

const PUBLIC_HUB_READ_LIMIT = 30;
const RATE_LIMIT_WINDOW_SECONDS = 60;

function createTeamBrandProfileService(): TeamBrandProfileService {
  return new TeamBrandProfileService(
    new TeamBrandProfileDynamoRepository(),
    new PracticeEventDynamoRepository(),
    new TeamDynamoRepository(),
    new CalendarTokenDynamoRepository(),
  );
}

function sanitizeExtension(filename: string, mimeType: string): string {
  const raw = filename.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (raw === 'png' || raw === 'jpg' || raw === 'jpeg' || raw === 'svg') {
    return raw;
  }
  if (mimeType === 'image/jpeg') return 'jpg';
  if (mimeType === 'image/svg+xml') return 'svg';
  return 'png';
}

export default async function teamBrandRoutes(fastify: FastifyInstance): Promise<void> {
  const service = createTeamBrandProfileService();
  const logoStorage: LogoStoragePort = new S3LogoStorageAdapter();
  const rateLimiter: RateLimiterPort = new DynamoRateLimiterAdapter();

  // Public zero-login Team Hub endpoint (bypasses Cognito JWT under /public/)
  fastify.get(
    '/public/teams/:slug',
    async (request: FastifyRequest<{ Params: { slug: string } }>, reply) => {
      await rateLimiter.enforce(
        `public:teams:${request.ip}`,
        PUBLIC_HUB_READ_LIMIT,
        RATE_LIMIT_WINDOW_SECONDS,
      );
      const hub = await service.getPublicTeamHub(request.params.slug);
      return reply
        .header('Cache-Control', 'public, max-age=60')
        .status(200)
        .send(hub);
    },
  );

  // Authenticated org-scoped white-label branding routes
  fastify.register(async (authed) => {
    authed.addHook('preHandler', requireOrgContext());

    // GET /teams/:teamId/brand-profile
    authed.get<{ Params: { teamId: string } }>(
      '/teams/:teamId/brand-profile',
      {
        preHandler: [
          requireTeamRole(...BRAND_READER_ROLES),
          requirePermission(
            'View',
            'Resource',
            (req) => (req.params as { teamId: string }).teamId,
            undefined,
            (req) => (req.params as { teamId: string }).teamId,
          ),
        ],
      },
      async (request, reply) => {
        const profile = await service.getBrandProfile(
          request.organizationId,
          request.params.teamId,
        );

        if (!profile) {
          const defaults = await service.getDefaults(
            request.organizationId,
            request.params.teamId,
          );
          return success(reply, { configured: false, ...defaults });
        }

        return success(reply, { configured: true, ...profile });
      },
    );

    // PUT /teams/:teamId/brand-profile
    authed.put<{ Params: { teamId: string }; Body: unknown }>(
      '/teams/:teamId/brand-profile',
      {
        preHandler: [
          requireTeamRole(...BRAND_EDITOR_ROLES),
          requirePermission(
            'Update',
            'Resource',
            (req) => (req.params as { teamId: string }).teamId,
            undefined,
            (req) => (req.params as { teamId: string }).teamId,
          ),
        ],
      },
      async (request, reply) => {
        const dto = validate(UpsertTeamBrandProfileSchema, request.body);
        const profile = await service.upsertBrandProfile(
          request.organizationId,
          request.params.teamId,
          dto,
        );
        return success(reply, { configured: true, ...profile });
      },
    );

    // POST /teams/:teamId/brand-profile/logo/upload-url — presigned S3 upload URL
    authed.post<{ Params: { teamId: string }; Body: unknown }>(
      '/teams/:teamId/brand-profile/logo/upload-url',
      {
        preHandler: [
          requireTeamRole(...BRAND_EDITOR_ROLES),
          requirePermission(
            'Update',
            'Resource',
            (req) => (req.params as { teamId: string }).teamId,
            undefined,
            (req) => (req.params as { teamId: string }).teamId,
          ),
        ],
      },
      async (request, reply) => {
        const { mimeType, sizeBytes, filename } = validate(
          BrandLogoUploadUrlSchema,
          request.body,
        );

        service.validateLogoFile(mimeType, sizeBytes);

        const ext = sanitizeExtension(filename, mimeType);
        const key = `logos/teams/${request.organizationId}/${request.params.teamId}/${randomUUID()}.${ext}`;

        const result = await logoStorage.createPresignedUploadUrl({ key, mimeType });
        return success(reply, result);
      },
    );

    // POST /teams/:teamId/brand-profile/logo — supports direct validated base64 upload OR confirming presigned S3 logoUrl
    authed.post<{ Params: { teamId: string }; Body: unknown }>(
      '/teams/:teamId/brand-profile/logo',
      {
        preHandler: [
          requireTeamRole(...BRAND_EDITOR_ROLES),
          requirePermission(
            'Update',
            'Resource',
            (req) => (req.params as { teamId: string }).teamId,
            undefined,
            (req) => (req.params as { teamId: string }).teamId,
          ),
        ],
      },
      async (request, reply) => {
        const rawBody = (request.body ?? {}) as Record<string, unknown>;

        if (typeof rawBody.contentBase64 === 'string') {
          const { mimeType, filename, contentBase64 } = validate(
            BrandLogoDirectUploadSchema,
            rawBody,
          );
          const cleaned = contentBase64.replace(/^data:[^;]+;base64,/, '');
          const buffer = Buffer.from(cleaned, 'base64');

          service.validateLogoFile(mimeType, buffer.byteLength);

          const ext = sanitizeExtension(filename, mimeType);
          const key = `logos/teams/${request.organizationId}/${request.params.teamId}/${randomUUID()}.${ext}`;

          const { logoUrl } = await logoStorage.uploadLogoDirect({
            key,
            body: buffer,
            mimeType,
          });

          const profile = await service.updateLogo(
            request.organizationId,
            request.params.teamId,
            logoUrl,
          );
          return success(reply, { configured: true, ...profile });
        }

        const { logoUrl } = validate(BrandLogoConfirmSchema, rawBody);
        const profile = await service.updateLogo(
          request.organizationId,
          request.params.teamId,
          logoUrl,
        );
        return success(reply, { configured: true, ...profile });
      },
    );

    // DELETE /teams/:teamId/brand-profile/logo — remove logo and delete from S3
    authed.delete<{ Params: { teamId: string } }>(
      '/teams/:teamId/brand-profile/logo',
      {
        preHandler: [
          requireTeamRole(...BRAND_EDITOR_ROLES),
          requirePermission(
            'Update',
            'Resource',
            (req) => (req.params as { teamId: string }).teamId,
            undefined,
            (req) => (req.params as { teamId: string }).teamId,
          ),
        ],
      },
      async (request, reply) => {
        const existing = await service.getBrandProfile(
          request.organizationId,
          request.params.teamId,
        );

        if (existing?.logoUrl) {
          await logoStorage.deleteLogoByUrl(existing.logoUrl);
        }

        const profile = await service.updateLogo(
          request.organizationId,
          request.params.teamId,
          null,
        );
        return success(reply, { configured: true, ...profile });
      },
    );
  });
}
