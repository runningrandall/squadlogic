import { describe, expect, it, vi } from 'vitest';
import { AthleteTrainingService } from '../athlete-training-service.js';
import { AttendanceService } from '../attendance-service.js';
import { ChallengeCompletionService } from '../challenge-completion-service.js';
import { IncidentService } from '../incident-service.js';
import { IntegrationsHubService } from '../integrations-hub-service.js';
import { PracticePlanningService } from '../practice-planning-service.js';
import { RaceResultService } from '../race-result-service.js';
import { RideGroupBoardService } from '../ride-group-board-service.js';
import { SetupChecklistService } from '../setup-checklist-service.js';
import type { Athlete } from '../../domain/athlete.js';
import type { Coach } from '../../domain/coach.js';
import type { TeamMember } from '../../domain/team-member.js';
import { NotFoundError } from '../../lib/errors.js';
import type { TeamMemberRepository } from '../../ports/team-member-repository.js';
import { trace } from '../../test-utils/trace.js';

function makeAthlete(id: string, firstName: string, email: string): Athlete {
  return {
    athleteId: id,
    organizationId: 'org-1',
    firstName,
    lastName: 'Rider',
    email,
    phone: '555-0100',
    dateOfBirth: '2011-04-01',
    grade: 9,
    positions: [],
    jerseyNumber: null,
    status: 'active',
    pitzoneStatus: 'verified',
    emergencyContactName: `${firstName} Parent`,
    emergencyContactPhone: '555-0199',
    guardians: [{ name: `${firstName} Guardian`, email: `${id}.guardian@example.com`, phone: '555-0199', isPrimary: true }],
    allergies: id === 'ath-b' ? 'Peanuts (Team B secret)' : null,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeCoach(id: string, firstName: string, email: string): Coach {
  return {
    coachId: id,
    organizationId: 'org-1',
    firstName,
    lastName: 'Coach',
    email,
    phone: '555-0200',
    roleType: 'head_coach',
    nicaLicenseLevel: '2',
    certifications: [],
    specialties: [],
    status: 'active',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeMembership(teamId: string, memberId: string, memberType: 'athlete' | 'coach', status: 'active' | 'inactive' = 'active'): TeamMember {
  return {
    teamMemberId: `tm-${teamId}-${memberId}`,
    teamId,
    organizationId: 'org-1',
    memberId,
    memberType,
    role: memberType === 'athlete' ? 'player' : 'head_coach',
    jerseyNumber: null,
    status,
    joinedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function createTeamMemberRepo(rows: TeamMember[]): TeamMemberRepository {
  return {
    add: vi.fn(),
    getById: vi.fn(),
    getByTeamAndMember: vi.fn(),
    listByTeam: vi.fn(async (orgId: string, teamId: string) => ({
      items: rows.filter((r) => r.organizationId === orgId && r.teamId === teamId),
    })),
    listByMember: vi.fn(async (orgId: string, memberId: string) => ({
      items: rows.filter((r) => r.organizationId === orgId && r.memberId === memberId),
    })),
    update: vi.fn(),
    remove: vi.fn(),
  };
}

describe('Team-scoped services listByTeam isolation (FR-017-AC-4)', () => {
  const athA = makeAthlete('ath-a', 'Alice', 'alice@example.com');
  const athB = makeAthlete('ath-b', 'Bob', 'bob@example.com');
  const coachA = makeCoach('coach-a', 'Cara', 'cara@example.com');
  const coachB = makeCoach('coach-b', 'Dan', 'dan@example.com');

  const memberships: TeamMember[] = [
    makeMembership('team-a', 'ath-a', 'athlete', 'active'),
    makeMembership('team-a', 'coach-a', 'coach', 'active'),
    makeMembership('team-b', 'ath-b', 'athlete', 'active'),
    makeMembership('team-b', 'coach-b', 'coach', 'active'),
    // Inactive team-a row for ath-b must NOT include ath-b on team-a
    makeMembership('team-a', 'ath-b', 'athlete', 'inactive'),
  ];

  it('AttendanceService.getTrailheadPack returns zero team-b medical cards for team-a event and exposes getEvent', async () => {
    trace("FR-017-AC-4");
    const eventRepo = {
      getById: vi.fn(async (_orgId: string, eventId: string) =>
        eventId === 'ev-a'
          ? {
              eventId: 'ev-a',
              organizationId: 'org-1',
              teamId: 'team-a',
              title: 'Practice A',
              type: 'practice',
              startsAt: '2026-09-01T23:00:00.000Z',
              endsAt: '2026-09-02T00:30:00.000Z',
              locationName: 'Trailhead',
              weatherStatus: 'scheduled',
              trailSyncBooked: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            }
          : null,
      ),
    };
    const service = new AttendanceService(
      { listByEvent: vi.fn().mockResolvedValue({ items: [] }) } as never,
      eventRepo as never,
      { listByTeam: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByGroup: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      { publish: vi.fn() },
      createTeamMemberRepo(memberships),
    );

    const event = await service.getEvent('org-1', 'ev-a');
    expect(event.teamId).toBe('team-a');
    await expect(service.getEvent('org-1', 'missing')).rejects.toThrow(NotFoundError);

    const pack = await service.getTrailheadPack('org-1', 'ev-a');
    expect(pack.riders.map((r) => r.athleteId)).toEqual(['ath-a']);
  });

  it('AthleteTrainingService.getTeamWatchlist excludes team-b-only athletes', async () => {
    trace("FR-017-AC-4");
    const service = new AthleteTrainingService(
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      { listByTeam: vi.fn().mockResolvedValue({ items: [] }) } as never,
      {} as never,
      {} as never,
      undefined,
      createTeamMemberRepo(memberships),
    );

    const watchlist = await service.getTeamWatchlist('org-1', 'team-a', {
      seasonStart: '2026-01-01',
      seasonEnd: '2026-12-31',
    });
    expect(watchlist.riders.map((r) => r.athleteId)).toEqual(['ath-a']);
  });

  it('RideGroupBoardService.getBoard excludes team-b athletes & coaches and guards cross-team updateGroupLeaders', async () => {
    trace("FR-017-AC-4");
    const groupRepo = {
      listByTeam: vi.fn().mockResolvedValue({ items: [] }),
      getById: vi.fn().mockResolvedValue({ groupId: 'grp-b', teamId: 'team-b', organizationId: 'org-1' }),
      update: vi.fn(),
    };
    const service = new RideGroupBoardService(
      groupRepo as never,
      { listByGroup: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [coachA, coachB] }) } as never,
      { listByTeam: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByTeam: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { publish: vi.fn() },
      undefined,
      undefined,
      createTeamMemberRepo(memberships),
    );

    const board = await service.getBoard('org-1', 'team-a');
    expect(board.unassignedAthletes.map((a) => a.athleteId)).toEqual(['ath-a']);
    expect(board.availableCoaches.map((c) => c.coachId)).toEqual(['coach-a']);

    await expect(
      service.updateGroupLeaders('org-1', 'grp-b', { leaderCoachIds: ['coach-a'] }, 'team-a'),
    ).rejects.toThrow(NotFoundError);
  });

  it('PracticePlanningService streaks and turnout forecast exclude team-b-only athletes and expose getEvent', async () => {
    trace("FR-017-AC-4");
    const eventRepo = {
      getById: vi.fn(async (_orgId: string, eventId: string) =>
        eventId === 'ev-a' ? { eventId: 'ev-a', teamId: 'team-a' } : null,
      ),
      listByTeam: vi.fn().mockResolvedValue({ items: [] }),
    };
    const service = new PracticePlanningService(
      {} as never,
      eventRepo as never,
      { listByEvent: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByTeam: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByGroup: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      undefined,
      createTeamMemberRepo(memberships),
    );

    expect((await service.getEvent('org-1', 'ev-a')).teamId).toBe('team-a');
    await expect(service.getEvent('org-1', 'missing')).rejects.toThrow(NotFoundError);

    const streaks = await service.getTeamAttendanceStreaks('org-1', 'team-a');
    expect(streaks.riders.map((r) => r.athleteId)).toEqual(['ath-a']);

    const forecast = await service.getTeamTurnoutForecast('org-1', 'team-a', 14);
    expect(forecast.activeRosterSize).toBe(1);
  });

  it('IntegrationsHubService never emails or Slack-syncs team-b-only athletes or coaches', async () => {
    trace("FR-017-AC-4");
    const emailGateway = {
      sendUrgentEmail: vi.fn().mockResolvedValue({ recipientCount: 1, batchCount: 1, messageIds: ['m1'] }),
    };
    const service = new IntegrationsHubService(
      {
        getTeamsConfig: vi.fn().mockResolvedValue(null),
        getTeamIntegrationsConfig: vi.fn().mockResolvedValue({
          slack: { enabled: true, botToken: 'xoxb', defaultChannelId: 'C1' },
          sesEmail: { enabled: true, senderEmail: 'alerts@example.com', audienceMode: 'coaches_only' },
        }),
        saveTeamIntegrationsConfig: vi.fn(),
      },
      { postWebhookCard: vi.fn() },
      { postWebhookMessage: vi.fn(), lookupUserIdByEmail: vi.fn(), inviteUsersToChannel: vi.fn() },
      emailGateway,
      { create: vi.fn(async (x) => x as never), listByTeam: vi.fn() },
      createTeamMemberRepo(memberships),
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [coachA, coachB] }) } as never,
      {
        getById: vi.fn().mockResolvedValue({
          groupId: 'grp-a',
          teamId: 'team-a',
          name: 'Varsity A',
          leaderCoachIds: ['coach-a', 'coach-a2'],
          status: 'active',
        }),
        listByTeam: vi.fn(),
      } as never,
      {
        listByGroup: vi.fn().mockResolvedValue({
          items: [
            { groupMemberId: 'gm-1', groupId: 'grp-a', athleteId: 'ath-a', status: 'active' },
            { groupMemberId: 'gm-2', groupId: 'grp-a', athleteId: 'ath-b', status: 'active' },
          ],
        }),
      } as never,
    );

    // Empty team coach roster must NOT email team-b coaches
    const emptyTeamService = new IntegrationsHubService(
      {
        getTeamsConfig: vi.fn().mockResolvedValue(null),
        getTeamIntegrationsConfig: vi.fn().mockResolvedValue({
          sesEmail: { enabled: true, senderEmail: 'alerts@example.com', audienceMode: 'coaches_only' },
        }),
        saveTeamIntegrationsConfig: vi.fn(),
      },
      { postWebhookCard: vi.fn() },
      { postWebhookMessage: vi.fn(), lookupUserIdByEmail: vi.fn(), inviteUsersToChannel: vi.fn() },
      emailGateway,
      { create: vi.fn(async (x) => x as never), listByTeam: vi.fn() },
      createTeamMemberRepo([]),
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [coachA, coachB] }) } as never,
      { getById: vi.fn(), listByTeam: vi.fn() } as never,
      { listByGroup: vi.fn() } as never,
    );
    await expect(
      emptyTeamService.dispatchAnnouncement('org-1', 'team-empty', {
        channel: 'coaches',
        title: 'Coach Notice',
        message: 'Check-in',
        urgentEmail: true,
        facts: [],
      }),
    ).rejects.toThrow('No enabled integration channel is configured');

    // Slack sync for grp-a ignores ath-b even if stale GroupMember row exists
    const slackReport = await service.syncSlackRideGroupChannel('org-1', 'team-a', 'grp-a', {
      dryRun: true,
    });
    expect(slackReport.eligibleCount).toBe(1);
  });

  it('RaceResultService.importResultsCsv matches only active team-a athletes', async () => {
    trace("FR-017-AC-4");
    const raceResultRepo = {
      upsert: vi.fn(async (input) => input),
    };
    const service = new RaceResultService(
      raceResultRepo as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      {} as never,
      createTeamMemberRepo(memberships),
    );

    const report = await service.importResultsCsv('org-1', 'team-a', {
      raceId: 'r1',
      raceName: 'Race 1',
      raceDate: '2026-09-12',
      seasonYear: 2026,
      seriesStage: 'region_1',
      csvText: 'athleteName,category\nAlice Rider,JV Girls\nBob Rider,JV Boys',
    });

    expect(report.imported).toBe(1);
    expect(report.results.map((r) => r.athleteId)).toEqual(['ath-a']);
    expect(report.unmatchedRows).toHaveLength(1);
    expect(report.unmatchedRows[0]?.athleteName).toBe('Bob Rider');
  });

  it('SetupChecklistService.getTeamChecklist counts only team-a active coaches and athletes', async () => {
    trace("FR-017-AC-4");
    const service = new SetupChecklistService(
      { getById: vi.fn().mockResolvedValue({ teamId: 'team-a', name: 'Team Alpha' }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [coachA, coachB] }) } as never,
      { listByOrganization: vi.fn().mockResolvedValue([]) } as never,
      { listByOrganization: vi.fn().mockResolvedValue({ items: [athA, athB] }) } as never,
      { listByTeam: vi.fn().mockResolvedValue({ items: [] }) } as never,
      { listByTeam: vi.fn().mockResolvedValue({ items: [] }) } as never,
      {
        getTeamsConfig: vi.fn().mockResolvedValue(null),
        getStravaConfig: vi.fn().mockResolvedValue(null),
      } as never,
      createTeamMemberRepo(memberships),
    );

    const checklist = await service.getTeamChecklist('org-1', 'team-a');
    expect(checklist.steps.find((s) => s.id === 'coaches_invited')?.metricSummary).toContain('1 active coach');
    expect(checklist.steps.find((s) => s.id === 'roster_imported')?.metricSummary).toContain('1 active athlete');
  });

  it('IncidentService.getIncident and ChallengeCompletionService.getCompletion resolve or throw NotFoundError', async () => {
    const incidentService = new IncidentService(
      {
        getById: vi.fn(async (_orgId: string, id: string) =>
          id === 'inc-1' ? { incidentId: 'inc-1', teamId: 'team-a' } : null,
        ),
      } as never,
      { publish: vi.fn() },
    );
    expect((await incidentService.getIncident('org-1', 'inc-1')).teamId).toBe('team-a');
    await expect(incidentService.getIncident('org-1', 'missing')).rejects.toThrow(NotFoundError);

    const completionService = new ChallengeCompletionService(
      {
        getById: vi.fn(async (_orgId: string, id: string) =>
          id === 'comp-1' ? { completionId: 'comp-1', teamId: 'team-a' } : null,
        ),
      } as never,
      { publish: vi.fn() },
    );
    expect((await completionService.getCompletion('org-1', 'comp-1')).teamId).toBe('team-a');
    await expect(completionService.getCompletion('org-1', 'missing')).rejects.toThrow(NotFoundError);
  });
});
