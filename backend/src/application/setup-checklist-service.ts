import { normalizeInvitation, type Invitation } from '../domain/invitation.js';
import type {
  SetupChecklistStep,
  TeamSetupChecklistResponse,
} from '../domain/setup-checklist.js';
import type { StravaOrgConfig } from '../domain/strava-sync.js';
import type { TeamsSyncConfig } from '../domain/teams-sync.js';
import { NotFoundError } from '../lib/errors.js';
import { loadTeamActiveMemberIds } from '../lib/team-scoping.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { CoachRepository } from '../ports/coach-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { InvitationRepository } from '../ports/invitation-repository.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { PracticeEventRepository } from '../ports/practice-event-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TeamRepository } from '../ports/team-repository.js';

function pluralize(count: number, singular: string, plural: string): string {
  return count === 1 ? singular : plural;
}

function summarizeTeamsConfig(config: TeamsSyncConfig | null): {
  completed: boolean;
  metricSummary: string;
} {
  if (!config?.enabled) {
    return {
      completed: false,
      metricSummary: 'Microsoft Teams not connected',
    };
  }

  const webhookCount = Object.values(config.webhooks ?? {}).filter(
    (url): url is string => Boolean(url && url.trim().length > 0),
  ).length;
  const hasGraphConfig = Boolean(
    config.tenantId && config.clientId && config.clientSecret,
  );

  if (!hasGraphConfig && webhookCount === 0) {
    return {
      completed: false,
      metricSummary: 'Microsoft Teams not connected',
    };
  }

  if (hasGraphConfig && webhookCount > 0) {
    return {
      completed: true,
      metricSummary: `Graph sync + ${webhookCount} ${pluralize(webhookCount, 'webhook', 'webhooks')} active`,
    };
  }

  if (hasGraphConfig) {
    return {
      completed: true,
      metricSummary: 'Microsoft Graph roster sync active',
    };
  }

  return {
    completed: true,
    metricSummary: `${webhookCount} Teams ${pluralize(webhookCount, 'webhook', 'webhooks')} active`,
  };
}

function invitationAppliesToTeam(inv: Invitation, teamId: string): boolean {
  const normalized = normalizeInvitation(inv);
  if (normalized.teamAssignments.length > 0) {
    return (
      normalized.teamAssignments.some((a) => a.teamId === teamId) ||
      normalized.orgRole !== undefined
    );
  }
  if (normalized.orgRole !== undefined) {
    return true;
  }
  return !inv.teamId || inv.teamId === teamId;
}

function summarizeStravaConfig(config: StravaOrgConfig | null): {
  completed: boolean;
  metricSummary: string;
} {
  const completed = Boolean(
    config?.enabled && config.clientId && config.clientSecret,
  );
  if (!completed) {
    return {
      completed: false,
      metricSummary: 'Optional · Not configured',
    };
  }

  const connectedRiders = Object.keys(config?.riderTokens ?? {}).length;
  if (connectedRiders > 0) {
    return {
      completed: true,
      metricSummary: `Connected · ${connectedRiders} ${pluralize(connectedRiders, 'rider', 'riders')} linked`,
    };
  }

  return {
    completed: true,
    metricSummary: 'Strava OAuth configured · Ready for guardian-consent links',
  };
}

