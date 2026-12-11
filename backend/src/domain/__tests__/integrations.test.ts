import {
  DispatchAnnouncementSchema,
  maskWebhookUrl,
  SaveTeamIntegrationsConfigSchema,
  SendTestIntegrationSchema,
  SyncSlackChannelsSchema,
  toPublicTeamIntegrationsConfig,
} from '../integrations.js';

describe('integrations domain', () => {
  it('masks webhook URLs and handles empty, short, and malformed URLs', () => {
    expect(maskWebhookUrl(undefined)).toEqual({ configured: false });
    expect(maskWebhookUrl('   ')).toEqual({ configured: false });
    expect(maskWebhookUrl('https://hooks.slack.com/services/T000/B000/ABCD1234')).toEqual({
      configured: true,
      maskedUrl: 'https://hooks.slack.com/••••1234',
    });
    expect(maskWebhookUrl('not-a-valid-url')).toEqual({
      configured: true,
      maskedUrl: '••••',
    });
  });

  it('builds redacted public config with org-level MS Teams fallback', () => {
    const publicCfg = toPublicTeamIntegrationsConfig('team-1', null, {
      enabled: true,
      tenantId: 'tenant-1',
      clientId: 'client-1',
      clientSecret: 'super-secret',
      teamId: 'guid-1',
      inviteMode: 'guardians_only',
      webhooks: {
        announcements: 'https://prod.example.com/webhooks/123456',
      },
    });

    expect(publicCfg.teamId).toBe('team-1');
    expect(publicCfg.msTeams.enabled).toBe(true);
    expect(publicCfg.msTeams.inheritedFromOrg).toBe(true);
    expect(publicCfg.msTeams.clientSecretConfigured).toBe(true);
    expect(publicCfg.msTeams.configured).toBe(true);
    expect(publicCfg.msTeams.webhooks.announcements).toEqual({
      configured: true,
      maskedUrl: 'https://prod.example.com/••••3456',
    });
    expect(publicCfg.msTeams.webhooks.practices).toEqual({ configured: false });
    expect(publicCfg.slack.enabled).toBe(false);
    expect(publicCfg.slack.configured).toBe(false);
    expect(publicCfg.sesEmail.enabled).toBe(false);
    expect(publicCfg.sesEmail.audienceMode).toBe('guardians_and_riders');
  });

  it('prefers team-level override over org-level fallback and redacts secrets', () => {
    const publicCfg = toPublicTeamIntegrationsConfig(
      'team-2',
      {
        msTeams: {
          enabled: true,
          tenantId: 't2',
          clientId: 'c2',
          clientSecret: 's2',
          teamId: 'g2',
          inviteMode: 'riders_only',
          webhooks: {},
        },
        slack: {
          enabled: true,
          botToken: 'xoxb-secret',
          defaultChannelId: 'C12345',
          webhooks: { practices: 'https://hooks.slack.com/services/T1/B1/9999' },
        },
        sesEmail: {
          enabled: true,
          senderEmail: 'alerts@squadlogic.io',
          senderName: 'Lehi MTB Alerts',
          replyToEmail: 'coach@squadlogic.io',
          audienceMode: 'coaches_only',
        },
      },
      {
        enabled: true,
        inviteMode: 'guardians_and_riders',
        webhooks: { announcements: 'https://org.example.com/a' },
      },
    );

    expect(publicCfg.msTeams.inheritedFromOrg).toBe(false);
    expect(publicCfg.msTeams.configured).toBe(true);
    expect(publicCfg.msTeams.webhooks.announcements.configured).toBe(false);
    expect(publicCfg.slack.botTokenConfigured).toBe(true);
    expect(publicCfg.slack.configured).toBe(true);
    expect(publicCfg.slack.webhooks.practices.configured).toBe(true);
    expect(publicCfg.sesEmail.configured).toBe(true);
    expect(publicCfg.sesEmail.audienceMode).toBe('coaches_only');
    expect(JSON.stringify(publicCfg)).not.toContain('xoxb-secret');
    expect(JSON.stringify(publicCfg)).not.toContain('s2');
  });

  it('validates save, test, announce, and slack sync schemas', () => {
    const saved = SaveTeamIntegrationsConfigSchema.parse({
      slack: { enabled: true, webhooks: { announcements: '' } },
      sesEmail: { enabled: true, senderEmail: 'alerts@example.com' },
    });
    expect(saved.sesEmail?.audienceMode).toBe('guardians_and_riders');

    const testDto = SendTestIntegrationSchema.parse({
      provider: 'ses_email',
      recipientEmail: 'coach@example.com',
    });
    expect(testDto.provider).toBe('ses_email');

    const announceDto = DispatchAnnouncementSchema.parse({
      channel: 'announcements',
      title: 'Lightning Delay',
      message: 'Practice delayed 30 min',
      urgentEmail: true,
      brandColor: '#1E40AF',
    });
    expect(announceDto.facts).toEqual([]);

    expect(() =>
      DispatchAnnouncementSchema.parse({
        channel: 'announcements',
        title: 'Bad color',
        message: 'Body',
        brandColor: 'blue',
      }),
    ).toThrow();

    const syncDto = SyncSlackChannelsSchema.parse({});
    expect(syncDto.dryRun).toBe(true);
  });
});
