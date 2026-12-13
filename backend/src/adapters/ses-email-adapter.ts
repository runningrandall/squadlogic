import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import type {
  DirectEmailRequest,
  EmailGatewayPort,
  UrgentEmailRequest,
  UrgentEmailSendResult,
} from '../ports/email-gateway-port.js';

export const SES_MAX_BCC_BATCH_SIZE = 50;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeDisplayName(name: string): string {
  return name.replace(/[\r\n"<>]/g, '').trim();
}

export function buildFromAddress(fromEmail: string, fromName?: string): string {
  const cleanName = fromName ? sanitizeDisplayName(fromName) : '';
  return cleanName ? `"${cleanName}" <${fromEmail}>` : fromEmail;
}

export function buildUrgentEmailTemplates(request: UrgentEmailRequest): {
  html: string;
  text: string;
} {
  const accentColor = request.urgent ? '#DC2626' : (request.brandColor ?? '#2563EB');
  const badgeLabel = request.urgent ? 'URGENT TEAM ALERT' : 'TEAM ANNOUNCEMENT';
  const safeTitle = escapeHtml(request.title);
  const safeMessageHtml = escapeHtml(request.message).replace(/\r?\n/g, '<br />');
  const safeTeam = request.teamName ? escapeHtml(request.teamName) : 'SquadLogic';

  const html = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<body style="margin:0;padding:24px;background-color:#f3f4f6;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;color:#111827;">',
    '<div style="max-width:600px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">',
    `<div style="background:${accentColor};padding:16px 24px;color:#ffffff;">`,
    `<div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;opacity:0.9;">${badgeLabel} · ${safeTeam}</div>`,
    `<h1 style="margin:6px 0 0;font-size:20px;line-height:1.3;">${safeTitle}</h1>`,
    '</div>',
    `<div style="padding:24px;font-size:15px;line-height:1.6;color:#1f2937;">${safeMessageHtml}</div>`,
    '<div style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">',
    'Sent via SquadLogic one-way urgent alert (recipients hidden via BCC for family privacy).',
    '</div>',
    '</div>',
    '</body>',
    '</html>',
  ].join('');

  const text = [
    `[${badgeLabel}${request.teamName ? ` - ${request.teamName}` : ''}]`,
    request.title,
    '',
    request.message,
    '',
    '---',
    'Sent via SquadLogic one-way urgent alert (recipients hidden via BCC for family privacy).',
  ].join('\n');

  return { html, text };
}

export function chunkRecipients(recipients: string[], batchSize = SES_MAX_BCC_BATCH_SIZE): string[][] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of recipients) {
    const normalized = raw.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(normalized);
  }

  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += batchSize) {
    batches.push(unique.slice(i, i + batchSize));
  }
  return batches;
}

export class SesEmailAdapter implements EmailGatewayPort {
  constructor(private readonly client: SESv2Client = new SESv2Client({})) {}

  async sendUrgentEmail(request: UrgentEmailRequest): Promise<UrgentEmailSendResult> {
    const batches = chunkRecipients(request.bccRecipients);
    if (batches.length === 0) {
      return { recipientCount: 0, batchCount: 0, messageIds: [] };
    }

    const fromAddress = buildFromAddress(request.fromEmail, request.fromName);
    const { html, text } = buildUrgentEmailTemplates(request);
    const messageIds: string[] = [];
    let recipientCount = 0;

    for (const batch of batches) {
      recipientCount += batch.length;
      const res = await this.client.send(
        new SendEmailCommand({
          FromEmailAddress: fromAddress,
          ReplyToAddresses: request.replyToEmail ? [request.replyToEmail] : undefined,
          Destination: {
            BccAddresses: batch,
          },
          Content: {
            Simple: {
              Subject: {
                Data: request.subject,
                Charset: 'UTF-8',
              },
              Body: {
                Text: {
                  Data: text,
                  Charset: 'UTF-8',
                },
                Html: {
                  Data: html,
                  Charset: 'UTF-8',
                },
              },
            },
          },
        }),
      );
      if (res.MessageId) {
        messageIds.push(res.MessageId);
      }
    }

    return {
      recipientCount,
      batchCount: batches.length,
      messageIds,
    };
  }

  async sendDirectEmail(request: DirectEmailRequest): Promise<{ messageId?: string }> {
    const fromAddress = buildFromAddress(request.fromEmail, request.fromName);
    const res = await this.client.send(
      new SendEmailCommand({
        FromEmailAddress: fromAddress,
        Destination: {
          ToAddresses: [request.toEmail],
        },
        Content: {
          Simple: {
            Subject: {
              Data: request.subject,
              Charset: 'UTF-8',
            },
            Body: {
              Text: {
                Data: request.text,
                Charset: 'UTF-8',
              },
              Html: {
                Data: request.html,
                Charset: 'UTF-8',
              },
            },
          },
        },
      }),
    );

    return { messageId: res.MessageId };
  }
}
