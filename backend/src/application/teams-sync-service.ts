import { randomUUID } from 'node:crypto';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import {
  buildAdaptiveCard,
  type PostTeamsAnnouncementDto,
  type PublicTeamsSyncConfig,
  type SaveTeamsConfigDto,
  type TeamsSyncActionDto,
  type TeamsSyncConfig,
  type TeamsSyncLog,
} from '../domain/teams-sync.js';
import { ValidationError } from '../lib/errors.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { GroupMemberRepository } from '../ports/group-member-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TeamsGatewayPort } from '../ports/teams-gateway-port.js';
import type { TeamsSyncLogRepository } from '../ports/teams-sync-log-repository.js';
import type { TeamMember } from '../domain/team-member.js';

export interface SkippedGroupInfo {
  groupId: string;
  groupName: string;
  reason: string;
}

export interface RosterSyncReport {
  dryRun: boolean;
  guestsInvited: number;
  teamMembersAdded: number;
  channelMembersAdded: number;
  skippedGroups: SkippedGroupInfo[];
  warnings: string[];
  log: TeamsSyncLog;
}

export interface OffboardCandidate {
  athleteId: string;
  name: string;
  teamsGuestUserId: string;
}

export interface OffboardReport {
  dryRun: boolean;
  candidateCount: number;
  removedCount: number;
  athletes: OffboardCandidate[];
  log: TeamsSyncLog;
}

export interface DomainEventResult {
  handled: boolean;
  action?: string;
}

const TEAMS_REDIRECT_URL = 'https://teams.microsoft.com';

function toPublicConfig(config: TeamsSyncConfig | null): PublicTeamsSyncConfig {
  if (!config) {
    return {
      enabled: false,
      inviteMode: 'guardians_and_riders',
      webhooks: {},
      hasClientSecret: false,
    };
  }
  const { clientSecret, ...rest } = config;
  return {
    ...rest,
    hasClientSecret: Boolean(clientSecret),
  };
}

function cleanUrl(value?: string): string | undefined {
  return value && value.trim().length > 0 ? value.trim() : undefined;
}

function hasGraphCredentials(config: TeamsSyncConfig | null): config is TeamsSyncConfig {
  return Boolean(
    config &&
      config.enabled &&
      config.tenantId &&
      config.clientId &&
      config.clientSecret &&
      config.teamId,
  );
}

export class TeamsSyncService {
  constructor(
    private readonly orgSecrets: Pick<OrgSecretsPort, 'getTeamsConfig' | 'saveTeamsConfig'>,
    private readonly teamsGateway: TeamsGatewayPort,
    private readonly logRepo: TeamsSyncLogRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly groupRepo: GroupRepository,
    private readonly groupMemberRepo: GroupMemberRepository,
    private readonly teamMemberRepo: TeamMemberRepository,
  ) {}

  private async listAllTeamMembers(
    organizationId: string,
    teamId: string,
  ): Promise<TeamMember[]> {
    const members: TeamMember[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.teamMemberRepo.listByTeam(organizationId, teamId, {
        limit: 500,
        ...(cursor && { cursor }),
      });
      members.push(...page.items);
      cursor = page.cursor;
    } while (cursor);
    return members;
  }

  async getPublicConfig(organizationId: string): Promise<PublicTeamsSyncConfig> {
    const config = await this.orgSecrets.getTeamsConfig(organizationId);
    return toPublicConfig(config);
  }

  async saveConfig(
    organizationId: string,
    dto: SaveTeamsConfigDto,
  ): Promise<PublicTeamsSyncConfig> {
    const existing = await this.orgSecrets.getTeamsConfig(organizationId);
    const clientSecret =
      dto.clientSecret && dto.clientSecret.length > 0
        ? dto.clientSecret
        : existing?.clientSecret;

    const merged: TeamsSyncConfig = {
      enabled: dto.enabled,
      tenantId: dto.tenantId || undefined,
      clientId: dto.clientId || undefined,
      clientSecret,
      teamId: dto.teamId || undefined,
      inviteMode: dto.inviteMode,
      webhooks: {
        announcements: cleanUrl(dto.webhooks.announcements),
        practices: cleanUrl(dto.webhooks.practices),
        races: cleanUrl(dto.webhooks.races),
        coaches: cleanUrl(dto.webhooks.coaches),
      },
    };

    await this.orgSecrets.saveTeamsConfig(organizationId, merged);
    return toPublicConfig(merged);
  }

