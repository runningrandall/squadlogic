import { randomUUID } from 'node:crypto';
import {
  buildDefaultLeagueRuleset,
  type EffectiveLeagueRulesetResult,
} from '../domain/league-ruleset.js';
import type { PracticeEvent } from '../domain/practice-event.js';
import {
  BUILT_IN_NICA_TEMPLATES,
  buildSessionPlanFromTemplate,
  getBuiltInTemplateById,
  isBuiltInTemplateId,
  type ClonePracticeTemplateDto,
  type CreatePracticeTemplateDto,
  type PracticeTemplate,
  type PracticeTemplateCategory,
  type PracticeTemplateSkillLevel,
  type UpdatePracticeTemplateDto,
} from '../domain/practice-template.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { loadTeamActiveMemberIds } from '../lib/team-scoping.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { AttendanceRepository } from '../ports/attendance-repository.js';
import type { GroupMemberRepository } from '../ports/group-member-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { PracticeEventRepository } from '../ports/practice-event-repository.js';
import type { PracticeTemplateRepository } from '../ports/practice-template-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';

const DEFAULT_ATTENDANCE_RATE = 0.75;
const DEFAULT_MIN_LEADERS = 2;
const ROLLING_HISTORY_WINDOW = 8;
const MS_PER_DAY = 86_400_000;

export interface PracticeRulesetProvider {
  getEffectiveRuleset(
    organizationId: string,
    teamId?: string,
  ): Promise<EffectiveLeagueRulesetResult>;
}

export interface PracticeTemplateListResult {
  items: PracticeTemplate[];
  customCount: number;
  builtInCount: number;
}

export interface RiderAttendanceStreak {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade: number | null;
  groupName: string;
  currentStreak: number;
  longestStreak: number;
  attendedCount: number;
  totalSessions: number;
  attendanceRatePct: number;
  lastAttendedDate: string | null;
}

export interface TeamAttendanceStreaksReport {
  teamId: string;
  generatedAt: string;
  totalCompletedSessions: number;
  activeRiderCount: number;
  averageTurnoutRatePct: number;
  averageRidersPerSession: number;
  topStreakLeaders: RiderAttendanceStreak[];
  riders: RiderAttendanceStreak[];
}

export type TurnoutAlertSeverity = 'critical' | 'warning' | 'info';

export type TurnoutAlertCode =
  | 'TWO_ADULT_RULE'
  | 'RATIO_EXCEEDED'
  | 'TEAM_RATIO_EXCEEDED'
  | 'MISSING_SESSION_PLAN'
  | 'TRAILSYNC_NOT_BOOKED';

export interface TurnoutAlert {
  code: TurnoutAlertCode;
  severity: TurnoutAlertSeverity;
  scope: 'group' | 'team' | 'event';
  groupId?: string;
  groupName?: string;
  additionalLeadersNeeded: number;
  message: string;
}

export interface GroupTurnoutForecast {
  groupId: string;
  groupName: string;
  rosterCount: number;
  expectedRiders: number;
  assignedLeaders: number;
  minLeaders: number;
  targetRatio: number;
  maxRiderCapacity: number;
  additionalLeadersNeeded: number;
  meetsTwoAdultRule: boolean;
  meetsRatio: boolean;
}

export interface ForecastedPracticeEvent {
  eventId: string;
  title: string;
  type: PracticeEvent['type'];
  startsAt: string;
  endsAt: string;
  locationName: string;
  weatherStatus: PracticeEvent['weatherStatus'];
  trailSyncBooked: boolean;
  hasSessionPlan: boolean;
  sessionPlanTitle: string | null;
  expectedTotalRiders: number;
  totalAssignedLeaders: number;
  teamMaxRiderCapacity: number;
  totalAdditionalLeadersNeeded: number;
  status: 'ready' | 'warning' | 'critical';
  groups: GroupTurnoutForecast[];
  alerts: TurnoutAlert[];
}

