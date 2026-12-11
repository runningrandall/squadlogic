import { z } from 'zod';
import {
  SaveTeamsConfigSchema,
  TeamsWebhookChannelSchema,
  type TeamsInviteMode,
  type TeamsSyncConfig,
} from './teams-sync.js';

export const IntegrationChannelSchema = TeamsWebhookChannelSchema;
export type IntegrationChannel = z.infer<typeof IntegrationChannelSchema>;

export const INTEGRATION_CHANNELS: readonly IntegrationChannel[] = [
  'announcements',
  'practices',
  'races',
  'coaches',
] as const;

export const SlackWebhooksSchema = z.object({
  announcements: z.union([z.string().url(), z.literal('')]).optional(),
  practices: z.union([z.string().url(), z.literal('')]).optional(),
  races: z.union([z.string().url(), z.literal('')]).optional(),
  coaches: z.union([z.string().url(), z.literal('')]).optional(),
});

export const SlackConfigSchema = z.object({
  enabled: z.boolean().default(false),
  botToken: z.string().max(500).optional(),
  webhooks: SlackWebhooksSchema.default({}),
  defaultChannelId: z.string().max(120).optional(),
});
export type SaveSlackConfigDto = z.output<typeof SlackConfigSchema>;

export interface SlackConfig {
  enabled: boolean;
  botToken?: string;
  webhooks?: {
    announcements?: string;
    practices?: string;
    races?: string;
    coaches?: string;
  };
  defaultChannelId?: string;
}

export const SesAudienceModeSchema = z.enum([
  'guardians_and_riders',
  'guardians_only',
  'coaches_only',
]);
export type SesAudienceMode = z.infer<typeof SesAudienceModeSchema>;

export const SesEmailConfigSchema = z.object({
  enabled: z.boolean().default(false),
  senderEmail: z.union([z.string().email(), z.literal('')]).optional(),
  senderName: z.string().max(120).optional(),
  replyToEmail: z.union([z.string().email(), z.literal('')]).optional(),
  audienceMode: SesAudienceModeSchema.default('guardians_and_riders'),
});
export type SaveSesEmailConfigDto = z.output<typeof SesEmailConfigSchema>;

export interface SesEmailConfig {
  enabled: boolean;
  senderEmail?: string;
  senderName?: string;
  replyToEmail?: string;
  audienceMode: SesAudienceMode;
}

export interface TeamIntegrationsConfig {
  msTeams?: TeamsSyncConfig;
  slack?: SlackConfig;
  sesEmail?: SesEmailConfig;
}

export const SaveTeamIntegrationsConfigSchema = z.object({
  msTeams: SaveTeamsConfigSchema.optional(),
  slack: SlackConfigSchema.optional(),
  sesEmail: SesEmailConfigSchema.optional(),
});
export type SaveTeamIntegrationsConfigDto = z.output<typeof SaveTeamIntegrationsConfigSchema>;

export const IntegrationProviderSchema = z.enum(['ms_teams', 'slack', 'ses_email']);
export type IntegrationProvider = z.infer<typeof IntegrationProviderSchema>;

export const SendTestIntegrationSchema = z.object({
  provider: IntegrationProviderSchema,
  channel: IntegrationChannelSchema.optional(),
  recipientEmail: z.string().email().optional(),
});
export type SendTestIntegrationDto = z.output<typeof SendTestIntegrationSchema>;

export const DispatchAnnouncementSchema = z.object({
  channel: IntegrationChannelSchema,
  title: z.string().min(1).max(200),
  message: z.string().min(1).max(4000),
  urgentEmail: z.boolean().default(false),
  brandColor: z
    .string()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'brandColor must be a 6-digit hex color')
    .optional(),
  facts: z.array(z.object({ title: z.string().min(1), value: z.string().min(1) })).default([]),
});
export type DispatchAnnouncementDto = z.output<typeof DispatchAnnouncementSchema>;

export const SyncSlackChannelsSchema = z.object({
  groupId: z.string().min(1).optional(),
  channelId: z.string().min(1).max(120).optional(),
  dryRun: z.boolean().default(true),
});
export type SyncSlackChannelsDto = z.output<typeof SyncSlackChannelsSchema>;

export interface RedactedWebhookChannel {
  configured: boolean;
  maskedUrl?: string;
}

export interface RedactedWebhooks {
  announcements: RedactedWebhookChannel;
  practices: RedactedWebhookChannel;
  races: RedactedWebhookChannel;
  coaches: RedactedWebhookChannel;
}

