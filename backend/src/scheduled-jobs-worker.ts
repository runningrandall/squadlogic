import { z } from 'zod';
import { AthleteDynamoRepository } from './adapters/athlete-dynamo-repository.js';
import { AttendanceDynamoRepository } from './adapters/attendance-dynamo-repository.js';
import { EventBridgePublisher } from './adapters/eventbridge-publisher.js';
import { OrganizationDynamoRepository } from './adapters/organization-dynamo-repository.js';
import { PracticeEventDynamoRepository } from './adapters/practice-event-dynamo-repository.js';
import { RiderActivityDynamoRepository } from './adapters/rider-activity-dynamo-repository.js';
import { SecretsManagerOrgSecretsAdapter } from './adapters/secrets-manager-org-secrets-adapter.js';
import { StravaApiAdapter } from './adapters/strava-api-adapter.js';
import { TeamDynamoRepository } from './adapters/team-dynamo-repository.js';
import { TimeTrialDynamoRepository } from './adapters/time-trial-dynamo-repository.js';
import { AthleteTrainingService } from './application/athlete-training-service.js';
import {
  ScheduledJobsService,
  type ScheduledJobResult,
} from './application/scheduled-jobs-service.js';
import { StravaSyncService } from './application/strava-sync-service.js';
import { ValidationError } from './lib/errors.js';
import { logger } from './lib/logger.js';

export const ScheduledJobEventSchema = z.object({
  jobType: z.enum(['daily_strava_sync', 'weekly_coaches_brief']),
});

export type ScheduledJobEvent = z.infer<typeof ScheduledJobEventSchema>;

export function createDefaultScheduledJobsService(): ScheduledJobsService {
  const orgSecrets = new SecretsManagerOrgSecretsAdapter();
  const athleteRepo = new AthleteDynamoRepository();
  const activityRepo = new RiderActivityDynamoRepository();
  const eventPublisher = new EventBridgePublisher();

  const stravaSyncService = new StravaSyncService(
    orgSecrets,
    new StravaApiAdapter(),
    activityRepo,
    athleteRepo,
    eventPublisher,
  );

  const athleteTrainingService = new AthleteTrainingService(
    athleteRepo,
    activityRepo,
    new TimeTrialDynamoRepository(),
    new AttendanceDynamoRepository(),
  );

  return new ScheduledJobsService({
    organizationRepo: new OrganizationDynamoRepository(),
    teamRepo: new TeamDynamoRepository(),
    orgSecrets,
    stravaSyncService,
    athleteTrainingService,
    practiceEventRepo: new PracticeEventDynamoRepository(),
    eventPublisher,
  });
}

export async function executeScheduledJob(
  event: unknown,
  service: Pick<ScheduledJobsService, 'runDailyStravaSync' | 'runWeeklyCoachesBrief'>,
): Promise<ScheduledJobResult> {
  const parsed = ScheduledJobEventSchema.safeParse(event);
  if (!parsed.success) {
    logger.error('Invalid scheduled job event payload', {
      issues: parsed.error.issues,
    });
    throw new ValidationError('Invalid scheduled job payload: expected valid jobType');
  }

  const { jobType } = parsed.data;
  logger.info('Starting scheduled job', { jobType });

  const result =
    jobType === 'daily_strava_sync'
      ? await service.runDailyStravaSync()
      : await service.runWeeklyCoachesBrief();

  if (result.errors.length > 0) {
    logger.warn('Scheduled job completed with partial errors', {
      jobType,
      errorCount: result.errors.length,
      errors: result.errors,
    });
  }

  logger.info('Completed scheduled job', { result });
  return result;
}

export async function handler(event: unknown): Promise<ScheduledJobResult> {
  const service = createDefaultScheduledJobsService();
  return executeScheduledJob(event, service);
}
