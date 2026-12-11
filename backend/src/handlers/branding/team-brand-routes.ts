import type { FastifyInstance, FastifyRequest } from 'fastify';
import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'node:crypto';
import { PracticeEventDynamoRepository } from '../../adapters/practice-event-dynamo-repository.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { TeamBrandProfileService } from '../../application/team-brand-profile-service.js';
import {
  BrandLogoConfirmSchema,
  BrandLogoDirectUploadSchema,
  BrandLogoUploadUrlSchema,
  UpsertTeamBrandProfileSchema,
} from '../../domain/team-brand-profile.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

const LOGO_BUCKET = process.env.LOGO_BUCKET_NAME ?? 'switchback-team-logos-dev';

const BRAND_EDITOR_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
  'TeamManager',
] as const;

/* v8 ignore next 4 */
const s3Client = new S3Client(
  process.env.DYNAMODB_ENDPOINT
    ? {
        endpoint: process.env.DYNAMODB_ENDPOINT.replace('8000', '4566'),
        region: 'us-east-1',
        credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
        forcePathStyle: true,
      }
    : {},
);

function createTeamBrandProfileService(): TeamBrandProfileService {
  return new TeamBrandProfileService(
    new TeamBrandProfileDynamoRepository(),
    new PracticeEventDynamoRepository(),
    new TeamDynamoRepository(),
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

  // Public zero-login Team Hub endpoint (bypasses Cognito JWT under /public/)
  fastify.get(
    '/public/teams/:slug',
    async (request: FastifyRequest<{ Params: { slug: string } }>, reply) => {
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
    authed.get(
      '/teams/:teamId/brand-profile',
      async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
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
    authed.put(
      '/teams/:teamId/brand-profile',
      async (
        request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
        reply,
      ) => {
        await requireRole(...BRAND_EDITOR_ROLES)(request);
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
    authed.post(
      '/teams/:teamId/brand-profile/logo/upload-url',
      async (
        request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
        reply,
      ) => {
        await requireRole(...BRAND_EDITOR_ROLES)(request);
        const { mimeType, sizeBytes, filename } = validate(
          BrandLogoUploadUrlSchema,
          request.body,
        );

        service.validateLogoFile(mimeType, sizeBytes);

        const ext = sanitizeExtension(filename, mimeType);
        const key = `logos/teams/${request.organizationId}/${request.params.teamId}/${randomUUID()}.${ext}`;

        const command = new PutObjectCommand({
          Bucket: LOGO_BUCKET,
          Key: key,
          ContentType: mimeType,
        });

        const uploadUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
        const logoUrl = `https://${LOGO_BUCKET}.s3.amazonaws.com/${key}`;

        return success(reply, { uploadUrl, logoUrl, key });
      },
    );

    // POST /teams/:teamId/brand-profile/logo — supports direct validated base64 upload OR confirming presigned S3 logoUrl
    authed.post(
      '/teams/:teamId/brand-profile/logo',
      async (
        request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
        reply,
      ) => {
        await requireRole(...BRAND_EDITOR_ROLES)(request);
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

          await s3Client.send(
            new PutObjectCommand({
              Bucket: LOGO_BUCKET,
              Key: key,
              Body: buffer,
              ContentType: mimeType,
            }),
          );

          const logoUrl = `https://${LOGO_BUCKET}.s3.amazonaws.com/${key}`;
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
    authed.delete(
      '/teams/:teamId/brand-profile/logo',
      async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
        await requireRole(...BRAND_EDITOR_ROLES)(request);
        const existing = await service.getBrandProfile(
          request.organizationId,
          request.params.teamId,
        );

        if (existing?.logoUrl) {
          const key = existing.logoUrl.split('.amazonaws.com/').pop();
          if (key) {
            await s3Client
              .send(new DeleteObjectCommand({ Bucket: LOGO_BUCKET, Key: key }))
              .catch(() => {});
          }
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
