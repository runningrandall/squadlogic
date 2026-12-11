import {
  DEFAULT_BRAND_ACCENT_COLOR,
  DEFAULT_BRAND_PRIMARY_COLOR,
  DEFAULT_BRAND_TERTIARY_COLOR,
  type TeamBrandProfile,
} from '../domain/team-brand-profile.js';
import { TeamBrandProfileEntity } from '../entities/team-brand-profile.js';
import type {
  TeamBrandProfileRepository,
  UpsertTeamBrandProfileInput,
} from '../ports/team-brand-profile-repository.js';

function normalizeBrandProfile(raw: Record<string, unknown>): TeamBrandProfile {
  return {
    organizationId: raw.organizationId as string,
    teamId: raw.teamId as string,
    teamDisplayName: raw.teamDisplayName as string,
    tagline: (raw.tagline as string | undefined) ?? null,
    logoUrl: (raw.logoUrl as string | undefined) ?? null,
    primaryColor: (raw.primaryColor as string | undefined) ?? DEFAULT_BRAND_PRIMARY_COLOR,
    accentColor: (raw.accentColor as string | undefined) ?? DEFAULT_BRAND_ACCENT_COLOR,
    tertiaryColor: (raw.tertiaryColor as string | undefined) ?? DEFAULT_BRAND_TERTIARY_COLOR,
    publicSlug: (raw.publicSlug as string | undefined) ?? null,
    publicHubEnabled: Boolean(raw.publicHubEnabled),
    websiteUrl: (raw.websiteUrl as string | undefined) ?? null,
    contactEmail: (raw.contactEmail as string | undefined) ?? null,
    raceScheduleNote: (raw.raceScheduleNote as string | undefined) ?? null,
    createdAt: (raw.createdAt as string | undefined) ?? '',
    updatedAt: (raw.updatedAt as string | undefined) ?? '',
  };
}

export class TeamBrandProfileDynamoRepository implements TeamBrandProfileRepository {
  async getByTeam(organizationId: string, teamId: string): Promise<TeamBrandProfile | null> {
    const result = await TeamBrandProfileEntity.get({ organizationId, teamId }).go();
    return result.data
      ? normalizeBrandProfile(result.data as unknown as Record<string, unknown>)
      : null;
  }

  async getByPublicSlug(publicSlug: string): Promise<TeamBrandProfile | null> {
    const normalized = publicSlug.trim().toLowerCase();
    if (!normalized) return null;

    const result = await TeamBrandProfileEntity.query
      .byPublicSlug({ publicSlug: normalized })
      .go();

    if (result.data.length === 0) return null;
    return normalizeBrandProfile(result.data[0] as unknown as Record<string, unknown>);
  }

  async upsert(input: UpsertTeamBrandProfileInput): Promise<TeamBrandProfile> {
    const result = await TeamBrandProfileEntity.put({
      organizationId: input.organizationId,
      teamId: input.teamId,
      teamDisplayName: input.teamDisplayName,
      primaryColor: input.primaryColor,
      accentColor: input.accentColor,
      tertiaryColor: input.tertiaryColor,
      publicHubEnabled: input.publicHubEnabled,
      ...(input.tagline ? { tagline: input.tagline } : {}),
      ...(input.logoUrl ? { logoUrl: input.logoUrl } : {}),
      ...(input.publicSlug ? { publicSlug: input.publicSlug } : {}),
      ...(input.websiteUrl ? { websiteUrl: input.websiteUrl } : {}),
      ...(input.contactEmail ? { contactEmail: input.contactEmail } : {}),
      ...(input.raceScheduleNote ? { raceScheduleNote: input.raceScheduleNote } : {}),
      ...(input.createdAt ? { createdAt: input.createdAt } : {}),
    }).go();

    return normalizeBrandProfile(result.data as unknown as Record<string, unknown>);
  }

  async updateLogoUrl(
    organizationId: string,
    teamId: string,
    logoUrl: string | null,
  ): Promise<TeamBrandProfile> {
    const patch = TeamBrandProfileEntity.patch({ organizationId, teamId });
    const result = logoUrl
      ? await patch.set({ logoUrl }).go({ response: 'all_new' })
      : await patch.remove(['logoUrl']).go({ response: 'all_new' });

    return normalizeBrandProfile(result.data as unknown as Record<string, unknown>);
  }
}
