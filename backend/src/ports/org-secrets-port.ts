import type { SesEmailConfig, TeamIntegrationsConfig } from '../domain/integrations.js';
import type { StravaOrgConfig } from '../domain/strava-sync.js';
import type { TeamsSyncConfig } from '../domain/teams-sync.js';

export interface OrgSecretBlob {
  msTeams?: TeamsSyncConfig;
  strava?: StravaOrgConfig;
  goalSigningSecret?: string;
  sesEmail?: SesEmailConfig;
  teamsById?: Record<string, TeamIntegrationsConfig>;
  [key: string]: unknown;
}

export interface OrgSecretsPort {
  getSecrets(organizationId: string): Promise<OrgSecretBlob | null>;
  getTeamsConfig(organizationId: string): Promise<TeamsSyncConfig | null>;
  saveTeamsConfig(organizationId: string, config: TeamsSyncConfig): Promise<void>;
  getStravaConfig(organizationId: string): Promise<StravaOrgConfig | null>;
  saveStravaConfig(organizationId: string, config: StravaOrgConfig): Promise<void>;
  getGoalSigningSecret(organizationId: string): Promise<string | null>;
  getOrCreateGoalSigningSecret(organizationId: string): Promise<string>;
  getTeamIntegrationsConfig(
    organizationId: string,
    teamId: string,
  ): Promise<TeamIntegrationsConfig | null>;
  saveTeamIntegrationsConfig(
    organizationId: string,
    teamId: string,
    config: TeamIntegrationsConfig,
  ): Promise<void>;
}