export interface TeamTurnoutForecast {
  teamId: string;
  lookaheadDays: number;
  generatedAt: string;
  effectiveMaxRiderToLeaderRatio: number;
  effectiveMinLeadersPerGroup: number;
  activeRosterSize: number;
  historicalAttendanceRatePct: number;
  rateSource: 'historical_rolling' | 'default_75_pct';
  historicalSessionsSampled: number;
  totalAssignedLeaders: number;
  upcomingEvents: ForecastedPracticeEvent[];
  summary: {
    upcomingEventCount: number;
    criticalAlertCount: number;
    warningAlertCount: number;
    eventsNeedingStaffing: number;
    eventsMissingSessionPlan: number;
    eventsMissingTrailSync: number;
  };
}

export class PracticePlanningService {
  constructor(
    private readonly templateRepo: PracticeTemplateRepository,
    private readonly eventRepo: PracticeEventRepository,
    private readonly attendanceRepo: AttendanceRepository,
    private readonly groupRepo: GroupRepository,
    private readonly groupMemberRepo: GroupMemberRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly leagueRulesetService?: PracticeRulesetProvider,
    private readonly teamMemberRepo?: TeamMemberRepository,
  ) {}

  async getEvent(organizationId: string, eventId: string): Promise<PracticeEvent> {
    const event = await this.eventRepo.getById(organizationId, eventId);
    if (!event) {
      throw new NotFoundError(`PracticeEvent ${eventId} not found`);
    }
    return event;
  }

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

  async listTemplates(
    organizationId: string,
    filters?: {
      category?: PracticeTemplateCategory;
      skillLevel?: PracticeTemplateSkillLevel;
    },
  ): Promise<PracticeTemplateListResult> {
    const customAll = await this.loadAllPages((cursor) =>
      this.templateRepo.listByOrganization(organizationId, {
        limit: 100,
        cursor,
        category: filters?.category,
      }),
    );

    const customFiltered = customAll
      .filter((t) => (!filters?.skillLevel ? true : t.skillLevel === filters.skillLevel))
      .sort((a, b) => a.title.localeCompare(b.title));

    const builtInFiltered = BUILT_IN_NICA_TEMPLATES.filter((t) => {
      if (filters?.category && t.category !== filters.category) return false;
      if (filters?.skillLevel && t.skillLevel !== filters.skillLevel) return false;
      return true;
    });

    return {
      items: [...customFiltered, ...builtInFiltered],
      customCount: customFiltered.length,
      builtInCount: builtInFiltered.length,
    };
  }

  async getTemplate(organizationId: string, templateId: string): Promise<PracticeTemplate> {
    const builtIn = getBuiltInTemplateById(templateId);
    if (builtIn) {
      return builtIn;
    }

    const custom = await this.templateRepo.getById(organizationId, templateId);
    if (!custom) {
      throw new NotFoundError(`PracticeTemplate ${templateId} not found`);
    }

    return custom;
  }

  async createTemplate(
    organizationId: string,
    createdBy: string,
    dto: CreatePracticeTemplateDto,
  ): Promise<PracticeTemplate> {
    const templateId = randomUUID();
    return this.templateRepo.create({
      ...dto,
      organizationId,
      templateId,
      createdBy,
    });
  }

  async cloneTemplate(
    organizationId: string,
    createdBy: string,
    dto: ClonePracticeTemplateDto,
  ): Promise<PracticeTemplate> {
    const source = await this.getTemplate(organizationId, dto.cloneFromTemplateId);
    return this.createTemplate(organizationId, createdBy, {
      title: dto.title ?? `${source.title} (Custom)`,
      category: dto.category ?? source.category,
      skillLevel: dto.skillLevel ?? source.skillLevel,
      durationMinutes: dto.durationMinutes ?? source.durationMinutes,
      summary: dto.summary ?? source.summary,
      equipmentNeeded: dto.equipmentNeeded ?? [...source.equipmentNeeded],
      drills:
        dto.drills ??
        source.drills.map((d) => ({
          ...d,
          coachingCues: [...d.coachingCues],
        })),
      safetyNotes: dto.safetyNotes ?? source.safetyNotes ?? undefined,
    });
  }

