import { randomBytes } from 'node:crypto';
import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import type { TeamIntegrationsConfig } from '../domain/integrations.js';
import type { StravaOrgConfig } from '../domain/strava-sync.js';
import type { TeamsSyncConfig } from '../domain/teams-sync.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';

interface OrgSecretBlob {
  msTeams?: TeamsSyncConfig;
  strava?: StravaOrgConfig;
  goalSigningSecret?: string;
  teamsById?: Record<string, TeamIntegrationsConfig>;
  [key: string]: unknown;
}

export class SecretsManagerOrgSecretsAdapter implements OrgSecretsPort {
  constructor(
    private readonly client: SecretsManagerClient = new SecretsManagerClient({}),
  ) {}

  private secretId(organizationId: string): string {
    return `squadlogic/org/${organizationId}/secrets`;
  }

  private async readBlob(organizationId: string): Promise<OrgSecretBlob | null> {
    try {
      const res = await this.client.send(
        new GetSecretValueCommand({ SecretId: this.secretId(organizationId) }),
      );
      if (!res.SecretString) return {};
      return JSON.parse(res.SecretString) as OrgSecretBlob;
    } catch (err) {
      if ((err as { name?: string })?.name === 'ResourceNotFoundException') {
        return null;
      }
      throw err;
    }
  }

  private async persistBlob(
    organizationId: string,
    existing: OrgSecretBlob | null,
    updated: OrgSecretBlob,
  ): Promise<void> {
    const secretString = JSON.stringify(updated);

    if (existing === null) {
      await this.client.send(
        new CreateSecretCommand({
          Name: this.secretId(organizationId),
          Description: `SquadLogic organization integration secrets (${organizationId})`,
          SecretString: secretString,
        }),
      );
      return;
    }

    await this.client.send(
      new PutSecretValueCommand({
        SecretId: this.secretId(organizationId),
        SecretString: secretString,
      }),
    );
  }

  private async writeBlobField(
    organizationId: string,
    key: 'msTeams' | 'strava' | 'goalSigningSecret',
    value: TeamsSyncConfig | StravaOrgConfig | string,
  ): Promise<void> {
    const existing = await this.readBlob(organizationId);
    const updated: OrgSecretBlob = { ...(existing ?? {}), [key]: value };
    await this.persistBlob(organizationId, existing, updated);
  }

  async getTeamsConfig(organizationId: string): Promise<TeamsSyncConfig | null> {
    const blob = await this.readBlob(organizationId);
    return blob?.msTeams ?? null;
  }

  async saveTeamsConfig(organizationId: string, config: TeamsSyncConfig): Promise<void> {
    await this.writeBlobField(organizationId, 'msTeams', config);
  }

  async getStravaConfig(organizationId: string): Promise<StravaOrgConfig | null> {
    const blob = await this.readBlob(organizationId);
    return blob?.strava ?? null;
  }

  async saveStravaConfig(organizationId: string, config: StravaOrgConfig): Promise<void> {
    await this.writeBlobField(organizationId, 'strava', config);
  }

  async getGoalSigningSecret(organizationId: string): Promise<string | null> {
    const blob = await this.readBlob(organizationId);
    if (typeof blob?.goalSigningSecret === 'string' && blob.goalSigningSecret.length >= 16) {
      return blob.goalSigningSecret;
    }
    return null;
  }

  async getOrCreateGoalSigningSecret(organizationId: string): Promise<string> {
    const blob = await this.readBlob(organizationId);
    if (typeof blob?.goalSigningSecret === 'string' && blob.goalSigningSecret.length >= 16) {
      return blob.goalSigningSecret;
    }
    const generated = randomBytes(32).toString('hex');
    await this.writeBlobField(organizationId, 'goalSigningSecret', generated);
    return generated;
  }

  async getTeamIntegrationsConfig(
    organizationId: string,
    teamId: string,
  ): Promise<TeamIntegrationsConfig | null> {
    const blob = await this.readBlob(organizationId);
    return blob?.teamsById?.[teamId] ?? null;
  }

  async saveTeamIntegrationsConfig(
    organizationId: string,
    teamId: string,
    config: TeamIntegrationsConfig,
  ): Promise<void> {
    const existing = await this.readBlob(organizationId);
    const updatedTeamsById: Record<string, TeamIntegrationsConfig> = {
      ...(existing?.teamsById ?? {}),
      [teamId]: config,
    };
    const updated: OrgSecretBlob = { ...(existing ?? {}), teamsById: updatedTeamsById };
    await this.persistBlob(organizationId, existing, updated);
  }
}
