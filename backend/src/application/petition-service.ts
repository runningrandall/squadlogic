import { randomUUID } from 'node:crypto';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import {
  assertPetitionTransition,
  type CreatePetitionDto,
  type DecidePetitionDto,
  type EvidenceSkillAssessment,
  type EvidenceTimeTrialEntry,
  type Petition,
  type PetitionEvidenceSnapshot,
  type PetitionStatus,
  type PetitionType,
  type UpdatePetitionDto,
} from '../domain/petition.js';
import { aggregateRiderVolume, type RiderActivity } from '../domain/strava-sync.js';
import { computePmcSeries } from '../domain/training-analytics.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { GroupMemberRepository } from '../ports/group-member-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type {
  PetitionRepository,
  UpdatePetitionRecord,
} from '../ports/petition-repository.js';
import type { RiderActivityRepository } from '../ports/rider-activity-repository.js';
import type { SkillAssessmentRepository } from '../ports/skill-assessment-repository.js';
import type { TimeTrialRepository } from '../ports/time-trial-repository.js';

const EVIDENCE_STALE_MS = 24 * 60 * 60 * 1000;
const MAX_TT_EVIDENCE_ITEMS = 5;
const MAX_SKILL_EVIDENCE_ITEMS = 5;

export interface ListTeamPetitionsFilters extends ListOptions {
  status?: PetitionStatus;
  type?: PetitionType;
}

export interface SubmitPetitionOptions {
  teamId?: string;
  refreshEvidence?: boolean;
}

async function loadAllPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    all.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return all;
}

