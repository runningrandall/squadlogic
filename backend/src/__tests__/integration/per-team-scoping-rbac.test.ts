import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import type { Athlete } from '../../domain/athlete.js';
import type { Coach } from '../../domain/coach.js';
import { ORG_DEFAULT_TEAM_ID } from '../../domain/league-ruleset.js';
import type { Team } from '../../domain/team.js';
import type { TeamMember } from '../../domain/team-member.js';
import type { UserTeamAccess } from '../../domain/user-team-access.js';
import authPlugin from '../../lib/auth.js';
import errorHandlerPlugin from '../../lib/errors.js';
import { trace } from '../../test-utils/trace.js';

// In-memory backing stores for full cross-route integration tests
const orgId = 'org-1';

const teamsData: Team[] = [
  {
    teamId: 'team-a',
    organizationId: orgId,
    name: 'Varsity North',
    sport: 'MTB',
    season: 'Fall 2026',
    status: 'active',
    description: '',
    maxRosterSize: 50,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    teamId: 'team-b',
    organizationId: orgId,
    name: 'JV South',
    sport: 'MTB',
    season: 'Fall 2026',
    status: 'active',
    description: '',
    maxRosterSize: 50,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    teamId: 'team-c',
    organizationId: orgId,
    name: 'Devo East',
    sport: 'MTB',
    season: 'Fall 2026',
    status: 'active',
    description: '',
    maxRosterSize: 50,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const athletesData: Athlete[] = [
  {
    athleteId: 'ath-a',
    organizationId: orgId,
    firstName: 'Alice',
    lastName: 'Alpha',
    email: 'alice@example.com',
    phone: '555-0101',
    dateOfBirth: '2011-01-01',
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: 'Parent A',
    emergencyContactPhone: '555-0191',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    athleteId: 'ath-b',
    organizationId: orgId,
    firstName: 'Bob',
    lastName: 'Bravo',
    email: 'bob@example.com',
    phone: '555-0102',
    dateOfBirth: '2011-02-02',
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: 'Parent B',
    emergencyContactPhone: '555-0192',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    athleteId: 'ath-unassigned',
    organizationId: orgId,
    firstName: 'Una',
    lastName: 'Unassigned',
    email: 'una@example.com',
    phone: '555-0103',
    dateOfBirth: '2011-03-03',
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: 'Parent U',
    emergencyContactPhone: '555-0193',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

const coachesData: Coach[] = [
  {
    coachId: 'coach-maya',
    organizationId: orgId,
    firstName: 'Maya',
    lastName: 'Dual',
    email: 'maya@example.com',
    phone: '555-0201',
    userId: 'u-1',
    certifications: [],
    specialties: [],
    status: 'active',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    coachId: 'coach-b',
    organizationId: orgId,
    firstName: 'Ben',
    lastName: 'BravoOnly',
    email: 'ben@example.com',
    phone: '555-0202',
    certifications: [],
    specialties: [],
    status: 'active',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    coachId: 'coach-unassigned',
    organizationId: orgId,
    firstName: 'Ulysses',
    lastName: 'Free',
    email: 'ulysses@example.com',
    phone: '555-0203',
    certifications: [],
    specialties: [],
    status: 'active',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

let teamMembersData: TeamMember[] = [];
let userTeamAccessData: UserTeamAccess[] = [];

const teamRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => teamsData.find((t) => t.teamId === id) ?? null),
  listByOrganization: vi.fn(async () => ({ items: [...teamsData], cursor: undefined })),
  update: vi.fn(async (_o: string, id: string, dto: Partial<Team>) => ({
    ...teamsData.find((t) => t.teamId === id)!,
    ...dto,
  })),
  delete: vi.fn(),
};

const teamMemberRepoMock = {
  add: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) =>
    teamMembersData.find((m) => m.teamMemberId === id) ?? null,
  ),
  getByTeamAndMember: vi.fn(async () => null),
  listByTeam: vi.fn(async (_o: string, teamId: string) => ({
    items: teamMembersData.filter((m) => m.teamId === teamId),
    cursor: undefined,
  })),
  listByMember: vi.fn(async (_o: string, memberId: string) => ({
    items: teamMembersData.filter((m) => m.memberId === memberId),
    cursor: undefined,
  })),
  update: vi.fn(async (_o: string, id: string, dto: Partial<TeamMember>) => {
    const idx = teamMembersData.findIndex((m) => m.teamMemberId === id);
    teamMembersData[idx] = { ...teamMembersData[idx]!, ...dto };
    return teamMembersData[idx]!;
  }),
  remove: vi.fn(),
};

const userTeamAccessRepoMock = {
  listByUser: vi.fn(async (_o: string, userId: string) =>
    userTeamAccessData.filter((r) => r.userId === userId),
  ),
  listByTeam: vi.fn(async (_o: string, teamId: string) =>
    userTeamAccessData.filter((r) => r.teamId === teamId),
  ),
  getByUserAndTeam: vi.fn(async (_o: string, userId: string, teamId: string) =>
    userTeamAccessData.find((r) => r.userId === userId && r.teamId === teamId) ?? null,
  ),
  upsert: vi.fn(),
  softRevoke: vi.fn(async (_o: string, userId: string, teamId: string, revokedByUserId: string) => {
    const idx = userTeamAccessData.findIndex((r) => r.userId === userId && r.teamId === teamId);
    if (idx < 0) return null;
    userTeamAccessData[idx] = {
      ...userTeamAccessData[idx]!,
      status: 'revoked',
      revokedByUserId,
      revokedAt: '2026-12-13T00:00:00.000Z',
    };
    return userTeamAccessData[idx]!;
  }),
};

const athleteRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => athletesData.find((a) => a.athleteId === id) ?? null),
  listByOrganization: vi.fn(async () => ({ items: [...athletesData], cursor: undefined })),
  update: vi.fn(async (_o: string, id: string, dto: Partial<Athlete>) => ({
    ...athletesData.find((a) => a.athleteId === id)!,
    ...dto,
  })),
  delete: vi.fn(),
};

const coachRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => coachesData.find((c) => c.coachId === id) ?? null),
  listByOrganization: vi.fn(async () => ({ items: [...coachesData], cursor: undefined })),
  update: vi.fn(async (_o: string, id: string, dto: Partial<Coach>) => ({
    ...coachesData.find((c) => c.coachId === id)!,
    ...dto,
  })),
  delete: vi.fn(),
};

const groupRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => ({
    groupId: id,
    teamId: id === 'grp-a' ? 'team-a' : 'team-c',
    organizationId: orgId,
    name: id,
    status: 'active',
  })),
  listByTeam: vi.fn(async () => ({ items: [], cursor: undefined })),
  update: vi.fn(),
  delete: vi.fn(),
};

const groupMemberRepoMock = {
  add: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => ({
    groupMemberId: id,
    groupId: 'grp-c',
    teamId: 'team-c',
    organizationId: orgId,
    athleteId: 'ath-b',
    role: 'member',
    status: 'active',
  })),
  getByGroupAndAthlete: vi.fn(async () => null),
  listByGroup: vi.fn(async () => ({ items: [], cursor: undefined })),
  update: vi.fn(),
  remove: vi.fn(),
};

const challengeRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => ({
    challengeId: id,
    teamId: id === 'ch-a' ? 'team-a' : 'team-c',
    organizationId: orgId,
    title: 'Sprint',
    status: 'active',
  })),
  listByTeam: vi.fn(async () => ({ items: [], cursor: undefined })),
  update: vi.fn(),
  delete: vi.fn(),
};

const challengeCompletionRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => ({
    completionId: id,
    challengeId: 'ch-c',
    teamId: 'team-c',
    groupId: 'grp-c',
    organizationId: orgId,
    completedBy: 'u-x',
  })),
  getByChallengeAndGroup: vi.fn(async () => null),
  listByChallenge: vi.fn(async () => ({ items: [], cursor: undefined })),
  listByGroup: vi.fn(async () => ({ items: [], cursor: undefined })),
  delete: vi.fn(),
};

const incidentRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => ({
    incidentId: id,
    teamId: id === 'inc-a' ? 'team-a' : 'team-c',
    organizationId: orgId,
    athleteId: 'ath-b',
  })),
  listByTeam: vi.fn(async () => ({ items: [], cursor: undefined })),
  update: vi.fn(),
};

const practiceEventRepoMock = {
  getById: vi.fn(async (_o: string, id: string) => ({
    eventId: id,
    teamId: id === 'ev-a' ? 'team-a' : 'team-c',
    organizationId: orgId,
    title: 'Practice',
    startsAt: '2026-09-01T23:00:00.000Z',
    endsAt: '2026-09-02T00:00:00.000Z',
    locationName: 'Park',
    weatherStatus: 'scheduled',
    trailSyncBooked: false,
    type: 'practice',
  })),
  listByTeam: vi.fn(async () => ({ items: [], cursor: undefined })),
  update: vi.fn(),
};

const timeTrialRepoMock = {
  create: vi.fn(),
  getById: vi.fn(async (_o: string, id: string) => ({
    timeTrialId: id,
    teamId: id === 'tt-a' ? 'team-a' : 'team-c',
    organizationId: orgId,
    name: 'TT',
    date: '2026-09-01',
  })),
  listByTeam: vi.fn(async () => ({ items: [], cursor: undefined })),
  delete: vi.fn(),
  recordResult: vi.fn(),
  listResultsByTimeTrial: vi.fn(async () => ({ items: [], cursor: undefined })),
  listResultsByAthlete: vi.fn(async () => ({ items: [], cursor: undefined })),
};

