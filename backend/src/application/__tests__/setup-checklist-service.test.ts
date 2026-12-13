import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SetupChecklistService } from '../setup-checklist-service.js';
import { TeamSetupChecklistResponseSchema } from '../../domain/setup-checklist.js';
import type { Athlete } from '../../domain/athlete.js';
import type { Coach } from '../../domain/coach.js';
import type { Group } from '../../domain/group.js';
import type { Invitation } from '../../domain/invitation.js';
import type { PracticeEvent } from '../../domain/practice-event.js';
import type { Team } from '../../domain/team.js';
import { NotFoundError } from '../../lib/errors.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { CoachRepository } from '../../ports/coach-repository.js';
import type { GroupRepository } from '../../ports/group-repository.js';
import type { InvitationRepository } from '../../ports/invitation-repository.js';
import type { OrgSecretsPort } from '../../ports/org-secrets-port.js';
import type { PracticeEventRepository } from '../../ports/practice-event-repository.js';
import type { TeamRepository } from '../../ports/team-repository.js';

const NOW = new Date('2027-04-15T12:00:00.000Z');
const FUTURE = '2027-05-01T12:00:00.000Z';
const PAST = '2027-04-01T12:00:00.000Z';

const baseTeam: Team = {
  teamId: 'team-1',
  organizationId: 'org-1',
  name: 'Lehi High Pioneers',
  sport: 'Mountain Biking',
  season: '2027',
  description: '',
  maxRosterSize: null,
  status: 'active',
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
};

