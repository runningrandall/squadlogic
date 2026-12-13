import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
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
  LEGACY_ORG_RACE_SESSION_TEAM_ID,
  type RaceSessionData,
  type TeamWaveSchedule,
} from '../../domain/race-event.js';
import { requirePermission } from '../../lib/authorize.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors.js';
import { requireOrgContext, requireTeamRole } from '../../lib/middleware.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';
import type { RaceSessionRepository } from '../../ports/race-session-repository.js';
import type { RateLimiterPort } from '../../ports/rate-limiter.js';
import type { TeamBrandProfileRepository } from '../../ports/team-brand-profile-repository.js';
import type { TeamRepository } from '../../ports/team-repository.js';

const CALLUP_IMPORT_RATE_LIMIT = 100;
const CALLUP_IMPORT_RATE_WINDOW_SECONDS = 5 * 60;
const IMPORT_CACHE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours (matches DynamoDB RaceSession TTL)
const SCHEDULE_CACHE_TTL_MS = 5 * 60 * 1000;

const RACE_DAY_OPERATOR_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
] as const;

const RACE_DAY_READ_ROLES = [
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

interface LegacyScope {
  sessionTeamId: string;
  waveTeamId?: string;
}

async function resolveLegacyScope(
  request: FastifyRequest,
  allowedRoles: readonly string[],
  explicitTeamId?: string,
): Promise<LegacyScope> {
  const access = request.teamAccess ?? (await request.resolveTeamAccess());

  if (access.orgRole && allowedRoles.includes(access.orgRole)) {
    return {
      sessionTeamId: LEGACY_ORG_RACE_SESSION_TEAM_ID,
      waveTeamId: explicitTeamId,
    };
  }

  const candidateTeamId =
    explicitTeamId ??
    request.teamId ??
    (access.authorizedTeamIds.length === 1 ? access.authorizedTeamIds[0] : undefined);

  if (!candidateTeamId) {
    throw new ForbiddenError(
      'Authorized team scope required; use /teams/:teamId/race-events endpoints',
    );
  }

  const effectiveRole = access.resolveRole(candidateTeamId);
  if (!effectiveRole || !allowedRoles.includes(effectiveRole)) {
    throw new ForbiddenError(
      `One of [${allowedRoles.join(', ')}] role required for team ${candidateTeamId}`,
    );
  }

  return {
    sessionTeamId: candidateTeamId,
    waveTeamId: candidateTeamId,
  };
}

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

  // In-memory cache (warm path) keyed by `${organizationId}:${teamId}:${eventId}` with enforced TTL —
  // falls back to team-scoped DynamoDB RaceSession across Lambda instances.
  const importCache = new Map<string, { value: RaceSessionData; expiresAt: number }>();

  // Schedule cache keyed by `${organizationId}:${teamId}:${eventId}:${teamName}`. Short TTL rather than
  // unbounded: an enriched schedule bakes in wave-config values (laps, groupings) at generation
  // time, so an unbounded cache would keep serving a stale export indefinitely after a WaveConfig
  // correction, for as long as the Lambda container stays warm.
  const scheduleCache = new Map<string, { value: TeamWaveSchedule; expiresAt: number }>();

  function cacheImport(key: string, value: RaceSessionData): void {
    importCache.set(key, { value, expiresAt: Date.now() + IMPORT_CACHE_TTL_MS });
  }

  function getCachedImport(key: string): RaceSessionData | undefined {
    const entry = importCache.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      importCache.delete(key);
      return undefined;
    }
    return entry.value;
  }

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

  // Resolve import session within (organizationId, teamId, eventId): check in-memory first, then DynamoDB
  async function resolveImport(
    organizationId: string,
    teamId: string,
    eventId: string,
  ): Promise<RaceSessionData | null> {
    const cacheKey = `${organizationId}:${teamId}:${eventId}`;
    const cached = getCachedImport(cacheKey);
    if (cached) return cached;
    const session = await services.raceSession.get(organizationId, teamId, eventId);
    if (session) cacheImport(cacheKey, session);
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

  async function handleImportCallUp(
    request: FastifyRequest,
    reply: FastifyReply,
    sessionTeamId: string,
  ) {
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
    cacheImport(`${request.organizationId}:${sessionTeamId}:${eventId}`, session);
    await services.raceSession.set(
      request.organizationId,
      sessionTeamId,
      eventId,
      session,
    );

    return success(reply, {
      eventId,
      eventName: result.metadata.eventName,
      eventDate: result.metadata.eventDate,
      eventDates: result.metadata.eventDates,
      eventLocation: result.metadata.eventLocation,
      teams: result.metadata.teams,
      participantCount: result.participants.length,
    });
  }

  async function handleGetTeams(
    request: FastifyRequest,
    reply: FastifyReply,
    eventId: string,
    sessionTeamId: string,
    useNotFoundError: boolean,
  ) {
    const cached = await resolveImport(
      request.organizationId,
      sessionTeamId,
      eventId,
    );
    if (!cached) {
      if (useNotFoundError) {
        throw new NotFoundError('Race session not found for this team and event.');
      }
      throw new ValidationError(
        'Event not imported. Upload a call-up list first via POST /race-events/import/callup.',
      );
    }

    const teams = services.callUpList.getTeamList(
      cached.metadata.teams,
      cached.participants,
    );

    return success(reply, { teams });
  }

  async function handleGenerateSchedule(
    request: FastifyRequest,
    reply: FastifyReply,
    eventId: string,
    sessionTeamId: string,
    waveTeamId: string | undefined,
    useNotFoundError: boolean,
  ) {
    const cached = await resolveImport(
      request.organizationId,
      sessionTeamId,
      eventId,
    );
    if (!cached) {
      if (useNotFoundError) {
        throw new NotFoundError('Race session not found for this team and event.');
      }
      throw new ValidationError('Event not imported.');
    }

    const body = (request.body ?? {}) as { teamName?: string };
    if (!body.teamName) {
      throw new ValidationError('teamName is required.');
    }

    // Read wave config from DynamoDB — supplies wave grouping + laps only
    // (stage/start times come from the uploaded call-up list, cached.categorySchedule).
    const waveConfig = await services.waveConfig.getConfig(
      request.organizationId,
      waveTeamId,
    );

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

    // Cache for subsequent PDF export, isolated by (organizationId, teamId, eventId, teamName)
    cacheSchedule(
      `${request.organizationId}:${sessionTeamId}:${eventId}:${body.teamName}`,
      enriched,
    );

    return success(reply, enriched);
  }

  async function handleExportPdf(
    request: FastifyRequest,
    reply: FastifyReply,
    eventId: string,
    sessionTeamId: string,
    waveTeamId: string | undefined,
    brandingTeamId: string | undefined,
    useNotFoundError: boolean,
  ) {
    const cached = await resolveImport(
      request.organizationId,
      sessionTeamId,
      eventId,
    );
    if (!cached) {
      if (useNotFoundError) {
        throw new NotFoundError('Race session not found for this team and event.');
      }
      throw new ValidationError('Event not imported.');
    }

    const body = (request.body ?? {}) as {
      teamName: string;
      teamId?: string;
      variant?: 'schedule' | 'roster' | 'pocket';
    };
    const variant = body.variant ?? 'schedule';
    const cacheKey = `${request.organizationId}:${sessionTeamId}:${eventId}:${body.teamName}`;
    let enriched = getCachedSchedule(cacheKey);

    // If no cached schedule, generate one with defaults. Pass the whole race field (not just
    // this team's riders) — see the /schedule route above for why.
    if (!enriched) {
      const waveConfig = await services.waveConfig.getConfig(
        request.organizationId,
        waveTeamId,
      );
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
      brandingTeamId,
    );

    // Generate the requested PDF variant
    const pdfBuffer =
      variant === 'roster'
        ? await services.pdf.generateRosterPdf(
            enriched,
            brandingArg,
            cached.metadata.eventLocation,
          )
        : variant === 'pocket'
          ? await services.pdf.generatePocketPdf(enriched, brandingArg)
          : await services.pdf.generateSchedulePdf(
              enriched,
              brandingArg,
              cached.metadata.eventLocation,
            );

    const filename = services.pdf.generateFilename(
      brandingArg?.teamDisplayName || body.teamName,
      cached.metadata.eventDate,
      variant,
    );

    return reply
      .header('Content-Type', 'application/pdf')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .send(pdfBuffer);
  }

  // =========================================================================
  // Canonical team-scoped Race Day endpoints (/teams/:teamId/race-events/*)
  // =========================================================================

  fastify.post<{
    Params: { teamId: string };
    Body: { fileData: unknown; eventName?: unknown; eventLocation?: unknown };
  }>(
    '/teams/:teamId/race-events/import/callup',
    {
      preHandler: [
        requireTeamRole(...RACE_DAY_OPERATOR_ROLES),
        requirePermission(
          'Create',
          'Resource',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      return handleImportCallUp(request, reply, request.params.teamId);
    },
  );

  fastify.get<{ Params: { teamId: string; eventId: string } }>(
    '/teams/:teamId/race-events/:eventId/teams',
    {
      preHandler: [
        requireTeamRole(...RACE_DAY_READ_ROLES),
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
      return handleGetTeams(
        request,
        reply,
        request.params.eventId,
        request.params.teamId,
        true,
      );
    },
  );

  fastify.post<{
    Params: { teamId: string; eventId: string };
    Body: { teamName: string };
  }>(
    '/teams/:teamId/race-events/:eventId/schedule',
    {
      preHandler: [
        requireTeamRole(...RACE_DAY_OPERATOR_ROLES),
        requirePermission(
          'Create',
          'Resource',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      return handleGenerateSchedule(
        request,
        reply,
        request.params.eventId,
        request.params.teamId,
        request.params.teamId,
        true,
      );
    },
  );

  fastify.post<{
    Params: { teamId: string; eventId: string };
    Body: {
      teamName: string;
      teamId?: string;
      variant?: 'schedule' | 'roster' | 'pocket';
    };
  }>(
    '/teams/:teamId/race-events/:eventId/export/pdf',
    {
      preHandler: [
        requireTeamRole(...RACE_DAY_OPERATOR_ROLES),
        requirePermission(
          'Create',
          'Resource',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      ],
    },
    async (request, reply) => {
      const body = (request.body ?? {}) as { teamId?: string };
      if (body.teamId && body.teamId !== request.params.teamId) {
        throw new ForbiddenError('Request body teamId does not match route teamId');
      }
      return handleExportPdf(
        request,
        reply,
        request.params.eventId,
        request.params.teamId,
        request.params.teamId,
        request.params.teamId,
        true,
      );
    },
  );

  // =========================================================================
  // Legacy Race Day endpoints (/race-events/*) — guarded by org + role/team auth
  // =========================================================================

  fastify.post(
    '/race-events/import/callup',
    async (
      request: FastifyRequest<{
        Body: { fileData: unknown; eventName?: unknown; eventLocation?: unknown };
      }>,
      reply,
    ) => {
      const scope = await resolveLegacyScope(request, RACE_DAY_OPERATOR_ROLES);
      return handleImportCallUp(request, reply, scope.sessionTeamId);
    },
  );

  fastify.get(
    '/race-events/:eventId/teams',
    async (
      request: FastifyRequest<{ Params: { eventId: string } }>,
      reply,
    ) => {
      const scope = await resolveLegacyScope(request, RACE_DAY_READ_ROLES);
      return handleGetTeams(
        request,
        reply,
        request.params.eventId,
        scope.sessionTeamId,
        false,
      );
    },
  );

  fastify.post(
    '/race-events/:eventId/schedule',
    async (
      request: FastifyRequest<{
        Params: { eventId: string };
        Body: { teamName: string; teamId?: string };
      }>,
      reply,
    ) => {
      const body = (request.body ?? {}) as { teamId?: string };
      const scope = await resolveLegacyScope(
        request,
        RACE_DAY_OPERATOR_ROLES,
        body.teamId,
      );
      return handleGenerateSchedule(
        request,
        reply,
        request.params.eventId,
        scope.sessionTeamId,
        scope.waveTeamId,
        false,
      );
    },
  );

  fastify.post(
    '/race-events/:eventId/export/pdf',
    async (
      request: FastifyRequest<{
        Params: { eventId: string };
        Body: { teamName: string; teamId?: string; variant?: 'schedule' | 'roster' | 'pocket' };
      }>,
      reply,
    ) => {
      const body = (request.body ?? {}) as { teamId?: string };
      const scope = await resolveLegacyScope(
        request,
        RACE_DAY_OPERATOR_ROLES,
        body.teamId,
      );
      return handleExportPdf(
        request,
        reply,
        request.params.eventId,
        scope.sessionTeamId,
        scope.waveTeamId,
        body.teamId ?? scope.waveTeamId,
        false,
      );
    },
  );
}