  async updateTemplate(
    organizationId: string,
    templateId: string,
    dto: UpdatePracticeTemplateDto,
  ): Promise<PracticeTemplate> {
    if (isBuiltInTemplateId(templateId)) {
      throw new ValidationError(
        'Built-in NICA templates are read-only. Clone the template to customize it.',
      );
    }

    const existing = await this.templateRepo.getById(organizationId, templateId);
    if (!existing) {
      throw new NotFoundError(`PracticeTemplate ${templateId} not found`);
    }

    return this.templateRepo.update(organizationId, templateId, dto);
  }

  async deleteTemplate(organizationId: string, templateId: string): Promise<void> {
    if (isBuiltInTemplateId(templateId)) {
      throw new ValidationError('Built-in NICA templates cannot be deleted.');
    }

    const existing = await this.templateRepo.getById(organizationId, templateId);
    if (!existing) {
      throw new NotFoundError(`PracticeTemplate ${templateId} not found`);
    }

    await this.templateRepo.delete(organizationId, templateId);
  }

  async applyTemplateToEvent(
    organizationId: string,
    eventId: string,
    templateId: string,
  ): Promise<PracticeEvent> {
    const event = await this.eventRepo.getById(organizationId, eventId);
    if (!event) {
      throw new NotFoundError(`PracticeEvent ${eventId} not found`);
    }

    const template = await this.getTemplate(organizationId, templateId);
    const sessionPlan = buildSessionPlanFromTemplate(template);

    return this.eventRepo.update(organizationId, eventId, { sessionPlan });
  }

