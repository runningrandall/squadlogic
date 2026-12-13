import {
  ALLOWED_BRAND_LOGO_TYPES,
  DEFAULT_BRAND_ACCENT_COLOR,
  DEFAULT_BRAND_PRIMARY_COLOR,
  DEFAULT_BRAND_TERTIARY_COLOR,
  MAX_BRAND_LOGO_SIZE_BYTES,
  PUBLIC_SLUG_REGEX,
  toPublicTeamBrandSummary,
  type PublicHubEvent,
  type PublicTeamBrandSummary,
  type PublicTeamHubResponse,
  type TeamBrandProfile,
  type UpsertTeamBrandProfileDto,
} from '../domain/team-brand-profile.js';
import type { PracticeEvent } from '../domain/practice-event.js';
import { ConflictError, NotFoundError, ValidationError } from '../lib/errors.js';
import type { CalendarTokenRepository } from '../ports/calendar-token-repository.js';
import type { PracticeEventRepository } from '../ports/practice-event-repository.js';
import type { TeamBrandProfileRepository } from '../ports/team-brand-profile-repository.js';
import type { TeamRepository } from '../ports/team-repository.js';

const UPCOMING_WINDOW_DAYS = 60;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export class TeamBrandProfileService {
  constructor(
    private readonly brandRepo: TeamBrandProfileRepository,
    private readonly practiceEventRepo: Pick<PracticeEventRepository, 'listByTeam'>,
    private readonly teamRepo?: Pick<TeamRepository, 'getById'>,
    private readonly calendarTokenRepo?: Pick<CalendarTokenRepository, 'getOrCreateForTeam'>,
  ) {}

  async getBrandProfile(
    organizationId: string,
    teamId: string,
  ): Promise<TeamBrandProfile | null> {
    return this.brandRepo.getByTeam(organizationId, teamId);
  }

  async getDefaults(
    organizationId: string,
    teamId: string,
  ): Promise<Omit<TeamBrandProfile, 'createdAt' | 'updatedAt'>> {
    const team = this.teamRepo ? await this.teamRepo.getById(organizationId, teamId) : null;
    return {
      organizationId,
      teamId,
      teamDisplayName: team?.name ?? '',
      tagline: null,
      logoUrl: null,
      primaryColor: DEFAULT_BRAND_PRIMARY_COLOR,
      accentColor: DEFAULT_BRAND_ACCENT_COLOR,
      tertiaryColor: DEFAULT_BRAND_TERTIARY_COLOR,
      publicSlug: null,
      publicHubEnabled: false,
      websiteUrl: null,
      contactEmail: null,
      raceScheduleNote: null,
    };
  }

  async upsertBrandProfile(
    organizationId: string,
    teamId: string,
    dto: UpsertTeamBrandProfileDto,
  ): Promise<TeamBrandProfile> {
    const existing = await this.brandRepo.getByTeam(organizationId, teamId);
    const normalizedSlug = dto.publicSlug ? dto.publicSlug.trim().toLowerCase() : null;

    if (dto.publicHubEnabled && !normalizedSlug) {
      throw new ValidationError('A public slug is required when Public Team Hub is enabled');
    }

    if (normalizedSlug) {
      const slugOwner = await this.brandRepo.getByPublicSlug(normalizedSlug);
      if (
        slugOwner &&
        (slugOwner.organizationId !== organizationId || slugOwner.teamId !== teamId)
      ) {
        throw new ConflictError(
          `Public hub URL slug "${normalizedSlug}" is already in use by another team`,
        );
      }
    }

    const resolvedLogoUrl =
      dto.logoUrl !== undefined ? dto.logoUrl : (existing?.logoUrl ?? null);

    return this.brandRepo.upsert({
      organizationId,
      teamId,
      teamDisplayName: dto.teamDisplayName,
      tagline: dto.tagline ?? null,
      logoUrl: resolvedLogoUrl,
      primaryColor: dto.primaryColor,
      accentColor: dto.accentColor,
      tertiaryColor: dto.tertiaryColor,
      publicSlug: normalizedSlug,
      publicHubEnabled: dto.publicHubEnabled,
      websiteUrl: dto.websiteUrl ?? null,
      contactEmail: dto.contactEmail ?? null,
      raceScheduleNote: dto.raceScheduleNote ?? null,
      ...(existing?.createdAt ? { createdAt: existing.createdAt } : {}),
    });
  }

  async updateLogo(
    organizationId: string,
    teamId: string,
    logoUrl: string | null,
  ): Promise<TeamBrandProfile> {
    const existing = await this.brandRepo.getByTeam(organizationId, teamId);

    if (existing) {
      return this.brandRepo.updateLogoUrl(organizationId, teamId, logoUrl);
    }

    if (!logoUrl) {
      throw new NotFoundError('Team brand profile not found');
    }

    const team = this.teamRepo ? await this.teamRepo.getById(organizationId, teamId) : null;
    return this.brandRepo.upsert({
      organizationId,
      teamId,
      teamDisplayName: team?.name || 'Team',
      tagline: null,
      logoUrl,
      primaryColor: DEFAULT_BRAND_PRIMARY_COLOR,
      accentColor: DEFAULT_BRAND_ACCENT_COLOR,
      tertiaryColor: DEFAULT_BRAND_TERTIARY_COLOR,
      publicSlug: null,
      publicHubEnabled: false,
      websiteUrl: null,
      contactEmail: null,
      raceScheduleNote: null,
    });
  }

  validateLogoFile(mimeType: string, sizeBytes: number): void {
    if (!ALLOWED_BRAND_LOGO_TYPES.includes(mimeType as (typeof ALLOWED_BRAND_LOGO_TYPES)[number])) {
      throw new ValidationError(
        `Logo must be PNG, JPG, or SVG. Received: ${mimeType}`,
      );
    }

    if (sizeBytes <= 0) {
      throw new ValidationError('Logo file must not be empty.');
    }

    if (sizeBytes > MAX_BRAND_LOGO_SIZE_BYTES) {
      throw new ValidationError(
        `Logo must be 2 MB or smaller. Received: ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`,
      );
    }
  }

  async getPublicBrandSummary(
    organizationId: string,
    teamId: string,
  ): Promise<PublicTeamBrandSummary | null> {
    if (!organizationId || !teamId) return null;
    const profile = await this.brandRepo.getByTeam(organizationId, teamId);
    return toPublicTeamBrandSummary(profile);
  }

  async getPublicTeamHub(
    slug: string,
    now: Date = new Date(),
  ): Promise<PublicTeamHubResponse> {
    const normalizedSlug = slug.trim().toLowerCase();
    if (
      normalizedSlug.length < 3 ||
      normalizedSlug.length > 48 ||
      !PUBLIC_SLUG_REGEX.test(normalizedSlug)
    ) {
      throw new NotFoundError('Team hub not found');
    }

    const profile = await this.brandRepo.getByPublicSlug(normalizedSlug);
    if (!profile || !profile.publicHubEnabled || !profile.publicSlug) {
      throw new NotFoundError('Team hub not found');
    }

    const allEvents: PracticeEvent[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.practiceEventRepo.listByTeam(
        profile.organizationId,
        profile.teamId,
        { limit: 100, cursor },
      );
      allEvents.push(...page.items);
      cursor = page.cursor;
    } while (cursor);

    const windowStartMs = now.getTime();
    const windowEndMs = windowStartMs + UPCOMING_WINDOW_DAYS * MS_PER_DAY;

    // Strictly map ONLY non-PII public fields (never expose athlete names, medical data, or coachNotes)
    const upcomingEvents: PublicHubEvent[] = allEvents
      .filter((ev) => {
        const startMs = Date.parse(ev.startsAt);
        const endMs = Date.parse(ev.endsAt);
        if (Number.isNaN(startMs)) return false;
        const effectiveEndMs = Number.isNaN(endMs) ? startMs : endMs;
        return effectiveEndMs >= windowStartMs && startMs <= windowEndMs;
      })
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map((ev) => ({
        eventId: ev.eventId,
        title: ev.title,
        eventType: ev.type,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
        location: ev.locationName,
        weatherStatus: ev.weatherStatus,
        weatherNote: ev.weatherNote ?? null,
      }));

    const calendarTokenRecord = this.calendarTokenRepo
      ? await this.calendarTokenRepo.getOrCreateForTeam(profile.organizationId, profile.teamId)
      : null;

    return {
      branding: {
        teamDisplayName: profile.teamDisplayName,
        tagline: profile.tagline,
        logoUrl: profile.logoUrl,
        primaryColor: profile.primaryColor,
        accentColor: profile.accentColor,
        tertiaryColor: profile.tertiaryColor,
        publicSlug: profile.publicSlug,
        websiteUrl: profile.websiteUrl,
        contactEmail: profile.contactEmail,
        raceScheduleNote: profile.raceScheduleNote,
      },
      calendarFeedPath: calendarTokenRecord
        ? `/public/calendars/${calendarTokenRecord.calendarToken}.ics`
        : '',
      upcomingEvents,
    };
  }
}
