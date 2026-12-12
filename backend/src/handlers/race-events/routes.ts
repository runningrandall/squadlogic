import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CallUpListParserAdapter } from '../../adapters/callup-list-parser-adapter.js';
import { DynamoRateLimiterAdapter } from '../../adapters/dynamo-rate-limiter-adapter.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { PdfKitExportRenderer } from '../../adapters/pdfkit-export-renderer.js';
import { RaceSessionDynamoRepository } from '../../adapters/race-session-dynamo-repository.js';
import { TeamBrandProfileDynamoRepository } from '../../adapters/team-brand-profile-dynamo-repository.js';
import { TeamBrandingDynamoRepository } from '../../adapters/team-branding-dynamo-repository.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { WaveConfigDynamoRepository } from '../../adapters/wave-config-dynamo-repository.js';
import { CallUpListService } from '../../application/callup-list-service.js';
import { LogisticsService } from '../../application/logistics-service.js';
import { PdfExportService, type PdfBranding } from '../../application/pdf-export-service.js';
import { TeamBrandingService } from '../../application/team-branding-service.js';
import { WaveConfigService } from '../../application/wave-config-service.js';
import { WaveScheduleService } from '../../application/wave-schedule-service.js';
import {
  CallUpListUploadSchema,
  type RaceSessionData,
  type TeamWaveSchedule,
} from '../../domain/race-event.js';
import { ValidationError } from '../../lib/errors.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';
import type { RaceSessionRepository } from '../../ports/race-session-repository.js';
import type { RateLimiterPort } from '../../ports/rate-limiter.js';
import type { TeamBrandProfileRepository } from '../../ports/team-brand-profile-repository.js';
import type { TeamRepository } from '../../ports/team-repository.js';

const CALLUP_IMPORT_RATE_LIMIT = 100;
const CALLUP_IMPORT_RATE_WINDOW_SECONDS = 5 * 60;

function createServices() {
  const eventPublisher = new EventBridgePublisher();
  const raceSession: RaceSessionRepository = new RaceSessionDynamoRepository();
  const rateLimiter: RateLimiterPort = new DynamoRateLimiterAdapter();
  const teamBrandProfile: TeamBrandProfileRepository = new TeamBrandProfileDynamoRepository();
  const teams: TeamRepository = new TeamDynamoRepository();
  return {
    callUpList: new CallUpListService(eventPublisher, new CallUpListParserAdapter()),
    waveConfig: new WaveConfigService(
      new WaveConfigDynamoRepository(),
      eventPublisher,
    ),
    schedule: new WaveScheduleService(),
    logistics: new LogisticsService(),
    pdf: new PdfExportService(new PdfKitExportRenderer()),
    branding: new TeamBrandingService(new TeamBrandingDynamoRepository()),
    raceSession,
    rateLimiter,
    teamBrandProfile,
    teams,
  };
}

