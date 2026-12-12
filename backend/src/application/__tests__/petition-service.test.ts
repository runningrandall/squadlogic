import type { Athlete } from '../../domain/athlete.js';
import type { Group } from '../../domain/group.js';
import type { GroupMember } from '../../domain/group-member.js';
import type { Petition, PetitionEvidenceSnapshot } from '../../domain/petition.js';
import type { SkillAssessment } from '../../domain/skill-assessment.js';
import type { RiderActivity } from '../../domain/strava-sync.js';
import type { TimeTrial, TimeTrialResult } from '../../domain/time-trial.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { GroupMemberRepository } from '../../ports/group-member-repository.js';
import type { GroupRepository } from '../../ports/group-repository.js';
import type { PetitionRepository } from '../../ports/petition-repository.js';
import type { RiderActivityRepository } from '../../ports/rider-activity-repository.js';
import type { SkillAssessmentRepository } from '../../ports/skill-assessment-repository.js';
import type { TimeTrialRepository } from '../../ports/time-trial-repository.js';
import { PetitionService } from '../petition-service.js';

const NOW = new Date('2026-08-20T15:00:00.000Z');

const mockAthlete: Athlete = {
  athleteId: 'ath-1',
  organizationId: 'org-1',
  firstName: 'Maya',
  lastName: 'Lin',
  email: 'maya@example.com',
  phone: '',
  dateOfBirth: '2011-04-12',
  grade: 10,
  positions: [],
  jerseyNumber: null,
  status: 'active',
  emergencyContactName: null,
  emergencyContactPhone: null,
  stravaAthleteId: 'strava-99',
  notes: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const group1: Group = {
  groupId: 'grp-1',
  teamId: 'team-1',
  organizationId: 'org-1',
  name: 'Varsity Fast',
  description: '',
  aliases: [],
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const group2: Group = {
  ...group1,
  groupId: 'grp-2',
  name: 'JV Endurance',
};

const otherTeamGroup: Group = {
  ...group1,
  groupId: 'grp-other',
  teamId: 'team-2',
  name: 'Devo',
};

function makeEvidence(capturedAt = NOW.toISOString()): PetitionEvidenceSnapshot {
  return {
    capturedAt,
    timeTrials: [],
    latestTimeTrial: null,
    skillAssessments: [],
    latestSkillAverage: null,
    strava: {
      connected: true,
      miles7d: 25,
      elevationFeet7d: 1800,
      rides7d: 3,
      miles30d: 110,
      elevationFeet30d: 8200,
      rides30d: 12,
      pmc: { ctl: 32.1, atl: 36.4, tsb: -4.3 },
    },
  };
}

function makePetition(overrides: Partial<Petition> = {}): Petition {
  return {
    organizationId: 'org-1',
    petitionId: 'pet-1',
    teamId: 'team-1',
    athleteId: 'ath-1',
    athleteName: 'Maya Lin',
    petitionType: 'ride_group_move',
    status: 'draft',
    currentGroupId: 'grp-2',
    currentGroupName: 'JV Endurance',
    requestedGroupId: 'grp-1',
    requestedGroupName: 'Varsity Fast',
    rationale: 'Dropping Group 2 on every climb',
    evidenceSnapshot: makeEvidence(),
    createdBy: 'coach-1',
    appliedToGroup: false,
    createdAt: '2026-08-20T14:00:00.000Z',
    updatedAt: '2026-08-20T14:00:00.000Z',
    ...overrides,
  };
}

describe('PetitionService', () => {
  let petitionRepo: PetitionRepository;
  let athleteRepo: AthleteRepository;
  let groupRepo: GroupRepository;
  let groupMemberRepo: GroupMemberRepository;
  let timeTrialRepo: TimeTrialRepository;
  let skillRepo: SkillAssessmentRepository;
  let activityRepo: RiderActivityRepository;
  let eventPublisher: EventPublisher;
  let service: PetitionService;

  beforeEach(() => {
    petitionRepo = {
      create: vi.fn(async (rec) => ({
        ...rec,
        createdAt: NOW.toISOString(),
        updatedAt: NOW.toISOString(),
      })),
      getById: vi.fn(),
      listByTeam: vi.fn(async () => ({ items: [] })),
      listByAthlete: vi.fn(async () => ({ items: [] })),
      update: vi.fn(async (_org, _id, patch) => makePetition(patch)),
    };
    athleteRepo = {
      create: vi.fn(),
      getById: vi.fn(async () => mockAthlete),
      listByOrganization: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    groupRepo = {
      create: vi.fn(),
      getById: vi.fn(async (_org, id) => {
        if (id === 'grp-1') return group1;
        if (id === 'grp-2') return group2;
        if (id === 'grp-other') return otherTeamGroup;
        return null;
      }),
      listByTeam: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    groupMemberRepo = {
      add: vi.fn(),
      getById: vi.fn(),
      getByGroupAndAthlete: vi.fn(),
      listByGroup: vi.fn(),
      listByAthlete: vi.fn(async () => ({ items: [] })),
      update: vi.fn(),
      remove: vi.fn(),
    };
    timeTrialRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      listByTeam: vi.fn(async () => ({ items: [] })),
      delete: vi.fn(),
      upsertResult: vi.fn(),
      listResultsByTimeTrial: vi.fn(async () => ({ items: [] })),
      listResultsByAthlete: vi.fn(async () => ({ items: [] })),
    };
    skillRepo = {
      create: vi.fn(),
      listByTeam: vi.fn(),
      listByAthlete: vi.fn(async () => ({ items: [] })),
      delete: vi.fn(),
    };
    activityRepo = {
      upsert: vi.fn(),
      listByAthlete: vi.fn(async () => ({ items: [] })),
      listByTeam: vi.fn(),
      deleteByAthlete: vi.fn(),
    };
    eventPublisher = {
      publish: vi.fn(async () => {}),
    };

    service = new PetitionService(
      petitionRepo,
      athleteRepo,
      groupRepo,
      groupMemberRepo,
      timeTrialRepo,
      skillRepo,
      activityRepo,
      eventPublisher,
    );
  });

  it('builds complete evidence snapshot from TT ranks, skills, Strava volume, and PMC', async () => {
    const trials: TimeTrial[] = [
      {
        timeTrialId: 'tt-1',
        organizationId: 'org-1',
        teamId: 'team-1',
        name: 'Preseason Loop TT',
        courseName: 'Corner Canyon',
        date: '2026-08-10',
        laps: 1,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const athleteResults: TimeTrialResult[] = [
      {
        organizationId: 'org-1',
        timeTrialId: 'tt-1',
        teamId: 'team-1',
        athleteId: 'ath-1',
        recordedDate: '2026-08-10',
        durationSeconds: 780,
        lapsCompleted: 1,
        createdAt: '',
        updatedAt: '',
      },
      {
        organizationId: 'org-1',
        timeTrialId: 'tt-other',
        teamId: 'team-2',
        athleteId: 'ath-1',
        recordedDate: '2026-08-11',
        durationSeconds: 700,
        lapsCompleted: 1,
        createdAt: '',
        updatedAt: '',
      },
    ];
    const allTt1Results: TimeTrialResult[] = [
      { ...athleteResults[0], athleteId: 'ath-fast', durationSeconds: 740 },
      athleteResults[0],
      { ...athleteResults[0], athleteId: 'ath-slow', durationSeconds: 820 },
    ];
    const skills: SkillAssessment[] = [
      {
        assessmentId: 'sk-1',
        organizationId: 'org-1',
        teamId: 'team-1',
        athleteId: 'ath-1',
        assessedAt: '2026-08-01',
        label: 'Baseline',
        scores: { cornering: 3, braking: 3 },
        averageScore: 3,
        assessedBy: 'coach-1',
        createdAt: '',
        updatedAt: '',
      },
      {
        assessmentId: 'sk-2',
        organizationId: 'org-1',
        teamId: 'team-1',
        athleteId: 'ath-1',
        assessedAt: '2026-08-15',
        label: 'Mid-August Check',
        scores: { cornering: 4, braking: 3.5, descending: 4 },
        averageScore: 3.83,
        assessedBy: 'coach-1',
        createdAt: '',
        updatedAt: '',
      },
    ];
    const activities: RiderActivity[] = [
      {
        organizationId: 'org-1',
        athleteId: 'ath-1',
        teamId: 'team-1',
        externalId: 'act-1',
        activityDate: '2026-08-18',
        sportType: 'MountainBikeRide',
        distanceMeters: 16093.44, // 10 mi
        elevationGainMeters: 304.8, // 1000 ft
        movingTimeSeconds: 3600,
        trainingLoad: 65,
        createdAt: '',
        updatedAt: '',
      },
      {
        organizationId: 'org-1',
        athleteId: 'ath-1',
        teamId: 'team-1',
        externalId: 'act-2',
        activityDate: '2026-08-01',
        sportType: 'MountainBikeRide',
        distanceMeters: 24140.16, // 15 mi
        elevationGainMeters: 457.2, // 1500 ft
        movingTimeSeconds: 5400,
        trainingLoad: 90,
        createdAt: '',
        updatedAt: '',
      },
    ];

    vi.mocked(timeTrialRepo.listByTeam).mockResolvedValue({ items: trials });
    vi.mocked(timeTrialRepo.listResultsByAthlete).mockResolvedValue({
      items: athleteResults,
    });
    vi.mocked(timeTrialRepo.listResultsByTimeTrial).mockResolvedValue({
      items: allTt1Results,
    });
    vi.mocked(skillRepo.listByAthlete).mockResolvedValue({ items: skills });
    vi.mocked(activityRepo.listByAthlete).mockResolvedValue({ items: activities });

    const snapshot = await service.buildEvidenceSnapshot(
      'org-1',
      'team-1',
      'ath-1',
      NOW,
    );

    expect(snapshot.capturedAt).toBe(NOW.toISOString());
    expect(snapshot.timeTrials).toHaveLength(1);
    expect(snapshot.latestTimeTrial).toEqual({
      timeTrialId: 'tt-1',
      timeTrialName: 'Preseason Loop TT',
      recordedDate: '2026-08-10',
      durationSeconds: 780,
      lapsCompleted: 1,
      rank: 2,
      totalParticipants: 3,
    });
    expect(snapshot.skillAssessments).toHaveLength(2);
    expect(snapshot.latestSkillAverage).toBe(3.83);
    expect(snapshot.strava.connected).toBe(true);
    expect(snapshot.strava.miles7d).toBe(10);
    expect(snapshot.strava.elevationFeet7d).toBe(1000);
    expect(snapshot.strava.rides7d).toBe(1);
    expect(snapshot.strava.miles30d).toBe(25);
    expect(snapshot.strava.elevationFeet30d).toBe(2500);
    expect(snapshot.strava.rides30d).toBe(2);
    expect(snapshot.strava.pmc).not.toBeNull();
    expect(typeof snapshot.strava.pmc?.ctl).toBe('number');
  });

  it('handles empty evidence snapshot when athlete has no TT, skills, or Strava data', async () => {
    vi.mocked(athleteRepo.getById).mockResolvedValue({
      ...mockAthlete,
      stravaAthleteId: null,
    });
    const snapshot = await service.buildEvidenceSnapshot(
      'org-1',
      'team-1',
      'ath-1',
      NOW,
    );
    expect(snapshot.latestTimeTrial).toBeNull();
    expect(snapshot.latestSkillAverage).toBeNull();
    expect(snapshot.strava.connected).toBe(false);
    expect(snapshot.strava.pmc).toBeNull();
  });

  it('creates draft petition with auto-resolved current group and supports submitImmediately', async () => {
    const existingMembership: GroupMember = {
      groupMemberId: 'gm-1',
      groupId: 'grp-2',
      teamId: 'team-1',
      organizationId: 'org-1',
      athleteId: 'ath-1',
      role: 'member',
      status: 'active',
      createdAt: '',
      updatedAt: '',
    };
    vi.mocked(groupMemberRepo.listByAthlete).mockResolvedValue({
      items: [existingMembership],
    });

    const draft = await service.createPetition(
      'org-1',
      'team-1',
      {
        athleteId: 'ath-1',
        petitionType: 'ride_group_move',
        requestedGroupId: 'grp-1',
        rationale: 'Ready to move up',
        submitImmediately: false,
      },
      'coach-1',
      NOW,
    );

    expect(draft.status).toBe('draft');
    expect(draft.currentGroupId).toBe('grp-2');
    expect(draft.currentGroupName).toBe('JV Endurance');
    expect(draft.requestedGroupName).toBe('Varsity Fast');
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'PetitionCreated',
      expect.objectContaining({ status: 'draft' }),
    );

    const submitted = await service.createPetition(
      'org-1',
      'team-1',
      {
        athleteId: 'ath-1',
        petitionType: 'category_upgrade',
        currentGroupId: 'grp-2',
        currentCategory: 'JV2 Girls',
        requestedCategory: 'JV1 Girls',
        rationale: 'Podiumed twice',
        submitImmediately: true,
      },
      'coach-1',
      NOW,
    );

    expect(submitted.status).toBe('submitted');
    expect(submitted.submittedAt).toBe(NOW.toISOString());
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'PetitionSubmitted',
      expect.objectContaining({ submittedBy: 'coach-1' }),
    );
  });

  it('validates createPetition error cases', async () => {
    vi.mocked(athleteRepo.getById).mockResolvedValueOnce(null);
    await expect(
      service.createPetition(
        'org-1',
        'team-1',
        {
          athleteId: 'missing',
          petitionType: 'category_upgrade',
          requestedCategory: 'Varsity',
          rationale: 'Test',
          submitImmediately: false,
        },
        'coach-1',
      ),
    ).rejects.toThrow(NotFoundError);

    await expect(
      service.createPetition(
        'org-1',
        'team-1',
        {
          athleteId: 'ath-1',
          petitionType: 'ride_group_move',
          currentGroupId: 'missing-group',
          requestedGroupId: 'grp-1',
          rationale: 'Test',
          submitImmediately: false,
        },
        'coach-1',
      ),
    ).rejects.toThrow(NotFoundError);

    await expect(
      service.createPetition(
        'org-1',
        'team-1',
        {
          athleteId: 'ath-1',
          petitionType: 'ride_group_move',
          requestedGroupId: 'missing-group',
          rationale: 'Test',
          submitImmediately: false,
        },
        'coach-1',
      ),
    ).rejects.toThrow(NotFoundError);

    await expect(
      service.createPetition(
        'org-1',
        'team-1',
        {
          athleteId: 'ath-1',
          petitionType: 'ride_group_move',
          requestedGroupId: 'grp-other',
          rationale: 'Wrong team group',
          submitImmediately: false,
        },
        'coach-1',
      ),
    ).rejects.toThrow(ValidationError);

    await expect(
      service.createPetition(
        'org-1',
        'team-1',
        {
          athleteId: 'ath-1',
          petitionType: 'ride_group_move',
          currentGroupId: 'grp-1',
          requestedGroupId: 'grp-1',
          rationale: 'Same group',
          submitImmediately: false,
        },
        'coach-1',
      ),
    ).rejects.toThrow(ValidationError);
  });

  it('lists team petitions with and without filters, lists athlete petitions, and enforces team match on get', async () => {
    const p1 = makePetition({
      petitionId: 'p1',
      status: 'draft',
      petitionType: 'ride_group_move',
      createdAt: '2026-08-18T10:00:00.000Z',
    });
    const p2 = makePetition({
      petitionId: 'p2',
      status: 'submitted',
      petitionType: 'category_upgrade',
      createdAt: '2026-08-19T10:00:00.000Z',
    });

    vi.mocked(petitionRepo.listByTeam).mockResolvedValue({
      items: [p1, p2],
      cursor: undefined,
    });
    const unfiltered = await service.listTeamPetitions('org-1', 'team-1');
    expect(unfiltered.items.map((p) => p.petitionId)).toEqual(['p2', 'p1']);

    const byStatus = await service.listTeamPetitions('org-1', 'team-1', {
      status: 'submitted',
    });
    expect(byStatus.items.map((p) => p.petitionId)).toEqual(['p2']);

    const byType = await service.listTeamPetitions('org-1', 'team-1', {
      type: 'ride_group_move',
    });
    expect(byType.items.map((p) => p.petitionId)).toEqual(['p1']);

    vi.mocked(petitionRepo.listByAthlete).mockResolvedValue({
      items: [p1, p2],
      cursor: 'next',
    });
    const athleteList = await service.listAthletePetitions('org-1', 'ath-1');
    expect(athleteList.items.map((p) => p.petitionId)).toEqual(['p2', 'p1']);
    expect(athleteList.cursor).toBe('next');

    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(p1);
    expect(await service.getPetition('org-1', 'p1', 'team-1')).toEqual(p1);

    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(p1);
    await expect(service.getPetition('org-1', 'p1', 'team-other')).rejects.toThrow(
      NotFoundError,
    );
  });

  it('updates draft petitions, refreshes evidence, and rejects edits on non-draft petitions', async () => {
    vi.mocked(petitionRepo.getById).mockResolvedValue(makePetition());

    const updated = await service.updatePetition(
      'org-1',
      'pet-1',
      {
        rationale: 'Updated strong TT result',
        currentGroupId: 'grp-2',
        requestedGroupId: 'grp-1',
        refreshEvidence: true,
      },
      'team-1',
      NOW,
    );
    expect(updated.rationale).toBe('Updated strong TT result');
    expect(petitionRepo.update).toHaveBeenCalledWith(
      'org-1',
      'pet-1',
      expect.objectContaining({
        rationale: 'Updated strong TT result',
        evidenceSnapshot: expect.objectContaining({ capturedAt: NOW.toISOString() }),
      }),
    );

    // Switch type to category_upgrade with category
    await service.updatePetition(
      'org-1',
      'pet-1',
      {
        petitionType: 'category_upgrade',
        currentCategory: 'Freshman',
        requestedCategory: 'JV2',
        currentGroupId: null,
        requestedGroupId: null,
      },
      'team-1',
      NOW,
    );

    // Reject missing requestedCategory when category petition
    await expect(
      service.updatePetition(
        'org-1',
        'pet-1',
        { petitionType: 'category_upgrade', requestedCategory: null },
        'team-1',
      ),
    ).rejects.toThrow(ValidationError);

    // Reject missing requestedGroupId on ride_group_move
    await expect(
      service.updatePetition(
        'org-1',
        'pet-1',
        { requestedGroupId: null },
        'team-1',
      ),
    ).rejects.toThrow(ValidationError);

    // Reject same current & requested group
    await expect(
      service.updatePetition(
        'org-1',
        'pet-1',
        { requestedGroupId: 'grp-2' },
        'team-1',
      ),
    ).rejects.toThrow(ValidationError);

    // Reject missing currentGroupId / requestedGroupId / wrong team group
    await expect(
      service.updatePetition('org-1', 'pet-1', { currentGroupId: 'nope' }, 'team-1'),
    ).rejects.toThrow(NotFoundError);
    await expect(
      service.updatePetition('org-1', 'pet-1', { requestedGroupId: 'nope' }, 'team-1'),
    ).rejects.toThrow(NotFoundError);
    await expect(
      service.updatePetition('org-1', 'pet-1', { requestedGroupId: 'grp-other' }, 'team-1'),
    ).rejects.toThrow(ValidationError);

    // Reject editing submitted petition
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'submitted' }),
    );
    await expect(
      service.updatePetition('org-1', 'pet-1', { rationale: 'Nope' }, 'team-1'),
    ).rejects.toThrow(ValidationError);
  });

  it('refreshes evidence on draft/submitted petitions and rejects decided petitions', async () => {
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'submitted' }),
    );
    await service.refreshEvidence('org-1', 'pet-1', 'team-1', NOW);
    expect(petitionRepo.update).toHaveBeenCalledWith(
      'org-1',
      'pet-1',
      expect.objectContaining({
        evidenceSnapshot: expect.objectContaining({ capturedAt: NOW.toISOString() }),
      }),
    );

    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'approved' }),
    );
    await expect(
      service.refreshEvidence('org-1', 'pet-1', 'team-1', NOW),
    ).rejects.toThrow(ValidationError);
  });

  it('submits draft petition and auto-refreshes stale evidence', async () => {
    const staleDate = new Date(NOW.getTime() - 48 * 60 * 60 * 1000).toISOString();
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'draft', evidenceSnapshot: makeEvidence(staleDate) }),
    );

    await service.submitPetition(
      'org-1',
      'pet-1',
      'admin-1',
      { teamId: 'team-1' },
      NOW,
    );

    expect(petitionRepo.update).toHaveBeenCalledWith(
      'org-1',
      'pet-1',
      expect.objectContaining({
        status: 'submitted',
        submittedBy: 'admin-1',
        evidenceSnapshot: expect.objectContaining({ capturedAt: NOW.toISOString() }),
      }),
    );

    // Fresh evidence without refreshEvidence flag does not re-snapshot
    vi.mocked(petitionRepo.update).mockClear();
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'draft', evidenceSnapshot: makeEvidence(NOW.toISOString()) }),
    );
    await service.submitPetition('org-1', 'pet-1', 'admin-1', { teamId: 'team-1' }, NOW);
    const updateArg = vi.mocked(petitionRepo.update).mock.calls[0][2];
    expect(updateArg.evidenceSnapshot).toBeUndefined();
  });

  it('approves ride_group_move petition and moves GroupMember cleanly', async () => {
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'submitted' }),
    );
    vi.mocked(groupMemberRepo.listByAthlete).mockResolvedValueOnce({
      items: [
        {
          groupMemberId: 'gm-old',
          groupId: 'grp-2',
          teamId: 'team-1',
          organizationId: 'org-1',
          athleteId: 'ath-1',
          role: 'member',
          status: 'active',
          createdAt: '',
          updatedAt: '',
        },
        {
          groupMemberId: 'gm-other-team',
          groupId: 'grp-other',
          teamId: 'team-2',
          organizationId: 'org-1',
          athleteId: 'ath-1',
          role: 'member',
          status: 'active',
          createdAt: '',
          updatedAt: '',
        },
      ],
    });

    const decided = await service.decidePetition(
      'org-1',
      'pet-1',
      {
        decision: 'approved',
        decisionNotes: 'Approved by head coach',
        applyRideGroupMove: true,
      },
      'admin-1',
      'team-1',
      NOW,
    );

    expect(groupMemberRepo.remove).toHaveBeenCalledWith('org-1', 'gm-old');
    expect(groupMemberRepo.remove).not.toHaveBeenCalledWith('org-1', 'gm-other-team');
    expect(groupMemberRepo.add).toHaveBeenCalledWith(
      expect.objectContaining({
        groupId: 'grp-1',
        teamId: 'team-1',
        athleteId: 'ath-1',
      }),
    );
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'RideGroupPlacementChanged',
      expect.objectContaining({ toGroupId: 'grp-1', petitionId: 'pet-1' }),
    );
    expect(decided.appliedToGroup).toBe(true);
  });

  it('skips duplicate GroupMember add if already in target group and handles missing target group or denial', async () => {
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'submitted' }),
    );
    vi.mocked(groupMemberRepo.listByAthlete).mockResolvedValueOnce({
      items: [
        {
          groupMemberId: 'gm-already',
          groupId: 'grp-1',
          teamId: 'team-1',
          organizationId: 'org-1',
          athleteId: 'ath-1',
          role: 'member',
          status: 'active',
          createdAt: '',
          updatedAt: '',
        },
      ],
    });

    await service.decidePetition(
      'org-1',
      'pet-1',
      { decision: 'approved', applyRideGroupMove: true },
      'admin-1',
      'team-1',
      NOW,
    );
    expect(groupMemberRepo.add).not.toHaveBeenCalled();

    // Missing requested group throws NotFoundError
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'submitted', requestedGroupId: 'deleted-grp' }),
    );
    await expect(
      service.decidePetition(
        'org-1',
        'pet-1',
        { decision: 'approved', applyRideGroupMove: true },
        'admin-1',
        'team-1',
        NOW,
      ),
    ).rejects.toThrow(NotFoundError);

    // Denial does not move group
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'submitted' }),
    );
    const denied = await service.decidePetition(
      'org-1',
      'pet-1',
      { decision: 'denied', decisionNotes: 'Need 1 more TT', applyRideGroupMove: true },
      'admin-1',
      'team-1',
      NOW,
    );
    expect(denied.appliedToGroup).toBe(false);
  });

  it('reopens submitted or denied petitions back to draft and rejects approved petitions', async () => {
    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'denied' }),
    );
    const reopened = await service.reopenPetition('org-1', 'pet-1', 'team-1');
    expect(reopened.status).toBe('draft');
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'PetitionReopened',
      expect.objectContaining({ petitionId: 'pet-1' }),
    );

    vi.mocked(petitionRepo.getById).mockResolvedValueOnce(
      makePetition({ status: 'approved' }),
    );
    await expect(
      service.reopenPetition('org-1', 'pet-1', 'team-1'),
    ).rejects.toThrow(ValidationError);
  });
});