  async getTeamAttendanceStreaks(
    organizationId: string,
    teamId: string,
    now: Date = new Date(),
  ): Promise<TeamAttendanceStreaksReport> {
    const [events, athletes, groups, teamMemberIds] = await Promise.all([
      this.loadAllPages((cursor) =>
        this.eventRepo.listByTeam(organizationId, teamId, { limit: 100, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, { limit: 200, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.groupRepo.listByTeam(organizationId, teamId, { limit: 100, cursor }),
      ),
      this.teamMemberRepo
        ? loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, teamId)
        : Promise.resolve(null),
    ]);

    const activeAthletes = athletes.filter(
      (a) =>
        a.status === 'active' &&
        (!teamMemberIds || teamMemberIds.athleteIds.has(a.athleteId)),
    );
    const activeGroups = groups.filter((g) => g.status === 'active');

    const groupMemberLists = await Promise.all(
      activeGroups.map((g) =>
        this.loadAllPages((cursor) =>
          this.groupMemberRepo.listByGroup(organizationId, g.groupId, { limit: 100, cursor }),
        ),
      ),
    );

    const athleteGroupNameMap = new Map<string, string>();
    activeGroups.forEach((group, idx) => {
      for (const member of groupMemberLists[idx]) {
        if (member.status === 'active') {
          athleteGroupNameMap.set(member.athleteId, group.name);
        }
      }
    });

    const nowMs = now.getTime();
    const pastEvents = events
      .filter(
        (ev) =>
          ev.weatherStatus !== 'cancelled' && new Date(ev.startsAt).getTime() <= nowMs,
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

    const attendanceByEvent = await Promise.all(
      pastEvents.map((ev) =>
        this.loadAllPages((cursor) =>
          this.attendanceRepo.listByEvent(organizationId, ev.eventId, { limit: 200, cursor }),
        ),
      ),
    );

    const attendedSets = attendanceByEvent.map((records) => {
      const set = new Set<string>();
      for (const rec of records) {
        if (rec.checkedInAt || rec.abcdePassed) {
          set.add(rec.athleteId);
        }
      }
      return set;
    });

    let totalAttendedAcrossSessions = 0;

    const riders: RiderAttendanceStreak[] = activeAthletes.map((athlete) => {
      let attendedCount = 0;
      let runningStreak = 0;
      let longestStreak = 0;
      let lastAttendedDate: string | null = null;

      pastEvents.forEach((ev, idx) => {
        if (attendedSets[idx].has(athlete.athleteId)) {
          attendedCount++;
          runningStreak++;
          if (runningStreak > longestStreak) {
            longestStreak = runningStreak;
          }
          lastAttendedDate = ev.startsAt.slice(0, 10);
        } else {
          runningStreak = 0;
        }
      });

      totalAttendedAcrossSessions += attendedCount;
      const totalSessions = pastEvents.length;
      const attendanceRatePct =
        totalSessions > 0 ? Math.round((attendedCount / totalSessions) * 100) : 0;

      return {
        athleteId: athlete.athleteId,
        firstName: athlete.firstName,
        lastName: athlete.lastName,
        grade: athlete.grade ?? null,
        groupName: athleteGroupNameMap.get(athlete.athleteId) ?? 'Unassigned',
        currentStreak: runningStreak,
        longestStreak,
        attendedCount,
        totalSessions,
        attendanceRatePct,
        lastAttendedDate,
      };
    });

    riders.sort(
      (a, b) =>
        b.currentStreak - a.currentStreak ||
        b.longestStreak - a.longestStreak ||
        b.attendanceRatePct - a.attendanceRatePct ||
        a.lastName.localeCompare(b.lastName) ||
        a.firstName.localeCompare(b.firstName),
    );

    const totalCompletedSessions = pastEvents.length;
    const activeRiderCount = activeAthletes.length;
    const averageTurnoutRatePct =
      totalCompletedSessions > 0 && activeRiderCount > 0
        ? Math.round(
            (totalAttendedAcrossSessions / (totalCompletedSessions * activeRiderCount)) * 100,
          )
        : 0;
    const averageRidersPerSession =
      totalCompletedSessions > 0
        ? Number((totalAttendedAcrossSessions / totalCompletedSessions).toFixed(1))
        : 0;

    const topStreakLeaders = riders.filter((r) => r.currentStreak > 0).slice(0, 5);

    return {
      teamId,
      generatedAt: now.toISOString(),
      totalCompletedSessions,
      activeRiderCount,
      averageTurnoutRatePct,
      averageRidersPerSession,
      topStreakLeaders,
      riders,
    };
  }

  async getTeamTurnoutForecast(
    organizationId: string,
    teamId: string,
    lookaheadDays = 21,
    now: Date = new Date(),
  ): Promise<TeamTurnoutForecast> {
    const [events, athletes, groups, effectiveRulesetResult, teamMemberIds] = await Promise.all([
      this.loadAllPages((cursor) =>
        this.eventRepo.listByTeam(organizationId, teamId, { limit: 100, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, { limit: 200, cursor }),
      ),
      this.loadAllPages((cursor) =>
        this.groupRepo.listByTeam(organizationId, teamId, { limit: 100, cursor }),
      ),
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
      DEFAULT_MIN_LEADERS,
      effectiveRulesetResult.ruleset.minLeadersPerGroup,
    );

    const activeAthletes = athletes.filter(
      (a) =>
        a.status === 'active' &&
        (!teamMemberIds || teamMemberIds.athleteIds.has(a.athleteId)),
    );
    const activeAthleteIds = new Set(activeAthletes.map((a) => a.athleteId));
    const activeGroups = groups
      .filter((g) => g.status === 'active')
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));

    const groupMemberLists = await Promise.all(
      activeGroups.map((g) =>
        this.loadAllPages((cursor) =>
          this.groupMemberRepo.listByGroup(organizationId, g.groupId, { limit: 100, cursor }),
        ),
      ),
    );

    const groupActiveRosterCounts = activeGroups.map((_g, idx) => {
      const uniqueActive = new Set<string>();
      for (const m of groupMemberLists[idx]) {
        if (m.status === 'active' && activeAthleteIds.has(m.athleteId)) {
          uniqueActive.add(m.athleteId);
        }
      }
      return uniqueActive.size;
    });

    const uniqueLeaderIds = new Set<string>();
    for (const g of activeGroups) {
      for (const coachId of g.leaderCoachIds ?? []) {
        uniqueLeaderIds.add(coachId);
      }
    }
    const totalAssignedLeaders = uniqueLeaderIds.size;

    const nowMs = now.getTime();
    const recentPastEvents = events
      .filter(
        (ev) =>
          ev.weatherStatus !== 'cancelled' && new Date(ev.startsAt).getTime() <= nowMs,
      )
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
      .slice(0, ROLLING_HISTORY_WINDOW);

    const recentAttendance = await Promise.all(
      recentPastEvents.map((ev) =>
        this.loadAllPages((cursor) =>
          this.attendanceRepo.listByEvent(organizationId, ev.eventId, { limit: 200, cursor }),
        ),
      ),
    );

    let sampledSessions = 0;
    let sampledAttendedTotal = 0;
    for (const records of recentAttendance) {
      const attendedIds = new Set<string>();
      for (const rec of records) {
        if ((rec.checkedInAt || rec.abcdePassed) && activeAthleteIds.has(rec.athleteId)) {
          attendedIds.add(rec.athleteId);
        }
      }
      if (attendedIds.size > 0) {
        sampledSessions++;
        sampledAttendedTotal += attendedIds.size;
      }
    }

    let attendanceRate = DEFAULT_ATTENDANCE_RATE;
    let rateSource: 'historical_rolling' | 'default_75_pct' = 'default_75_pct';
    if (sampledSessions > 0 && activeAthletes.length > 0) {
      attendanceRate = Math.min(
        1,
        Math.max(0, sampledAttendedTotal / (sampledSessions * activeAthletes.length)),
      );
      rateSource = 'historical_rolling';
    }

    const horizonMs = nowMs + lookaheadDays * MS_PER_DAY;
    const upcomingRaw = events
      .filter((ev) => {
        if (ev.weatherStatus === 'cancelled') return false;
        const startsMs = new Date(ev.startsAt).getTime();
        return startsMs > nowMs && startsMs <= horizonMs;
      })
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

    let totalCriticalAlerts = 0;
    let totalWarningAlerts = 0;
    let eventsNeedingStaffing = 0;
    let eventsMissingSessionPlan = 0;
    let eventsMissingTrailSync = 0;

    const upcomingEvents: ForecastedPracticeEvent[] = upcomingRaw.map((ev) => {
      const expectedTotalRiders = Math.round(activeAthletes.length * attendanceRate);
      const alerts: TurnoutAlert[] = [];
      let sumGroupAdditionalLeaders = 0;

      const groupForecasts: GroupTurnoutForecast[] = activeGroups.map((group, idx) => {
        const rosterCount = groupActiveRosterCounts[idx];
        const expectedRiders = Math.round(rosterCount * attendanceRate);
        const assignedLeaders = group.leaderCoachIds?.length ?? 0;
        const minLeaders = Math.max(
          DEFAULT_MIN_LEADERS,
          group.minLeaders ?? effectiveMinLeadersPerGroup,
        );
        const targetRatio = Math.max(
          2,
          Math.min(20, group.targetRatio ?? effectiveMaxRiderToLeaderRatio),
        );
        const maxRiderCapacity = assignedLeaders * targetRatio;
        const meetsTwoAdultRule = assignedLeaders >= minLeaders;
        const meetsRatio = expectedRiders <= maxRiderCapacity;

        const requiredForRatio =
          expectedRiders > 0 ? Math.ceil(expectedRiders / targetRatio) : 0;
        const requiredLeaders = Math.max(minLeaders, requiredForRatio);
        const additionalLeadersNeeded = Math.max(0, requiredLeaders - assignedLeaders);
        sumGroupAdditionalLeaders += additionalLeadersNeeded;

        if (!meetsTwoAdultRule) {
          const shortfall = minLeaders - assignedLeaders;
          alerts.push({
            code: 'TWO_ADULT_RULE',
            severity: 'critical',
            scope: 'group',
            groupId: group.groupId,
            groupName: group.name,
            additionalLeadersNeeded: shortfall,
            message: `${group.name} has ${assignedLeaders} ride leader(s) — NICA Two-Adult Rule requires at least ${minLeaders} (+${shortfall} needed).`,
          });
        }

        if (!meetsRatio) {
          const ratioShortfall = Math.max(
            1,
            Math.ceil(expectedRiders / targetRatio) - assignedLeaders,
          );
          alerts.push({
            code: 'RATIO_EXCEEDED',
            severity: 'warning',
            scope: 'group',
            groupId: group.groupId,
            groupName: group.name,
            additionalLeadersNeeded: ratioShortfall,
            message: `${group.name} forecasted for ${expectedRiders} riders with ${assignedLeaders} leader(s) (exceeds ${targetRatio}:1 capacity of ${maxRiderCapacity}; +${ratioShortfall} leader(s) needed).`,
          });
        }

        return {
          groupId: group.groupId,
          groupName: group.name,
          rosterCount,
          expectedRiders,
          assignedLeaders,
          minLeaders,
          targetRatio,
          maxRiderCapacity,
          additionalLeadersNeeded,
          meetsTwoAdultRule,
          meetsRatio,
        };
      });

      const teamMaxRiderCapacity = totalAssignedLeaders * effectiveMaxRiderToLeaderRatio;
      let teamAdditionalLeaders = 0;
      if (expectedTotalRiders > teamMaxRiderCapacity) {
        teamAdditionalLeaders =
          Math.ceil(expectedTotalRiders / effectiveMaxRiderToLeaderRatio) - totalAssignedLeaders;
        alerts.push({
          code: 'TEAM_RATIO_EXCEEDED',
          severity: 'warning',
          scope: 'team',
          additionalLeadersNeeded: teamAdditionalLeaders,
          message: `Team-wide turnout forecasted at ${expectedTotalRiders} riders vs ${totalAssignedLeaders} assigned ride leader(s) (${effectiveMaxRiderToLeaderRatio}:1 capacity ${teamMaxRiderCapacity}; +${teamAdditionalLeaders} leader(s) needed).`,
        });
      }

      const hasSessionPlan = Boolean(
        ev.sessionPlan &&
          (ev.sessionPlan.skillFocus ||
            ev.sessionPlan.mainSet ||
            ev.sessionPlan.warmup ||
            ev.sessionPlan.templateId),
      );
      if (!hasSessionPlan) {
        eventsMissingSessionPlan++;
        alerts.push({
          code: 'MISSING_SESSION_PLAN',
          severity: 'info',
          scope: 'event',
          additionalLeadersNeeded: 0,
          message: 'No practice session plan attached yet — apply a template from the library.',
        });
      }

      if (!ev.trailSyncBooked) {
        eventsMissingTrailSync++;
        alerts.push({
          code: 'TRAILSYNC_NOT_BOOKED',
          severity: 'info',
          scope: 'event',
          additionalLeadersNeeded: 0,
          message: 'TrailSync trailhead & rider headcount booking has not been confirmed.',
        });
      }

      const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
      const warningCount = alerts.filter((a) => a.severity === 'warning').length;
      totalCriticalAlerts += criticalCount;
      totalWarningAlerts += warningCount;

      const totalAdditionalLeadersNeeded = Math.max(
        sumGroupAdditionalLeaders,
        teamAdditionalLeaders,
      );
      if (totalAdditionalLeadersNeeded > 0) {
        eventsNeedingStaffing++;
      }

      const status: ForecastedPracticeEvent['status'] =
        criticalCount > 0 ? 'critical' : warningCount > 0 ? 'warning' : 'ready';

      return {
        eventId: ev.eventId,
        title: ev.title,
        type: ev.type,
        startsAt: ev.startsAt,
        endsAt: ev.endsAt,
        locationName: ev.locationName,
        weatherStatus: ev.weatherStatus,
        trailSyncBooked: ev.trailSyncBooked,
        hasSessionPlan,
        sessionPlanTitle:
          ev.sessionPlan?.templateTitle ?? (ev.sessionPlan?.skillFocus || null),
        expectedTotalRiders,
        totalAssignedLeaders,
        teamMaxRiderCapacity,
        totalAdditionalLeadersNeeded,
        status,
        groups: groupForecasts,
        alerts,
      };
    });

    return {
      teamId,
      lookaheadDays,
      generatedAt: now.toISOString(),
      effectiveMaxRiderToLeaderRatio,
      effectiveMinLeadersPerGroup,
      activeRosterSize: activeAthletes.length,
      historicalAttendanceRatePct: Math.round(attendanceRate * 100),
      rateSource,
      historicalSessionsSampled: sampledSessions,
      totalAssignedLeaders,
      upcomingEvents,
      summary: {
        upcomingEventCount: upcomingEvents.length,
        criticalAlertCount: totalCriticalAlerts,
        warningAlertCount: totalWarningAlerts,
        eventsNeedingStaffing,
        eventsMissingSessionPlan,
        eventsMissingTrailSync,
      },
    };
  }
}
