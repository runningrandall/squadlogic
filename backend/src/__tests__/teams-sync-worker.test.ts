import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { SQSEvent, SQSRecord } from 'aws-lambda';
import { ValidationError } from '../lib/errors.js';
import { trace } from '../test-utils/trace.js';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: mockDocClient } }));
vi.mock('../lib/logger.js', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

const {
  buildAnnouncementDto,
  buildPushDispatchEvent,
  createDefaultIntegrationsHubService,
  createDefaultPushNotificationService,
  createDefaultTeamsSyncService,
  handler,
  processSqsRecords,
} = await import('../teams-sync-worker.js');

function makeRecord(messageId: string, body: string): SQSRecord {
  return {
    messageId,
    receiptHandle: 'rh',
    body,
    attributes: {
      ApproximateReceiveCount: '1',
      SentTimestamp: '0',
      SenderId: 'sender',
      ApproximateFirstReceiveTimestamp: '0',
    },
    messageAttributes: {},
    md5OfBody: 'md5',
    eventSource: 'aws:sqs',
    eventSourceARN: 'arn:aws:sqs:us-east-1:123:q',
    awsRegion: 'us-east-1',
  };
}

describe('teams-sync-worker', () => {
  it('processes valid EventBridge records, skips malformed envelopes, and reports partial batch failures', async () => {
    const handleDomainEvent = vi
      .fn()
      .mockResolvedValueOnce({ handled: true, action: 'webhook_post' })
      .mockRejectedValueOnce(new Error('Transient Graph 429'));

    const records = [
      makeRecord(
        'msg-ok',
        JSON.stringify({
          'detail-type': 'PracticePublished',
          detail: { organizationId: 'org-1', teamId: 't1' },
        }),
      ),
      makeRecord('msg-skip', JSON.stringify({ unrelated: true })),
      makeRecord('msg-bad-json', '{not-json'),
      makeRecord(
        'msg-fail',
        JSON.stringify({
          'detail-type': 'WeatherAlertIssued',
          detail: { organizationId: 'org-1', teamId: 't1' },
        }),
      ),
    ];

    const response = await processSqsRecords(records, { handleDomainEvent });
    expect(handleDomainEvent).toHaveBeenCalledTimes(2);
    expect(response.batchItemFailures).toEqual([
      { itemIdentifier: 'msg-bad-json' },
      { itemIdentifier: 'msg-fail' },
    ]);
  });

  it('routes multi-channel announcement events through IntegrationsHubService without duplicating Teams posts', async () => {
    const handleDomainEvent = vi.fn().mockResolvedValue({ handled: true, action: 'channel_sync' });
    const dispatchAnnouncement = vi.fn().mockResolvedValue({
      channel: 'announcements',
      title: 'Lightning Delay',
      urgentEmailRequested: true,
      deliveredCount: 3,
      results: [],
    });

    const records = [
      makeRecord(
        'msg-weather',
        JSON.stringify({
          'detail-type': 'PracticeWeatherChanged',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Lightning Delay',
            message: 'Practice delayed 45 minutes due to lightning.',
            urgentEmail: true,
            channel: 'practices',
            facts: [{ title: 'Trailhead', value: 'Corner Canyon' }],
          },
        }),
      ),
      makeRecord(
        'msg-cancel',
        JSON.stringify({
          'detail-type': 'PracticeCancelled',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Practice Cancelled',
            message: 'Heavy mud on trails.',
            urgentEmail: true,
          },
        }),
      ),
      makeRecord(
        'msg-urgent',
        JSON.stringify({
          'detail-type': 'UrgentAnnouncement',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Bus Departure',
            message: 'Bus leaves at 6:30am sharp.',
            urgentEmail: false,
          },
        }),
      ),
      makeRecord(
        'msg-alert',
        JSON.stringify({
          'detail-type': 'WeatherAlertIssued',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Tuesday Skills',
            weatherStatus: 'cancelled',
            weatherNote: 'Muddy trails',
          },
        }),
      ),
      makeRecord(
        'msg-roster-sync',
        JSON.stringify({
          'detail-type': 'RideGroupPlacementChanged',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            toGroupId: 'grp-1',
            athleteId: 'ath-1',
          },
        }),
      ),
      makeRecord(
        'msg-missing-tenant',
        JSON.stringify({
          'detail-type': 'PracticeWeatherChanged',
          detail: { title: 'No org or team' },
        }),
      ),
    ];

    const response = await processSqsRecords(records, { handleDomainEvent }, { dispatchAnnouncement });

    expect(response.batchItemFailures).toEqual([]);
    expect(dispatchAnnouncement).toHaveBeenCalledTimes(4);
    expect(dispatchAnnouncement).toHaveBeenNthCalledWith(1, 'org-1', 'team-1', {
      channel: 'practices',
      title: 'Lightning Delay',
      message: 'Practice delayed 45 minutes due to lightning.',
      urgentEmail: true,
      brandColor: undefined,
      facts: [{ title: 'Trailhead', value: 'Corner Canyon' }],
    });
    expect(dispatchAnnouncement).toHaveBeenNthCalledWith(4, 'org-1', 'team-1', {
      channel: 'announcements',
      title: 'Weather Alert: Tuesday Skills',
      message: 'CANCELLED — Muddy trails',
      urgentEmail: true,
      brandColor: undefined,
      facts: [{ title: 'Status', value: 'CANCELLED' }],
    });
    // Only the roster/group sync event goes to TeamsSyncService (zero duplicate Teams posts)
    expect(handleDomainEvent).toHaveBeenCalledTimes(1);
    expect(handleDomainEvent).toHaveBeenCalledWith(
      'RideGroupPlacementChanged',
      expect.objectContaining({ organizationId: 'org-1', teamId: 'team-1' }),
    );
  });

  it('skips cleanly on ValidationError (no channels configured) and reports transient failures to DLQ', async () => {
    const handleDomainEvent = vi.fn();
    const dispatchAnnouncement = vi
      .fn()
      .mockRejectedValueOnce(new ValidationError('No enabled integration channel is configured'))
      .mockRejectedValueOnce(new Error('SES ThrottlingException'));

    const records = [
      makeRecord(
        'msg-unconfigured',
        JSON.stringify({
          'detail-type': 'UrgentAnnouncement',
          detail: { organizationId: 'org-1', teamId: 'team-1' },
        }),
      ),
      makeRecord(
        'msg-transient-err',
        JSON.stringify({
          'detail-type': 'PracticeCancelled',
          detail: { organizationId: 'org-1', teamId: 'team-1' },
        }),
      ),
    ];

    const response = await processSqsRecords(records, { handleDomainEvent }, { dispatchAnnouncement });
    expect(response.batchItemFailures).toEqual([{ itemIdentifier: 'msg-transient-err' }]);
    expect(handleDomainEvent).not.toHaveBeenCalled();
  });

  it('builds default announcement DTO fields cleanly when optional fields are omitted', () => {
    expect(buildAnnouncementDto('PracticeWeatherChanged', {})).toEqual({
      channel: 'announcements',
      title: 'Practice Weather Update',
      message: 'Practice Weather Update',
      urgentEmail: true,
      brandColor: undefined,
      facts: [],
    });

    expect(
      buildAnnouncementDto('WeatherAlertIssued', {
        weatherNote: 'Trail closed',
        facts: [{ title: 'Reason', value: 'Rain' }, { title: '' }],
      }),
    ).toEqual({
      channel: 'announcements',
      title: 'Weather Alert: Practice',
      message: 'ALERT — Trail closed',
      urgentEmail: true,
      brandColor: undefined,
      facts: [{ title: 'Reason', value: 'Rain' }],
    });

    expect(buildAnnouncementDto('WeatherAlertIssued', {})).toEqual({
      channel: 'announcements',
      title: 'Weather Alert: Practice',
      message: 'ALERT — Check team schedule for updates.',
      urgentEmail: true,
      brandColor: undefined,
      facts: [{ title: 'Status', value: 'ALERT' }],
    });
  });

  it('dispatches push notifications for weather, practice, urgent, and chat events without breaking Teams/Slack/SES delivery (FR-028-AC-3)', async () => {
    trace("FR-028-AC-3");
    const handleDomainEvent = vi.fn().mockResolvedValue({ handled: true, action: 'webhook_post' });
    const dispatchAnnouncement = vi
      .fn()
      .mockResolvedValueOnce({
        channel: 'announcements',
        title: 'Weather Alert: Tuesday Skills',
        urgentEmailRequested: true,
        deliveredCount: 1,
        results: [],
      })
      .mockRejectedValueOnce(new ValidationError('No enabled integration channel is configured'))
      .mockResolvedValueOnce({
        channel: 'announcements',
        title: 'Practice Cancelled',
        urgentEmailRequested: true,
        deliveredCount: 1,
        results: [],
      })
      .mockResolvedValueOnce({
        channel: 'announcements',
        title: 'Bus Departure',
        urgentEmailRequested: true,
        deliveredCount: 1,
        results: [],
      });
    const dispatchTeamEvent = vi
      .fn()
      .mockResolvedValueOnce({ targetedUsers: 2, sentCount: 2, disabledCount: 0 })
      .mockResolvedValueOnce({ targetedUsers: 2, sentCount: 2, disabledCount: 0 })
      .mockRejectedValueOnce(new Error('Expo push API failed (503)'))
      .mockResolvedValueOnce({ targetedUsers: 3, sentCount: 3, disabledCount: 0 })
      .mockResolvedValueOnce({ targetedUsers: 2, sentCount: 2, disabledCount: 0 });

    const records = [
      makeRecord(
        'msg-weather-alert',
        JSON.stringify({
          'detail-type': 'WeatherAlertIssued',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Tuesday Skills',
            weatherStatus: 'delayed',
            weatherNote: 'Lightning in valley',
            authorUserId: 'coach-1',
          },
        }),
      ),
      makeRecord(
        'msg-weather-changed-no-slack',
        JSON.stringify({
          'detail-type': 'PracticeWeatherChanged',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Trail Update',
            message: 'Moved to gravel path',
          },
        }),
      ),
      makeRecord(
        'msg-cancelled-push-err',
        JSON.stringify({
          'detail-type': 'PracticeCancelled',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Practice Cancelled',
            message: 'Muddy trails',
          },
        }),
      ),
      makeRecord(
        'msg-urgent-ann',
        JSON.stringify({
          'detail-type': 'UrgentAnnouncement',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            title: 'Bus Departure',
            message: 'Leaves at 6:30am',
          },
        }),
      ),
      makeRecord(
        'msg-chat-supervised',
        JSON.stringify({
          'detail-type': 'ChatMessagePosted',
          detail: {
            organizationId: 'org-1',
            teamId: 'team-1',
            channelId: 'ch-sup-1',
            messageId: 'm-1',
            authorUserId: 'coach-1',
            authorName: 'Coach Jordan',
            channelName: 'Race Check-In',
            body: 'See you at the staging tent!',
            participantUserIds: ['coach-1', 'parent-1', 'athlete-1'],
          },
        }),
      ),
      makeRecord(
        'msg-chat-missing-tenant',
        JSON.stringify({
          'detail-type': 'ChatMessagePosted',
          detail: { channelId: 'ch-1', body: 'No org' },
        }),
      ),
    ];

    const response = await processSqsRecords(
      records,
      { handleDomainEvent },
      { dispatchAnnouncement },
      { dispatchTeamEvent },
    );

    // Push error on PracticeCancelled is logged without failing the SQS batch item
    expect(response.batchItemFailures).toEqual([]);
    expect(handleDomainEvent).not.toHaveBeenCalled();
    expect(dispatchAnnouncement).toHaveBeenCalledTimes(4);
    expect(dispatchTeamEvent).toHaveBeenCalledTimes(5);

    expect(dispatchTeamEvent).toHaveBeenNthCalledWith(1, {
      organizationId: 'org-1',
      teamId: 'team-1',
      category: 'weatherAlerts',
      title: 'Weather Alert: Tuesday Skills',
      body: 'DELAYED — Lightning in valley',
      route: '/teams/team-1/practices',
      authorUserId: 'coach-1',
    });
    expect(dispatchTeamEvent).toHaveBeenNthCalledWith(2, {
      organizationId: 'org-1',
      teamId: 'team-1',
      category: 'weatherAlerts',
      title: 'Trail Update',
      body: 'Moved to gravel path',
      route: '/teams/team-1/practices',
    });
    expect(dispatchTeamEvent).toHaveBeenNthCalledWith(3, {
      organizationId: 'org-1',
      teamId: 'team-1',
      category: 'practiceChanges',
      title: 'Practice Cancelled',
      body: 'Muddy trails',
      route: '/teams/team-1/practices',
    });
    expect(dispatchTeamEvent).toHaveBeenNthCalledWith(4, {
      organizationId: 'org-1',
      teamId: 'team-1',
      category: 'urgentAnnouncements',
      title: 'Bus Departure',
      body: 'Leaves at 6:30am',
      route: '/teams/team-1/announcements',
    });
    expect(dispatchTeamEvent).toHaveBeenNthCalledWith(5, {
      organizationId: 'org-1',
      teamId: 'team-1',
      category: 'chatMessages',
      title: 'Coach Jordan in #Race Check-In',
      body: 'See you at the staging tent!',
      route: '/teams/team-1/chat?channelId=ch-sup-1',
      authorUserId: 'coach-1',
      channelId: 'ch-sup-1',
      messageId: 'm-1',
      participantUserIds: ['coach-1', 'parent-1', 'athlete-1'],
    });
  });

  it('handles ChatMessagePosted without pushService and announcement events with pushService but without integrationsHub', async () => {
    const handleDomainEvent = vi.fn().mockResolvedValue({ handled: true, action: 'webhook_post' });
    const dispatchTeamEvent = vi.fn().mockResolvedValue({
      targetedUsers: 1,
      sentCount: 1,
      disabledCount: 0,
    });

    // ChatMessagePosted with no pushService simply continues
    const res1 = await processSqsRecords(
      [
        makeRecord(
          'msg-chat-no-push',
          JSON.stringify({
            'detail-type': 'ChatMessagePosted',
            detail: { organizationId: 'org-1', teamId: 'team-1' },
          }),
        ),
      ],
      { handleDomainEvent },
    );
    expect(res1.batchItemFailures).toEqual([]);
    expect(handleDomainEvent).not.toHaveBeenCalled();

    // WeatherAlertIssued with pushService but no integrationsHub invokes both handleDomainEvent and pushService
    const res2 = await processSqsRecords(
      [
        makeRecord(
          'msg-weather-fallback',
          JSON.stringify({
            'detail-type': 'WeatherAlertIssued',
            detail: { organizationId: 'org-1', teamId: 'team-1', weatherNote: 'Rain' },
          }),
        ),
      ],
      { handleDomainEvent },
      undefined,
      { dispatchTeamEvent },
    );
    expect(res2.batchItemFailures).toEqual([]);
    expect(handleDomainEvent).toHaveBeenCalledTimes(1);
    expect(dispatchTeamEvent).toHaveBeenCalledTimes(1);
  });

  it('buildPushDispatchEvent handles chat fallbacks, non-push events, and missing tenant fields', () => {
    expect(buildPushDispatchEvent('PracticePublished', { organizationId: 'org-1', teamId: 't-1' })).toBeNull();
    expect(buildPushDispatchEvent('ChatMessagePosted', { organizationId: 'org-1' })).toBeNull();

    expect(
      buildPushDispatchEvent('ChatMessagePosted', {
        organizationId: 'org-1',
        teamId: 't-1',
        channelName: 'general',
        preview: 'Short preview',
        participantUserIds: [' ', 42],
      }),
    ).toEqual({
      organizationId: 'org-1',
      teamId: 't-1',
      category: 'chatMessages',
      title: 'New message in #general',
      body: 'Short preview',
      route: '/teams/t-1/chat',
    });

    expect(
      buildPushDispatchEvent('ChatMessagePosted', {
        organizationId: 'org-1',
        teamId: 't-1',
        authorName: 'Coach Sam',
        message: 'Fallback message',
      }),
    ).toEqual({
      organizationId: 'org-1',
      teamId: 't-1',
      category: 'chatMessages',
      title: 'Coach Sam',
      body: 'Fallback message',
      route: '/teams/t-1/chat',
    });

    expect(
      buildPushDispatchEvent('ChatMessagePosted', {
        organizationId: 'org-1',
        teamId: 't-1',
      }),
    ).toEqual({
      organizationId: 'org-1',
      teamId: 't-1',
      category: 'chatMessages',
      title: 'New Team Chat Message',
      body: 'You have a new message.',
      route: '/teams/t-1/chat',
    });
  });

  it('constructs default services and handles empty SQSEvent via Lambda handler', async () => {
    expect(createDefaultTeamsSyncService()).toBeDefined();
    expect(createDefaultIntegrationsHubService()).toBeDefined();
    expect(createDefaultPushNotificationService()).toBeDefined();
    const res = await handler({ Records: [] } as SQSEvent);
    expect(res).toEqual({ batchItemFailures: [] });
  });
});
