import { z } from 'zod';

export const TeamsWebhookChannelSchema = z.enum([
  'announcements',
  'practices',
  'races',
  'coaches',
]);
export type TeamsWebhookChannel = z.infer<typeof TeamsWebhookChannelSchema>;

export const TeamsInviteModeSchema = z.enum([
  'guardians_and_riders',
  'guardians_only',
  'riders_only',
]);
export type TeamsInviteMode = z.infer<typeof TeamsInviteModeSchema>;

export const TeamsWebhooksSchema = z.object({
  announcements: z.union([z.string().url(), z.literal('')]).optional(),
  practices: z.union([z.string().url(), z.literal('')]).optional(),
  races: z.union([z.string().url(), z.literal('')]).optional(),
  coaches: z.union([z.string().url(), z.literal('')]).optional(),
});

export const SaveTeamsConfigSchema = z.object({
  enabled: z.boolean().default(true),
  tenantId: z.string().max(100).optional(),
  clientId: z.string().max(100).optional(),
  clientSecret: z.string().max(500).optional(),
  teamId: z.string().max(120).optional(),
  inviteMode: TeamsInviteModeSchema.default('guardians_and_riders'),
  webhooks: TeamsWebhooksSchema.default({}),
});
export type SaveTeamsConfigDto = z.output<typeof SaveTeamsConfigSchema>;

export interface TeamsSyncConfig {
  enabled: boolean;
  tenantId?: string;
  clientId?: string;
  clientSecret?: string;
  teamId?: string;
  inviteMode: TeamsInviteMode;
  webhooks: {
    announcements?: string;
    practices?: string;
    races?: string;
    coaches?: string;
  };
}

export interface PublicTeamsSyncConfig extends Omit<TeamsSyncConfig, 'clientSecret'> {
  hasClientSecret: boolean;
}

export const PostTeamsAnnouncementSchema = z.object({
  channel: TeamsWebhookChannelSchema,
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(4000),
  facts: z.array(z.object({ title: z.string().min(1), value: z.string().min(1) })).default([]),
});
export type PostTeamsAnnouncementDto = z.output<typeof PostTeamsAnnouncementSchema>;

export const TeamsSyncActionSchema = z.object({
  dryRun: z.boolean().default(true),
});
export type TeamsSyncActionDto = z.output<typeof TeamsSyncActionSchema>;

export interface TeamsSyncLog {
  syncId: string;
  organizationId: string;
  teamId: string;
  action: 'webhook_post' | 'roster_sync' | 'offboarding' | 'channel_sync';
  status: 'success' | 'warning' | 'error';
  summary: string;
  details?: Record<string, unknown> | null;
  ttl?: number;
  createdAt: string;
}

export interface AdaptiveCardPayload {
  type: 'message';
  attachments: [
    {
      contentType: 'application/vnd.microsoft.card.adaptive';
      contentUrl: null;
      content: {
        $schema: string;
        type: 'AdaptiveCard';
        version: '1.4';
        body: Record<string, unknown>[];
      };
    },
  ];
}

export function buildAdaptiveCard(
  title: string,
  body: string,
  facts: { title: string; value: string }[] = [],
  urgent = false,
): AdaptiveCardPayload {
  const blocks: Record<string, unknown>[] = [
    {
      type: 'TextBlock',
      size: 'Large',
      weight: 'Bolder',
      color: urgent ? 'Attention' : 'Accent',
      text: title,
      wrap: true,
    },
    {
      type: 'TextBlock',
      text: body,
      wrap: true,
    },
  ];

  if (facts.length > 0) {
    blocks.push({
      type: 'FactSet',
      facts,
    });
  }

  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        contentUrl: null,
        content: {
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          type: 'AdaptiveCard',
          version: '1.4',
          body: blocks,
        },
      },
    ],
  };
}