  async postAnnouncement(
    organizationId: string,
    teamId: string,
    dto: PostTeamsAnnouncementDto,
    urgent = false,
  ): Promise<{ posted: boolean; log: TeamsSyncLog }> {
    const config = await this.orgSecrets.getTeamsConfig(organizationId);
    const webhookUrl = config?.enabled ? config.webhooks[dto.channel] : undefined;
    if (!webhookUrl) {
      throw new ValidationError(
        `Teams webhook for #${dto.channel} is not configured or integration is disabled`,
      );
    }

    const card = buildAdaptiveCard(dto.title, dto.body, dto.facts, urgent);
    await this.teamsGateway.postWebhookCard(webhookUrl, card);

    const log = await this.logRepo.create({
      syncId: randomUUID(),
      organizationId,
      teamId,
      action: 'webhook_post',
      status: 'success',
      summary: `Posted "${dto.title}" to #${dto.channel}`,
      details: { channel: dto.channel, title: dto.title, urgent },
    });

    return { posted: true, log };
  }

  async syncTeamGuestsAndChannels(
    organizationId: string,
    teamId: string,
    dto: TeamsSyncActionDto,
  ): Promise<RosterSyncReport> {
    const config = await this.orgSecrets.getTeamsConfig(organizationId);
    if (!hasGraphCredentials(config)) {
      throw new ValidationError(
        'Microsoft Graph credentials (tenantId, clientId, clientSecret) and teamId are required when Teams sync is enabled',
      );
    }

    const [athletesPage, groupsPage, teamMembers] = await Promise.all([
      this.athleteRepo.listByOrganization(organizationId, { limit: 200 }),
      this.groupRepo.listByTeam(organizationId, teamId, { limit: 100 }),
      this.listAllTeamMembers(organizationId, teamId),
    ]);

    const activeTeamAthleteIds = new Set(
      teamMembers
        .filter((m) => m.status === 'active' && m.memberType === 'athlete')
        .map((m) => m.memberId),
    );
    const activeAthletes = athletesPage.items.filter(
      (a) => a.status === 'active' && activeTeamAthleteIds.has(a.athleteId),
    );
    const activeGroups = groupsPage.items.filter((g) => g.status === 'active');

    let guestsInvited = 0;
    let teamMembersAdded = 0;
    let channelMembersAdded = 0;
    const skippedGroups: SkippedGroupInfo[] = [];
    const warnings: string[] = [];
    const athleteUserIds = new Map<string, string>();

    for (const athlete of activeAthletes) {
      const displayName = `${athlete.firstName} ${athlete.lastName}`;
      if (config.inviteMode !== 'guardians_only') {
        if (athlete.teamsGuestUserId) {
          athleteUserIds.set(athlete.athleteId, athlete.teamsGuestUserId);
          if (!dto.dryRun) {
            await this.teamsGateway.addTeamMember(config, athlete.teamsGuestUserId);
          }
          teamMembersAdded++;
        } else if (athlete.email) {
          let userId = `dry-run-${athlete.athleteId}`;
          if (!dto.dryRun) {
            const invited = await this.teamsGateway.inviteGuest(config, {
              email: athlete.email,
              displayName,
              redirectUrl: TEAMS_REDIRECT_URL,
            });
            userId = invited.userId;
            await this.teamsGateway.addTeamMember(config, userId);
            await this.athleteRepo.update(organizationId, athlete.athleteId, {
              teamsGuestUserId: userId,
            });
          }
          athleteUserIds.set(athlete.athleteId, userId);
          guestsInvited++;
          teamMembersAdded++;
        }
      }

      if (config.inviteMode !== 'riders_only') {
        for (const guardian of athlete.guardians ?? []) {
          if (!guardian.email) continue;
          if (!dto.dryRun) {
            const invited = await this.teamsGateway.inviteGuest(config, {
              email: guardian.email,
              displayName: guardian.name,
              redirectUrl: TEAMS_REDIRECT_URL,
            });
            await this.teamsGateway.addTeamMember(config, invited.userId);
          }
          guestsInvited++;
          teamMembersAdded++;
        }
      }
    }

    const groupsWithChannels = activeGroups.filter((g) => Boolean(g.teamsChannelId));
    for (const group of groupsWithChannels) {
      const leaderCount = group.leaderCoachIds?.length ?? 0;
      if (leaderCount < 2) {
        const reason = `Requires at least 2 assigned ride leaders (Two-Adult Rule); currently has ${leaderCount}`;
        skippedGroups.push({
          groupId: group.groupId,
          groupName: group.name,
          reason,
        });
        warnings.push(`Skipped channel sync for ${group.name}: ${reason}`);
        continue;
      }

      const membersPage = await this.groupMemberRepo.listByGroup(
        organizationId,
        group.groupId,
        { limit: 100 },
      );
      for (const member of membersPage.items) {
        if (member.status !== 'active') continue;
        const userId = athleteUserIds.get(member.athleteId);
        if (!userId) continue;
        if (!dto.dryRun) {
          await this.teamsGateway.addChannelMember(config, group.teamsChannelId!, userId);
        }
        channelMembersAdded++;
      }
    }

    const modeLabel = dto.dryRun ? ' (dry run)' : '';
    const log = await this.logRepo.create({
      syncId: randomUUID(),
      organizationId,
      teamId,
      action: 'roster_sync',
      status: warnings.length > 0 ? 'warning' : 'success',
      summary: `Synced roster${modeLabel}: ${guestsInvited} invited, ${teamMembersAdded} team memberships, ${channelMembersAdded} channel assignments`,
      details: {
        dryRun: dto.dryRun,
        guestsInvited,
        teamMembersAdded,
        channelMembersAdded,
        skippedGroups,
        warnings,
      },
    });

    return {
      dryRun: dto.dryRun,
      guestsInvited,
      teamMembersAdded,
      channelMembersAdded,
      skippedGroups,
      warnings,
      log,
    };
  }

