import {
  buildAdaptiveCard,
  PostTeamsAnnouncementSchema,
  SaveTeamsConfigSchema,
  TeamsSyncActionSchema,
} from '../teams-sync.js';

describe('teams-sync domain', () => {
  it('validates SaveTeamsConfigSchema defaults and URLs', () => {
    const parsed = SaveTeamsConfigSchema.parse({});
    expect(parsed).toEqual({
      enabled: true,
      inviteMode: 'guardians_and_riders',
      webhooks: {},
    });

    const full = SaveTeamsConfigSchema.parse({
      enabled: false,
      tenantId: 't-1',
      clientId: 'c-1',
      clientSecret: 'sec',
      teamId: 'team-1',
      inviteMode: 'guardians_only',
      webhooks: {
        announcements: 'https://example.com/hook',
        practices: '',
      },
    });
    expect(full.inviteMode).toBe('guardians_only');
    expect(full.webhooks.announcements).toBe('https://example.com/hook');
    expect(full.webhooks.practices).toBe('');
  });

  it('validates PostTeamsAnnouncementSchema and TeamsSyncActionSchema', () => {
    const ann = PostTeamsAnnouncementSchema.parse({
      channel: 'practices',
      title: 'Practice',
      body: 'Bring water',
    });
    expect(ann.facts).toEqual([]);

    const act = TeamsSyncActionSchema.parse({});
    expect(act.dryRun).toBe(true);
  });

  it('builds normal and urgent Adaptive Cards with and without facts', () => {
    const simple = buildAdaptiveCard('Title', 'Body');
    expect(simple.type).toBe('message');
    expect(simple.attachments[0].content.body).toHaveLength(2);
    expect(simple.attachments[0].content.body[0].color).toBe('Accent');

    const urgent = buildAdaptiveCard(
      'Storm Warning',
      'Cancelled',
      [{ title: 'Status', value: 'CANCELLED' }],
      true,
    );
    expect(urgent.attachments[0].content.body).toHaveLength(3);
    expect(urgent.attachments[0].content.body[0].color).toBe('Attention');
    expect(urgent.attachments[0].content.body[2]).toEqual({
      type: 'FactSet',
      facts: [{ title: 'Status', value: 'CANCELLED' }],
    });
  });
});
