import type { StravaOrgConfig } from '../domain/strava-sync.js';
import type { TeamsSyncConfig } from '../domain/teams-sync.js';

export interface OrgSecretsPort {
  getTeamsConfig(organizationId: string): Promise<TeamsSyncConfig | null>;
  saveTeamsConfig(organizationId: string, config: TeamsSyncConfig): Promise<void>;
  getStravaConfig(organizationId: string): Promise<StravaOrgConfig | null>;
  saveStravaConfig(organizationId: string, config: StravaOrgConfig): Promise<void>;
  getOrCreateGoalSigningSecret(organizationId: string): Promise<string>;
}
