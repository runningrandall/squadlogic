import { randomUUID } from 'node:crypto';
import type { Athlete } from '../domain/athlete.js';
import type { Coach } from '../domain/coach.js';
import { computeGroupCoverage, type Group, type GroupCoverage } from '../domain/group.js';
import type { GroupMember } from '../domain/group-member.js';
import {
  buildDefaultLeagueRuleset,
  type EffectiveLeagueRulesetResult,
} from '../domain/league-ruleset.js';
import { aggregateRiderVolume, type RiderActivity } from '../domain/strava-sync.js';
import { NotFoundError } from '../lib/errors.js';
import { loadTeamActiveMemberIds } from '../lib/team-scoping.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { CoachRepository } from '../ports/coach-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { GroupMemberRepository } from '../ports/group-member-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { RiderActivityRepository } from '../ports/rider-activity-repository.js';
import type { SkillAssessmentRepository } from '../ports/skill-assessment-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TimeTrialRepository } from '../ports/time-trial-repository.js';

export interface BoardRiderCard {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade: number | null;
  latestTimeTrialSeconds: number | null;
  latestSkillAverage: number | null;
  latestSkillLabel: string | null;
  stravaMiles7d: number | null;
  stravaMiles30d: number | null;
  stravaElevationFeet30d: number | null;
}

export interface BoardLeader {
  coachId: string;
  firstName: string;
  lastName: string;
  roleType: string;
  nicaLicenseLevel: string;
}

export interface RideGroupColumn {
  group: Group;
  riders: BoardRiderCard[];
  leaders: BoardLeader[];
  coverage: GroupCoverage;
}

export interface TrailSyncSummary {
  totalRiders: number;
  totalLeaders: number;
  totalHeadcount: number;
  groupsCompliant: number;
  totalGroups: number;
}

export interface EffectiveRulesetProvider {
  getEffectiveRuleset(
    organizationId: string,
    teamId?: string,
  ): Promise<EffectiveLeagueRulesetResult>;
}

export interface RideGroupBoard {
  teamId: string;
  latestTimeTrialName: string | null;
  effectiveMaxRiderToLeaderRatio: number;
  effectiveMinLeadersPerGroup: number;
  groups: RideGroupColumn[];
  unassignedAthletes: BoardRiderCard[];
  availableCoaches: BoardLeader[];
  trailSyncSummary: TrailSyncSummary;
}

export interface MoveAthleteInput {
  athleteId: string;
  fromGroupId?: string | null;
  toGroupId?: string | null;
}

export interface UpdateGroupLeadersInput {
  leaderCoachIds: string[];
  targetRatio?: number;
  minLeaders?: number;
  sortOrder?: number;
}

export class RideGroupBoardService {
  constructor(
    private readonly groupRepo: GroupRepository,
    private readonly groupMemberRepo: GroupMemberRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly coachRepo: CoachRepository,
    private readonly timeTrialRepo: TimeTrialRepository,
    private readonly skillRepo: SkillAssessmentRepository,
    private readonly eventPublisher: EventPublisher,
    private readonly riderActivityRepo?: RiderActivityRepository,
    private readonly leagueRulesetService?: EffectiveRulesetProvider,
    private readonly teamMemberRepo?: TeamMemberRepository,
  ) {}

  private async loadAllPages<T>(
    fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>,
  ): Promise<T[]> {
    const items: T[] = [];
    let cursor: string | undefined;
    do {
      const page = await fetchPage(cursor);
      items.push(...page.items);
      cursor = page.cursor;
    } while (cursor);
    return items;
  }