export default async function raceEventRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const services = createServices();

  fastify.addHook('preHandler', requireOrgContext());

  // In-memory cache (warm path) keyed by `${organizationId}:${eventId}` —
  // falls back to org-scoped DynamoDB RaceSession across Lambda instances.
  const importCache = new Map<string, RaceSessionData>();

  // Schedule cache keyed by `${organizationId}:${eventId}:${teamName}`. Short TTL rather than
  // unbounded: an enriched schedule bakes in wave-config values (laps, groupings) at generation
  // time, so an unbounded cache would keep serving a stale export indefinitely after a WaveConfig
  // correction, for as long as the Lambda container stays warm.
  const SCHEDULE_CACHE_TTL_MS = 5 * 60 * 1000;
  const scheduleCache = new Map<string, { value: TeamWaveSchedule; expiresAt: number }>();

  function cacheSchedule(key: string, value: TeamWaveSchedule): void {
    scheduleCache.set(key, { value, expiresAt: Date.now() + SCHEDULE_CACHE_TTL_MS });
  }

  function getCachedSchedule(key: string): TeamWaveSchedule | undefined {
    const entry = scheduleCache.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      scheduleCache.delete(key);
      return undefined;
    }
    return entry.value;
  }

  // Resolve import session within the caller's organization: check in-memory first, then DynamoDB
  async function resolveImport(
    organizationId: string,
    eventId: string,
  ): Promise<RaceSessionData | null> {
    const cacheKey = `${organizationId}:${eventId}`;
    const cached = importCache.get(cacheKey);
    if (cached) return cached;
    const session = await services.raceSession.get(organizationId, eventId);
    if (session) importCache.set(cacheKey, session); // warm local cache
    return session;
  }

  // Resolve unified white-label Race Day branding:
  // 1. TeamBrandProfile for explicit `teamId` or org team matching `teamName`
  // 2. Org-scoped TeamBranding fallback
  // 3. PdfExportService defaults (`undefined`)
  async function resolvePdfBranding(
    organizationId: string,
    teamName: string,
    teamId?: string,
  ): Promise<PdfBranding | undefined> {
    let resolvedTeamId = teamId;
    if (!resolvedTeamId && teamName) {
      const orgTeams = await services.teams
        .listByOrganization(organizationId, { limit: 100 })
        .catch(() => ({ items: [] }));
      const normalized = teamName.trim().toLowerCase();
      const matched = orgTeams.items.find(
        (t) => t.name.trim().toLowerCase() === normalized,
      );
      resolvedTeamId = matched?.teamId;
    }

    if (resolvedTeamId) {
      const teamProfile = await services.teamBrandProfile
        .getByTeam(organizationId, resolvedTeamId)
        .catch(() => null);
      if (teamProfile) {
        return {
          teamDisplayName: teamProfile.teamDisplayName,
          primaryColor: teamProfile.primaryColor,
          tertiaryColor: teamProfile.tertiaryColor,
          logoUrl: teamProfile.logoUrl,
        };
      }
    }

    const orgBranding = await services.branding
      .getBranding(organizationId)
      .catch(() => null);
    if (orgBranding) {
      return {
        teamDisplayName: orgBranding.teamDisplayName,
        primaryColor: orgBranding.primaryColor,
        tertiaryColor: orgBranding.tertiaryColor,
        logoUrl: orgBranding.logoUrl,
      };
    }

    return undefined;
  }

  // POST /race-events/import/callup — upload a league call-up list (.xlsx or .pdf, auto-detected) and import it
  fastify.post(
    '/race-events/import/callup',
    async (
      request: FastifyRequest<{
        Body: { fileData: unknown; eventName?: unknown; eventLocation?: unknown };
      }>,
      reply,
    ) => {
      await services.rateLimiter.enforce(
        request.ip,
        CALLUP_IMPORT_RATE_LIMIT,
        CALLUP_IMPORT_RATE_WINDOW_SECONDS,
      );

      const dto = validate(CallUpListUploadSchema, request.body);
      const buffer = Buffer.from(dto.fileData, 'base64');

      const result = await services.callUpList.importCallUpList(buffer, {
        eventName: dto.eventName,
        eventLocation: dto.eventLocation,
      });

      const eventId = result.metadata.eventId;
      const session: RaceSessionData = {
        metadata: result.metadata,
        participants: result.participants,
        categorySchedule: result.categorySchedule,
      };
      importCache.set(`${request.organizationId}:${eventId}`, session);
      await services.raceSession.set(request.organizationId, eventId, session);

      return success(reply, {
        eventId,
        eventName: result.metadata.eventName,
        eventDate: result.metadata.eventDate,
        eventDates: result.metadata.eventDates,
        eventLocation: result.metadata.eventLocation,
        teams: result.metadata.teams,
        participantCount: result.participants.length,
      });
    },
  );

  // GET /race-events/:eventId/teams — list teams with participant counts
  fastify.get(
    '/race-events/:eventId/teams',
    async (
      request: FastifyRequest<{ Params: { eventId: string } }>,
      reply,
    ) => {
      const cached = await resolveImport(request.organizationId, request.params.eventId);
      if (!cached) {
        throw new ValidationError(
          'Event not imported. Upload a call-up list first via POST /race-events/import/callup.',
        );
      }

      const teams = services.callUpList.getTeamList(
        cached.metadata.teams,
        cached.participants,
      );

      return success(reply, { teams });
    },
  );

  // POST /race-events/:eventId/schedule — generate enriched wave schedule
  fastify.post(
    '/race-events/:eventId/schedule',
    async (
      request: FastifyRequest<{
        Params: { eventId: string };
        Body: { teamName: string };
      }>,
      reply,
    ) => {
      const cached = await resolveImport(request.organizationId, request.params.eventId);
      if (!cached) {
        throw new ValidationError('Event not imported.');
      }

      const body = request.body as { teamName: string };
      if (!body.teamName) {
        throw new ValidationError('teamName is required.');
      }

      // Read wave config from DynamoDB — supplies wave grouping + laps only
      // (stage/start times come from the uploaded call-up list, cached.categorySchedule).
      const waveConfig = await services.waveConfig.getConfig();

      // Pass the whole race field, not just this team's riders — generateSchedule does its own
      // team filtering internally, but needs every team's entries first to size each category's
      // call-up threshold off the real start-line headcount, not this team's subset of it.
      const schedule = services.schedule.generateSchedule(
        body.teamName,
        cached.participants,
        waveConfig,
        cached.categorySchedule,
        cached.metadata.eventName,
        cached.metadata.eventDate,
        cached.metadata.eventDates,
      );

      const enriched = services.logistics.enrichSchedule(schedule);

      // Cache for subsequent PDF export, isolated by organization
      cacheSchedule(`${request.organizationId}:${request.params.eventId}:${body.teamName}`, enriched);

      return success(reply, enriched);
    },
  );

  // POST /race-events/:eventId/export/pdf — generate and download branded PDF
  fastify.post(
    '/race-events/:eventId/export/pdf',
    async (
      request: FastifyRequest<{
        Params: { eventId: string };
        Body: { teamName: string; teamId?: string; variant?: 'schedule' | 'roster' | 'pocket' };
      }>,
      reply,
    ) => {
      const cached = await resolveImport(request.organizationId, request.params.eventId);
      if (!cached) {
        throw new ValidationError('Event not imported.');
      }

      const body = request.body as {
        teamName: string;
        teamId?: string;
        variant?: 'schedule' | 'roster' | 'pocket';
      };
      const variant = body.variant ?? 'schedule';
      const cacheKey = `${request.organizationId}:${request.params.eventId}:${body.teamName}`;
      let enriched = getCachedSchedule(cacheKey);

      // If no cached schedule, generate one with defaults. Pass the whole race field (not just
      // this team's riders) — see the /schedule route above for why.
      if (!enriched) {
        const waveConfig = await services.waveConfig.getConfig();
        const schedule = services.schedule.generateSchedule(
          body.teamName,
          cached.participants,
          waveConfig,
          cached.categorySchedule,
          cached.metadata.eventName,
          cached.metadata.eventDate,
          cached.metadata.eventDates,
        );
        enriched = services.logistics.enrichSchedule(schedule);
      }

      // Resolve unified white-label branding (non-fatal — PDF generates with defaults on failure)
      const brandingArg = await resolvePdfBranding(
        request.organizationId,
        body.teamName,
        body.teamId,
      );

      // Generate the requested PDF variant
      const pdfBuffer = variant === 'roster'
        ? await services.pdf.generateRosterPdf(enriched, brandingArg, cached.metadata.eventLocation)
        : variant === 'pocket'
          ? await services.pdf.generatePocketPdf(enriched, brandingArg)
          : await services.pdf.generateSchedulePdf(enriched, brandingArg, cached.metadata.eventLocation);

      const filename = services.pdf.generateFilename(
        brandingArg?.teamDisplayName || body.teamName,
        cached.metadata.eventDate,
        variant,
      );

      return reply
        .header('Content-Type', 'application/pdf')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(pdfBuffer);
    },
  );
}
