import type { TeamsSyncConfig } from '../domain/teams-sync.js';

export interface OrgSecretsPort {
  getTeamsConfig(organizationId: string): Promise<TeamsSyncConfig | null>;
  saveTeamsConfig(organizationId: string, config: TeamsSyncConfig): Promise<void>;
}
