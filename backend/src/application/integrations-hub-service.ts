import { randomUUID } from 'node:crypto';
import {
  INTEGRATION_CHANNELS,
  toPublicTeamIntegrationsConfig,
  type DispatchAnnouncementDto,
  type IntegrationChannel,
  type IntegrationProvider,
  type PublicTeamIntegrationsConfig,
  type SaveTeamIntegrationsConfigDto,
  type SendTestIntegrationDto,
  type SesAudienceMode,
  type SesEmailConfig,
  type SlackConfig,
  type SyncSlackChannelsDto,
  type TeamIntegrationsConfig,
} from '../domain/integrations.js';
import { buildAdaptiveCard, type TeamsSyncConfig, type TeamsSyncLog } from '../domain/teams-sync.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import { loadAllPages, loadTeamActiveMemberIds } from '../lib/team-scoping.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { ChatGatewayPort } from '../ports/chat-gateway-port.js';
import type { CoachRepository } from '../ports/coach-repository.js';
import type { EmailGatewayPort } from '../ports/email-gateway-port.js';
import type { GroupMemberRepository } from '../ports/group-member-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TeamsGatewayPort } from '../ports/teams-gateway-port.js';
import type { TeamsSyncLogRepository } from '../ports/teams-sync-log-repository.js';

export interface TestIntegrationResult {
  provider: IntegrationProvider;
  delivered: boolean;
  message: string;
}

export interface ChannelDeliveryResult {
  provider: IntegrationProvider;
  status: 'delivered' | 'skipped' | 'failed';
  message: string;
  recipientCount?: number;
  batchCount?: number;
}

export interface DispatchAnnouncementReport {
  channel: IntegrationChannel;
  title: string;
  urgentEmailRequested: boolean;
  deliveredCount: number;
  results: ChannelDeliveryResult[];
  log: TeamsSyncLog;
}

export interface SlackChannelSyncReport {
  dryRun: boolean;
  groupId: string;
  groupName: string;
  channelId: string;
  blockedByTwoAdultRule: boolean;
  leaderCount: number;
  eligibleCount: number;
  matchedCount: number;
  invitedCount: number;
  alreadyInChannel: boolean;
  unmatchedEmails: string[];
  warnings: string[];
  log: TeamsSyncLog;
}

export interface TeamSlackChannelSyncReport {
  dryRun: boolean;
  groupCount: number;
  results: SlackChannelSyncReport[];
  warnings: string[];
}

function cleanString(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : undefined;
}

function mergeSecretString(incoming?: string, existing?: string): string | undefined {
  const cleaned = cleanString(incoming);
  return cleaned ?? existing;
}

function mergeWebhooks(
  incoming?: Partial<Record<IntegrationChannel, string>>,
  existing?: Partial<Record<IntegrationChannel, string>>,
): Record<IntegrationChannel, string | undefined> {
  const merged = {} as Record<IntegrationChannel, string | undefined>;
  for (const ch of INTEGRATION_CHANNELS) {
    merged[ch] = mergeSecretString(incoming?.[ch], existing?.[ch]);
  }
  return merged;
}

export class IntegrationsHubService {
  constructor(
    private readonly orgSecrets: Pick<
      OrgSecretsPort,
      'getTeamsConfig' | 'getTeamIntegrationsConfig' | 'saveTeamIntegrationsConfig'
    >,
    private readonly teamsGateway: Pick<TeamsGatewayPort, 'postWebhookCard'>,
    private readonly slackGateway: ChatGatewayPort,
    private readonly emailGateway: EmailGatewayPort,
    private readonly logRepo: TeamsSyncLogRepository,
    private readonly teamMemberRepo: TeamMemberRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly coachRepo: CoachRepository,
    private readonly groupRepo: GroupRepository,
    private readonly groupMemberRepo: GroupMemberRepository,
  ) {}

  private async resolveEffectiveConfigs(
    organizationId: string,
    teamId: string,
  ): Promise<{
    teamConfig: TeamIntegrationsConfig | null;
    orgTeamsFallback: TeamsSyncConfig | null;
    effectiveTeams: TeamsSyncConfig | null;
  }> {
    const [teamConfig, orgTeamsFallback] = await Promise.all([
      this.orgSecrets.getTeamIntegrationsConfig(organizationId, teamId),
      this.orgSecrets.getTeamsConfig(organizationId),
    ]);
    return {
      teamConfig,
      orgTeamsFallback,
      effectiveTeams: teamConfig?.msTeams ?? orgTeamsFallback,
    };
  }

