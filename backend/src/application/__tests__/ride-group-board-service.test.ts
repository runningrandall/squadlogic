import { RideGroupBoardService } from '../ride-group-board-service.js';
import { NotFoundError } from '../../lib/errors.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { CoachRepository } from '../../ports/coach-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { GroupMemberRepository } from '../../ports/group-member-repository.js';
import type { GroupRepository } from '../../ports/group-repository.js';
import type { SkillAssessmentRepository } from '../../ports/skill-assessment-repository.js';
import type { TimeTrialRepository } from '../../ports/time-trial-repository.js';

const groupRepo: vi.Mocked<GroupRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByTeam: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};
const groupMemberRepo: vi.Mocked<GroupMemberRepository> = {
  add: vi.fn(),
  getById: vi.fn(),
  getByGroupAndAthlete: vi.fn(),
  listByGroup: vi.fn(),
  listByAthlete: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
};
const athleteRepo: vi.Mocked<AthleteRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByOrganization: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};
const coachRepo: vi.Mocked<CoachRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByOrganization: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};
const timeTrialRepo: vi.Mocked<TimeTrialRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByTeam: vi.fn(),
  delete: vi.fn(),
  upsertResult: vi.fn(),
  listResultsByTimeTrial: vi.fn(),
  listResultsByAthlete: vi.fn(),
};
const skillRepo: vi.Mocked<SkillAssessmentRepository> = {
  create: vi.fn(),
  listByTeam: vi.fn(),
  listByAthlete: vi.fn(),
  delete: vi.fn(),
};
const eventPublisher: vi.Mocked<EventPublisher> = { publish: vi.fn() };

