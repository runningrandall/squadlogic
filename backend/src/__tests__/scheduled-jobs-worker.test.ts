import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockLogger = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
}));

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: mockDocClient } }));
vi.mock('../lib/logger.js', () => ({ logger: mockLogger }));

const { ValidationError } = await import('../lib/errors.js');
const { createDefaultScheduledJobsService, executeScheduledJob, handler } = await import(
  '../scheduled-jobs-worker.js'
);

describe('scheduled-jobs-worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('dispatches daily_strava_sync and logs completion summary', async () => {
    const runDailyStravaSync = vi.fn().mockResolvedValueOnce({
      jobType: 'daily_strava_sync',
      organizationsProcessed: 2,
      teamsProcessed: 3,
      syncedAthletes: 12,
      activitiesUpserted: 28,
      errors: [],
    });
    const runWeeklyCoachesBrief = vi.fn();

    const result = await executeScheduledJob(
      { jobType: 'daily_strava_sync' },
      { runDailyStravaSync, runWeeklyCoachesBrief },
    );

    expect(runDailyStravaSync).toHaveBeenCalledTimes(1);
    expect(runWeeklyCoachesBrief).not.toHaveBeenCalled();
    expect(result.jobType).toBe('daily_strava_sync');
    expect(mockLogger.info).toHaveBeenCalledWith('Starting scheduled job', {
      jobType: 'daily_strava_sync',
    });
    expect(mockLogger.warn).not.toHaveBeenCalled();
    expect(mockLogger.info).toHaveBeenCalledWith('Completed scheduled job', { result });
  });

  it('dispatches weekly_coaches_brief and logs warning when partial errors occur', async () => {
    const runDailyStravaSync = vi.fn();
    const runWeeklyCoachesBrief = vi.fn().mockResolvedValueOnce({
      jobType: 'weekly_coaches_brief',
      organizationsProcessed: 1,
      teamsProcessed: 2,
      briefsSent: 1,
      skipped: 0,
      errors: [{ organizationId: 'org-1', teamId: 't-2', message: 'Timeout' }],
    });

    const result = await executeScheduledJob(
      { jobType: 'weekly_coaches_brief' },
      { runDailyStravaSync, runWeeklyCoachesBrief },
    );

    expect(runWeeklyCoachesBrief).toHaveBeenCalledTimes(1);
    expect(runDailyStravaSync).not.toHaveBeenCalled();
    expect(result.jobType).toBe('weekly_coaches_brief');
    expect(mockLogger.warn).toHaveBeenCalledWith('Scheduled job completed with partial errors', {
      jobType: 'weekly_coaches_brief',
      errorCount: 1,
      errors: [{ organizationId: 'org-1', teamId: 't-2', message: 'Timeout' }],
    });
  });

  it('rejects invalid payloads with ValidationError and logs error', async () => {
    const runDailyStravaSync = vi.fn();
    const runWeeklyCoachesBrief = vi.fn();

    await expect(
      executeScheduledJob(
        { jobType: 'unknown_job' },
        { runDailyStravaSync, runWeeklyCoachesBrief },
      ),
    ).rejects.toThrow(ValidationError);

    expect(runDailyStravaSync).not.toHaveBeenCalled();
    expect(runWeeklyCoachesBrief).not.toHaveBeenCalled();
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Invalid scheduled job event payload',
      expect.objectContaining({ issues: expect.any(Array) }),
    );
  });

  it('constructs default service and validates input inside Lambda handler', async () => {
    expect(createDefaultScheduledJobsService()).toBeDefined();
    await expect(handler({ invalid: true })).rejects.toThrow(ValidationError);
  });
});