export class SetupChecklistService {
  constructor(
    private readonly teamRepo: TeamRepository,
    private readonly coachRepo: CoachRepository,
    private readonly invitationRepo: InvitationRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly groupRepo: GroupRepository,
    private readonly practiceEventRepo: PracticeEventRepository,
    private readonly orgSecretsPort: OrgSecretsPort,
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

  async getTeamChecklist(
    organizationId: string,
    teamId: string,
    now: Date = new Date(),
  ): Promise<TeamSetupChecklistResponse> {
    const team = await this.teamRepo.getById(organizationId, teamId);
    if (!team) {
      throw new NotFoundError(`Team ${teamId} not found`);
    }

    const [
      coaches,
      invitations,
      athletes,
      groups,
      practiceEvents,
      teamsConfig,
      stravaConfig,
      teamMemberIds,
    ] = await Promise.all([
      this.loadAllPages((cursor) =>
        this.coachRepo.listByOrganization(organizationId, {
          limit: 100,
          cursor,
        }),
      ),
      this.invitationRepo.listByOrganization(organizationId),
      this.loadAllPages((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, {
          limit: 100,
          cursor,
        }),
      ),
      this.loadAllPages((cursor) =>
        this.groupRepo.listByTeam(organizationId, teamId, {
          limit: 100,
          cursor,
        }),
      ),
      this.loadAllPages((cursor) =>
        this.practiceEventRepo.listByTeam(organizationId, teamId, {
          limit: 100,
          cursor,
        }),
      ),
      this.orgSecretsPort.getTeamsConfig(organizationId).catch(() => null),
      this.orgSecretsPort.getStravaConfig(organizationId).catch(() => null),
      this.teamMemberRepo
        ? loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, teamId)
        : Promise.resolve(null),
    ]);

    const nowMs = now.getTime();

    // 1. Coaches & Ride Leaders Invited (Two-Adult Rule: >= 2)
    const activeCoaches = coaches.filter(
      (c) =>
        c.status === 'active' &&
        (!teamMemberIds || teamMemberIds.coachIds.has(c.coachId)),
    );
    const pendingStaffInvites = invitations.filter(
      (inv) =>
        inv.status === 'pending' &&
        inv.useCount < inv.maxUses &&
        new Date(inv.expiresAt).getTime() > nowMs &&
        inv.role !== 'Athlete' &&
        invitationAppliesToTeam(inv, teamId),
    );
    const totalCoachCoverage = activeCoaches.length + pendingStaffInvites.length;
    const coachesCompleted = totalCoachCoverage >= 2;
    const coachBaseSummary = `${activeCoaches.length} active ${pluralize(activeCoaches.length, 'coach', 'coaches')}`;
    const coachesMetricSummary =
      pendingStaffInvites.length > 0
        ? `${coachBaseSummary} · ${pendingStaffInvites.length} pending ${pluralize(pendingStaffInvites.length, 'invite', 'invites')}`
        : coachBaseSummary;

    const coachesStep: SetupChecklistStep = {
      id: 'coaches_invited',
      title: 'Invite Coaches & Ride Leaders',
      description:
        'Add at least 2 coaches or send ride-leader invites so every youth ride meets the Two-Adult Rule.',
      completed: coachesCompleted,
      optional: false,
      estimatedMinutes: 1,
      href: `/teams/${teamId}/coaches`,
      ctaLabel: coachesCompleted ? 'Manage Coaches' : 'Invite Coaches',
      metricSummary: coachesMetricSummary,
      ...(!coachesCompleted
        ? {
            warning:
              'Two-Adult Rule: Youth rides and Microsoft Teams channels require at least 2 adult coaches or ride leaders.',
          }
        : {}),
    };

    // 2. Roster Imported (>= 1 active athlete)
    const activeAthletes = athletes.filter(
      (a) =>
        a.status === 'active' &&
        (!teamMemberIds || teamMemberIds.athleteIds.has(a.athleteId)),
    );
    const verifiedAthletes = activeAthletes.filter(
      (a) => a.pitzoneStatus === 'verified',
    );
    const rosterCompleted = activeAthletes.length >= 1;
    const rosterMetricSummary =
      activeAthletes.length === 0
        ? '0 active athletes'
        : `${activeAthletes.length} active ${pluralize(activeAthletes.length, 'athlete', 'athletes')} · ${verifiedAthletes.length} PitZone verified`;

    const rosterStep: SetupChecklistStep = {
      id: 'roster_imported',
      title: 'Import Your Athlete Roster',
      description:
        'Add riders or import your PitZone roster so guardian contacts and trailhead medical cards are ready.',
      completed: rosterCompleted,
      optional: false,
      estimatedMinutes: 1,
      href: `/teams/${teamId}/roster`,
      ctaLabel: rosterCompleted ? 'View Roster' : 'Import Roster',
      metricSummary: rosterMetricSummary,
    };

    // 3. Ride Groups Ready (>= 1 active group AND every group meets its minLeaders >= 2)
    const activeGroups = groups.filter((g) => g.status === 'active');
    const understaffedGroups = activeGroups.filter(
      (g) => (g.leaderCoachIds?.length ?? 0) < Math.max(2, g.minLeaders ?? 2),
    );
    const minLeadersRequired =
      understaffedGroups.length > 0
        ? Math.max(...understaffedGroups.map((g) => Math.max(2, g.minLeaders ?? 2)))
        : 2;
    const compliantGroupsCount =
      activeGroups.length - understaffedGroups.length;
    const rideGroupsCompleted =
      activeGroups.length >= 1 && understaffedGroups.length === 0;
    const rideGroupsMetricSummary =
      activeGroups.length === 0
        ? '0 ride groups configured'
        : `${activeGroups.length} ride ${pluralize(activeGroups.length, 'group', 'groups')} · ${compliantGroupsCount}/${activeGroups.length} meet Two-Adult Rule`;

    const rideGroupsStep: SetupChecklistStep = {
      id: 'ride_groups_ready',
      title: 'Create Ride Groups & Assign Leaders',
      description:
        'Set up your pace/skill ride groups and assign at least 2 adult leaders to every group.',
      completed: rideGroupsCompleted,
      optional: false,
      estimatedMinutes: 1,
      href: `/teams/${teamId}/ride-groups`,
      ctaLabel: rideGroupsCompleted
        ? 'Manage Ride Groups'
        : 'Set Up Ride Groups',
      metricSummary: rideGroupsMetricSummary,
      ...(understaffedGroups.length > 0
        ? {
            warning: `Two-Adult Rule: ${understaffedGroups.length} ride ${pluralize(understaffedGroups.length, 'group needs', 'groups need')} at least ${minLeadersRequired} assigned leaders (${understaffedGroups.map((g) => g.name).join(', ')}).`,
          }
        : {}),
    };

    // 4. First Practice Scheduled (>= 1 non-cancelled PracticeEvent)
    const scheduledEvents = practiceEvents.filter(
      (e) => e.weatherStatus !== 'cancelled',
    );
    const practiceCompleted = scheduledEvents.length >= 1;
    const practiceMetricSummary =
      scheduledEvents.length === 0
        ? 'No practices scheduled yet'
        : `${scheduledEvents.length} ${pluralize(scheduledEvents.length, 'event', 'events')} scheduled · Public .ics feed active`;

    const practiceStep: SetupChecklistStep = {
      id: 'first_practice_scheduled',
      title: 'Schedule Your First Practice',
      description:
        'Create your first practice or skills session to activate the zero-login public .ics family calendar feed.',
      completed: practiceCompleted,
      optional: false,
      estimatedMinutes: 1,
      href: `/teams/${teamId}/schedule`,
      ctaLabel: practiceCompleted ? 'View Schedule' : 'Schedule Practice',
      metricSummary: practiceMetricSummary,
    };

    // 5. Team Communications Connected (MS Teams webhook or Graph config)
    const teamsSummary = summarizeTeamsConfig(teamsConfig);
    const commsStep: SetupChecklistStep = {
      id: 'comms_connected',
      title: 'Connect Team Communications',
      description:
        'Enable Microsoft Teams webhooks or Graph sync for weather alerts, practice cards, and family updates.',
      completed: teamsSummary.completed,
      optional: false,
      estimatedMinutes: 1,
      href: `/teams/${teamId}/communications`,
      ctaLabel: teamsSummary.completed ? 'Manage Comms' : 'Connect Teams',
      metricSummary: teamsSummary.metricSummary,
    };

    // 6. Optional Strava Volume Tracking
    const stravaSummary = summarizeStravaConfig(stravaConfig);
    const stravaStep: SetupChecklistStep = {
      id: 'strava_configured',
      title: 'Connect Strava Volume Tracking',
      description:
        'Optional: enable privacy-first, aggregate-only mileage tracking with parent/guardian consent for riders 13+.',
      completed: stravaSummary.completed,
      optional: true,
      estimatedMinutes: 2,
      href: `/teams/${teamId}/strava`,
      ctaLabel: stravaSummary.completed ? 'Manage Strava' : 'Configure Strava',
      metricSummary: stravaSummary.metricSummary,
    };

    const steps: SetupChecklistStep[] = [
      coachesStep,
      rosterStep,
      rideGroupsStep,
      practiceStep,
      commsStep,
      stravaStep,
    ];

    const requiredSteps = steps.filter((s) => !s.optional);
    const optionalSteps = steps.filter((s) => s.optional);
    const completedRequiredCount = requiredSteps.filter(
      (s) => s.completed,
    ).length;
    const totalRequiredCount = requiredSteps.length;
    const completedOptionalCount = optionalSteps.filter(
      (s) => s.completed,
    ).length;
    const totalOptionalCount = optionalSteps.length;
    const percentComplete = Math.round(
      (completedRequiredCount / totalRequiredCount) * 100,
    );
    const isComplete = completedRequiredCount === totalRequiredCount;
    const estimatedMinutesRemaining = requiredSteps
      .filter((s) => !s.completed)
      .reduce((total, step) => total + step.estimatedMinutes, 0);

    return {
      teamId: team.teamId,
      teamName: team.name,
      completedRequiredCount,
      totalRequiredCount,
      completedOptionalCount,
      totalOptionalCount,
      percentComplete,
      isComplete,
      estimatedMinutesRemaining,
      steps,
    };
  }
}
