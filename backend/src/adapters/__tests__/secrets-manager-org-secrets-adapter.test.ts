import { CreateSecretCommand, type SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { SecretsManagerOrgSecretsAdapter } from '../secrets-manager-org-secrets-adapter.js';
import type { TeamsSyncConfig } from '../../domain/teams-sync.js';
import { trace } from '../../test-utils/trace.js';

const sampleConfig: TeamsSyncConfig = {
  enabled: true,
  tenantId: 'tenant-1',
  clientId: 'client-1',
  clientSecret: 'secret-1',
  teamId: 'team-guid',
  inviteMode: 'guardians_and_riders',
  webhooks: { announcements: 'https://example.com/a' },
};

describe('SecretsManagerOrgSecretsAdapter', () => {
  it('constructs with default client when none provided', () => {
    const adapter = new SecretsManagerOrgSecretsAdapter();
    expect(adapter).toBeDefined();
  });

  it('returns null when secret does not exist (ResourceNotFoundException)', async () => {
    const send = vi.fn().mockRejectedValue({ name: 'ResourceNotFoundException' });
    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    expect(await adapter.getTeamsConfig('org-1')).toBeNull();
  });

  it('rethrows non-ResourceNotFoundException errors', async () => {
    const send = vi.fn().mockRejectedValue(new Error('AccessDenied'));
    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    await expect(adapter.getTeamsConfig('org-1')).rejects.toThrow('AccessDenied');
  });

  it('reads existing msTeams config and handles empty SecretString', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ SecretString: JSON.stringify({ msTeams: sampleConfig }) })
      .mockResolvedValueOnce({ SecretString: undefined });
    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    expect(await adapter.getTeamsConfig('org-1')).toEqual(sampleConfig);
    expect(await adapter.getTeamsConfig('org-1')).toBeNull();
  });

  it('creates secret when none exists and updates preserving sibling keys when it exists', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce({ name: 'ResourceNotFoundException' })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ SecretString: JSON.stringify({ strava: { clientId: 's1' } }) })
      .mockResolvedValueOnce({});

    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    await adapter.saveTeamsConfig('org-1', sampleConfig);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1][0].input.Name).toBe('squadlogic/org/org-1/secrets');

    await adapter.saveTeamsConfig('org-1', sampleConfig);
    expect(send).toHaveBeenCalledTimes(4);
    const saved = JSON.parse(send.mock.calls[3][0].input.SecretString);
    expect(saved.strava).toEqual({ clientId: 's1' });
    expect(saved.msTeams).toEqual(sampleConfig);
  });

  it('reads and writes strava config while preserving msTeams config', async () => {
    const stravaCfg = { enabled: true, clientId: '123', clientSecret: 'sec' };
    const send = vi
      .fn()
      .mockResolvedValueOnce({ SecretString: JSON.stringify({ msTeams: sampleConfig }) })
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({
        SecretString: JSON.stringify({ msTeams: sampleConfig, strava: stravaCfg }),
      });

    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    await adapter.saveStravaConfig('org-1', stravaCfg);
    const saved = JSON.parse(send.mock.calls[1][0].input.SecretString);
    expect(saved.msTeams).toEqual(sampleConfig);
    expect(saved.strava).toEqual(stravaCfg);

    expect(await adapter.getStravaConfig('org-1')).toEqual(stravaCfg);
  });

  it('reads goalSigningSecret read-only without calling CreateSecretCommand for nonexistent orgs', async () => {
    trace("FR-023-AC-4");
    const send = vi
      .fn()
      .mockRejectedValueOnce({ name: 'ResourceNotFoundException' })
      .mockResolvedValueOnce({ SecretString: JSON.stringify({}) })
      .mockResolvedValueOnce({
        SecretString: JSON.stringify({ goalSigningSecret: 'valid-secret-0123456789abcdef' }),
      });

    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    expect(await adapter.getGoalSigningSecret('nonexistent-org')).toBeNull();
    expect(await adapter.getGoalSigningSecret('org-without-goal-secret')).toBeNull();
    expect(await adapter.getGoalSigningSecret('org-1')).toBe('valid-secret-0123456789abcdef');

    // Verify ZERO CreateSecretCommand calls were made
    for (const [cmd] of send.mock.calls) {
      expect(cmd).not.toBeInstanceOf(CreateSecretCommand);
    }
  });

  it('returns existing goalSigningSecret or generates and persists a new one', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ SecretString: JSON.stringify({ goalSigningSecret: 'existing-secret-1234567890' }) })
      .mockResolvedValueOnce({ SecretString: JSON.stringify({}) })
      .mockResolvedValueOnce({ SecretString: JSON.stringify({}) })
      .mockResolvedValueOnce({});

    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    expect(await adapter.getOrCreateGoalSigningSecret('org-1')).toBe('existing-secret-1234567890');
    const created = await adapter.getOrCreateGoalSigningSecret('org-1');
    expect(created).toHaveLength(64);
  });

  it('reads and writes per-team integrations config while preserving sibling keys and other teams', async () => {
    const team1Cfg = {
      slack: {
        enabled: true,
        botToken: 'xoxb-team-1',
        webhooks: { announcements: 'https://hooks.slack.com/services/T1/B1/AAA' },
      },
      sesEmail: {
        enabled: true,
        senderEmail: 'alerts@team1.org',
        audienceMode: 'guardians_and_riders' as const,
      },
    };
    const team2Cfg = {
      slack: { enabled: false },
    };

    const send = vi
      .fn()
      // 1. getTeamIntegrationsConfig when secret does not exist
      .mockRejectedValueOnce({ name: 'ResourceNotFoundException' })
      // 2. saveTeamIntegrationsConfig creating brand-new secret
      .mockRejectedValueOnce({ name: 'ResourceNotFoundException' })
      .mockResolvedValueOnce({})
      // 3. saveTeamIntegrationsConfig preserving msTeams, strava, goalSigningSecret, and team-1
      .mockResolvedValueOnce({
        SecretString: JSON.stringify({
          msTeams: sampleConfig,
          strava: { enabled: true, clientId: 's1' },
          goalSigningSecret: 'goal-secret-1234567890',
          teamsById: { 'team-1': team1Cfg },
        }),
      })
      .mockResolvedValueOnce({})
      // 4. getTeamIntegrationsConfig returning stored team-1 config
      .mockResolvedValueOnce({
        SecretString: JSON.stringify({
          teamsById: { 'team-1': team1Cfg, 'team-2': team2Cfg },
        }),
      });

    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    expect(await adapter.getTeamIntegrationsConfig('org-1', 'team-1')).toBeNull();

    await adapter.saveTeamIntegrationsConfig('org-1', 'team-1', team1Cfg);
    expect(send.mock.calls[2][0].input.Name).toBe('squadlogic/org/org-1/secrets');
    expect(JSON.parse(send.mock.calls[2][0].input.SecretString)).toEqual({
      teamsById: { 'team-1': team1Cfg },
    });

    await adapter.saveTeamIntegrationsConfig('org-1', 'team-2', team2Cfg);
    const updatedBlob = JSON.parse(send.mock.calls[4][0].input.SecretString);
    expect(updatedBlob.msTeams).toEqual(sampleConfig);
    expect(updatedBlob.strava).toEqual({ enabled: true, clientId: 's1' });
    expect(updatedBlob.goalSigningSecret).toBe('goal-secret-1234567890');
    expect(updatedBlob.teamsById).toEqual({ 'team-1': team1Cfg, 'team-2': team2Cfg });

    expect(await adapter.getTeamIntegrationsConfig('org-1', 'team-1')).toEqual(team1Cfg);
  });

  it('getSecrets returns parsed org secret blob or null when not found', async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce({ name: 'ResourceNotFoundException' })
      .mockResolvedValueOnce({
        SecretString: JSON.stringify({
          sesEmail: { enabled: true, senderEmail: 'invites@lehi.org', audienceMode: 'coaches_only' },
        }),
      });
    const adapter = new SecretsManagerOrgSecretsAdapter({ send } as unknown as SecretsManagerClient);

    expect(await adapter.getSecrets('missing-org')).toBeNull();
    expect(await adapter.getSecrets('org-1')).toEqual({
      sesEmail: { enabled: true, senderEmail: 'invites@lehi.org', audienceMode: 'coaches_only' },
    });
  });
});