  async offboardInactiveGuests(
    organizationId: string,
    teamId: string,
    dto: TeamsSyncActionDto,
  ): Promise<OffboardReport> {
    const config = await this.orgSecrets.getTeamsConfig(organizationId);
    if (!hasGraphCredentials(config)) {
      throw new ValidationError(
        'Microsoft Graph credentials (tenantId, clientId, clientSecret) and teamId are required when Teams sync is enabled',
      );
    }

    const [athletesPage, teamMembers] = await Promise.all([
      this.athleteRepo.listByOrganization(organizationId, {
        limit: 200,
      }),
      this.listAllTeamMembers(organizationId, teamId),
    ]);

    const teamAthleteIds = new Set(
      teamMembers
        .filter((m) => m.memberType === 'athlete')
        .map((m) => m.memberId),
    );
    const candidates = athletesPage.items.filter(
      (a) =>
        a.status === 'inactive' &&
        Boolean(a.teamsGuestUserId) &&
        teamAthleteIds.has(a.athleteId),
    );

    const athletes: OffboardCandidate[] = [];
    for (const athlete of candidates) {
      const guestId = athlete.teamsGuestUserId!;
      if (!dto.dryRun) {
        await this.teamsGateway.removeTeamMember(config, guestId);
        await this.athleteRepo.update(organizationId, athlete.athleteId, {
          teamsGuestUserId: '',
        });
      }
      athletes.push({
        athleteId: athlete.athleteId,
        name: `${athlete.firstName} ${athlete.lastName}`,
        teamsGuestUserId: guestId,
      });
    }

    const removedCount = dto.dryRun ? 0 : athletes.length;
    const modeLabel = dto.dryRun ? ' (dry run)' : '';
    const log = await this.logRepo.create({
      syncId: randomUUID(),
      organizationId,
      teamId,
      action: 'offboarding',
      status: 'success',
      summary: `Offboarded ${removedCount}/${athletes.length} inactive guest(s)${modeLabel}`,
      details: { dryRun: dto.dryRun, candidateCount: athletes.length, removedCount },
    });

    return {
      dryRun: dto.dryRun,
      candidateCount: athletes.length,
      removedCount,
      athletes,
      log,
    };
  }

