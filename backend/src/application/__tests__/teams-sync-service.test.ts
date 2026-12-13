import type { Athlete } from '../../domain/athlete.js';
import type { Group } from '../../domain/group.js';
import type { TeamMember } from '../../domain/team-member.js';
import type { TeamsSyncConfig } from '../../domain/teams-sync.js';
import { ValidationError } from '../../lib/errors.js';
import { trace } from '../../test-utils/trace.js';
import { TeamsSyncService } from '../teams-sync-service.js';

const fullConfig: TeamsSyncConfig = {
  enabled: true,
  tenantId: 'tenant-1',
  clientId: 'client-1',
  clientSecret: 'super-secret',
  teamId: 'ms-team-1',
  inviteMode: 'guardians_and_riders',
  webhooks: {
    announcements: 'https://hooks.test/ann',
    practices: 'https://hooks.test/prac',
    races: 'https://hooks.test/races',
    coaches: 'https://hooks.test/coaches',
  },
};

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '',
    dateOfBirth: null,
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    guardians: [{ name: 'Pat Rider', email: 'pat@example.com', phone: '', isPrimary: true }],
    notes: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    groupId: 'grp-1',
    teamId: 'team-1',
    organizationId: 'org-1',
    name: 'Group A',
    description: '',
    aliases: [],
    leaderCoachIds: ['c1', 'c2'],
    teamsChannelId: 'chan-a',
    teamsChannelName: 'Ride Group A',
    status: 'active',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTeamMember(overrides: Partial<TeamMember> = {}): TeamMember {
  return {
    teamMemberId: 'tm-1',
    teamId: 'team-1',
    organizationId: 'org-1',
    memberId: 'ath-1',
    memberType: 'athlete',
    status: 'active',
    joinedAt: '2027-01-01T00:00:00.000Z',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('TeamsSyncService', () => {
  const orgSecrets = {
    getTeamsConfig: vi.fn(),
    saveTeamsConfig: vi.fn(),
  };
  const teamsGateway = {
    postWebhookCard: vi.fn(),
    inviteGuest: vi.fn(),
    addTeamMember: vi.fn(),
    addChannelMember: vi.fn(),
    removeTeamMember: vi.fn(),
  };
  const logRepo = {
    create: vi.fn(),
    listByTeam: vi.fn(),
  };
  const athleteRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const groupRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByTeam: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const groupMemberRepo = {
    add: vi.fn(),
    getById: vi.fn(),
    getByGroupAndAthlete: vi.fn(),
    listByGroup: vi.fn(),
    listByAthlete: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };
  const teamMemberRepo = {
    add: vi.fn(),
    getById: vi.fn(),
    getByTeamAndMember: vi.fn(),
    listByTeam: vi.fn(),
    listByMember: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };

  let service: TeamsSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    logRepo.create.mockImplementation(async (log) => ({
      ...log,
      createdAt: '2027-01-01T00:00:00.000Z',
    }));
    teamMemberRepo.listByTeam.mockResolvedValue({
      items: [
        makeTeamMember({ memberId: 'ath-1' }),
        makeTeamMember({ memberId: 'ath-2' }),
        makeTeamMember({ memberId: 'ath-3' }),
        makeTeamMember({ memberId: 'ath-4' }),
        makeTeamMember({ memberId: 'ath-in', status: 'inactive' }),
        makeTeamMember({ memberId: 'ath-act' }),
      ],
    });
    service = new TeamsSyncService(
      orgSecrets,
      teamsGateway,
      logRepo,
      athleteRepo,
      groupRepo,
      groupMemberRepo,
      teamMemberRepo,
    );
  });

  it('returns default public config when unconfigured and masks clientSecret when set', async () => {
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(null);
    expect(await service.getPublicConfig('org-1')).toEqual({
      enabled: false,
      inviteMode: 'guardians_and_riders',
      webhooks: {},
      hasClientSecret: false,
    });

    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const pub = await service.getPublicConfig('org-1');
    expect(pub.hasClientSecret).toBe(true);
    expect((pub as Record<string, unknown>).clientSecret).toBeUndefined();
  });

  it('saves config while preserving existing clientSecret when omitted and cleaning empty URLs', async () => {
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const saved = await service.saveConfig('org-1', {
      enabled: true,
      tenantId: 'tenant-2',
      clientId: 'client-2',
      clientSecret: '',
      teamId: 'ms-team-2',
      inviteMode: 'riders_only',
      webhooks: { announcements: ' https://hooks.test/new ', practices: '' },
    });

    expect(saved.hasClientSecret).toBe(true);
    expect(orgSecrets.saveTeamsConfig).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        clientSecret: 'super-secret',
        webhooks: {
          announcements: 'https://hooks.test/new',
          practices: undefined,
          races: undefined,
          coaches: undefined,
        },
      }),
    );

    orgSecrets.getTeamsConfig.mockResolvedValueOnce(null);
    const savedNew = await service.saveConfig('org-1', {
      enabled: false,
      clientSecret: 'fresh-secret',
      inviteMode: 'guardians_only',
      webhooks: {},
    });
    expect(savedNew.hasClientSecret).toBe(true);
  });

  it('posts announcements and throws ValidationError if webhook missing or disabled', async () => {
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(null);
    await expect(
      service.postAnnouncement('org-1', 'team-1', {
        channel: 'announcements',
        title: 'Hi',
        body: 'Body',
        facts: [],
      }),
    ).rejects.toThrow(ValidationError);

    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const res = await service.postAnnouncement('org-1', 'team-1', {
      channel: 'announcements',
      title: 'Practice',
      body: 'Tonight at 5:30',
      facts: [{ title: 'Where', value: 'Trailhead' }],
    });
    expect(res.posted).toBe(true);
    expect(teamsGateway.postWebhookCard).toHaveBeenCalledWith(
      'https://hooks.test/ann',
      expect.objectContaining({ type: 'message' }),
    );
  });

  it('syncs roster in dryRun and live modes and enforces Two-Adult Rule guardrail', async () => {
    orgSecrets.getTeamsConfig.mockResolvedValueOnce({ ...fullConfig, enabled: false });
    await expect(
      service.syncTeamGuestsAndChannels('org-1', 'team-1', { dryRun: true }),
    ).rejects.toThrow(ValidationError);

    const athNew = makeAthlete({
      athleteId: 'ath-1',
      email: 'alex@example.com',
      guardians: [
        { name: 'Pat', email: 'pat@example.com', phone: '', isPrimary: true },
        { name: 'NoEmail', email: '', phone: '', isPrimary: false },
      ],
    });
    const athExisting = makeAthlete({
      athleteId: 'ath-2',
      firstName: 'Sam',
      teamsGuestUserId: 'existing-guest-2',
      guardians: [],
    });
    const athNoEmail = makeAthlete({
      athleteId: 'ath-3',
      email: '',
      guardians: [],
    });
    const athInactive = makeAthlete({ athleteId: 'ath-4', status: 'inactive' });

    const compliantGroup = makeGroup({
      groupId: 'g-ok',
      name: 'Group A',
      leaderCoachIds: ['c1', 'c2'],
      teamsChannelId: 'ch-a',
    });
    const unsafeGroup = makeGroup({
      groupId: 'g-warn',
      name: 'Group B',
      leaderCoachIds: ['c1'],
      teamsChannelId: 'ch-b',
    });
    const noChannelGroup = makeGroup({
      groupId: 'g-none',
      name: 'Group C',
      teamsChannelId: null,
    });

    athleteRepo.listByOrganization.mockResolvedValue({
      items: [athNew, athExisting, athNoEmail, athInactive],
    });
    groupRepo.listByTeam.mockResolvedValue({
      items: [compliantGroup, unsafeGroup, noChannelGroup],
    });
    groupMemberRepo.listByGroup.mockResolvedValue({
      items: [
        { groupMemberId: 'gm1', athleteId: 'ath-1', status: 'active' },
        { groupMemberId: 'gm2', athleteId: 'ath-2', status: 'active' },
        { groupMemberId: 'gm3', athleteId: 'ath-3', status: 'active' },
        { groupMemberId: 'gm4', athleteId: 'ath-1', status: 'inactive' },
      ],
    });

    // Dry run
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const dryReport = await service.syncTeamGuestsAndChannels('org-1', 'team-1', { dryRun: true });
    expect(dryReport.dryRun).toBe(true);
    expect(dryReport.guestsInvited).toBe(2); // ath-1 + Pat
    expect(dryReport.teamMembersAdded).toBe(3); // ath-1 + ath-2 + Pat
    expect(dryReport.channelMembersAdded).toBe(2); // ath-1 + ath-2 in g-ok
    expect(dryReport.skippedGroups).toHaveLength(1);
    expect(dryReport.skippedGroups[0].groupId).toBe('g-warn');
    expect(dryReport.log.status).toBe('warning');
    expect(teamsGateway.inviteGuest).not.toHaveBeenCalled();

    // Live run
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    teamsGateway.inviteGuest
      .mockResolvedValueOnce({ userId: 'guest-ath-1' })
      .mockResolvedValueOnce({ userId: 'guest-pat' });
    const liveReport = await service.syncTeamGuestsAndChannels('org-1', 'team-1', {
      dryRun: false,
    });
    expect(liveReport.dryRun).toBe(false);
    expect(teamsGateway.inviteGuest).toHaveBeenCalledTimes(2);
    expect(athleteRepo.update).toHaveBeenCalledWith('org-1', 'ath-1', {
      teamsGuestUserId: 'guest-ath-1',
    });
    expect(teamsGateway.addTeamMember).toHaveBeenCalledTimes(3);
    expect(teamsGateway.addChannelMember).toHaveBeenCalledWith(fullConfig, 'ch-a', 'guest-ath-1');
    expect(teamsGateway.addChannelMember).toHaveBeenCalledWith(
      fullConfig,
      'ch-a',
      'existing-guest-2',
    );
  });

  it('respects guardians_only and riders_only invite modes and logs success when no warnings', async () => {
    athleteRepo.listByOrganization.mockResolvedValue({
      items: [makeAthlete({ athleteId: 'ath-1' })],
    });
    groupRepo.listByTeam.mockResolvedValue({ items: [] });

    orgSecrets.getTeamsConfig.mockResolvedValueOnce({ ...fullConfig, inviteMode: 'guardians_only' });
    const gOnly = await service.syncTeamGuestsAndChannels('org-1', 'team-1', { dryRun: true });
    expect(gOnly.guestsInvited).toBe(1);
    expect(gOnly.log.status).toBe('success');

    orgSecrets.getTeamsConfig.mockResolvedValueOnce({ ...fullConfig, inviteMode: 'riders_only' });
    const rOnly = await service.syncTeamGuestsAndChannels('org-1', 'team-1', { dryRun: true });
    expect(rOnly.guestsInvited).toBe(1);
  });

  it('offboards inactive guests in dryRun and live modes', async () => {
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(null);
    await expect(
      service.offboardInactiveGuests('org-1', 'team-1', { dryRun: true }),
    ).rejects.toThrow(ValidationError);

    athleteRepo.listByOrganization.mockResolvedValue({
      items: [
        makeAthlete({ athleteId: 'ath-in', status: 'inactive', teamsGuestUserId: 'guest-old' }),
        makeAthlete({ athleteId: 'ath-act', status: 'active', teamsGuestUserId: 'guest-keep' }),
      ],
    });

    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const preview = await service.offboardInactiveGuests('org-1', 'team-1', { dryRun: true });
    expect(preview.candidateCount).toBe(1);
    expect(preview.removedCount).toBe(0);
    expect(teamsGateway.removeTeamMember).not.toHaveBeenCalled();

    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const live = await service.offboardInactiveGuests('org-1', 'team-1', { dryRun: false });
    expect(live.removedCount).toBe(1);
    expect(teamsGateway.removeTeamMember).toHaveBeenCalledWith(fullConfig, 'guest-old');
    expect(athleteRepo.update).toHaveBeenCalledWith('org-1', 'ath-in', { teamsGuestUserId: '' });
  });

  it('lists logs by team', async () => {
    logRepo.listByTeam.mockResolvedValueOnce({ items: [], cursor: undefined });
    const res = await service.listLogs('org-1', 'team-1', { limit: 10 });
    expect(res.items).toEqual([]);
    expect(logRepo.listByTeam).toHaveBeenCalledWith('org-1', 'team-1', { limit: 10 });
  });

  it('handles EventBridge domain events (practice, weather, attendance, ride-group)', async () => {
    // Missing org/team
    expect(await service.handleDomainEvent('PracticePublished', {})).toEqual({ handled: false });

    // Disabled config
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(null);
    expect(
      await service.handleDomainEvent('PracticePublished', {
        organizationId: 'org-1',
        teamId: 'team-1',
      }),
    ).toEqual({ handled: false });

    // PracticePublished missing webhook
    orgSecrets.getTeamsConfig.mockResolvedValueOnce({ ...fullConfig, webhooks: {} });
    expect(
      await service.handleDomainEvent('PracticePublished', {
        organizationId: 'org-1',
        teamId: 'team-1',
      }),
    ).toEqual({ handled: false });

    // PracticePublished success
    orgSecrets.getTeamsConfig.mockResolvedValue(fullConfig);
    expect(
      await service.handleDomainEvent('PracticePublished', {
        organizationId: 'org-1',
        teamId: 'team-1',
        title: 'Tuesday Ride',
        startsAt: '2027-06-01T17:30:00Z',
        locationName: 'Eagle Mtn',
        weatherStatus: 'scheduled',
      }),
    ).toEqual({ handled: true, action: 'webhook_post' });

    // WeatherAlertIssued missing webhook then success
    orgSecrets.getTeamsConfig.mockResolvedValueOnce({ ...fullConfig, webhooks: {} });
    expect(
      await service.handleDomainEvent('WeatherAlertIssued', {
        organizationId: 'org-1',
        teamId: 'team-1',
      }),
    ).toEqual({ handled: false });

    orgSecrets.getTeamsConfig.mockResolvedValue(fullConfig);
    expect(
      await service.handleDomainEvent('WeatherAlertIssued', {
        organizationId: 'org-1',
        teamId: 'team-1',
        title: 'Tuesday Ride',
        weatherStatus: 'cancelled',
        weatherNote: '',
      }),
    ).toEqual({ handled: true, action: 'webhook_post' });

    // AttendanceSynced missing webhook then success
    orgSecrets.getTeamsConfig.mockResolvedValueOnce({ ...fullConfig, webhooks: {} });
    expect(
      await service.handleDomainEvent('AttendanceSynced', {
        organizationId: 'org-1',
        teamId: 'team-1',
      }),
    ).toEqual({ handled: false });

    orgSecrets.getTeamsConfig.mockResolvedValue(fullConfig);
    expect(
      await service.handleDomainEvent('AttendanceSynced', {
        organizationId: 'org-1',
        teamId: 'team-1',
        eventId: 'ev-1',
        synced: 12,
        skipped: 1,
      }),
    ).toEqual({ handled: true, action: 'webhook_post' });

    // WeeklySummaryGenerated missing webhook then success
    orgSecrets.getTeamsConfig.mockResolvedValueOnce({ ...fullConfig, webhooks: {} });
    expect(
      await service.handleDomainEvent('WeeklySummaryGenerated', {
        organizationId: 'org-1',
        teamId: 'team-1',
      }),
    ).toEqual({ handled: false });

    orgSecrets.getTeamsConfig.mockResolvedValue(fullConfig);
    expect(
      await service.handleDomainEvent('WeeklySummaryGenerated', {
        organizationId: 'org-1',
        teamId: 'team-1',
        connectedRiders: 5,
        totalMiles7d: 42.5,
        totalElevationFeet7d: 3100,
        totalMiles30d: 180.2,
        topRiders: 'Alex Rider (14.2 mi)',
      }),
    ).toEqual({ handled: true, action: 'webhook_post' });

    // Enriched WeeklySummaryGenerated with teamName, watchlist, and upcoming practices
    expect(
      await service.handleDomainEvent('WeeklySummaryGenerated', {
        organizationId: 'org-1',
        teamId: 'team-1',
        teamName: 'Varsity MTB',
        connectedRiders: 5,
        totalMiles7d: 42.5,
        totalElevationFeet7d: 3100,
        totalMiles30d: 180.2,
        topRiders: 'Alex Rider (14.2 mi)',
        flaggedWatchlistCount: 1,
        flaggedWatchlistSummary: 'Alex Rider (overtraining risk)',
        upcomingPracticesSummary: '2 event(s) — Next: Tuesday Ride (2026-12-15)',
      }),
    ).toEqual({ handled: true, action: 'webhook_post' });

    // RideGroupPlacementChanged missing ids / no channel / two-adult skip / success
    expect(
      await service.handleDomainEvent('RideGroupPlacementChanged', {
        organizationId: 'org-1',
        teamId: 'team-1',
        toGroupId: null,
        athleteId: 'ath-1',
      }),
    ).toEqual({ handled: false });

    groupRepo.getById.mockResolvedValueOnce(makeGroup({ teamsChannelId: null }));
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ teamsGuestUserId: 'g-1' }));
    expect(
      await service.handleDomainEvent('RideGroupPlacementChanged', {
        organizationId: 'org-1',
        teamId: 'team-1',
        toGroupId: 'grp-1',
        athleteId: 'ath-1',
      }),
    ).toEqual({ handled: false });

    groupRepo.getById.mockResolvedValueOnce(makeGroup({ leaderCoachIds: ['c1'] }));
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ teamsGuestUserId: 'g-1' }));
    expect(
      await service.handleDomainEvent('RideGroupPlacementChanged', {
        organizationId: 'org-1',
        teamId: 'team-1',
        toGroupId: 'grp-1',
        athleteId: 'ath-1',
      }),
    ).toEqual({ handled: true, action: 'channel_sync_skipped' });

    groupRepo.getById.mockResolvedValueOnce(makeGroup({ leaderCoachIds: ['c1', 'c2'] }));
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ teamsGuestUserId: 'g-1' }));
    expect(
      await service.handleDomainEvent('RideGroupPlacementChanged', {
        organizationId: 'org-1',
        teamId: 'team-1',
        toGroupId: 'grp-1',
        athleteId: 'ath-1',
      }),
    ).toEqual({ handled: true, action: 'channel_sync' });
    expect(teamsGateway.addChannelMember).toHaveBeenCalledWith(fullConfig, 'chan-a', 'g-1');

    // Unknown event
    expect(
      await service.handleDomainEvent('SomeOtherEvent', {
        organizationId: 'org-1',
        teamId: 'team-1',
      }),
    ).toEqual({ handled: false });
  });

  it('intersects athlete sync, offboarding, and channel updates strictly with TeamMemberRepository for the requested team', async () => {
    trace("FR-017-AC-4");
    const athA = makeAthlete({ athleteId: 'ath-a', firstName: 'Alice', email: 'alice@a.test', guardians: [] });
    const athB = makeAthlete({ athleteId: 'ath-b', firstName: 'Bob', email: 'bob@b.test', guardians: [] });
    const athInactiveA = makeAthlete({
      athleteId: 'ath-in-a',
      status: 'inactive',
      teamsGuestUserId: 'guest-a',
    });
    const athInactiveB = makeAthlete({
      athleteId: 'ath-in-b',
      status: 'inactive',
      teamsGuestUserId: 'guest-b',
    });

    athleteRepo.listByOrganization.mockResolvedValue({
      items: [athA, athB, athInactiveA, athInactiveB],
    });
    groupRepo.listByTeam.mockResolvedValue({ items: [] });

    // Paginated TeamMember list for team-a only contains ath-a (active) and ath-in-a (inactive)
    teamMemberRepo.listByTeam
      .mockResolvedValueOnce({
        items: [makeTeamMember({ teamId: 'team-a', memberId: 'ath-a', status: 'active' })],
        cursor: 'next-page',
      })
      .mockResolvedValueOnce({
        items: [makeTeamMember({ teamId: 'team-a', memberId: 'ath-in-a', status: 'inactive' })],
        cursor: undefined,
      });

    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const syncReport = await service.syncTeamGuestsAndChannels('org-1', 'team-a', { dryRun: true });
    expect(syncReport.guestsInvited).toBe(1); // Only Alice, never Bob (team-b)
    expect(syncReport.teamMembersAdded).toBe(1);

    // Offboard on team-a must ONLY target ath-in-a, never ath-in-b (team-b)
    teamMemberRepo.listByTeam.mockResolvedValueOnce({
      items: [makeTeamMember({ teamId: 'team-a', memberId: 'ath-in-a', status: 'inactive' })],
    });
    orgSecrets.getTeamsConfig.mockResolvedValueOnce(fullConfig);
    const offboardReport = await service.offboardInactiveGuests('org-1', 'team-a', { dryRun: true });
    expect(offboardReport.candidateCount).toBe(1);
    expect(offboardReport.athletes.map((a) => a.athleteId)).toEqual(['ath-in-a']);

    // RideGroupPlacementChanged ignores group belonging to another team or non-member athlete
    orgSecrets.getTeamsConfig.mockResolvedValue(fullConfig);
    groupRepo.getById.mockResolvedValueOnce(makeGroup({ teamId: 'team-b', leaderCoachIds: ['c1', 'c2'] }));
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ athleteId: 'ath-a', teamsGuestUserId: 'g-a' }));
    teamMemberRepo.listByTeam.mockResolvedValueOnce({
      items: [makeTeamMember({ teamId: 'team-a', memberId: 'ath-a', status: 'active' })],
    });
    expect(
      await service.handleDomainEvent('RideGroupPlacementChanged', {
        organizationId: 'org-1',
        teamId: 'team-a',
        toGroupId: 'grp-b',
        athleteId: 'ath-a',
      }),
    ).toEqual({ handled: false });
  });
});
