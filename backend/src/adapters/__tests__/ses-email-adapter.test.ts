import type { SESv2Client } from '@aws-sdk/client-sesv2';
import {
  buildFromAddress,
  buildUrgentEmailTemplates,
  chunkRecipients,
  SesEmailAdapter,
} from '../ses-email-adapter.js';
import { trace } from '../../test-utils/trace.js';

describe('SesEmailAdapter', () => {
  it('constructs with default SESv2Client', () => {
    expect(new SesEmailAdapter()).toBeDefined();
  });

  it('formats From addresses safely', () => {
    expect(buildFromAddress('alerts@squadlogic.io')).toBe('alerts@squadlogic.io');
    expect(buildFromAddress('alerts@squadlogic.io', 'Lehi MTB\r\n<Coach>')).toBe(
      '"Lehi MTBCoach" <alerts@squadlogic.io>',
    );
    expect(buildFromAddress('alerts@squadlogic.io', '   ')).toBe('alerts@squadlogic.io');
  });

  it('deduplicates, normalizes, and chunks BCC recipients into <=50 batches', () => {
    const emails = [
      ' Parent1@Example.com ',
      'parent1@example.com',
      '',
      ...Array.from({ length: 120 }, (_, i) => `family${i}@example.com`),
    ];
    const batches = chunkRecipients(emails);
    expect(batches).toHaveLength(3);
    expect(batches[0]).toHaveLength(50);
    expect(batches[1]).toHaveLength(50);
    expect(batches[2]).toHaveLength(21);
  });

  it('escapes HTML in urgent and standard email templates', () => {
    const urgent = buildUrgentEmailTemplates({
      fromEmail: 'alerts@squadlogic.io',
      bccRecipients: ['a@b.com'],
      subject: 'Alert',
      title: 'Storm <Warning> & "Hail"',
      message: "Line 1\nLine '2'",
      urgent: true,
      teamName: 'Lehi MTB',
    });
    expect(urgent.html).toContain('#DC2626');
    expect(urgent.html).toContain('URGENT TEAM ALERT · Lehi MTB');
    expect(urgent.html).toContain('Storm &lt;Warning&gt; &amp; &quot;Hail&quot;');
    expect(urgent.html).toContain('Line 1<br />Line &#39;2&#39;');
    expect(urgent.text).toContain('[URGENT TEAM ALERT - Lehi MTB]');

    const standard = buildUrgentEmailTemplates({
      fromEmail: 'alerts@squadlogic.io',
      bccRecipients: ['a@b.com'],
      subject: 'Info',
      title: 'Practice',
      message: 'See you there',
      urgent: false,
      brandColor: '#1E40AF',
    });
    expect(standard.html).toContain('#1E40AF');
    expect(standard.html).toContain('TEAM ANNOUNCEMENT · SquadLogic');
    expect(standard.text).toContain('[TEAM ANNOUNCEMENT]');

    const fallbackColor = buildUrgentEmailTemplates({
      fromEmail: 'alerts@squadlogic.io',
      bccRecipients: ['a@b.com'],
      subject: 'Info',
      title: 'Practice',
      message: 'See you there',
    });
    expect(fallbackColor.html).toContain('#2563EB');
  });

  it('returns empty result without calling SES when recipients are empty', async () => {
    const send = vi.fn();
    const adapter = new SesEmailAdapter({ send } as unknown as SESv2Client);

    const result = await adapter.sendUrgentEmail({
      fromEmail: 'alerts@squadlogic.io',
      bccRecipients: ['', '   '],
      subject: 'Empty',
      title: 'Empty',
      message: 'No one',
    });
    expect(result).toEqual({ recipientCount: 0, batchCount: 0, messageIds: [] });
    expect(send).not.toHaveBeenCalled();
  });

  it('sends BCC batches of <=50 recipients via SESv2 without exposing To addresses', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ MessageId: 'msg-1' })
      .mockResolvedValueOnce({ MessageId: undefined });
    const adapter = new SesEmailAdapter({ send } as unknown as SESv2Client);

    const recipients = Array.from({ length: 65 }, (_, i) => `rider${i}@example.com`);
    const result = await adapter.sendUrgentEmail({
      fromEmail: 'alerts@squadlogic.io',
      fromName: 'Lehi MTB',
      replyToEmail: 'headcoach@squadlogic.io',
      bccRecipients: recipients,
      subject: '[Urgent] Lightning Delay',
      title: 'Lightning Delay',
      message: 'Return to trailhead immediately.',
      urgent: true,
    });

    expect(result).toEqual({
      recipientCount: 65,
      batchCount: 2,
      messageIds: ['msg-1'],
    });
    expect(send).toHaveBeenCalledTimes(2);
    const firstCmd = send.mock.calls[0][0].input;
    expect(firstCmd.FromEmailAddress).toBe('"Lehi MTB" <alerts@squadlogic.io>');
    expect(firstCmd.ReplyToAddresses).toEqual(['headcoach@squadlogic.io']);
    expect(firstCmd.Destination.BccAddresses).toHaveLength(50);
    expect(firstCmd.Destination.ToAddresses).toBeUndefined();
    const secondCmd = send.mock.calls[1][0].input;
    expect(secondCmd.Destination.BccAddresses).toHaveLength(15);
  });

  it('sendDirectEmail sends a single ToAddresses SESv2 email and returns messageId', async () => {
    trace("FR-024-AC-5");
    const send = vi.fn().mockResolvedValueOnce({ MessageId: 'ses-invite-123' });
    const adapter = new SesEmailAdapter({ send } as unknown as SESv2Client);

    const result = await adapter.sendDirectEmail({
      fromEmail: 'noreply@squadlogic.io',
      fromName: 'Lehi MTB',
      toEmail: 'coach@example.com',
      subject: 'Join Lehi MTB',
      html: '<p>Hello</p>',
      text: 'Hello',
    });

    expect(result).toEqual({ messageId: 'ses-invite-123' });
    expect(send).toHaveBeenCalledTimes(1);
    const input = send.mock.calls[0][0].input;
    expect(input.FromEmailAddress).toBe('"Lehi MTB" <noreply@squadlogic.io>');
    expect(input.Destination).toEqual({ ToAddresses: ['coach@example.com'] });
    expect(input.Content.Simple.Subject.Data).toBe('Join Lehi MTB');
    expect(input.Content.Simple.Body.Html.Data).toBe('<p>Hello</p>');
    expect(input.Content.Simple.Body.Text.Data).toBe('Hello');
  });
});