  async getConfig(
    organizationId: string,
    teamId: string,
  ): Promise<PublicTeamIntegrationsConfig> {
    const { teamConfig, orgTeamsFallback } = await this.resolveEffectiveConfigs(
      organizationId,
      teamId,
    );
    return toPublicTeamIntegrationsConfig(teamId, teamConfig, orgTeamsFallback);
  }

  async saveConfig(
    organizationId: string,
    teamId: string,
    dto: SaveTeamIntegrationsConfigDto,
  ): Promise<PublicTeamIntegrationsConfig> {
    const { teamConfig, orgTeamsFallback } = await this.resolveEffectiveConfigs(
      organizationId,
      teamId,
    );

    const nextConfig: TeamIntegrationsConfig = {
      ...(teamConfig ?? {}),
    };

    if (dto.msTeams !== undefined) {
      const baseTeams = teamConfig?.msTeams ?? orgTeamsFallback ?? undefined;
      nextConfig.msTeams = {
        enabled: dto.msTeams.enabled,
        tenantId: cleanString(dto.msTeams.tenantId),
        clientId: cleanString(dto.msTeams.clientId),
        clientSecret: mergeSecretString(dto.msTeams.clientSecret, baseTeams?.clientSecret),
        teamId: cleanString(dto.msTeams.teamId),
        inviteMode: dto.msTeams.inviteMode,
        webhooks: mergeWebhooks(dto.msTeams.webhooks, baseTeams?.webhooks),
      };
    }

    if (dto.slack !== undefined) {
      const baseSlack: SlackConfig | undefined = teamConfig?.slack;
      nextConfig.slack = {
        enabled: dto.slack.enabled,
        botToken: mergeSecretString(dto.slack.botToken, baseSlack?.botToken),
        defaultChannelId: cleanString(dto.slack.defaultChannelId),
        webhooks: mergeWebhooks(dto.slack.webhooks, baseSlack?.webhooks),
      };
    }

    if (dto.sesEmail !== undefined) {
      const ses: SesEmailConfig = {
        enabled: dto.sesEmail.enabled,
        senderEmail: cleanString(dto.sesEmail.senderEmail),
        senderName: cleanString(dto.sesEmail.senderName),
        replyToEmail: cleanString(dto.sesEmail.replyToEmail),
        audienceMode: dto.sesEmail.audienceMode,
      };
      nextConfig.sesEmail = ses;
    }

    await this.orgSecrets.saveTeamIntegrationsConfig(organizationId, teamId, nextConfig);
    return toPublicTeamIntegrationsConfig(teamId, nextConfig, orgTeamsFallback);
  }

  async sendTestMessage(
    organizationId: string,
    teamId: string,
    dto: SendTestIntegrationDto,
  ): Promise<TestIntegrationResult> {
    const { teamConfig, effectiveTeams } = await this.resolveEffectiveConfigs(
      organizationId,
      teamId,
    );

    if (dto.provider === 'ms_teams') {
      const channel: IntegrationChannel = dto.channel ?? 'announcements';
      const webhookUrl = effectiveTeams?.enabled ? effectiveTeams.webhooks[channel] : undefined;
      if (!webhookUrl) {
        throw new ValidationError(
          `Microsoft Teams webhook for #${channel} is not configured or integration is disabled`,
        );
      }
      const card = buildAdaptiveCard(
        'SquadLogic Test Message',
        `Your Microsoft Teams #${channel} webhook is connected and ready for team announcements.`,
        [
          { title: 'Channel', value: `#${channel}` },
          { title: 'Status', value: 'Connected' },
        ],
      );
      await this.teamsGateway.postWebhookCard(webhookUrl, card);
      return {
        provider: 'ms_teams',
        delivered: true,
        message: `Test Adaptive Card sent to Microsoft Teams #${channel}.`,
      };
    }

    if (dto.provider === 'slack') {
      const channel: IntegrationChannel = dto.channel ?? 'announcements';
      const slack = teamConfig?.slack;
      const webhookUrl = slack?.enabled ? slack.webhooks?.[channel] : undefined;
      if (!webhookUrl) {
        throw new ValidationError(
          `Slack webhook for #${channel} is not configured or integration is disabled`,
        );
      }
      await this.slackGateway.postWebhookMessage(webhookUrl, {
        title: 'SquadLogic Test Message',
        message: `Your Slack #${channel} webhook is connected and ready for team announcements.`,
        facts: [
          { title: 'Channel', value: `#${channel}` },
          { title: 'Status', value: 'Connected' },
        ],
        channelLabel: channel,
      });
      return {
        provider: 'slack',
        delivered: true,
        message: `Test Block Kit message sent to Slack #${channel}.`,
      };
    }

    const ses = teamConfig?.sesEmail;
    if (!ses?.enabled || !ses.senderEmail) {
      throw new ValidationError(
        'AWS SES urgent email is disabled or missing a verified sender email address',
      );
    }
    if (!dto.recipientEmail) {
      throw new ValidationError('recipientEmail is required to send an AWS SES test email');
    }

    await this.emailGateway.sendUrgentEmail({
      fromEmail: ses.senderEmail,
      fromName: ses.senderName,
      replyToEmail: ses.replyToEmail,
      bccRecipients: [dto.recipientEmail],
      subject: 'SquadLogic Test Urgent Email',
      title: 'SquadLogic Urgent Email Test',
      message:
        'This test message confirms your AWS SES one-way urgent email integration is configured and delivering.',
      urgent: false,
    });

    return {
      provider: 'ses_email',
      delivered: true,
      message: `Test urgent email sent via AWS SES to ${dto.recipientEmail}.`,
    };
  }