export interface PublicTeamsIntegrationConfig {
  enabled: boolean;
  tenantId?: string;
  clientId?: string;
  teamId?: string;
  inviteMode: TeamsInviteMode;
  clientSecretConfigured: boolean;
  hasClientSecret: boolean;
  configured: boolean;
  inheritedFromOrg: boolean;
  webhooks: RedactedWebhooks;
}

export interface PublicSlackIntegrationConfig {
  enabled: boolean;
  botTokenConfigured: boolean;
  defaultChannelId?: string;
  configured: boolean;
  webhooks: RedactedWebhooks;
}

export interface PublicSesEmailIntegrationConfig {
  enabled: boolean;
  senderEmail?: string;
  senderName?: string;
  replyToEmail?: string;
  audienceMode: SesAudienceMode;
  configured: boolean;
}

export interface PublicTeamIntegrationsConfig {
  teamId: string;
  msTeams: PublicTeamsIntegrationConfig;
  slack: PublicSlackIntegrationConfig;
  sesEmail: PublicSesEmailIntegrationConfig;
}

export function maskWebhookUrl(url?: string): RedactedWebhookChannel {
  const trimmed = url?.trim();
  if (!trimmed) {
    return { configured: false };
  }
  try {
    const parsed = new URL(trimmed);
    const suffix = trimmed.length > 4 ? trimmed.slice(-4) : '';
    return {
      configured: true,
      maskedUrl: `${parsed.origin}/••••${suffix}`,
    };
  } catch {
    return {
      configured: true,
      maskedUrl: '••••',
    };
  }
}

export function redactWebhooks(webhooks?: {
  announcements?: string;
  practices?: string;
  races?: string;
  coaches?: string;
}): RedactedWebhooks {
  return {
    announcements: maskWebhookUrl(webhooks?.announcements),
    practices: maskWebhookUrl(webhooks?.practices),
    races: maskWebhookUrl(webhooks?.races),
    coaches: maskWebhookUrl(webhooks?.coaches),
  };
}

export function hasAnyConfiguredWebhook(webhooks: RedactedWebhooks): boolean {
  return INTEGRATION_CHANNELS.some((ch) => webhooks[ch].configured);
}

export function toPublicTeamIntegrationsConfig(
  teamId: string,
  teamConfig: TeamIntegrationsConfig | null,
  orgTeamsFallback: TeamsSyncConfig | null,
): PublicTeamIntegrationsConfig {
  const hasTeamTeamsOverride = Boolean(teamConfig?.msTeams);
  const effectiveTeams = teamConfig?.msTeams ?? orgTeamsFallback;
  const teamsWebhooks = redactWebhooks(effectiveTeams?.webhooks);
  const clientSecretConfigured = Boolean(effectiveTeams?.clientSecret);
  const teamsConfigured =
    hasAnyConfiguredWebhook(teamsWebhooks) ||
    Boolean(
      effectiveTeams?.tenantId &&
        effectiveTeams?.clientId &&
        clientSecretConfigured &&
        effectiveTeams?.teamId,
    );

  const slack = teamConfig?.slack;
  const slackWebhooks = redactWebhooks(slack?.webhooks);
  const botTokenConfigured = Boolean(slack?.botToken);
  const slackConfigured = hasAnyConfiguredWebhook(slackWebhooks) || botTokenConfigured;

  const ses = teamConfig?.sesEmail;
  const sesConfigured = Boolean(ses?.senderEmail);

  return {
    teamId,
    msTeams: {
      enabled: effectiveTeams?.enabled ?? false,
      tenantId: effectiveTeams?.tenantId,
      clientId: effectiveTeams?.clientId,
      teamId: effectiveTeams?.teamId,
      inviteMode: effectiveTeams?.inviteMode ?? 'guardians_and_riders',
      clientSecretConfigured,
      hasClientSecret: clientSecretConfigured,
      configured: teamsConfigured,
      inheritedFromOrg: !hasTeamTeamsOverride && Boolean(orgTeamsFallback),
      webhooks: teamsWebhooks,
    },
    slack: {
      enabled: slack?.enabled ?? false,
      botTokenConfigured,
      defaultChannelId: slack?.defaultChannelId,
      configured: slackConfigured,
      webhooks: slackWebhooks,
    },
    sesEmail: {
      enabled: ses?.enabled ?? false,
      senderEmail: ses?.senderEmail,
      senderName: ses?.senderName,
      replyToEmail: ses?.replyToEmail,
      audienceMode: ses?.audienceMode ?? 'guardians_and_riders',
      configured: sesConfigured,
    },
  };
}