export class PetitionService {
  constructor(
    private readonly petitionRepo: PetitionRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly groupRepo: GroupRepository,
    private readonly groupMemberRepo: GroupMemberRepository,
    private readonly timeTrialRepo: TimeTrialRepository,
    private readonly skillAssessmentRepo: SkillAssessmentRepository,
    private readonly riderActivityRepo: RiderActivityRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async buildEvidenceSnapshot(
    organizationId: string,
    teamId: string,
    athleteId: string,
    now: Date = new Date(),
  ): Promise<PetitionEvidenceSnapshot> {
    const [athlete, teamTrials, athleteTtResults, skillAssessments, activities] =
      await Promise.all([
        this.athleteRepo.getById(organizationId, athleteId),
        loadAllPages((cursor) =>
          this.timeTrialRepo.listByTeam(organizationId, teamId, { limit: 100, cursor }),
        ),
        loadAllPages((cursor) =>
          this.timeTrialRepo.listResultsByAthlete(organizationId, athleteId, {
            limit: 100,
            cursor,
          }),
        ),
        loadAllPages((cursor) =>
          this.skillAssessmentRepo.listByAthlete(organizationId, athleteId, {
            limit: 100,
            cursor,
          }),
        ),
        loadAllPages<RiderActivity>((cursor) =>
          this.riderActivityRepo.listByAthlete(organizationId, athleteId, {
            limit: 200,
            cursor,
          }),
        ),
      ]);

    const trialNameById = new Map(teamTrials.map((t) => [t.timeTrialId, t.name]));

    const teamTtResults = athleteTtResults
      .filter((r) => r.teamId === teamId)
      .sort(
        (a, b) =>
          b.recordedDate.localeCompare(a.recordedDate) ||
          b.timeTrialId.localeCompare(a.timeTrialId),
      )
      .slice(0, MAX_TT_EVIDENCE_ITEMS);

    const timeTrials: EvidenceTimeTrialEntry[] = await Promise.all(
      teamTtResults.map(async (result) => {
        const trialResults = await loadAllPages((cursor) =>
          this.timeTrialRepo.listResultsByTimeTrial(organizationId, result.timeTrialId, {
            limit: 200,
            cursor,
          }),
        );
        const sorted = [...trialResults].sort(
          (a, b) => a.durationSeconds - b.durationSeconds,
        );
        const rankIdx = sorted.findIndex((r) => r.athleteId === athleteId);
        return {
          timeTrialId: result.timeTrialId,
          timeTrialName: trialNameById.get(result.timeTrialId) ?? null,
          recordedDate: result.recordedDate,
          durationSeconds: result.durationSeconds,
          lapsCompleted: result.lapsCompleted,
          rank: rankIdx >= 0 ? rankIdx + 1 : null,
          totalParticipants: sorted.length > 0 ? sorted.length : null,
        };
      }),
    );

    const recentSkills: EvidenceSkillAssessment[] = skillAssessments
      .filter((a) => a.teamId === teamId)
      .sort(
        (a, b) =>
          b.assessedAt.localeCompare(a.assessedAt) ||
          b.assessmentId.localeCompare(a.assessmentId),
      )
      .slice(0, MAX_SKILL_EVIDENCE_ITEMS)
      .map((a) => ({
        assessmentId: a.assessmentId,
        assessedAt: a.assessedAt,
        label: a.label,
        averageScore: a.averageScore,
        scores: a.scores,
      }));

    const volume = aggregateRiderVolume(activities, now);
    const todayIso = now.toISOString().slice(0, 10);
    let pmc: { ctl: number; atl: number; tsb: number } | null = null;
    if (activities.length > 0) {
      const series = computePmcSeries(activities, todayIso, todayIso);
      const latest = series[series.length - 1];
      pmc = {
        ctl: latest.fitnessCtl,
        atl: latest.fatigueAtl,
        tsb: latest.formTsb,
      };
    }

    return {
      capturedAt: now.toISOString(),
      timeTrials,
      latestTimeTrial: timeTrials[0] ?? null,
      skillAssessments: recentSkills,
      latestSkillAverage: recentSkills[0]?.averageScore ?? null,
      strava: {
        connected: Boolean(athlete?.stravaAthleteId) || activities.length > 0,
        miles7d: volume.miles7d,
        elevationFeet7d: volume.elevationFeet7d,
        rides7d: volume.rides7d,
        miles30d: volume.miles30d,
        elevationFeet30d: volume.elevationFeet30d,
        rides30d: volume.rides30d,
        pmc,
      },
    };
  }

  async createPetition(
    organizationId: string,
    teamId: string,
    dto: CreatePetitionDto,
    actorUserId: string,
    now: Date = new Date(),
  ): Promise<Petition> {
    const athlete = await this.athleteRepo.getById(organizationId, dto.athleteId);
    if (!athlete) {
      throw new NotFoundError(`Athlete ${dto.athleteId} not found`);
    }

    let currentGroupId = dto.currentGroupId;
    let currentGroupName: string | undefined;

    if (currentGroupId) {
      const group = await this.groupRepo.getById(organizationId, currentGroupId);
      if (!group) {
        throw new NotFoundError(`Group ${currentGroupId} not found`);
      }
      currentGroupName = group.name;
    } else {
      const memberships = await loadAllPages((cursor) =>
        this.groupMemberRepo.listByAthlete(organizationId, dto.athleteId, {
          limit: 50,
          cursor,
        }),
      );
      const activeTeamMembership = memberships.find(
        (m) => m.teamId === teamId && m.status === 'active',
      );
      if (activeTeamMembership) {
        const group = await this.groupRepo.getById(
          organizationId,
          activeTeamMembership.groupId,
        );
        if (group) {
          currentGroupId = group.groupId;
          currentGroupName = group.name;
        }
      }
    }

    let requestedGroupId = dto.requestedGroupId;
    let requestedGroupName: string | undefined;

    if (requestedGroupId) {
      const requestedGroup = await this.groupRepo.getById(
        organizationId,
        requestedGroupId,
      );
      if (!requestedGroup) {
        throw new NotFoundError(`Group ${requestedGroupId} not found`);
      }
      if (requestedGroup.teamId !== teamId) {
        throw new ValidationError(
          `Requested group ${requestedGroupId} does not belong to team ${teamId}`,
        );
      }
      requestedGroupId = requestedGroup.groupId;
      requestedGroupName = requestedGroup.name;
    }

    if (
      dto.petitionType === 'ride_group_move' &&
      currentGroupId &&
      requestedGroupId &&
      currentGroupId === requestedGroupId
    ) {
      throw new ValidationError(
        'Requested ride group must differ from current ride group',
      );
    }

    const evidenceSnapshot = await this.buildEvidenceSnapshot(
      organizationId,
      teamId,
      dto.athleteId,
      now,
    );

    const isSubmitted = dto.submitImmediately || dto.status === 'submitted';
    const petitionId = randomUUID();
    const athleteName = `${athlete.firstName} ${athlete.lastName}`.trim();

    const petition = await this.petitionRepo.create({
      organizationId,
      petitionId,
      teamId,
      athleteId: dto.athleteId,
      athleteName,
      petitionType: dto.petitionType,
      status: isSubmitted ? 'submitted' : 'draft',
      currentGroupId,
      currentGroupName,
      requestedGroupId,
      requestedGroupName,
      currentCategory: dto.currentCategory,
      requestedCategory: dto.requestedCategory,
      rationale: dto.rationale,
      evidenceSnapshot,
      createdBy: actorUserId,
      ...(isSubmitted && {
        submittedAt: now.toISOString(),
        submittedBy: actorUserId,
      }),
      appliedToGroup: false,
    });

    await this.eventPublisher.publish('PetitionCreated', {
      organizationId,
      teamId,
      petitionId,
      athleteId: dto.athleteId,
      petitionType: dto.petitionType,
      status: petition.status,
    });

    if (isSubmitted) {
      await this.eventPublisher.publish('PetitionSubmitted', {
        organizationId,
        teamId,
        petitionId,
        athleteId: dto.athleteId,
        submittedBy: actorUserId,
      });
    }

    return petition;
  }

  async listTeamPetitions(
    organizationId: string,
    teamId: string,
    filters?: ListTeamPetitionsFilters,
  ): Promise<ListResult<Petition>> {
    const hasFilters = Boolean(filters?.status || filters?.type);
    if (hasFilters) {
      const all = await loadAllPages((cursor) =>
        this.petitionRepo.listByTeam(organizationId, teamId, { limit: 200, cursor }),
      );
      const filtered = all
        .filter((p) => {
          if (filters?.status && p.status !== filters.status) return false;
          if (filters?.type && p.petitionType !== filters.type) return false;
          return true;
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      return { items: filtered };
    }

    const result = await this.petitionRepo.listByTeam(organizationId, teamId, {
      limit: filters?.limit,
      cursor: filters?.cursor,
    });

    return {
      items: [...result.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      cursor: result.cursor,
    };
  }

  async listAthletePetitions(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<Petition>> {
    const result = await this.petitionRepo.listByAthlete(
      organizationId,
      athleteId,
      options,
    );
    return {
      items: [...result.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      cursor: result.cursor,
    };
  }

  async getPetition(
    organizationId: string,
    petitionId: string,
    teamId?: string,
  ): Promise<Petition> {
    const petition = await this.petitionRepo.getById(organizationId, petitionId);
    if (!petition || (teamId && petition.teamId !== teamId)) {
      throw new NotFoundError(`Petition ${petitionId} not found`);
    }
    return petition;
  }

  async updatePetition(
    organizationId: string,
    petitionId: string,
    dto: UpdatePetitionDto,
    teamId?: string,
    now: Date = new Date(),
  ): Promise<Petition> {
    const existing = await this.getPetition(organizationId, petitionId, teamId);
    if (existing.status !== 'draft') {
      throw new ValidationError('Only draft petitions can be edited');
    }

    const patch: UpdatePetitionRecord = {};
    const effectiveType = dto.petitionType ?? existing.petitionType;

    if (dto.petitionType !== undefined) {
      patch.petitionType = dto.petitionType;
    }
    if (dto.rationale !== undefined) {
      patch.rationale = dto.rationale;
    }

    let effectiveCurrentGroupId = existing.currentGroupId ?? undefined;
    if (dto.currentGroupId !== undefined) {
      if (dto.currentGroupId === null) {
        effectiveCurrentGroupId = undefined;
      } else {
        const group = await this.groupRepo.getById(organizationId, dto.currentGroupId);
        if (!group) {
          throw new NotFoundError(`Group ${dto.currentGroupId} not found`);
        }
        effectiveCurrentGroupId = group.groupId;
        patch.currentGroupId = group.groupId;
        patch.currentGroupName = group.name;
      }
    }

    let effectiveRequestedGroupId = existing.requestedGroupId ?? undefined;
    if (dto.requestedGroupId !== undefined) {
      if (dto.requestedGroupId === null) {
        effectiveRequestedGroupId = undefined;
      } else {
        const group = await this.groupRepo.getById(organizationId, dto.requestedGroupId);
        if (!group) {
          throw new NotFoundError(`Group ${dto.requestedGroupId} not found`);
        }
        if (group.teamId !== existing.teamId) {
          throw new ValidationError(
            `Requested group ${dto.requestedGroupId} does not belong to team ${existing.teamId}`,
          );
        }
        effectiveRequestedGroupId = group.groupId;
        patch.requestedGroupId = group.groupId;
        patch.requestedGroupName = group.name;
      }
    }

    if (dto.currentCategory !== undefined && dto.currentCategory !== null) {
      patch.currentCategory = dto.currentCategory;
    }

    let effectiveRequestedCategory = existing.requestedCategory ?? undefined;
    if (dto.requestedCategory !== undefined) {
      if (dto.requestedCategory === null) {
        effectiveRequestedCategory = undefined;
      } else {
        effectiveRequestedCategory = dto.requestedCategory;
        patch.requestedCategory = dto.requestedCategory;
      }
    }

    if (effectiveType === 'ride_group_move') {
      if (!effectiveRequestedGroupId) {
        throw new ValidationError(
          'requestedGroupId is required for ride_group_move petitions',
        );
      }
      if (
        effectiveCurrentGroupId &&
        effectiveCurrentGroupId === effectiveRequestedGroupId
      ) {
        throw new ValidationError(
          'Requested ride group must differ from current ride group',
        );
      }
    } else if (!effectiveRequestedCategory) {
      throw new ValidationError(
        'requestedCategory is required for category petitions',
      );
    }

    if (dto.refreshEvidence) {
      patch.evidenceSnapshot = await this.buildEvidenceSnapshot(
        organizationId,
        existing.teamId,
        existing.athleteId,
        now,
      );
    }

    return this.petitionRepo.update(organizationId, petitionId, patch);
  }

  async refreshEvidence(
    organizationId: string,
    petitionId: string,
    teamId?: string,
    now: Date = new Date(),
  ): Promise<Petition> {
    const existing = await this.getPetition(organizationId, petitionId, teamId);
    if (existing.status === 'approved' || existing.status === 'denied') {
      throw new ValidationError(
        'Cannot refresh evidence on a decided petition',
      );
    }

    const evidenceSnapshot = await this.buildEvidenceSnapshot(
      organizationId,
      existing.teamId,
      existing.athleteId,
      now,
    );

    return this.petitionRepo.update(organizationId, petitionId, {
      evidenceSnapshot,
    });
  }

  async submitPetition(
    organizationId: string,
    petitionId: string,
    actorUserId: string,
    options?: SubmitPetitionOptions,
    now: Date = new Date(),
  ): Promise<Petition> {
    const existing = await this.getPetition(
      organizationId,
      petitionId,
      options?.teamId,
    );
    assertPetitionTransition(existing.status, 'submitted');

    const capturedMs = Date.parse(existing.evidenceSnapshot?.capturedAt ?? '');
    const isStale =
      Number.isNaN(capturedMs) || now.getTime() - capturedMs > EVIDENCE_STALE_MS;

    const patch: UpdatePetitionRecord = {
      status: 'submitted',
      submittedAt: now.toISOString(),
      submittedBy: actorUserId,
    };

    if (options?.refreshEvidence || isStale) {
      patch.evidenceSnapshot = await this.buildEvidenceSnapshot(
        organizationId,
        existing.teamId,
        existing.athleteId,
        now,
      );
    }

    const updated = await this.petitionRepo.update(organizationId, petitionId, patch);

    await this.eventPublisher.publish('PetitionSubmitted', {
      organizationId,
      teamId: existing.teamId,
      petitionId,
      athleteId: existing.athleteId,
      submittedBy: actorUserId,
    });

    return updated;
  }

  async decidePetition(
    organizationId: string,
    petitionId: string,
    dto: DecidePetitionDto,
    actorUserId: string,
    teamId?: string,
    now: Date = new Date(),
  ): Promise<Petition> {
    const existing = await this.getPetition(organizationId, petitionId, teamId);
    assertPetitionTransition(existing.status, dto.decision);

    let appliedToGroup = false;

    if (
      dto.decision === 'approved' &&
      existing.petitionType === 'ride_group_move' &&
      dto.applyRideGroupMove !== false &&
      existing.requestedGroupId
    ) {
      const targetGroup = await this.groupRepo.getById(
        organizationId,
        existing.requestedGroupId,
      );
      if (!targetGroup) {
        throw new NotFoundError(`Group ${existing.requestedGroupId} not found`);
      }

      const memberships = await loadAllPages((cursor) =>
        this.groupMemberRepo.listByAthlete(organizationId, existing.athleteId, {
          limit: 50,
          cursor,
        }),
      );

      let alreadyInTarget = false;
      for (const membership of memberships) {
        if (membership.teamId !== existing.teamId || membership.status !== 'active') {
          continue;
        }
        if (membership.groupId === existing.requestedGroupId) {
          alreadyInTarget = true;
        } else {
          await this.groupMemberRepo.remove(organizationId, membership.groupMemberId);
        }
      }

      if (!alreadyInTarget) {
        await this.groupMemberRepo.add({
          groupMemberId: randomUUID(),
          groupId: existing.requestedGroupId,
          teamId: existing.teamId,
          organizationId,
          athleteId: existing.athleteId,
          role: 'member',
        });
      }

      await this.eventPublisher.publish('RideGroupPlacementChanged', {
        organizationId,
        teamId: existing.teamId,
        athleteId: existing.athleteId,
        fromGroupId: existing.currentGroupId ?? null,
        toGroupId: existing.requestedGroupId,
        petitionId,
      });

      appliedToGroup = true;
    }

    const updated = await this.petitionRepo.update(organizationId, petitionId, {
      status: dto.decision,
      decidedAt: now.toISOString(),
      decidedBy: actorUserId,
      ...(dto.decisionNotes !== undefined && { decisionNotes: dto.decisionNotes }),
      appliedToGroup,
    });

    await this.eventPublisher.publish('PetitionDecided', {
      organizationId,
      teamId: existing.teamId,
      petitionId,
      athleteId: existing.athleteId,
      decision: dto.decision,
      appliedToGroup,
      decidedBy: actorUserId,
    });

    return updated;
  }

  async reopenPetition(
    organizationId: string,
    petitionId: string,
    teamId?: string,
  ): Promise<Petition> {
    const existing = await this.getPetition(organizationId, petitionId, teamId);
    assertPetitionTransition(existing.status, 'draft');

    const updated = await this.petitionRepo.update(organizationId, petitionId, {
      status: 'draft',
    });

    await this.eventPublisher.publish('PetitionReopened', {
      organizationId,
      teamId: existing.teamId,
      petitionId,
      athleteId: existing.athleteId,
    });

    return updated;
  }
}