function makeCoach(overrides: Partial<Coach> = {}): Coach {
  return {
    coachId: 'coach-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '',
    certifications: [],
    specialties: [],
    status: 'active',
    notes: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeInvitation(overrides: Partial<Invitation> = {}): Invitation {
  return {
    invitationId: 'inv-1',
    organizationId: 'org-1',
    organizationName: 'Lehi MTB',
    teamId: 'team-1',
    teamName: 'Lehi High Pioneers',
    code: 'ABCD-2345',
    role: 'RideLeader',
    status: 'pending',
    maxUses: 1,
    useCount: 0,
    invitedByUserId: 'user-1',
    expiresAt: FUTURE,
    createdAt: '2027-04-10T00:00:00.000Z',
    updatedAt: '2027-04-10T00:00:00.000Z',
    ...overrides,
  };
}

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Sam',
    lastName: 'Trail',
    email: 'sam@example.com',
    phone: '',
    dateOfBirth: '2012-06-01',
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: 'Parent',
    emergencyContactPhone: '555-0100',
    pitzoneStatus: 'pending',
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
    name: 'Varsity',
    description: '',
    aliases: [],
    leaderCoachIds: ['coach-1', 'coach-2'],
    status: 'active',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makePracticeEvent(
  overrides: Partial<PracticeEvent> = {},
): PracticeEvent {
  return {
    eventId: 'evt-1',
    organizationId: 'org-1',
    teamId: 'team-1',
    type: 'practice',
    title: 'Tuesday Trail Practice',
    startsAt: '2027-04-20T17:00:00.000Z',
    endsAt: '2027-04-20T19:00:00.000Z',
    locationName: 'Corner Canyon',
    trailSyncBooked: false,
    weatherStatus: 'scheduled',
    createdAt: '2027-04-10T00:00:00.000Z',
    updatedAt: '2027-04-10T00:00:00.000Z',
    ...overrides,
  };
}

describe('SetupChecklistService', () => {
  let teamRepo: { getById: ReturnType<typeof vi.fn> };
  let coachRepo: { listByOrganization: ReturnType<typeof vi.fn> };
  let invitationRepo: { listByOrganization: ReturnType<typeof vi.fn> };
  let athleteRepo: { listByOrganization: ReturnType<typeof vi.fn> };
  let groupRepo: { listByTeam: ReturnType<typeof vi.fn> };
  let practiceEventRepo: { listByTeam: ReturnType<typeof vi.fn> };
  let orgSecretsPort: {
    getTeamsConfig: ReturnType<typeof vi.fn>;
    getStravaConfig: ReturnType<typeof vi.fn>;
  };
  let service: SetupChecklistService;

  beforeEach(() => {
    teamRepo = { getById: vi.fn().mockResolvedValue(baseTeam) };
    coachRepo = {
      listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
    };
    invitationRepo = { listByOrganization: vi.fn().mockResolvedValue([]) };
    athleteRepo = {
      listByOrganization: vi.fn().mockResolvedValue({ items: [] }),
    };
    groupRepo = { listByTeam: vi.fn().mockResolvedValue({ items: [] }) };
    practiceEventRepo = {
      listByTeam: vi.fn().mockResolvedValue({ items: [] }),
    };
    orgSecretsPort = {
      getTeamsConfig: vi.fn().mockResolvedValue(null),
      getStravaConfig: vi.fn().mockResolvedValue(null),
    };

    service = new SetupChecklistService(
      teamRepo as unknown as TeamRepository,
      coachRepo as unknown as CoachRepository,
      invitationRepo as unknown as InvitationRepository,
      athleteRepo as unknown as AthleteRepository,
      groupRepo as unknown as GroupRepository,
      practiceEventRepo as unknown as PracticeEventRepository,
      orgSecretsPort as unknown as OrgSecretsPort,
    );
  });

  it('throws NotFoundError when team does not exist in organization', async () => {
    teamRepo.getById.mockResolvedValue(null);

    await expect(
      service.getTeamChecklist('org-1', 'missing-team', NOW),
    ).rejects.toThrow(NotFoundError);
  });

  it('computes an empty brand-new team checklist with Two-Adult Rule reminder', async () => {
    const result = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const parsed = TeamSetupChecklistResponseSchema.parse(result);

    expect(parsed.teamId).toBe('team-1');
    expect(parsed.teamName).toBe('Lehi High Pioneers');
    expect(parsed.completedRequiredCount).toBe(0);
    expect(parsed.totalRequiredCount).toBe(5);
    expect(parsed.completedOptionalCount).toBe(0);
    expect(parsed.totalOptionalCount).toBe(1);
    expect(parsed.percentComplete).toBe(0);
    expect(parsed.isComplete).toBe(false);
    expect(parsed.estimatedMinutesRemaining).toBe(5);

    const byId = Object.fromEntries(parsed.steps.map((s) => [s.id, s]));
    expect(byId.coaches_invited.completed).toBe(false);
    expect(byId.coaches_invited.warning).toMatch(/Two-Adult Rule/i);
    expect(byId.coaches_invited.href).toBe('/teams/team-1/coaches');
    expect(byId.coaches_invited.metricSummary).toBe('0 active coaches');

    expect(byId.roster_imported.completed).toBe(false);
    expect(byId.roster_imported.href).toBe('/teams/team-1/roster');
    expect(byId.roster_imported.metricSummary).toBe('0 active athletes');

    expect(byId.ride_groups_ready.completed).toBe(false);
    expect(byId.ride_groups_ready.href).toBe('/teams/team-1/ride-groups');
    expect(byId.ride_groups_ready.warning).toBeUndefined();

    expect(byId.first_practice_scheduled.completed).toBe(false);
    expect(byId.first_practice_scheduled.href).toBe('/teams/team-1/schedule');

    expect(byId.comms_connected.completed).toBe(false);
    expect(byId.comms_connected.href).toBe('/teams/team-1/communications');

    expect(byId.strava_configured.completed).toBe(false);
    expect(byId.strava_configured.optional).toBe(true);
    expect(byId.strava_configured.href).toBe('/teams/team-1/strava');
  });

  it('counts pending valid staff invitations toward coaches_invited and filters invalid ones', async () => {
    coachRepo.listByOrganization.mockResolvedValue({
      items: [
        makeCoach({ coachId: 'c1', status: 'active' }),
        makeCoach({ coachId: 'c2', status: 'inactive' }),
      ],
    });
    invitationRepo.listByOrganization.mockResolvedValue([
      makeInvitation({ invitationId: 'valid-team', teamId: 'team-1', role: 'RideLeader' }),
      makeInvitation({ invitationId: 'valid-org', teamId: undefined, role: 'TeamAdmin' }),
      makeInvitation({
        invitationId: 'valid-multi-team',
        teamId: undefined,
        role: 'RideLeader',
        teamAssignments: [
          { teamId: 'team-2', teamName: 'Team Two', role: 'TeamUser' },
          { teamId: 'team-1', teamName: 'Lehi High Pioneers', role: 'RideLeader' },
        ],
      }),
      makeInvitation({
        invitationId: 'valid-org-role',
        teamId: undefined,
        orgRole: 'OrgManager',
        role: 'OrgManager',
        teamAssignments: [],
      }),
      makeInvitation({
        invitationId: 'other-multi-team',
        teamId: undefined,
        role: 'RideLeader',
        teamAssignments: [
          { teamId: 'team-2', teamName: 'Team Two', role: 'RideLeader' },
        ],
      }),
      makeInvitation({ invitationId: 'expired', expiresAt: PAST }),
      makeInvitation({ invitationId: 'revoked', status: 'revoked' }),
      makeInvitation({ invitationId: 'maxed', useCount: 1, maxUses: 1 }),
      makeInvitation({ invitationId: 'athlete', role: 'Athlete' }),
      makeInvitation({ invitationId: 'other-team', teamId: 'team-2' }),
    ]);

    const result = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const step = result.steps.find((s) => s.id === 'coaches_invited')!;

    expect(step.completed).toBe(true);
    expect(step.warning).toBeUndefined();
    expect(step.ctaLabel).toBe('Manage Coaches');
    expect(step.metricSummary).toBe('1 active coach · 4 pending invites');
  });

  it('flags understaffed ride groups with a Two-Adult Rule warning', async () => {
    groupRepo.listByTeam.mockResolvedValue({
      items: [
        makeGroup({ groupId: 'g1', name: 'Varsity', leaderCoachIds: ['c1', 'c2'] }),
        makeGroup({ groupId: 'g2', name: 'Devo', leaderCoachIds: ['c1'] }),
        makeGroup({ groupId: 'g3', name: 'Middle School', leaderCoachIds: undefined }),
        makeGroup({ groupId: 'g4', name: 'Archived', status: 'inactive', leaderCoachIds: [] }),
      ],
    });

    const result = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const step = result.steps.find((s) => s.id === 'ride_groups_ready')!;

    expect(step.completed).toBe(false);
    expect(step.metricSummary).toBe('3 ride groups · 1/3 meet Two-Adult Rule');
    expect(step.warning).toContain('Two-Adult Rule');
    expect(step.warning).toContain('2 ride groups need at least 2 assigned leaders');
    expect(step.warning).toContain('Devo, Middle School');
  });

  it('uses singular warning phrasing when exactly one ride group is understaffed', async () => {
    groupRepo.listByTeam.mockResolvedValue({
      items: [makeGroup({ groupId: 'g1', name: 'Devo', leaderCoachIds: ['c1'] })],
    });

    const result = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const step = result.steps.find((s) => s.id === 'ride_groups_ready')!;

    expect(step.completed).toBe(false);
    expect(step.metricSummary).toBe('1 ride group · 0/1 meet Two-Adult Rule');
    expect(step.warning).toContain('1 ride group needs at least 2 assigned leaders (Devo)');
  });

  it('respects per-group minLeaders above 2 and clamps legacy minLeaders < 2 to 2', async () => {
    groupRepo.listByTeam.mockResolvedValue({
      items: [
        makeGroup({ groupId: 'g1', name: 'Varsity', minLeaders: 3, leaderCoachIds: ['c1', 'c2'] }),
        makeGroup({ groupId: 'g2', name: 'Legacy', minLeaders: 1, leaderCoachIds: ['c1'] }),
      ],
    });

    const result = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const step = result.steps.find((s) => s.id === 'ride_groups_ready')!;

    expect(step.completed).toBe(false);
    expect(step.metricSummary).toBe('2 ride groups · 0/2 meet Two-Adult Rule');
    expect(step.warning).toContain('2 ride groups need at least 3 assigned leaders (Varsity, Legacy)');
  });

  it('handles Teams config combinations (disabled, empty enabled, webhook-only, graph-only, both)', async () => {
    // Enabled with neither webhook nor Graph
    orgSecretsPort.getTeamsConfig.mockResolvedValueOnce({
      enabled: true,
      inviteMode: 'guardians_and_riders',
      webhooks: { announcements: '' },
    });
    let res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    expect(res.steps.find((s) => s.id === 'comms_connected')!.completed).toBe(false);

    // Webhook-only
    orgSecretsPort.getTeamsConfig.mockResolvedValueOnce({
      enabled: true,
      inviteMode: 'guardians_and_riders',
      webhooks: { announcements: 'https://example.webhook/1' },
    });
    res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const webhookStep = res.steps.find((s) => s.id === 'comms_connected')!;
    expect(webhookStep.completed).toBe(true);
    expect(webhookStep.metricSummary).toBe('1 Teams webhook active');

    // Graph-only
    orgSecretsPort.getTeamsConfig.mockResolvedValueOnce({
      enabled: true,
      tenantId: 'ten-1',
      clientId: 'cli-1',
      clientSecret: 'sec-1',
      inviteMode: 'guardians_and_riders',
      webhooks: {},
    });
    res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const graphStep = res.steps.find((s) => s.id === 'comms_connected')!;
    expect(graphStep.completed).toBe(true);
    expect(graphStep.metricSummary).toBe('Microsoft Graph roster sync active');

    // Both Graph + webhooks
    orgSecretsPort.getTeamsConfig.mockResolvedValueOnce({
      enabled: true,
      tenantId: 'ten-1',
      clientId: 'cli-1',
      clientSecret: 'sec-1',
      inviteMode: 'guardians_and_riders',
      webhooks: {
        announcements: 'https://example.webhook/1',
        practices: 'https://example.webhook/2',
      },
    });
    res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const bothStep = res.steps.find((s) => s.id === 'comms_connected')!;
    expect(bothStep.completed).toBe(true);
    expect(bothStep.metricSummary).toBe('Graph sync + 2 webhooks active');
  });

  it('handles Strava optional step states and secrets port error fallback', async () => {
    // Secrets manager error falls back to null gracefully
    orgSecretsPort.getTeamsConfig.mockRejectedValueOnce(new Error('AccessDenied'));
    orgSecretsPort.getStravaConfig.mockRejectedValueOnce(new Error('AccessDenied'));
    let res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    expect(res.steps.find((s) => s.id === 'comms_connected')!.completed).toBe(false);
    expect(res.steps.find((s) => s.id === 'strava_configured')!.completed).toBe(false);

    // Configured with 0 connected riders
    orgSecretsPort.getStravaConfig.mockResolvedValueOnce({
      enabled: true,
      clientId: 'strava-id',
      clientSecret: 'strava-secret',
    });
    res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const readyStrava = res.steps.find((s) => s.id === 'strava_configured')!;
    expect(readyStrava.completed).toBe(true);
    expect(readyStrava.metricSummary).toBe(
      'Strava OAuth configured · Ready for guardian-consent links',
    );

    // Configured with linked riders
    orgSecretsPort.getStravaConfig.mockResolvedValueOnce({
      enabled: true,
      clientId: 'strava-id',
      clientSecret: 'strava-secret',
      riderTokens: {
        'ath-1': {
          stravaAthleteId: '101',
          accessToken: 'a',
          refreshToken: 'r',
          expiresAt: 9999999999,
        },
      },
    });
    res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    const linkedStrava = res.steps.find((s) => s.id === 'strava_configured')!;
    expect(linkedStrava.completed).toBe(true);
    expect(linkedStrava.metricSummary).toBe('Connected · 1 rider linked');
  });

  it('ignores cancelled practice events and paginates multi-page DynamoDB queries', async () => {
    athleteRepo.listByOrganization
      .mockResolvedValueOnce({
        items: [makeAthlete({ athleteId: 'a1', pitzoneStatus: 'verified' })],
        cursor: 'next-page',
      })
      .mockResolvedValueOnce({
        items: [makeAthlete({ athleteId: 'a2', pitzoneStatus: 'pending' })],
      });

    practiceEventRepo.listByTeam.mockResolvedValue({
      items: [makePracticeEvent({ eventId: 'evt-c', weatherStatus: 'cancelled' })],
    });

    const res = await service.getTeamChecklist('org-1', 'team-1', NOW);
    expect(athleteRepo.listByOrganization).toHaveBeenCalledTimes(2);
    expect(res.steps.find((s) => s.id === 'roster_imported')!.metricSummary).toBe(
      '2 active athletes · 1 PitZone verified',
    );
    expect(res.steps.find((s) => s.id === 'first_practice_scheduled')!.completed).toBe(
      false,
    );
  });

  it('returns 100% complete state when all 5 required steps and optional step are done', async () => {
    coachRepo.listByOrganization.mockResolvedValue({
      items: [
        makeCoach({ coachId: 'c1' }),
        makeCoach({ coachId: 'c2' }),
      ],
    });
    athleteRepo.listByOrganization.mockResolvedValue({
      items: [makeAthlete({ athleteId: 'a1', pitzoneStatus: 'verified' })],
    });
    groupRepo.listByTeam.mockResolvedValue({
      items: [makeGroup({ groupId: 'g1', leaderCoachIds: ['c1', 'c2'] })],
    });
    practiceEventRepo.listByTeam.mockResolvedValue({
      items: [makePracticeEvent({ eventId: 'evt-1' })],
    });
    orgSecretsPort.getTeamsConfig.mockResolvedValue({
      enabled: true,
      inviteMode: 'guardians_and_riders',
      webhooks: { announcements: 'https://example.webhook/a' },
    });
    orgSecretsPort.getStravaConfig.mockResolvedValue({
      enabled: true,
      clientId: 'cid',
      clientSecret: 'csec',
      riderTokens: {
        a1: { stravaAthleteId: '1', accessToken: 't', refreshToken: 'r', expiresAt: 1 },
        a2: { stravaAthleteId: '2', accessToken: 't', refreshToken: 'r', expiresAt: 1 },
      },
    });

    const result = await service.getTeamChecklist('org-1', 'team-1');
    const parsed = TeamSetupChecklistResponseSchema.parse(result);

    expect(parsed.completedRequiredCount).toBe(5);
    expect(parsed.totalRequiredCount).toBe(5);
    expect(parsed.completedOptionalCount).toBe(1);
    expect(parsed.totalOptionalCount).toBe(1);
    expect(parsed.percentComplete).toBe(100);
    expect(parsed.isComplete).toBe(true);
    expect(parsed.estimatedMinutesRemaining).toBe(0);
    expect(parsed.steps.find((s) => s.id === 'first_practice_scheduled')!.metricSummary).toBe(
      '1 event scheduled · Public .ics feed active',
    );
    expect(parsed.steps.find((s) => s.id === 'strava_configured')!.metricSummary).toBe(
      'Connected · 2 riders linked',
    );
  });
});