  private async resolveUrgentEmailRecipients(
    organizationId: string,
    teamId: string,
    audienceMode: SesAudienceMode,
  ): Promise<string[]> {
    const { athleteIds: teamAthleteIds, coachIds: teamCoachIds } =
      await loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, teamId);

    const emails = new Set<string>();
    const addEmail = (raw?: string | null) => {
      const normalized = raw?.trim().toLowerCase();
      if (normalized) emails.add(normalized);
    };

    if (audienceMode === 'coaches_only') {
      if (teamCoachIds.size === 0) return [];
      const coaches = await loadAllPages((cursor) =>
        this.coachRepo.listByOrganization(organizationId, { limit: 200, cursor }),
      );
      for (const coach of coaches) {
        if (coach.status !== 'active') continue;
        if (!teamCoachIds.has(coach.coachId)) continue;
        addEmail(coach.email);
      }
      return Array.from(emails);
    }

    if (teamAthleteIds.size === 0) return [];
    const athletes = await loadAllPages((cursor) =>
      this.athleteRepo.listByOrganization(organizationId, { limit: 200, cursor }),
    );
    for (const athlete of athletes) {
      if (athlete.status !== 'active') continue;
      if (!teamAthleteIds.has(athlete.athleteId)) continue;

      if (audienceMode === 'guardians_and_riders') {
        addEmail(athlete.email);
      }
      for (const guardian of athlete.guardians ?? []) {
        addEmail(guardian.email);
      }
    }