const obligationRepoMock = {
  listBySeason: vi.fn(async () => ({
    items: [
      { organizationId: orgId, seasonYear: 2026, athleteId: 'ath-a', raceEligible: true },
      { organizationId: orgId, seasonYear: 2026, athleteId: 'ath-b', raceEligible: true },
    ],
    cursor: undefined,
  })),
  get: vi.fn(async (_o: string, seasonYear: number, athleteId: string) => ({
    organizationId: orgId,
    seasonYear,
    athleteId,
    raceEligible: true,
  })),
  upsert: vi.fn(),
  delete: vi.fn(),
};

const leagueRulesetRepoMock = {
  get: vi.fn(async () => null),
  listByOrganization: vi.fn(async () => [
    { organizationId: orgId, teamId: ORG_DEFAULT_TEAM_ID, leagueName: 'Org Default' },
    { organizationId: orgId, teamId: 'team-a', leagueName: 'Team A Custom' },
    { organizationId: orgId, teamId: 'team-c', leagueName: 'Team C Secret' },
  ]),
  upsert: vi.fn(async (r) => r),
  delete: vi.fn(),
};

vi.mock('../../adapters/team-dynamo-repository.js', () => ({ TeamDynamoRepository: vi.fn(() => teamRepoMock) }));
vi.mock('../../adapters/team-member-dynamo-repository.js', () => ({ TeamMemberDynamoRepository: vi.fn(() => teamMemberRepoMock) }));
vi.mock('../../adapters/user-team-access-dynamo-repository.js', () => ({ UserTeamAccessDynamoRepository: vi.fn(() => userTeamAccessRepoMock) }));
vi.mock('../../adapters/athlete-dynamo-repository.js', () => ({ AthleteDynamoRepository: vi.fn(() => athleteRepoMock) }));
vi.mock('../../adapters/coach-dynamo-repository.js', () => ({ CoachDynamoRepository: vi.fn(() => coachRepoMock) }));
vi.mock('../../adapters/group-dynamo-repository.js', () => ({ GroupDynamoRepository: vi.fn(() => groupRepoMock) }));
vi.mock('../../adapters/group-member-dynamo-repository.js', () => ({ GroupMemberDynamoRepository: vi.fn(() => groupMemberRepoMock) }));
vi.mock('../../adapters/challenge-dynamo-repository.js', () => ({ ChallengeDynamoRepository: vi.fn(() => challengeRepoMock) }));
vi.mock('../../adapters/challenge-completion-dynamo-repository.js', () => ({ ChallengeCompletionDynamoRepository: vi.fn(() => challengeCompletionRepoMock) }));
vi.mock('../../adapters/incident-dynamo-repository.js', () => ({ IncidentDynamoRepository: vi.fn(() => incidentRepoMock) }));
vi.mock('../../adapters/practice-event-dynamo-repository.js', () => ({ PracticeEventDynamoRepository: vi.fn(() => practiceEventRepoMock) }));
vi.mock('../../adapters/practice-template-dynamo-repository.js', () => ({ PracticeTemplateDynamoRepository: vi.fn(() => ({ listByOrganization: vi.fn(async () => ({ items: [] })), getById: vi.fn(), update: vi.fn(), delete: vi.fn() })) }));
vi.mock('../../adapters/time-trial-dynamo-repository.js', () => ({ TimeTrialDynamoRepository: vi.fn(() => timeTrialRepoMock) }));
vi.mock('../../adapters/attendance-dynamo-repository.js', () => ({ AttendanceDynamoRepository: vi.fn(() => ({ listByEvent: vi.fn(async () => ({ items: [] })), listByAthlete: vi.fn(async () => ({ items: [] })) })) }));
vi.mock('../../adapters/obligation-dynamo-repository.js', () => ({ ObligationDynamoRepository: vi.fn(() => obligationRepoMock) }));
vi.mock('../../adapters/league-ruleset-dynamo-repository.js', () => ({ LeagueRulesetDynamoRepository: vi.fn(() => leagueRulesetRepoMock) }));
vi.mock('../../adapters/wave-config-dynamo-repository.js', () => ({ WaveConfigDynamoRepository: vi.fn(() => ({ listByOrganization: vi.fn(async () => ({ items: [] })) })) }));
vi.mock('../../adapters/petition-dynamo-repository.js', () => ({ PetitionDynamoRepository: vi.fn(() => ({ listByTeam: vi.fn(async () => ({ items: [] })), listByAthlete: vi.fn(async () => ({ items: [] })), create: vi.fn(async (x) => x) })) }));
vi.mock('../../adapters/skill-assessment-dynamo-repository.js', () => ({ SkillAssessmentDynamoRepository: vi.fn(() => ({ listByTeam: vi.fn(async () => ({ items: [] })), listByAthlete: vi.fn(async () => ({ items: [] })), delete: vi.fn() })) }));
vi.mock('../../adapters/race-result-dynamo-repository.js', () => ({ RaceResultDynamoRepository: vi.fn(() => ({ listByTeam: vi.fn(async () => ({ items: [] })), listByAthlete: vi.fn(async () => ({ items: [] })) })) }));
vi.mock('../../adapters/rider-activity-dynamo-repository.js', () => ({ RiderActivityDynamoRepository: vi.fn(() => ({ listByTeam: vi.fn(async () => ({ items: [] })), listByAthlete: vi.fn(async () => ({ items: [] })) })) }));
vi.mock('../../adapters/athlete-goal-dynamo-repository.js', () => ({ AthleteGoalDynamoRepository: vi.fn(() => ({ getByAthleteAndSeason: vi.fn(async () => null) })) }));
vi.mock('../../adapters/invitation-dynamo-repository.js', () => ({ InvitationDynamoRepository: vi.fn(() => ({ listByOrganization: vi.fn(async () => []) })) }));
vi.mock('../../adapters/secrets-manager-org-secrets-adapter.js', () => ({ SecretsManagerOrgSecretsAdapter: vi.fn(() => ({ getTeamsConfig: vi.fn(async () => null), getStravaConfig: vi.fn(async () => null), getTeamIntegrationsConfig: vi.fn(async () => null), saveTeamIntegrationsConfig: vi.fn() })) }));
vi.mock('../../adapters/ms-teams-graph-adapter.js', () => ({ MsTeamsGraphAdapter: vi.fn() }));
vi.mock('../../adapters/slack-gateway-adapter.js', () => ({ SlackGatewayAdapter: vi.fn() }));
vi.mock('../../adapters/ses-email-adapter.js', () => ({ SesEmailAdapter: vi.fn() }));
vi.mock('../../adapters/teams-sync-log-dynamo-repository.js', () => ({ TeamsSyncLogDynamoRepository: vi.fn() }));
vi.mock('../../adapters/eventbridge-publisher.js', () => ({ EventBridgePublisher: vi.fn(() => ({ publish: vi.fn() })) }));
vi.mock('../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: teamRoutes } = await import('../../handlers/teams/routes.js');
const { default: athleteRoutes } = await import('../../handlers/athletes/routes.js');
const { default: coachRoutes } = await import('../../handlers/coaches/routes.js');
const { default: teamMemberRoutes } = await import('../../handlers/team-members/routes.js');
const { default: groupRoutes } = await import('../../handlers/groups/routes.js');
const { default: groupMemberRoutes } = await import('../../handlers/group-members/routes.js');
const { default: challengeRoutes } = await import('../../handlers/challenges/routes.js');
const { default: incidentRoutes } = await import('../../handlers/incidents/routes.js');
const { default: timeTrialRoutes } = await import('../../handlers/time-trials/routes.js');
const { default: attendanceRoutes } = await import('../../handlers/attendance/routes.js');
const { default: practicePlanningRoutes } = await import('../../handlers/practice-planning/routes.js');
const { default: rideGroupBoardRoutes } = await import('../../handlers/ride-group-board/routes.js');
const { default: petitionRoutes } = await import('../../handlers/petitions/routes.js');
const { default: skillAssessmentRoutes } = await import('../../handlers/skill-assessments/routes.js');
const { default: raceResultRoutes } = await import('../../handlers/race-results/routes.js');
const { default: athleteTrainingRoutes } = await import('../../handlers/athlete-training/routes.js');
const { default: setupChecklistRoutes } = await import('../../handlers/setup-checklist/routes.js');
const { default: integrationsRoutes } = await import('../../handlers/integrations/routes.js');
const { default: leagueRulesetRoutes } = await import('../../handlers/league-rulesets/routes.js');
const { default: obligationRoutes } = await import('../../handlers/obligations/routes.js');
const { default: rosterSyncRoutes } = await import('../../handlers/roster-sync/routes.js');

describe('Per-team API scoping, directory enrichment, and negative cross-team RBAC', () => {
  let app: ReturnType<typeof Fastify>;

  const multiUserHeaders = {
    'x-organization-id': orgId,
    'x-user-id': 'multi-user',
    'x-user-role': 'TeamAdmin',
  };
  const teamAAdminOnlyHeaders = {
    'x-organization-id': orgId,
    'x-user-id': 'team-a-only',
    'x-user-role': 'TeamAdmin',
  };
  const orgAdminHeaders = {
    'x-organization-id': orgId,
    'x-user-id': 'org-admin',
    'x-user-role': 'OrgAdmin',
  };
  const revokedHeaders = {
    'x-organization-id': orgId,
    'x-user-id': 'revoked-user',
    'x-user-role': 'TeamAdmin',
    'x-team-id': 'team-a',
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    teamMembersData = [
      {
        teamMemberId: 'tm-ath-a',
        teamId: 'team-a',
        organizationId: orgId,
        memberId: 'ath-a',
        memberType: 'athlete',
        role: 'player',
        jerseyNumber: null,
        status: 'active',
        joinedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        teamMemberId: 'tm-ath-b',
        teamId: 'team-b',
        organizationId: orgId,
        memberId: 'ath-b',
        memberType: 'athlete',
        role: 'player',
        jerseyNumber: null,
        status: 'active',
        joinedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        teamMemberId: 'tm-maya-a',
        teamId: 'team-a',
        organizationId: orgId,
        memberId: 'coach-maya',
        memberType: 'coach',
        role: 'head_coach',
        jerseyNumber: null,
        status: 'active',
        joinedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        teamMemberId: 'tm-maya-b',
        teamId: 'team-b',
        organizationId: orgId,
        memberId: 'coach-maya',
        memberType: 'coach',
        role: 'assistant_coach',
        jerseyNumber: null,
        status: 'active',
        joinedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        teamMemberId: 'tm-coach-b',
        teamId: 'team-b',
        organizationId: orgId,
        memberId: 'coach-b',
        memberType: 'coach',
        role: 'assistant_coach',
        jerseyNumber: null,
        status: 'active',
        joinedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        teamMemberId: 'tm-c',
        teamId: 'team-c',
        organizationId: orgId,
        memberId: 'ath-b',
        memberType: 'athlete',
        role: 'player',
        jerseyNumber: null,
        status: 'active',
        joinedAt: '2026-01-01T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    userTeamAccessData = [
      {
        organizationId: orgId,
        userId: 'multi-user',
        teamId: 'team-a',
        role: 'TeamAdmin',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        organizationId: orgId,
        userId: 'multi-user',
        teamId: 'team-b',
        role: 'RideLeader',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        organizationId: orgId,
        userId: 'team-a-only',
        teamId: 'team-a',
        role: 'TeamAdmin',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        organizationId: orgId,
        userId: 'u-1',
        teamId: 'team-a',
        role: 'TeamAdmin',
        status: 'active',
        linkedCoachId: 'coach-maya',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        organizationId: orgId,
        userId: 'u-1',
        teamId: 'team-b',
        role: 'RideLeader',
        status: 'active',
        linkedCoachId: 'coach-maya',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        organizationId: orgId,
        userId: 'revoked-user',
        teamId: 'team-a',
        role: 'TeamAdmin',
        status: 'revoked',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const teamAuthService = new TeamAuthorizationService(userTeamAccessRepoMock);
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });
    await app.register(teamRoutes);
    await app.register(athleteRoutes);
    await app.register(coachRoutes);
    await app.register(teamMemberRoutes);
    await app.register(groupRoutes);
    await app.register(groupMemberRoutes);
    await app.register(challengeRoutes);
    await app.register(incidentRoutes);
    await app.register(timeTrialRoutes);
    await app.register(attendanceRoutes);
    await app.register(practicePlanningRoutes);
    await app.register(rideGroupBoardRoutes);
    await app.register(petitionRoutes);
    await app.register(skillAssessmentRoutes);
    await app.register(raceResultRoutes);
    await app.register(athleteTrainingRoutes);
    await app.register(setupChecklistRoutes);
    await app.register(integrationsRoutes);
    await app.register(leagueRulesetRoutes);
    await app.register(obligationRoutes);
    await app.register(rosterSyncRoutes);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('FR-021-AC-1: filters GET /teams and GET /teams/:teamId strictly to authorized teams', async () => {
    trace("FR-021-AC-1");
    const listRes = await app.inject({
      method: 'GET',
      url: '/teams',
      headers: multiUserHeaders,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json().items.map((t: Team) => t.teamId)).toEqual(['team-a', 'team-b']);

    const revokedList = await app.inject({
      method: 'GET',
      url: '/teams',
      headers: revokedHeaders,
    });
    expect(revokedList.statusCode).toBe(200);
    expect(revokedList.json().items).toEqual([]);

    expect(
      (await app.inject({ method: 'GET', url: '/teams/team-a', headers: multiUserHeaders })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/teams/team-c', headers: multiUserHeaders })).statusCode,
    ).toBe(403);
  });

  it('FR-021-AC-2: evaluates per-team roles so TeamAdmin on team-a / RideLeader on team-b cannot write team-b', async () => {
    trace("FR-021-AC-2");
    expect(
      (await app.inject({
        method: 'PUT',
        url: '/teams/team-a',
        headers: multiUserHeaders,
        payload: { name: 'Updated North' },
      })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({
        method: 'PUT',
        url: '/teams/team-b',
        headers: multiUserHeaders,
        payload: { name: 'Hijack South' },
      })).statusCode,
    ).toBe(403);

    // Petition submitImmediately on team-b must use effective role (RideLeader -> 403), NOT global TeamAdmin!
    expect(
      (await app.inject({
        method: 'POST',
        url: '/teams/team-b/petitions',
        headers: multiUserHeaders,
        payload: {
          athleteId: 'ath-b',
          petitionType: 'ride_group_move',
          requestedGroupId: 'grp-b',
          rationale: 'Try bypass',
          submitImmediately: true,
        },
      })).statusCode,
    ).toBe(403);

    // Team-scoped GET /league-rulesets filters out unauthorized team-c override
    const rulesetsRes = await app.inject({
      method: 'GET',
      url: '/league-rulesets',
      headers: teamAAdminOnlyHeaders,
    });
    expect(rulesetsRes.statusCode).toBe(200);
    expect(rulesetsRes.json().items.map((r: { teamId: string }) => r.teamId)).toEqual([
      ORG_DEFAULT_TEAM_ID,
      'team-a',
    ]);
  });

  it('FR-021-AC-3 & NFR-006-AC-2: zero unauthorized 2xx responses across all /teams/:teamId/*, direct-ID, org-default, and roster-sync routes', async () => {
    trace("FR-021-AC-3", "NFR-006-AC-2");
    const unauthorizedRequests: Array<{
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      url: string;
      headers?: Record<string, string>;
      payload?: unknown;
    }> = [
      // Unassigned team-c routes
      { method: 'GET', url: '/teams/team-c/members' },
      { method: 'POST', url: '/teams/team-c/members', payload: { memberId: 'ath-a', memberType: 'athlete', role: 'player' } },
      { method: 'GET', url: '/teams/team-c/groups' },
      { method: 'POST', url: '/teams/team-c/groups', payload: { name: 'X' } },
      { method: 'GET', url: '/teams/team-c/challenges' },
      { method: 'GET', url: '/teams/team-c/challenge-stats' },
      { method: 'POST', url: '/teams/team-c/challenges', payload: { title: 'X' } },
      { method: 'GET', url: '/teams/team-c/incidents' },
      { method: 'POST', url: '/teams/team-c/incidents', payload: { athleteId: 'ath-b', occurredAt: '2026-09-01T12:00:00.000Z', severity: 'minor', description: 'Fall', actionTaken: 'Ice' } },
      { method: 'GET', url: '/teams/team-c/time-trials' },
      { method: 'POST', url: '/teams/team-c/time-trials', payload: { name: 'TT', courseName: 'Loop', date: '2026-09-01' } },
      { method: 'GET', url: '/teams/team-c/attendance-streaks' },
      { method: 'GET', url: '/teams/team-c/turnout-forecast' },
      { method: 'GET', url: '/teams/team-c/ride-group-board' },
      { method: 'POST', url: '/teams/team-c/ride-group-board/move-athlete', payload: { athleteId: 'ath-b' } },
      { method: 'PUT', url: '/teams/team-c/ride-group-board/groups/grp-c/leaders', payload: { leaderCoachIds: [] } },
      { method: 'GET', url: '/teams/team-c/petitions' },
      { method: 'GET', url: '/teams/team-c/skill-assessments' },
      { method: 'GET', url: '/teams/team-c/race-results' },
      { method: 'GET', url: '/teams/team-c/strava/watchlist' },
      { method: 'GET', url: '/teams/team-c/setup-checklist' },
      { method: 'GET', url: '/teams/team-c/integrations' },
      { method: 'PUT', url: '/teams/team-c/integrations', payload: { slack: { enabled: false } } },
      { method: 'GET', url: '/league-rulesets/effective?teamId=team-c' },
      { method: 'PUT', url: '/teams/team-c/league-ruleset', payload: {} },
      { method: 'DELETE', url: '/teams/team-c/league-ruleset' },
      // Org-default league-ruleset guards for non-org admins
      { method: 'DELETE', url: '/teams/__org_default__/league-ruleset' },
      { method: 'PUT', url: '/teams/__org_default__/league-ruleset', payload: {} },
      { method: 'POST', url: '/teams/__org_default__/league-ruleset/apply-preset', payload: { presetId: 'junior-cx' } },
      // Direct-ID team-c routes
      { method: 'GET', url: '/events/ev-c/trailhead-pack' },
      { method: 'GET', url: '/events/ev-c/attendance' },
      { method: 'POST', url: '/events/ev-c/attendance/batch', payload: { records: [] } },
      { method: 'POST', url: '/events/ev-c/apply-template', payload: { templateId: 'nica-neutral-ready' } },
      { method: 'GET', url: '/groups/grp-c' },
      { method: 'PUT', url: '/groups/grp-c', payload: { name: 'Hijack' } },
      { method: 'DELETE', url: '/groups/grp-c' },
      { method: 'GET', url: '/groups/grp-c/members' },
      { method: 'POST', url: '/groups/grp-c/members', payload: { athleteId: 'ath-b' } },
      { method: 'PUT', url: '/group-members/gm-c', payload: { role: 'leader' } },
      { method: 'DELETE', url: '/group-members/gm-c' },
      { method: 'GET', url: '/challenges/ch-c' },
      { method: 'PUT', url: '/challenges/ch-c', payload: { title: 'Hijack' } },
      { method: 'DELETE', url: '/challenges/ch-c' },
      { method: 'GET', url: '/challenges/ch-c/completions' },
      { method: 'POST', url: '/challenges/ch-c/completions', payload: { groupId: 'grp-c' } },
      { method: 'DELETE', url: '/challenge-completions/comp-c' },
      { method: 'GET', url: '/groups/grp-c/completions' },
      { method: 'PUT', url: '/incidents/inc-c', payload: { pitzoneFiled: true } },
      { method: 'GET', url: '/time-trials/tt-c' },
      { method: 'DELETE', url: '/time-trials/tt-c' },
      { method: 'GET', url: '/time-trials/tt-c/results' },
      { method: 'PUT', url: '/time-trials/tt-c/results/ath-b', payload: { durationSeconds: 600 } },
      { method: 'GET', url: '/team-members/tm-c' },
      { method: 'PUT', url: '/team-members/tm-c', payload: { role: 'captain' } },
      { method: 'DELETE', url: '/team-members/tm-c' },
      // Revoked user blocked on practice-templates direct-ID mutations
      { method: 'PATCH', url: '/practice-templates/tpl-1', headers: revokedHeaders, payload: { title: 'No' } },
      { method: 'DELETE', url: '/practice-templates/tpl-1', headers: revokedHeaders },
      // Org-wide bulk PII roster-sync routes locked to SuperAdmin/OrgAdmin/OrgManager
      { method: 'GET', url: '/roster/export/dietary-csv' },
      { method: 'GET', url: '/roster/export/csv' },
      { method: 'POST', url: '/roster/import/zeffy', payload: { csvText: 'a,b\n1,2' } },
      { method: 'POST', url: '/roster/reconcile/pitzone', payload: { csvText: 'a,b\n1,2' } },
    ];

    for (const req of unauthorizedRequests) {
      const res = await app.inject({
        method: req.method,
        url: req.url,
        headers: req.headers ?? multiUserHeaders,
        ...(req.payload !== undefined ? { payload: req.payload } : {}),
      });
      expect(res.statusCode, `${req.method} ${req.url} must return 403`).toBe(403);
    }
  });

  it('FR-018-AC-1 & NFR-006-AC-1: OrgAdmin GET /coaches returns Maya once with both teamMemberships via bounded batch lookup (0 N+1)', async () => {
    trace("FR-018-AC-1", "NFR-006-AC-1");
    const res = await app.inject({
      method: 'GET',
      url: '/coaches',
      headers: orgAdminHeaders,
    });
    expect(res.statusCode).toBe(200);
    const items = res.json().items as Array<Coach & { teamMemberships: Array<{ teamId: string; teamName: string; role: string; status: string }> }>;
    const mayaRows = items.filter((c) => c.coachId === 'coach-maya');
    expect(mayaRows).toHaveLength(1);
    expect(mayaRows[0]!.teamMemberships).toEqual([
      { teamId: 'team-a', teamName: 'Varsity North', role: 'head_coach', status: 'active' },
      { teamId: 'team-b', teamName: 'JV South', role: 'assistant_coach', status: 'active' },
    ]);
    // Bounded by team count (3 teams), NOT N+1 per-coach listByMember calls
    expect(teamMemberRepoMock.listByMember).not.toHaveBeenCalled();
    expect(teamMemberRepoMock.listByTeam).toHaveBeenCalledTimes(teamsData.length);
  });

  it('FR-018-AC-2 & FR-018-AC-3 & FR-018-AC-4: enforces directory scoping, unassigned filter, and single-person cross-team 403s', async () => {
    trace("FR-018-AC-2", "FR-018-AC-3", "FR-018-AC-4");

    // TeamAdmin on team-a only sees team-a people in GET /athletes, GET /coaches, GET /obligations
    const athRes = await app.inject({ method: 'GET', url: '/athletes', headers: teamAAdminOnlyHeaders });
    expect(athRes.statusCode).toBe(200);
    expect(athRes.json().items.map((a: Athlete) => a.athleteId)).toEqual(['ath-a']);

    const coachRes = await app.inject({ method: 'GET', url: '/coaches', headers: teamAAdminOnlyHeaders });
    expect(coachRes.statusCode).toBe(200);
    expect(coachRes.json().items.map((c: Coach) => c.coachId)).toEqual(['coach-maya']);
    // Only team-a membership badge is exposed to team-a-only caller
    expect(coachRes.json().items[0].teamMemberships).toEqual([
      { teamId: 'team-a', teamName: 'Varsity North', role: 'head_coach', status: 'active' },
    ]);

    const obRes = await app.inject({ method: 'GET', url: '/obligations?seasonYear=2026', headers: teamAAdminOnlyHeaders });
    expect(obRes.statusCode).toBe(200);
    expect(obRes.json().items.map((o: { athleteId: string }) => o.athleteId)).toEqual(['ath-a']);

    // Zero-team user gets empty obligations list
    const revokedOb = await app.inject({ method: 'GET', url: '/obligations?seasonYear=2026', headers: revokedHeaders });
    expect(revokedOb.statusCode).toBe(200);
    expect(revokedOb.json().items).toEqual([]);

    // Unauthorized teamId filter, unassigned filter, and single-person endpoints return 403
    const forbiddenPersonCalls: Array<{ method: 'GET' | 'PUT' | 'POST' | 'DELETE'; url: string; payload?: unknown }> = [
      { method: 'GET', url: '/athletes?teamId=team-b' },
      { method: 'GET', url: '/athletes?teamId=unassigned' },
      { method: 'GET', url: '/coaches?teamId=team-b' },
      { method: 'GET', url: '/coaches?teamId=unassigned' },
      { method: 'GET', url: '/athletes/ath-b' },
      { method: 'PUT', url: '/athletes/ath-b', payload: { firstName: 'Hijack' } },
      { method: 'GET', url: '/coaches/coach-b' },
      { method: 'PUT', url: '/coaches/coach-b', payload: { firstName: 'Hijack' } },
      { method: 'GET', url: '/athletes/ath-b/attendance' },
      { method: 'GET', url: '/athletes/ath-b/time-trials' },
      { method: 'GET', url: '/athletes/ath-b/petitions' },
      { method: 'GET', url: '/athletes/ath-b/skill-assessments' },
      { method: 'DELETE', url: '/athletes/ath-b/skill-assessments/2026-01-01/sa-1' },
      { method: 'GET', url: '/athletes/ath-b/race-results' },
      { method: 'GET', url: '/athletes/ath-b/training-dashboard' },
      { method: 'GET', url: '/obligations/2026/ath-b' },
      { method: 'PUT', url: '/obligations/2026/ath-b', payload: { pitzoneVerified: true } },
      { method: 'POST', url: '/obligations/2026/ath-b/trail-hours', payload: { hours: 1 } },
    ];
    for (const call of forbiddenPersonCalls) {
      const res = await app.inject({
        method: call.method,
        url: call.url,
        headers: teamAAdminOnlyHeaders,
        ...(call.payload !== undefined ? { payload: call.payload } : {}),
      });
      expect(res.statusCode, `${call.method} ${call.url} must return 403`).toBe(403);
    }

    // OrgAdmin ?teamId=unassigned returns ONLY unassigned people
    const unassignedAth = await app.inject({
      method: 'GET',
      url: '/athletes?teamId=unassigned',
      headers: orgAdminHeaders,
    });
    expect(unassignedAth.statusCode).toBe(200);
    expect(unassignedAth.json().items.map((a: Athlete) => a.athleteId)).toEqual(['ath-unassigned']);

    const unassignedCoach = await app.inject({
      method: 'GET',
      url: '/coaches?teamId=unassigned',
      headers: orgAdminHeaders,
    });
    expect(unassignedCoach.statusCode).toBe(200);
    expect(unassignedCoach.json().items.map((c: Coach) => c.coachId)).toEqual(['coach-unassigned']);
  });

  it('FR-018-AC-5: DELETE /team-members/:id deactivates only team-a membership, soft-revokes UserTeamAccess(org, u-1, team-a), and preserves org Coach + team-b', async () => {
    trace("FR-018-AC-5");
    const delRes = await app.inject({
      method: 'DELETE',
      url: '/team-members/tm-maya-a',
      headers: teamAAdminOnlyHeaders,
    });
    expect(delRes.statusCode).toBe(204);

    // team-a membership is inactive; team-b membership remains active
    expect(teamMembersData.find((m) => m.teamMemberId === 'tm-maya-a')?.status).toBe('inactive');
    expect(teamMembersData.find((m) => m.teamMemberId === 'tm-maya-b')?.status).toBe('active');

    // UserTeamAccess for (org, u-1, team-a) is soft-revoked; team-b remains active
    expect(
      userTeamAccessData.find((r) => r.userId === 'u-1' && r.teamId === 'team-a')?.status,
    ).toBe('revoked');
    expect(
      userTeamAccessData.find((r) => r.userId === 'u-1' && r.teamId === 'team-b')?.status,
    ).toBe('active');

    // Org Coach profile remains active
    expect(coachesData.find((c) => c.coachId === 'coach-maya')?.status).toBe('active');

    // Very next request by Maya (u-1) to team-a is immediately 403 while team-b still works!
    const mayaHeaders = { 'x-organization-id': orgId, 'x-user-id': 'u-1', 'x-user-role': 'TeamAdmin' };
    expect(
      (await app.inject({ method: 'GET', url: '/teams/team-a', headers: mayaHeaders })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: '/teams/team-b', headers: mayaHeaders })).statusCode,
    ).toBe(200);
  });
});
