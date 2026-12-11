import type { TeamBrandProfile } from '../domain/team-brand-profile.js';

export interface UpsertTeamBrandProfileInput {
  organizationId: string;
  teamId: string;
  teamDisplayName: string;
  tagline: string | null;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  tertiaryColor: string;
  publicSlug: string | null;
  publicHubEnabled: boolean;
  websiteUrl: string | null;
  contactEmail: string | null;
  raceScheduleNote: string | null;
  createdAt?: string;
}

export interface TeamBrandProfileRepository {
  getByTeam(organizationId: string, teamId: string): Promise<TeamBrandProfile | null>;
  getByPublicSlug(publicSlug: string): Promise<TeamBrandProfile | null>;
  upsert(input: UpsertTeamBrandProfileInput): Promise<TeamBrandProfile>;
  updateLogoUrl(
    organizationId: string,
    teamId: string,
    logoUrl: string | null,
  ): Promise<TeamBrandProfile>;
}