    return Array.from(emails);
  }

  async dispatchAnnouncement(
    organizationId: string,
    teamId: string,
    dto: DispatchAnnouncementDto,
  ): Promise<DispatchAnnouncementReport> {
    const { teamConfig, effectiveTeams } = await this.resolveEffectiveConfigs(
      organizationId,
      teamId,
    );

    const results: ChannelDeliveryResult[] = [];
    let attempted = 0;

    // 1. Microsoft Teams
    const teamsWebhook = effectiveTeams?.enabled ? effectiveTeams.webhooks[dto.channel] : undefined;
    if (teamsWebhook) {
      attempted++;
      try {
        const card = buildAdaptiveCard(dto.title, dto.message, dto.facts, dto.urgentEmail);
        await this.teamsGateway.postWebhookCard(teamsWebhook, card);
        results.push({
          provider: 'ms_teams',
          status: 'delivered',
          message: `Delivered Adaptive Card to Microsoft Teams #${dto.channel}.`,
        });
      } catch (err) {
        results.push({
          provider: 'ms_teams',
          status: 'failed',
          message: err instanceof Error ? err.message : 'Microsoft Teams delivery failed',
        });
      }
    } else {
      results.push({
        provider: 'ms_teams',
        status: 'skipped',
        message: `Microsoft Teams #${dto.channel} webhook not configured or disabled.`,
      });
    }

    // 2. Slack
    const slack = teamConfig?.slack;
    const slackWebhook = slack?.enabled ? slack.webhooks?.[dto.channel] : undefined;
    if (slackWebhook) {
      attempted++;
      try {
        await this.slackGateway.postWebhookMessage(slackWebhook, {
          title: dto.title,
          message: dto.message,
          facts: dto.facts,
          urgent: dto.urgentEmail,
          brandColor: dto.brandColor,
          channelLabel: dto.channel,
        });
        results.push({
          provider: 'slack',
          status: 'delivered',
          message: `Delivered Block Kit message to Slack #${dto.channel}.`,
        });
      } catch (err) {
        results.push({
          provider: 'slack',
          status: 'failed',
          message: err instanceof Error ? err.message : 'Slack delivery failed',
        });
      }
    } else {
      results.push({
        provider: 'slack',
        status: 'skipped',
        message: `Slack #${dto.channel} webhook not configured or disabled.`,
      });
    }

    // 3. AWS SES Urgent Email
    if (dto.urgentEmail) {
      const ses = teamConfig?.sesEmail;
      if (ses?.enabled && ses.senderEmail) {
        const recipients = await this.resolveUrgentEmailRecipients(
          organizationId,
          teamId,
          ses.audienceMode,
        );
        if (recipients.length === 0) {
          results.push({
            provider: 'ses_email',
            status: 'skipped',
            recipientCount: 0,
            message: 'No active recipient email addresses found for selected audience mode.',
          });
        } else {
          attempted++;
          try {
            const sendResult = await this.emailGateway.sendUrgentEmail({
              fromEmail: ses.senderEmail,
              fromName: ses.senderName,
              replyToEmail: ses.replyToEmail,
              bccRecipients: recipients,
              subject: `[Urgent] ${dto.title}`,
              title: dto.title,
              message: dto.message,
              urgent: true,
              brandColor: dto.brandColor,
            });
            results.push({
              provider: 'ses_email',
              status: 'delivered',
              recipientCount: sendResult.recipientCount,
              batchCount: sendResult.batchCount,
              message: `Sent BCC urgent email to ${sendResult.recipientCount} recipient(s) in ${sendResult.batchCount} batch(es).`,
            });
          } catch (err) {
            results.push({
              provider: 'ses_email',
              status: 'failed',
              message: err instanceof Error ? err.message : 'AWS SES delivery failed',
            });
          }
        }
      } else {
        results.push({
          provider: 'ses_email',
          status: 'skipped',
          message: 'AWS SES urgent email is disabled or missing a verified sender email.',
        });
      }
    }

    if (attempted === 0) {
      throw new ValidationError(
        `No enabled integration channel is configured for #${dto.channel}${dto.urgentEmail ? ' or urgent email' : ''}`,
      );
    }

    const deliveredCount = results.filter((r) => r.status === 'delivered').length;
    const failedCount = results.filter((r) => r.status === 'failed').length;
    const logStatus = failedCount === 0 ? 'success' : deliveredCount > 0 ? 'warning' : 'error';

    const log = await this.logRepo.create({
      syncId: randomUUID(),
      organizationId,
      teamId,
      action: 'webhook_post',
      status: logStatus,
      summary: `Dispatched "${dto.title}" to #${dto.channel}: ${deliveredCount} delivered, ${failedCount} failed`,
      details: {
        channel: dto.channel,
        title: dto.title,
        urgentEmail: dto.urgentEmail,
        results,
      },
    });

    return {
      channel: dto.channel,
      title: dto.title,
      urgentEmailRequested: dto.urgentEmail,
      deliveredCount,
      results,
      log,
    };
  }

  async syncSlackRideGroupChannel(
    organizationId: string,
    teamId: string,
    groupId: string,
    options: { dryRun?: boolean; channelId?: string } = {},
  ): Promise<SlackChannelSyncReport> {
    const teamConfig = await this.orgSecrets.getTeamIntegrationsConfig(organizationId, teamId);
    const slack = teamConfig?.slack;
    if (!slack?.enabled || !slack.botToken) {
      throw new ValidationError(
        'Slack integration must be enabled with a Bot Token to sync ride-group channels',
      );
    }

    const channelId = cleanString(options.channelId) ?? cleanString(slack.defaultChannelId);
    if (!channelId) {
      throw new ValidationError(
        'A target Slack channelId or defaultChannelId is required to sync ride-group channels',
      );
    }

    const group = await this.groupRepo.getById(organizationId, groupId);
    if (!group || group.teamId !== teamId) {
      throw new NotFoundError(`Ride group ${groupId} not found for team ${teamId}`);
    }

    const dryRun = options.dryRun ?? true;
    const leaderCount = group.leaderCoachIds?.length ?? 0;

    if (leaderCount < 2) {
      const warning = `Skipped Slack channel sync for ${group.name}: Requires at least 2 assigned ride leaders (Two-Adult Rule); currently has ${leaderCount}`;
      const log = await this.logRepo.create({
        syncId: randomUUID(),
        organizationId,
        teamId,
        action: 'channel_sync',
        status: 'warning',
        summary: warning,
        details: {
          provider: 'slack',
          dryRun,
          groupId: group.groupId,
          channelId,
          leaderCount,
          blockedByTwoAdultRule: true,
        },
      });
      return {
        dryRun,
        groupId: group.groupId,
        groupName: group.name,
        channelId,
        blockedByTwoAdultRule: true,
        leaderCount,
        eligibleCount: 0,
        matchedCount: 0,
        invitedCount: 0,
        alreadyInChannel: false,
        unmatchedEmails: [],
        warnings: [warning],
        log,
      };
    }

    const [membersPage, athletes, teamMemberIds] = await Promise.all([
      this.groupMemberRepo.listByGroup(organizationId, group.groupId, { limit: 100 }),
      loadAllPages((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, { limit: 200, cursor }),
      ),
      loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, teamId),
    ]);

    const athleteById = new Map(athletes.map((a) => [a.athleteId, a]));
    const emailSet = new Set<string>();
    for (const member of membersPage.items) {
      if (member.status !== 'active') continue;
      if (!teamMemberIds.athleteIds.has(member.athleteId)) continue;
      const athlete = athleteById.get(member.athleteId);
      if (!athlete || athlete.status !== 'active') continue;
      const normalized = athlete.email.trim().toLowerCase();
      if (normalized) {
        emailSet.add(normalized);
      }
    }

    const eligibleEmails = Array.from(emailSet);
    const unmatchedEmails: string[] = [];
    const warnings: string[] = [];
    let matchedCount = 0;
    let invitedCount = 0;
    let alreadyInChannel = false;

    if (!dryRun) {
      const userIds: string[] = [];
      for (const email of eligibleEmails) {
        const userId = await this.slackGateway.lookupUserIdByEmail(slack.botToken, email);
        if (userId) {
          userIds.push(userId);
        } else {
          unmatchedEmails.push(email);
        }
      }
      matchedCount = userIds.length;
      if (unmatchedEmails.length > 0) {
        warnings.push(
          `${unmatchedEmails.length} rider email(s) not found in Slack workspace: ${unmatchedEmails.join(', ')}`,
        );
      }
      if (userIds.length > 0) {
        const inviteResult = await this.slackGateway.inviteUsersToChannel(
          slack.botToken,
          channelId,
          userIds,
        );
        invitedCount = inviteResult.invitedCount;
        alreadyInChannel = inviteResult.alreadyInChannel;
      }
    }

    const modeLabel = dryRun ? ' (dry run)' : '';
    const log = await this.logRepo.create({
      syncId: randomUUID(),
      organizationId,
      teamId,
      action: 'channel_sync',
      status: warnings.length > 0 ? 'warning' : 'success',
      summary: `Slack sync for ${group.name}${modeLabel}: ${eligibleEmails.length} eligible, ${invitedCount} invited to ${channelId}`,
      details: {
        provider: 'slack',
        dryRun,
        groupId: group.groupId,
        channelId,
        leaderCount,
        eligibleCount: eligibleEmails.length,
        matchedCount,
        invitedCount,
        alreadyInChannel,
        unmatchedEmails,
        warnings,
      },
    });

    return {
      dryRun,
      groupId: group.groupId,
      groupName: group.name,
      channelId,
      blockedByTwoAdultRule: false,
      leaderCount,
      eligibleCount: eligibleEmails.length,
      matchedCount,
      invitedCount,
      alreadyInChannel,
      unmatchedEmails,
      warnings,
      log,
    };
  }

  async syncSlackChannels(
    organizationId: string,
    teamId: string,
    dto: SyncSlackChannelsDto,
  ): Promise<SlackChannelSyncReport | TeamSlackChannelSyncReport> {
    if (dto.groupId) {
      return this.syncSlackRideGroupChannel(organizationId, teamId, dto.groupId, {
        dryRun: dto.dryRun,
        channelId: dto.channelId,
      });
    }

    const groupsPage = await this.groupRepo.listByTeam(organizationId, teamId, { limit: 100 });
    const activeGroups = groupsPage.items.filter((g) => g.status === 'active');
    const results: SlackChannelSyncReport[] = [];
    const warnings: string[] = [];

    for (const group of activeGroups) {
      const report = await this.syncSlackRideGroupChannel(organizationId, teamId, group.groupId, {
        dryRun: dto.dryRun,
        channelId: dto.channelId,
      });
      results.push(report);
      warnings.push(...report.warnings);
    }

    return {
      dryRun: dto.dryRun,
      groupCount: activeGroups.length,
      results,
      warnings,
    };
  }
}
