import { IntegrationsHubService } from '../integrations-hub-service.js';
import { trace } from '../../test-utils/trace.js';
import type { Athlete } from '../../domain/athlete.js';
import type { Coach } from '../../domain/coach.js';
import type { Group } from '../../domain/group.js';
import type { TeamIntegrationsConfig } from '../../domain/integrations.js';
import type { TeamMember } from '../../domain/team-member.js';
import type { TeamsSyncConfig, TeamsSyncLog } from '../../domain/teams-sync.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { ChatGatewayPort } from '../../ports/chat-gateway-port.js';
import type { CoachRepository } from '../../ports/coach-repository.js';
import type { EmailGatewayPort } from '../../ports/email-gateway-port.js';
import type { GroupMemberRepository } from '../../ports/group-member-repository.js';
import type { GroupRepository } from '../../ports/group-repository.js';
import type { OrgSecretsPort } from '../../ports/org-secrets-port.js';
import type { TeamMemberRepository } from '../../ports/team-member-repository.js';
import type { TeamsGatewayPort } from '../../ports/teams-gateway-port.js';
import type { TeamsSyncLogRepository } from '../../ports/teams-sync-log-repository.js';

function createAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '555-0100',
    dateOfBirth: '2011-05-10',
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    guardians: [{ name: 'Pat Rider', email: 'pat@example.com', phone: '', isPrimary: true }],
    notes: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function createCoach(overrides: Partial<Coach> = {}): Coach {
  return {
    coachId: 'coach-1',
    organizationId: 'org-1',
    firstName: 'Sam',
    lastName: 'Coach',
    email: 'sam.coach@example.com',
    phone: '555-0101',
    certifications: [],
    specialties: [],
    status: 'active',
    notes: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function createGroup(overrides: Partial<Group> = {}): Group {
  return {
    groupId: 'grp-1',
    teamId: 'team-1',
    organizationId: 'org-1',
    name: 'Varsity Blue',
    description: '',
    aliases: [],
    leaderCoachIds: ['coach-1', 'coach-2'],
    status: 'active',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function createTeamMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    teamMemberId: 'tm-1',
    teamId: 'team-1',
    organizationId: 'org-1',
    memberId: 'ath-1',
    memberType: 'athlete',
    role: 'player',
    jerseyNumber: null,
    status: 'active',
    joinedAt: '2026-01-01T00:00:00Z',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

function setup() {
  const orgSecrets = {
    getTeamsConfig: vi.fn<OrgSecretsPort['getTeamsConfig']>().mockResolvedValue(null),
    getTeamIntegrationsConfig: vi
      .fn<OrgSecretsPort['getTeamIntegrationsConfig']>()
      .mockResolvedValue(null),
    saveTeamIntegrationsConfig: vi
      .fn<OrgSecretsPort['saveTeamIntegrationsConfig']>()
      .mockResolvedValue(undefined),
  };

  const teamsGateway = {
    postWebhookCard: vi.fn<TeamsGatewayPort['postWebhookCard']>().mockResolvedValue(undefined),
  };

  const slackGateway: ChatGatewayPort = {
    postWebhookMessage: vi.fn().mockResolvedValue(undefined),
    lookupUserIdByEmail: vi.fn().mockResolvedValue('U123'),
    inviteUsersToChannel: vi.fn().mockResolvedValue({ invitedCount: 1, alreadyInChannel: false }),
  };

  const emailGateway: EmailGatewayPort = {
    sendUrgentEmail: vi
      .fn()
      .mockResolvedValue({ recipientCount: 2, batchCount: 1, messageIds: ['m-1'] }),
  };

  const logRepo: TeamsSyncLogRepository = {
    create: vi.fn(async (input) => ({
      ...input,
      createdAt: '2026-06-01T00:00:00Z',
    })) as unknown as TeamsSyncLogRepository['create'],
    listByTeam: vi.fn().mockResolvedValue({ items: [] as TeamsSyncLog[] }),
  };

  const teamMemberRepo = {
    listByTeam: vi.fn().mockResolvedValue({ items: [] as TeamMember[] }),
  } as unknown as TeamMemberRepository;

  const athleteRepo = {
    listByOrganization: vi.fn().mockResolvedValue({ items: [] as Athlete[] }),
  } as unknown as AthleteRepository;

  const coachRepo = {
    listByOrganization: vi.fn().mockResolvedValue({ items: [] as Coach[] }),
  } as unknown as CoachRepository;

  const groupRepo = {
    getById: vi.fn().mockResolvedValue(null),
    listByTeam: vi.fn().mockResolvedValue({ items: [] as Group[] }),
  } as unknown as GroupRepository;

  const groupMemberRepo = {
    listByGroup: vi.fn().mockResolvedValue({ items: [] }),
  } as unknown as GroupMemberRepository;

  const service = new IntegrationsHubService(
    orgSecrets,
    teamsGateway,
    slackGateway,
    emailGateway,
    logRepo,
    teamMemberRepo,
    athleteRepo,
    coachRepo,
    groupRepo,
    groupMemberRepo,
  );

  return {
    service,
    orgSecrets,
    teamsGateway,
    slackGateway,
    emailGateway,
    logRepo,
    teamMemberRepo,
    athleteRepo,
    coachRepo,
    groupRepo,
    groupMemberRepo,
  };
}

describe('IntegrationsHubService', () => {
  it('returns redacted config with org-level MS Teams fallback', async () => {
    const { service, orgSecrets } = setup();
    const orgTeams: TeamsSyncConfig = {
      enabled: true,
      tenantId: 'ten-1',
      clientId: 'cli-1',
      clientSecret: 'top-secret',
      teamId: 't-guid',
      inviteMode: 'guardians_and_riders',
      webhooks: { announcements: 'https://teams.example.com/hook/abcd' },
    };
    orgSecrets.getTeamsConfig.mockResolvedValue(orgTeams);

    const cfg = await service.getConfig('org-1', 'team-1');
    expect(cfg.msTeams.enabled).toBe(true);
    expect(cfg.msTeams.inheritedFromOrg).toBe(true);
    expect(cfg.msTeams.clientSecretConfigured).toBe(true);
    expect(cfg.msTeams.webhooks.announcements.configured).toBe(true);
    expect(cfg.slack.enabled).toBe(false);
    expect(cfg.sesEmail.enabled).toBe(false);
  });

  it('merges secret fields on saveConfig so blank/omitted values preserve stored tokens', async () => {
    const { service, orgSecrets } = setup();
    const existing: TeamIntegrationsConfig = {
      msTeams: {
        enabled: true,
        tenantId: 'ten-1',
        clientId: 'cli-1',
        clientSecret: 'old-client-secret',
        teamId: 'guid-1',
        inviteMode: 'guardians_and_riders',
        webhooks: {
          announcements: 'https://teams.example.com/hook/1111',
          practices: 'https://teams.example.com/hook/2222',
        },
      },
      slack: {
        enabled: true,
        botToken: 'xoxb-existing',
        defaultChannelId: 'C111',
        webhooks: {
          announcements: 'https://hooks.slack.com/services/T1/B1/AAAA',
        },
      },
      sesEmail: {
        enabled: true,
        senderEmail: 'alerts@team.org',
        senderName: 'Team Alerts',
        audienceMode: 'guardians_only',
      },
    };
    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue(existing);

    const saved = await service.saveConfig('org-1', 'team-1', {
      msTeams: {
        enabled: true,
        tenantId: 'ten-1',
        clientId: 'cli-1',
        clientSecret: '',
        teamId: 'guid-1',
        inviteMode: 'guardians_only',
        webhooks: { announcements: '', races: 'https://teams.example.com/hook/3333' },
      },
      slack: {
        enabled: true,
        botToken: '',
        defaultChannelId: 'C222',
        webhooks: { announcements: '', coaches: 'https://hooks.slack.com/services/T1/B1/BBBB' },
      },
      sesEmail: {
        enabled: true,
        senderEmail: 'urgent@team.org',
        senderName: 'Urgent MTB',
        replyToEmail: 'coach@team.org',
        audienceMode: 'coaches_only',
      },
    });

    expect(orgSecrets.saveTeamIntegrationsConfig).toHaveBeenCalledWith('org-1', 'team-1', {
      msTeams: {
        enabled: true,
        tenantId: 'ten-1',
        clientId: 'cli-1',
        clientSecret: 'old-client-secret',
        teamId: 'guid-1',
        inviteMode: 'guardians_only',
        webhooks: {
          announcements: 'https://teams.example.com/hook/1111',
          practices: 'https://teams.example.com/hook/2222',
          races: 'https://teams.example.com/hook/3333',
          coaches: undefined,
        },
      },
      slack: {
        enabled: true,
        botToken: 'xoxb-existing',
        defaultChannelId: 'C222',
        webhooks: {
          announcements: 'https://hooks.slack.com/services/T1/B1/AAAA',
          practices: undefined,
          races: undefined,
          coaches: 'https://hooks.slack.com/services/T1/B1/BBBB',
        },
      },
      sesEmail: {
        enabled: true,
        senderEmail: 'urgent@team.org',
        senderName: 'Urgent MTB',
        replyToEmail: 'coach@team.org',
        audienceMode: 'coaches_only',
      },
    });
    expect(saved.msTeams.clientSecretConfigured).toBe(true);
    expect(saved.slack.botTokenConfigured).toBe(true);
    expect(saved.sesEmail.senderEmail).toBe('urgent@team.org');
  });

  it('inherits org msTeams secrets when saving a first team-level override with blank secrets', async () => {
    const { service, orgSecrets } = setup();
    orgSecrets.getTeamsConfig.mockResolvedValue({
      enabled: true,
      clientSecret: 'org-secret',
      inviteMode: 'guardians_and_riders',
      webhooks: { announcements: 'https://org-teams.example.com/1' },
    });

    await service.saveConfig('org-1', 'team-1', {
      msTeams: {
        enabled: true,
        inviteMode: 'guardians_and_riders',
        webhooks: {},
      },
    });

    expect(orgSecrets.saveTeamIntegrationsConfig).toHaveBeenCalledWith(
      'org-1',
      'team-1',
      expect.objectContaining({
        msTeams: expect.objectContaining({
          clientSecret: 'org-secret',
          webhooks: expect.objectContaining({
            announcements: 'https://org-teams.example.com/1',
          }),
        }),
      }),
    );
  });

  it('sends test messages for ms_teams, slack, and ses_email and validates missing settings', async () => {
    const { service, orgSecrets, teamsGateway, slackGateway, emailGateway } = setup();

    await expect(
      service.sendTestMessage('org-1', 'team-1', { provider: 'ms_teams' }),
    ).rejects.toThrow('Microsoft Teams webhook');
    await expect(
      service.sendTestMessage('org-1', 'team-1', { provider: 'slack' }),
    ).rejects.toThrow('Slack webhook');
    await expect(
      service.sendTestMessage('org-1', 'team-1', { provider: 'ses_email' }),
    ).rejects.toThrow('AWS SES urgent email is disabled');

    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue({
      msTeams: {
        enabled: true,
        inviteMode: 'guardians_and_riders',
        webhooks: { practices: 'https://teams.example.com/practices' },
      },
      slack: {
        enabled: true,
        webhooks: { announcements: 'https://hooks.slack.com/services/T/B/A' },
      },
      sesEmail: {
        enabled: true,
        senderEmail: 'alerts@squadlogic.io',
        senderName: 'SquadLogic',
        audienceMode: 'guardians_and_riders',
      },
    });

    const teamsRes = await service.sendTestMessage('org-1', 'team-1', {
      provider: 'ms_teams',
      channel: 'practices',
    });
    expect(teamsRes.delivered).toBe(true);
    expect(teamsGateway.postWebhookCard).toHaveBeenCalledWith(
      'https://teams.example.com/practices',
      expect.any(Object),
    );

    const slackRes = await service.sendTestMessage('org-1', 'team-1', {
      provider: 'slack',
    });
    expect(slackRes.delivered).toBe(true);
    expect(slackGateway.postWebhookMessage).toHaveBeenCalledWith(
      'https://hooks.slack.com/services/T/B/A',
      expect.objectContaining({ channelLabel: 'announcements' }),
    );

    await expect(
      service.sendTestMessage('org-1', 'team-1', { provider: 'ses_email' }),
    ).rejects.toThrow('recipientEmail is required');

    const sesRes = await service.sendTestMessage('org-1', 'team-1', {
      provider: 'ses_email',
      recipientEmail: 'coach@example.com',
    });
    expect(sesRes.delivered).toBe(true);
    expect(emailGateway.sendUrgentEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        fromEmail: 'alerts@squadlogic.io',
        bccRecipients: ['coach@example.com'],
      }),
    );
  });

  it('dispatches announcements across Teams, Slack, and SES respecting audienceMode and team roster', async () => {
    const {
      service,
      orgSecrets,
      teamsGateway,
      slackGateway,
      emailGateway,
      teamMemberRepo,
      athleteRepo,
      coachRepo,
    } = setup();

    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue({
      msTeams: {
        enabled: true,
        inviteMode: 'guardians_and_riders',
        webhooks: { announcements: 'https://teams.example.com/a' },
      },
      slack: {
        enabled: true,
        webhooks: { announcements: 'https://hooks.slack.com/services/T/B/A' },
      },
      sesEmail: {
        enabled: true,
        senderEmail: 'alerts@squadlogic.io',
        audienceMode: 'guardians_and_riders',
      },
    });

    vi.mocked(teamMemberRepo.listByTeam).mockResolvedValue({
      items: [
        createTeamMember({ memberId: 'ath-1', memberType: 'athlete', status: 'active' }),
        createTeamMember({ memberId: 'ath-inactive', memberType: 'athlete', status: 'inactive' }),
        createTeamMember({ memberId: 'coach-1', memberType: 'coach', status: 'active' }),
      ],
    });

    vi.mocked(athleteRepo.listByOrganization).mockResolvedValue({
      items: [
        createAthlete({
          athleteId: 'ath-1',
          email: 'rider1@example.com',
          guardians: [{ name: 'Mom', email: 'mom1@example.com', phone: '', isPrimary: true }],
        }),
        createAthlete({
          athleteId: 'ath-2',
          email: 'otherteam@example.com',
          guardians: [{ name: 'Other', email: 'other@example.com', phone: '', isPrimary: true }],
        }),
        createAthlete({
          athleteId: 'ath-3',
          status: 'inactive',
          email: 'inactive@example.com',
        }),
      ],
    });

    const report = await service.dispatchAnnouncement('org-1', 'team-1', {
      channel: 'announcements',
      title: 'Lightning Delay',
      message: 'Shelter at trailhead.',
      urgentEmail: true,
      brandColor: '#1E3A8A',
      facts: [{ title: 'Status', value: 'Delayed' }],
    });

    expect(report.deliveredCount).toBe(3);
    expect(teamsGateway.postWebhookCard).toHaveBeenCalledTimes(1);
    expect(slackGateway.postWebhookMessage).toHaveBeenCalledTimes(1);
    expect(emailGateway.sendUrgentEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        bccRecipients: ['rider1@example.com', 'mom1@example.com'],
        subject: '[Urgent] Lightning Delay',
        urgent: true,
      }),
    );

    // Test guardians_only and coaches_only modes (zero cross-team leak when team has no members)
    trace("FR-017-AC-4");
    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue({
      sesEmail: {
        enabled: true,
        senderEmail: 'alerts@squadlogic.io',
        audienceMode: 'guardians_only',
      },
    });
    vi.mocked(teamMemberRepo.listByTeam).mockResolvedValue({ items: [] });

    await expect(
      service.dispatchAnnouncement('org-1', 'team-1', {
        channel: 'announcements',
        title: 'Parent Notice',
        message: 'Pickup at 7pm',
        urgentEmail: true,
        facts: [],
      }),
    ).rejects.toThrow('No enabled integration channel is configured');

    vi.mocked(teamMemberRepo.listByTeam).mockResolvedValue({
      items: [createTeamMember({ memberId: 'ath-1', memberType: 'athlete', status: 'active' })],
    });
    await service.dispatchAnnouncement('org-1', 'team-1', {
      channel: 'announcements',
      title: 'Parent Notice',
      message: 'Pickup at 7pm',
      urgentEmail: true,
      facts: [],
    });
    expect(emailGateway.sendUrgentEmail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bccRecipients: ['mom1@example.com'],
      }),
    );

    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue({
      sesEmail: {
        enabled: true,
        senderEmail: 'alerts@squadlogic.io',
        audienceMode: 'coaches_only',
      },
    });
    vi.mocked(teamMemberRepo.listByTeam).mockResolvedValue({
      items: [createTeamMember({ memberId: 'coach-1', memberType: 'coach', status: 'active' })],
    });
    vi.mocked(coachRepo.listByOrganization).mockResolvedValue({
      items: [
        createCoach({ coachId: 'coach-1', email: 'c1@example.com', status: 'active' }),
        createCoach({ coachId: 'coach-2', email: 'c2@example.com', status: 'active' }),
        createCoach({ coachId: 'coach-3', email: 'c3@example.com', status: 'inactive' }),
      ],
    });

    await service.dispatchAnnouncement('org-1', 'team-1', {
      channel: 'coaches',
      title: 'Coaches Huddle',
      message: 'Meet 15 min early',
      urgentEmail: true,
      facts: [],
    });
    expect(emailGateway.sendUrgentEmail).toHaveBeenLastCalledWith(
      expect.objectContaining({
        bccRecipients: ['c1@example.com'],
      }),
    );
  });

  it('handles partial/full delivery failures, skipped SES, and throws when nothing is configured', async () => {
    const { service, orgSecrets, teamsGateway, slackGateway, emailGateway, teamMemberRepo, athleteRepo } = setup();

    // Nothing configured -> throws ValidationError
    await expect(
      service.dispatchAnnouncement('org-1', 'team-1', {
        channel: 'announcements',
        title: 'Hello',
        message: 'World',
        urgentEmail: true,
        facts: [],
      }),
    ).rejects.toThrow('No enabled integration channel is configured');

    // Teams fails, Slack succeeds, SES has 0 recipients -> warning status
    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue({
      msTeams: {
        enabled: true,
        inviteMode: 'guardians_and_riders',
        webhooks: { announcements: 'https://teams.example.com/a' },
      },
      slack: {
        enabled: true,
        webhooks: { announcements: 'https://hooks.slack.com/services/T/B/A' },
      },
      sesEmail: {
        enabled: true,
        senderEmail: 'alerts@squadlogic.io',
        audienceMode: 'guardians_and_riders',
      },
    });
    teamsGateway.postWebhookCard.mockRejectedValueOnce(new Error('Teams 500'));
    vi.mocked(athleteRepo.listByOrganization).mockResolvedValue({ items: [] });

    const partial = await service.dispatchAnnouncement('org-1', 'team-1', {
      channel: 'announcements',
      title: 'Partial',
      message: 'Body',
      urgentEmail: true,
      facts: [],
    });
    expect(partial.deliveredCount).toBe(1);
    expect(partial.log.status).toBe('warning');
    expect(partial.results.find((r) => r.provider === 'ms_teams')?.status).toBe('failed');
    expect(partial.results.find((r) => r.provider === 'slack')?.status).toBe('delivered');
    expect(partial.results.find((r) => r.provider === 'ses_email')?.status).toBe('skipped');

    // All attempted fail -> error status (including non-Error rejection branches)
    teamsGateway.postWebhookCard.mockRejectedValueOnce('teams string err');
    vi.mocked(slackGateway.postWebhookMessage).mockRejectedValueOnce('slack string err');
    vi.mocked(teamMemberRepo.listByTeam).mockResolvedValue({
      items: [createTeamMember({ memberId: 'ath-1', memberType: 'athlete', status: 'active' })],
    });
    vi.mocked(athleteRepo.listByOrganization).mockResolvedValue({
      items: [createAthlete({ email: 'r@example.com', guardians: [] })],
    });
    vi.mocked(emailGateway.sendUrgentEmail).mockRejectedValueOnce('ses string err');

    const allFailed = await service.dispatchAnnouncement('org-1', 'team-1', {
      channel: 'announcements',
      title: 'All Failed',
      message: 'Body',
      urgentEmail: true,
      facts: [],
    });
    expect(allFailed.deliveredCount).toBe(0);
    expect(allFailed.log.status).toBe('error');
  });

  it('enforces the Two-Adult Rule and supports dry-run and live Slack ride-group channel sync', async () => {
    const { service, orgSecrets, slackGateway, teamMemberRepo, groupRepo, groupMemberRepo, athleteRepo } = setup();

    // Missing Slack botToken
    await expect(
      service.syncSlackRideGroupChannel('org-1', 'team-1', 'grp-1'),
    ).rejects.toThrow('Bot Token');

    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue({
      slack: { enabled: true, botToken: 'xoxb-1' },
    });

    // Missing channelId
    await expect(
      service.syncSlackRideGroupChannel('org-1', 'team-1', 'grp-1'),
    ).rejects.toThrow('channelId');

    // Missing group
    await expect(
      service.syncSlackRideGroupChannel('org-1', 'team-1', 'grp-missing', { channelId: 'C1' }),
    ).rejects.toThrow('not found');

    // Group belongs to another team
    vi.mocked(groupRepo.getById).mockResolvedValueOnce(createGroup({ teamId: 'other-team' }));
    await expect(
      service.syncSlackRideGroupChannel('org-1', 'team-1', 'grp-1', { channelId: 'C1' }),
    ).rejects.toThrow('not found');

    // Two-Adult Rule violation (<2 leaders)
    orgSecrets.getTeamIntegrationsConfig.mockResolvedValue({
      slack: { enabled: true, botToken: 'xoxb-1', defaultChannelId: 'C-DEFAULT' },
    });
    vi.mocked(groupRepo.getById).mockResolvedValueOnce(
      createGroup({ name: 'Devo Red', leaderCoachIds: ['coach-1'] }),
    );
    const blocked = await service.syncSlackRideGroupChannel('org-1', 'team-1', 'grp-1', {
      dryRun: false,
    });
    expect(blocked.blockedByTwoAdultRule).toBe(true);
    expect(blocked.warnings[0]).toContain('Two-Adult Rule');
    expect(slackGateway.lookupUserIdByEmail).not.toHaveBeenCalled();

    // Dry run with >=2 leaders
    vi.mocked(groupRepo.getById).mockResolvedValue(createGroup({ leaderCoachIds: ['c1', 'c2'] }));
    vi.mocked(teamMemberRepo.listByTeam).mockResolvedValue({
      items: [
        createTeamMember({ memberId: 'ath-1', memberType: 'athlete', status: 'active' }),
        createTeamMember({ memberId: 'ath-2', memberType: 'athlete', status: 'active' }),
      ],
    });
    vi.mocked(groupMemberRepo.listByGroup).mockResolvedValue({
      items: [
        {
          groupMemberId: 'gm-1',
          groupId: 'grp-1',
          athleteId: 'ath-1',
          organizationId: 'org-1',
          status: 'active',
          joinedAt: '2026-01-01T00:00:00Z',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        {
          groupMemberId: 'gm-2',
          groupId: 'grp-1',
          athleteId: 'ath-2',
          organizationId: 'org-1',
          status: 'active',
          joinedAt: '2026-01-01T00:00:00Z',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
        {
          groupMemberId: 'gm-3',
          groupId: 'grp-1',
          athleteId: 'ath-3',
          organizationId: 'org-1',
          status: 'inactive',
          joinedAt: '2026-01-01T00:00:00Z',
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      ],
    });
    vi.mocked(athleteRepo.listByOrganization).mockResolvedValue({
      items: [
        createAthlete({ athleteId: 'ath-1', email: 'found@example.com' }),
        createAthlete({ athleteId: 'ath-2', email: 'missing@example.com' }),
        createAthlete({ athleteId: 'ath-3', email: 'inactive@example.com' }),
      ],
    });

    const dry = await service.syncSlackRideGroupChannel('org-1', 'team-1', 'grp-1', {
      dryRun: true,
    });
    expect(dry.blockedByTwoAdultRule).toBe(false);
    expect(dry.eligibleCount).toBe(2);
    expect(dry.invitedCount).toBe(0);
    expect(slackGateway.lookupUserIdByEmail).not.toHaveBeenCalled();

    // Live sync with 1 matched and 1 unmatched email
    vi.mocked(slackGateway.lookupUserIdByEmail)
      .mockResolvedValueOnce('U-FOUND')
      .mockResolvedValueOnce(null);

    const live = await service.syncSlackChannels('org-1', 'team-1', {
      groupId: 'grp-1',
      dryRun: false,
    });
    expect('groupId' in live && live.matchedCount).toBe(1);
    expect('groupId' in live && live.invitedCount).toBe(1);
    expect('groupId' in live && live.unmatchedEmails).toEqual(['missing@example.com']);
    expect(slackGateway.inviteUsersToChannel).toHaveBeenCalledWith('xoxb-1', 'C-DEFAULT', [
      'U-FOUND',
    ]);

    // Team-wide sync across all active groups
    vi.mocked(groupRepo.listByTeam).mockResolvedValue({
      items: [
        createGroup({ groupId: 'grp-1', status: 'active' }),
        createGroup({ groupId: 'grp-inactive', status: 'inactive' }),
      ],
    });
    const teamWide = await service.syncSlackChannels('org-1', 'team-1', { dryRun: true });
    expect('groupCount' in teamWide && teamWide.groupCount).toBe(1);
  });
});