  async listLogs(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<TeamsSyncLog>> {
    return this.logRepo.listByTeam(organizationId, teamId, options);
  }

  async handleDomainEvent(
    detailType: string,
    detail: Record<string, unknown>,
  ): Promise<DomainEventResult> {
    const organizationId = typeof detail.organizationId === 'string' ? detail.organizationId : '';
    const teamId = typeof detail.teamId === 'string' ? detail.teamId : '';
    if (!organizationId || !teamId) {
      return { handled: false };
    }

    const config = await this.orgSecrets.getTeamsConfig(organizationId);
    if (!config || !config.enabled) {
      return { handled: false };
    }

    if (detailType === 'PracticePublished') {
      if (!config.webhooks.practices) return { handled: false };
      await this.postAnnouncement(organizationId, teamId, {
        channel: 'practices',
        title: `Practice Update: ${String(detail.title ?? 'Scheduled Practice')}`,
        body: `Location: ${String(detail.locationName ?? 'TBD')} · Status: ${String(detail.weatherStatus ?? 'scheduled')}`,
        facts: [
          { title: 'Starts', value: String(detail.startsAt ?? 'TBD') },
          { title: 'Location', value: String(detail.locationName ?? 'TBD') },
          { title: 'Status', value: String(detail.weatherStatus ?? 'scheduled') },
        ],
      });
      return { handled: true, action: 'webhook_post' };
    }

    if (detailType === 'WeatherAlertIssued') {
      if (!config.webhooks.announcements) return { handled: false };
      const status = String(detail.weatherStatus ?? 'alert').toUpperCase();
      const note = String(detail.weatherNote ?? '') || 'Check team schedule for updates.';
      await this.postAnnouncement(
        organizationId,
        teamId,
        {
          channel: 'announcements',
          title: `Weather Alert: ${String(detail.title ?? 'Practice')}`,
          body: `${status} — ${note}`,
          facts: [{ title: 'Status', value: status }],
        },
        true,
      );
      return { handled: true, action: 'webhook_post' };
    }

    if (detailType === 'AttendanceSynced') {
      if (!config.webhooks.coaches) return { handled: false };
      await this.postAnnouncement(organizationId, teamId, {
        channel: 'coaches',
        title: 'Trailhead Attendance Synced',
        body: `Synced ${String(detail.synced ?? 0)} check-in record(s) (${String(detail.skipped ?? 0)} skipped).`,
        facts: [{ title: 'Event ID', value: String(detail.eventId ?? 'unknown') }],
      });
      return { handled: true, action: 'webhook_post' };
    }

    if (detailType === 'WeeklySummaryGenerated') {
      if (!config.webhooks.coaches) return { handled: false };
      const teamName =
        typeof detail.teamName === 'string' && detail.teamName.trim().length > 0
          ? detail.teamName.trim()
          : null;
      const facts: { title: string; value: string }[] = [
        { title: 'Connected Riders', value: String(detail.connectedRiders ?? 0) },
        { title: '7-Day Team Miles', value: `${String(detail.totalMiles7d ?? 0)} mi` },
        { title: '7-Day Climbing', value: `${String(detail.totalElevationFeet7d ?? 0)} ft` },
        { title: '30-Day Team Miles', value: `${String(detail.totalMiles30d ?? 0)} mi` },
      ];
      if (typeof detail.flaggedWatchlistSummary === 'string' && detail.flaggedWatchlistSummary) {
        facts.push({
          title: `Training Watchlist (${String(detail.flaggedWatchlistCount ?? 0)})`,
          value: detail.flaggedWatchlistSummary,
        });
      }
      if (typeof detail.upcomingPracticesSummary === 'string' && detail.upcomingPracticesSummary) {
        facts.push({
          title: 'Next 7 Days Readiness',
          value: detail.upcomingPracticesSummary,
        });
      }
      await this.postAnnouncement(organizationId, teamId, {
        channel: 'coaches',
        title: teamName
          ? `Weekly Coaches Briefing — ${teamName}`
          : 'Weekly Coaches Briefing — Strava Volume',
        body: `Top 7-day riders: ${String(detail.topRiders ?? 'None logged')}`,
        facts,
      });
      return { handled: true, action: 'webhook_post' };
    }

    if (detailType === 'RideGroupPlacementChanged') {
      const toGroupId = typeof detail.toGroupId === 'string' ? detail.toGroupId : '';
      const athleteId = typeof detail.athleteId === 'string' ? detail.athleteId : '';
      if (!toGroupId || !athleteId || !hasGraphCredentials(config)) {
        return { handled: false };
      }

      const [group, athlete, teamMembers] = await Promise.all([
        this.groupRepo.getById(organizationId, toGroupId),
        this.athleteRepo.getById(organizationId, athleteId),
        this.listAllTeamMembers(organizationId, teamId),
      ]);
      const isTeamAthlete = teamMembers.some(
        (m) => m.status === 'active' && m.memberType === 'athlete' && m.memberId === athleteId,
      );
      if (
        !group?.teamsChannelId ||
        group.teamId !== teamId ||
        !athlete?.teamsGuestUserId ||
        !isTeamAthlete
      ) {
        return { handled: false };
      }

      const leaderCount = group.leaderCoachIds?.length ?? 0;
      if (leaderCount < 2) {
        await this.logRepo.create({
          syncId: randomUUID(),
          organizationId,
          teamId,
          action: 'channel_sync',
          status: 'warning',
          summary: `Skipped adding ${athlete.firstName} ${athlete.lastName} to ${group.name}: Two-Adult Rule requires ≥2 leaders`,
          details: { groupId: group.groupId, athleteId, leaderCount },
        });
        return { handled: true, action: 'channel_sync_skipped' };
      }

      await this.teamsGateway.addChannelMember(
        config,
        group.teamsChannelId,
        athlete.teamsGuestUserId,
      );
      await this.logRepo.create({
        syncId: randomUUID(),
        organizationId,
        teamId,
        action: 'channel_sync',
        status: 'success',
        summary: `Added ${athlete.firstName} ${athlete.lastName} to Teams channel for ${group.name}`,
        details: { groupId: group.groupId, athleteId, channelId: group.teamsChannelId },
      });
      return { handled: true, action: 'channel_sync' };
    }

    return { handled: false };
  }
}