  async getBoard(organizationId: string, teamId: string): Promise<RideGroupBoard> {
    const [
      groups,
      athletes,
      coaches,
      timeTrials,
      assessments,
      activities,
      effectiveRulesetResult,
      teamMemberIds,
    ] = await Promise.all([
      this.loadAllPages((cursor) =>
        this.groupRepo.listByTeam(organizationId, teamId, { limit: 100, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, { limit: 100, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.coachRepo.listByOrganization(organizationId, { limit: 100, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.timeTrialRepo.listByTeam(organizationId, teamId, { limit: 50, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.skillRepo.listByTeam(organizationId, teamId, { limit: 200, cursor }),
      ),
      this.riderActivityRepo
        ? this.loadAllPages<RiderActivity>((cursor) =>
            this.riderActivityRepo!.listByTeam(organizationId, teamId, { limit: 200, cursor }),
          )
        : Promise.resolve<RiderActivity[]>([]),
      this.leagueRulesetService
        ? this.leagueRulesetService.getEffectiveRuleset(organizationId, teamId)
        : Promise.resolve({
            ruleset: buildDefaultLeagueRuleset(organizationId, teamId),
            source: 'default' as const,
          }),
      this.teamMemberRepo
        ? loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, teamId)
        : Promise.resolve(null),
    ]);

    const effectiveMaxRiderToLeaderRatio = Math.max(
      2,
      Math.min(20, effectiveRulesetResult.ruleset.maxRiderToLeaderRatio),
    );
    const effectiveMinLeadersPerGroup = Math.max(
      2,
      effectiveRulesetResult.ruleset.minLeadersPerGroup,
    );

    const activitiesByAthlete = new Map<string, RiderActivity[]>();
    for (const act of activities) {
      const list = activitiesByAthlete.get(act.athleteId) ?? [];
      list.push(act);
      activitiesByAthlete.set(act.athleteId, list);
    }

    const activeGroups = groups
      .filter((g) => g.status === 'active')
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));

    const sortedTrials = [...timeTrials].sort((a, b) => b.date.localeCompare(a.date));
    const latestTrial = sortedTrials[0] ?? null;

    const latestTtByAthlete = new Map<string, number>();
    if (latestTrial) {
      const ttResults = await this.loadAllPages((cursor) =>
        this.timeTrialRepo.listResultsByTimeTrial(organizationId, latestTrial.timeTrialId, {
          limit: 200,
          cursor,
        }),
      );
      for (const r of ttResults) {
        latestTtByAthlete.set(r.athleteId, r.durationSeconds);
      }
    }

    const latestSkillByAthlete = new Map<string, { averageScore: number; label: string; assessedAt: string }>();
    for (const a of assessments) {
      const prev = latestSkillByAthlete.get(a.athleteId);
      if (!prev || a.assessedAt >= prev.assessedAt) {
        latestSkillByAthlete.set(a.athleteId, {
          averageScore: a.averageScore,
          label: a.label,
          assessedAt: a.assessedAt,
        });
      }
    }

    const toRiderCard = (athlete: Athlete): BoardRiderCard => {
      const skill = latestSkillByAthlete.get(athlete.athleteId);
      const riderActs = activitiesByAthlete.get(athlete.athleteId);
      const volume = riderActs && riderActs.length > 0 ? aggregateRiderVolume(riderActs) : null;
      return {
        athleteId: athlete.athleteId,
        firstName: athlete.firstName,
        lastName: athlete.lastName,
        grade: athlete.grade ?? null,
        latestTimeTrialSeconds: latestTtByAthlete.get(athlete.athleteId) ?? null,
        latestSkillAverage: skill?.averageScore ?? null,
        latestSkillLabel: skill?.label ?? null,
        stravaMiles7d: volume ? volume.miles7d : null,
        stravaMiles30d: volume ? volume.miles30d : null,
        stravaElevationFeet30d: volume ? volume.elevationFeet30d : null,
      };
    };

    const toBoardLeader = (coach: Coach): BoardLeader => ({
      coachId: coach.coachId,
      firstName: coach.firstName,
      lastName: coach.lastName,
      roleType: coach.roleType ?? 'assistant_coach',
      nicaLicenseLevel: coach.nicaLicenseLevel ?? 'none',
    });

    const athleteMap = new Map(
      athletes
        .filter(
          (a) =>
            a.status === 'active' &&
            (!teamMemberIds || teamMemberIds.athleteIds.has(a.athleteId)),
        )
        .map((a) => [a.athleteId, a]),
    );
    const coachMap = new Map(
      coaches
        .filter(
          (c) =>
            c.status === 'active' &&
            (!teamMemberIds || teamMemberIds.coachIds.has(c.coachId)),
        )
        .map((c) => [c.coachId, c]),
    );

    const membersPerGroup = await Promise.all(
      activeGroups.map((g) =>
        this.loadAllPages<GroupMember>((cursor) =>
          this.groupMemberRepo.listByGroup(organizationId, g.groupId, { limit: 100, cursor }),
        ),
      ),
    );

    const assignedAthleteIds = new Set<string>();
    const columns: RideGroupColumn[] = activeGroups.map((group, idx) => {
      const members = membersPerGroup[idx].filter((m) => m.status === 'active');
      const riders: BoardRiderCard[] = [];
      for (const m of members) {
        const ath = athleteMap.get(m.athleteId);
        if (ath) {
          assignedAthleteIds.add(ath.athleteId);
          riders.push(toRiderCard(ath));
        }
      }
      riders.sort((a, b) => {
        if (a.latestTimeTrialSeconds !== null && b.latestTimeTrialSeconds !== null) {
          return a.latestTimeTrialSeconds - b.latestTimeTrialSeconds;
        }
        if (a.latestTimeTrialSeconds !== null) return -1;
        if (b.latestTimeTrialSeconds !== null) return 1;
        return a.lastName.localeCompare(b.lastName);
      });

      const leaders = (group.leaderCoachIds ?? [])
        .map((id) => coachMap.get(id))
        .filter((c): c is Coach => Boolean(c))
        .map(toBoardLeader);

      const effectiveRatio = Math.max(
        2,
        Math.min(20, group.targetRatio ?? effectiveMaxRiderToLeaderRatio),
      );
      const effectiveMinLeaders = Math.max(
        2,
        group.minLeaders ?? effectiveMinLeadersPerGroup,
      );
      const coverage = computeGroupCoverage(
        riders.length,
        leaders.length,
        effectiveRatio,
        effectiveMinLeaders,
      );

      return { group, riders, leaders, coverage };
    });

    const unassignedAthletes = [...athleteMap.values()]
      .filter((a) => !assignedAthleteIds.has(a.athleteId))
      .map(toRiderCard)
      .sort((a, b) => a.lastName.localeCompare(b.lastName));

    const totalRiders = columns.reduce((s, c) => s + c.coverage.riderCount, 0);
    const totalLeaders = columns.reduce((s, c) => s + c.coverage.leaderCount, 0);
    const groupsCompliant = columns.filter((c) => c.coverage.meetsRatio).length;

    return {
      teamId,
      latestTimeTrialName: latestTrial?.name ?? null,
      effectiveMaxRiderToLeaderRatio,
      effectiveMinLeadersPerGroup,
      groups: columns,
      unassignedAthletes,
      availableCoaches: [...coachMap.values()].map(toBoardLeader),
      trailSyncSummary: {
        totalRiders,
        totalLeaders,
        totalHeadcount: totalRiders + totalLeaders,
        groupsCompliant,
        totalGroups: columns.length,
      },
    };
  }

  async moveAthlete(
    organizationId: string,
    teamId: string,
    input: MoveAthleteInput,
  ): Promise<{ moved: boolean }> {
    if (input.fromGroupId && input.fromGroupId !== input.toGroupId) {
      const existing = await this.groupMemberRepo.getByGroupAndAthlete(
        organizationId,
        input.fromGroupId,
        input.athleteId,
      );
      if (existing) {
        await this.groupMemberRepo.remove(organizationId, existing.groupMemberId);
      }
    }

    if (input.toGroupId) {
      const targetGroup = await this.groupRepo.getById(organizationId, input.toGroupId);
      if (!targetGroup) {
        throw new NotFoundError(`Group ${input.toGroupId} not found`);
      }

      const alreadyInTarget = await this.groupMemberRepo.getByGroupAndAthlete(
        organizationId,
        input.toGroupId,
        input.athleteId,
      );
      if (!alreadyInTarget) {
        await this.groupMemberRepo.add({
          groupMemberId: randomUUID(),
          groupId: input.toGroupId,
          teamId,
          organizationId,
          athleteId: input.athleteId,
          role: 'member',
        });
      }
    }

    await this.eventPublisher.publish('RideGroupPlacementChanged', {
      organizationId,
      teamId,
      athleteId: input.athleteId,
      fromGroupId: input.fromGroupId ?? null,
      toGroupId: input.toGroupId ?? null,
    });

    return { moved: true };
  }

  async updateGroupLeaders(
    organizationId: string,
    groupId: string,
    input: UpdateGroupLeadersInput,
    expectedTeamId?: string,
  ): Promise<Group> {
    const existing = await this.groupRepo.getById(organizationId, groupId);
    if (!existing || (expectedTeamId && existing.teamId !== expectedTeamId)) {
      throw new NotFoundError(`Group ${groupId} not found`);
    }

    const updated = await this.groupRepo.update(organizationId, groupId, {
      leaderCoachIds: [...new Set(input.leaderCoachIds)],
      ...(input.targetRatio !== undefined && { targetRatio: input.targetRatio }),
      ...(input.minLeaders !== undefined && { minLeaders: input.minLeaders }),
      ...(input.sortOrder !== undefined && { sortOrder: input.sortOrder }),
    });

    await this.eventPublisher.publish('GroupLeadersUpdated', {
      organizationId,
      teamId: existing.teamId,
      groupId,
      leaderCount: updated.leaderCoachIds?.length ?? 0,
    });

    return updated;
  }
}
