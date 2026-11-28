import {
  CreateSecretCommand,
  GetSecretValueCommand,
  PutSecretValueCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import type { TeamsSyncConfig } from '../domain/teams-sync.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';

interface OrgSecretBlob {
  msTeams?: TeamsSyncConfig;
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

  async getTeamsConfig(organizationId: string): Promise<TeamsSyncConfig | null> {
    const blob = await this.readBlob(organizationId);
    return blob?.msTeams ?? null;
  }

  async saveTeamsConfig(organizationId: string, config: TeamsSyncConfig): Promise<void> {
    const existing = await this.readBlob(organizationId);
    const updated: OrgSecretBlob = { ...(existing ?? {}), msTeams: config };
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
}