describe('RideGroupBoardService', () => {
  let service: RideGroupBoardService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new RideGroupBoardService(
      groupRepo,
      groupMemberRepo,
      athleteRepo,
      coachRepo,
      timeTrialRepo,
      skillRepo,
      eventPublisher,
    );
  });

  it('builds enriched board with TT, skills, ratios, leaders, and TrailSync summary', async () => {
    groupRepo.listByTeam.mockResolvedValueOnce({
      items: [
        { groupId: 'g2', teamId: 't1', organizationId: 'org-1', name: 'Group 2', description: '', aliases: [], sortOrder: 2, status: 'active', createdAt: '', updatedAt: '' },
        { groupId: 'g1', teamId: 't1', organizationId: 'org-1', name: 'Group 1', description: '', aliases: [], sortOrder: 1, targetRatio: 6, minLeaders: 2, leaderCoachIds: ['c1', 'c2'], status: 'active', createdAt: '', updatedAt: '' },
        { groupId: 'g3', teamId: 't1', organizationId: 'org-1', name: 'Archived', description: '', aliases: [], status: 'inactive', createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        { athleteId: 'a1', organizationId: 'org-1', firstName: 'Zoe', lastName: 'Fast', email: '', phone: '', dateOfBirth: null, grade: 11, positions: [], jerseyNumber: null, status: 'active', emergencyContactName: null, emergencyContactPhone: null, notes: null, createdAt: '', updatedAt: '' },
        { athleteId: 'a2', organizationId: 'org-1', firstName: 'Ben', lastName: 'Steady', email: '', phone: '', dateOfBirth: null, grade: 10, positions: [], jerseyNumber: null, status: 'active', emergencyContactName: null, emergencyContactPhone: null, notes: null, createdAt: '', updatedAt: '' },
        { athleteId: 'a3', organizationId: 'org-1', firstName: 'Mia', lastName: 'NoTT', email: '', phone: '', dateOfBirth: null, positions: [], jerseyNumber: null, status: 'active', emergencyContactName: null, emergencyContactPhone: null, notes: null, createdAt: '', updatedAt: '' },
        { athleteId: 'a4', organizationId: 'org-1', firstName: 'Alex', lastName: 'Unassigned', email: '', phone: '', dateOfBirth: null, positions: [], jerseyNumber: null, status: 'active', emergencyContactName: null, emergencyContactPhone: null, notes: null, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    coachRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        { coachId: 'c1', organizationId: 'org-1', firstName: 'Steve', lastName: 'HC', email: 's@x.com', phone: '', roleType: 'head_coach', nicaLicenseLevel: '3', certifications: [], specialties: [], status: 'active', notes: null, createdAt: '', updatedAt: '' },
        { coachId: 'c2', organizationId: 'org-1', firstName: 'Randall', lastName: 'HC', email: 'r@x.com', phone: '', certifications: [], specialties: [], status: 'active', notes: null, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    timeTrialRepo.listByTeam.mockResolvedValueOnce({
      items: [
        { timeTrialId: 'tt1', organizationId: 'org-1', teamId: 't1', name: 'TT #1', courseName: 'Loop', date: '2027-05-15', laps: 1, createdAt: '', updatedAt: '' },
        { timeTrialId: 'tt2', organizationId: 'org-1', teamId: 't1', name: 'TT #2', courseName: 'Loop', date: '2027-07-01', laps: 1, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    timeTrialRepo.listResultsByTimeTrial.mockResolvedValueOnce({
      items: [
        { organizationId: 'org-1', timeTrialId: 'tt2', teamId: 't1', athleteId: 'a1', recordedDate: '2027-07-01', durationSeconds: 800, lapsCompleted: 1, createdAt: '', updatedAt: '' },
        { organizationId: 'org-1', timeTrialId: 'tt2', teamId: 't1', athleteId: 'a2', recordedDate: '2027-07-01', durationSeconds: 900, lapsCompleted: 1, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    skillRepo.listByTeam.mockResolvedValueOnce({
      items: [
        { assessmentId: 's1', organizationId: 'org-1', teamId: 't1', athleteId: 'a1', assessedAt: '2027-04-15', label: 'Baseline', scores: { cornering: 2 }, averageScore: 2, assessedBy: 'c1', createdAt: '', updatedAt: '' },
        { assessmentId: 's2', organizationId: 'org-1', teamId: 't1', athleteId: 'a1', assessedAt: '2027-07-01', label: 'TT #2', scores: { cornering: 4 }, averageScore: 4, assessedBy: 'c1', createdAt: '', updatedAt: '' },
        { assessmentId: 's0', organizationId: 'org-1', teamId: 't1', athleteId: 'a1', assessedAt: '2027-03-01', label: 'Early', scores: { cornering: 1 }, averageScore: 1, assessedBy: 'c1', createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    groupMemberRepo.listByGroup
      .mockResolvedValueOnce({
        items: [
          { groupMemberId: 'gm3', groupId: 'g1', teamId: 't1', organizationId: 'org-1', athleteId: 'a3', role: 'member', status: 'active', createdAt: '', updatedAt: '' },
          { groupMemberId: 'gm2', groupId: 'g1', teamId: 't1', organizationId: 'org-1', athleteId: 'a2', role: 'member', status: 'active', createdAt: '', updatedAt: '' },
          { groupMemberId: 'gm1', groupId: 'g1', teamId: 't1', organizationId: 'org-1', athleteId: 'a1', role: 'member', status: 'active', createdAt: '', updatedAt: '' },
          { groupMemberId: 'gm4', groupId: 'g1', teamId: 't1', organizationId: 'org-1', athleteId: 'missing', role: 'member', status: 'active', createdAt: '', updatedAt: '' },
        ],
        cursor: undefined,
      })
      .mockResolvedValueOnce({ items: [], cursor: undefined });

    const board = await service.getBoard('org-1', 't1');
    expect(board.latestTimeTrialName).toBe('TT #2');
    expect(board.groups).toHaveLength(2);
    expect(board.groups[0].group.groupId).toBe('g1');
    expect(board.groups[0].riders.map((r) => r.athleteId)).toEqual(['a1', 'a2', 'a3']);
    expect(board.groups[0].riders[0].latestSkillAverage).toBe(4);
    expect(board.groups[0].coverage.meetsRatio).toBe(true);
    expect(board.groups[1].coverage.meetsRatio).toBe(false);
    expect(board.unassignedAthletes.map((a) => a.athleteId)).toEqual(['a4']);
    expect(board.trailSyncSummary).toEqual({
      totalRiders: 3,
      totalLeaders: 2,
      totalHeadcount: 5,
      groupsCompliant: 1,
      totalGroups: 2,
    });
  });

  it('handles board with no time trials and sorts riders without TT alphabetically', async () => {
    groupRepo.listByTeam.mockResolvedValueOnce({
      items: [
        { groupId: 'g1', teamId: 't1', organizationId: 'org-1', name: 'B Group', description: '', aliases: [], status: 'active', createdAt: '', updatedAt: '' },
        { groupId: 'g0', teamId: 't1', organizationId: 'org-1', name: 'A Group', description: '', aliases: [], status: 'active', createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        { athleteId: 'a1', organizationId: 'org-1', firstName: 'B', lastName: 'Zed', email: '', phone: '', dateOfBirth: null, positions: [], jerseyNumber: null, status: 'active', emergencyContactName: null, emergencyContactPhone: null, notes: null, createdAt: '', updatedAt: '' },
        { athleteId: 'a2', organizationId: 'org-1', firstName: 'A', lastName: 'Ace', email: '', phone: '', dateOfBirth: null, positions: [], jerseyNumber: null, status: 'active', emergencyContactName: null, emergencyContactPhone: null, notes: null, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });
    coachRepo.listByOrganization.mockResolvedValueOnce({ items: [], cursor: undefined });
    timeTrialRepo.listByTeam.mockResolvedValueOnce({ items: [], cursor: undefined });
    skillRepo.listByTeam.mockResolvedValueOnce({ items: [], cursor: undefined });
    groupMemberRepo.listByGroup
      .mockResolvedValueOnce({
        items: [
          { groupMemberId: 'm1', groupId: 'g0', teamId: 't1', organizationId: 'org-1', athleteId: 'a1', role: 'member', status: 'active', createdAt: '', updatedAt: '' },
          { groupMemberId: 'm2', groupId: 'g0', teamId: 't1', organizationId: 'org-1', athleteId: 'a2', role: 'member', status: 'active', createdAt: '', updatedAt: '' },
        ],
        cursor: undefined,
      })
      .mockResolvedValueOnce({ items: [], cursor: undefined });

    const board = await service.getBoard('org-1', 't1');
    expect(board.latestTimeTrialName).toBeNull();
    expect(board.groups[0].riders.map((r) => r.lastName)).toEqual(['Ace', 'Zed']);
  });

  it('moves athletes between groups, unassigns, and throws if target group is missing', async () => {
    groupMemberRepo.getByGroupAndAthlete
      .mockResolvedValueOnce({ groupMemberId: 'gm-old', groupId: 'g1', teamId: 't1', organizationId: 'org-1', athleteId: 'a1', role: 'member', status: 'active', createdAt: '', updatedAt: '' })
      .mockResolvedValueOnce(null);
    groupRepo.getById.mockResolvedValueOnce({ groupId: 'g2', teamId: 't1', organizationId: 'org-1', name: 'G2', description: '', aliases: [], status: 'active', createdAt: '', updatedAt: '' });

    const res = await service.moveAthlete('org-1', 't1', { athleteId: 'a1', fromGroupId: 'g1', toGroupId: 'g2' });
    expect(res.moved).toBe(true);
    expect(groupMemberRepo.remove).toHaveBeenCalledWith('org-1', 'gm-old');
    expect(groupMemberRepo.add).toHaveBeenCalled();

    // Missing target throws
    groupRepo.getById.mockResolvedValueOnce(null);
    await expect(
      service.moveAthlete('org-1', 't1', { athleteId: 'a1', toGroupId: 'missing' }),
    ).rejects.toThrow(NotFoundError);

    // Unassign when not in fromGroupId still publishes cleanly
    groupMemberRepo.getByGroupAndAthlete.mockResolvedValueOnce(null);
    await service.moveAthlete('org-1', 't1', { athleteId: 'a1', fromGroupId: 'g1', toGroupId: null });
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'RideGroupPlacementChanged',
      expect.objectContaining({ toGroupId: null }),
    );
  });

  it('updates group leaders and throws if group missing', async () => {
    groupRepo.getById.mockResolvedValueOnce({ groupId: 'g1', teamId: 't1', organizationId: 'org-1', name: 'G1', description: '', aliases: [], status: 'active', createdAt: '', updatedAt: '' });
    groupRepo.update.mockResolvedValueOnce({ groupId: 'g1', teamId: 't1', organizationId: 'org-1', name: 'G1', description: '', aliases: [], leaderCoachIds: ['c1', 'c2'], status: 'active', createdAt: '', updatedAt: '' });

    const updated = await service.updateGroupLeaders('org-1', 'g1', {
      leaderCoachIds: ['c1', 'c2', 'c1'],
      targetRatio: 5,
      minLeaders: 2,
      sortOrder: 1,
    });
    expect(updated.leaderCoachIds).toEqual(['c1', 'c2']);
    expect(groupRepo.update).toHaveBeenCalledWith('org-1', 'g1', {
      leaderCoachIds: ['c1', 'c2'],
      targetRatio: 5,
      minLeaders: 2,
      sortOrder: 1,
    });

    groupRepo.getById.mockResolvedValueOnce(null);
    await expect(
      service.updateGroupLeaders('org-1', 'missing', { leaderCoachIds: ['c1'] }),
    ).rejects.toThrow(NotFoundError);
  });

  it('enriches rider cards with optional Strava 7d/30d volume when riderActivityRepo is provided', async () => {
    const today = new Date().toISOString().slice(0, 10);
    const riderActivityRepo = {
      upsert: vi.fn(),
      listByAthlete: vi.fn(),
      deleteByAthlete: vi.fn(),
      listByTeam: vi.fn().mockResolvedValueOnce({
        items: [
          {
            organizationId: 'org-1',
            athleteId: 'a1',
            teamId: 't1',
            externalId: 's1',
            activityDate: today,
            sportType: 'MountainBikeRide',
            distanceMeters: 16093.44,
            elevationGainMeters: 304.8,
            movingTimeSeconds: 3600,
            createdAt: '',
            updatedAt: '',
          },
        ],
        cursor: undefined,
      }),
    };

    const withStrava = new RideGroupBoardService(
      groupRepo,
      groupMemberRepo,
      athleteRepo,
      coachRepo,
      timeTrialRepo,
      skillRepo,
      eventPublisher,
      riderActivityRepo,
    );

    groupRepo.listByTeam.mockResolvedValueOnce({ items: [], cursor: undefined });
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        { athleteId: 'a1', organizationId: 'org-1', firstName: 'Zoe', lastName: 'Fast', email: '', phone: '', dateOfBirth: null, positions: [], jerseyNumber: null, status: 'active', emergencyContactName: null, emergencyContactPhone: null, notes: null, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });
    coachRepo.listByOrganization.mockResolvedValueOnce({ items: [], cursor: undefined });
    timeTrialRepo.listByTeam.mockResolvedValueOnce({ items: [], cursor: undefined });
    skillRepo.listByTeam.mockResolvedValueOnce({ items: [], cursor: undefined });

    const board = await withStrava.getBoard('org-1', 't1');
    expect(board.unassignedAthletes[0].stravaMiles7d).toBe(10);
    expect(board.unassignedAthletes[0].stravaMiles30d).toBe(10);
    expect(board.unassignedAthletes[0].stravaElevationFeet30d).toBe(1000);
  });
});
