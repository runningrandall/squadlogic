import * as cdk from 'aws-cdk-lib';
import type * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import type * as events from 'aws-cdk-lib/aws-events';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as path from 'node:path';
import { Construct } from 'constructs';

export interface ScheduledJobsConstructProps {
  stageName: string;
  table: dynamodb.ITable;
  eventBus: events.IEventBus;
}

export class ScheduledJobsConstruct extends Construct {
  public readonly scheduledJobsFn: NodejsFunction;
  public readonly schedulerRole: iam.Role;
  public readonly dailyStravaSyncSchedule: scheduler.CfnSchedule;
  public readonly weeklyCoachesBriefSchedule: scheduler.CfnSchedule;

  constructor(scope: Construct, id: string, props: ScheduledJobsConstructProps) {
    super(scope, id);

    const { stageName, table, eventBus } = props;
    const stack = cdk.Stack.of(this);
    const orgSecretsArnPattern = `arn:aws:secretsmanager:${stack.region}:${stack.account}:secret:squadlogic/org/*`;

    this.scheduledJobsFn = new NodejsFunction(this, 'ScheduledJobsFn', {
      functionName: `TeamManager-ScheduledJobs-${stageName}`,
      runtime: lambda.Runtime.NODEJS_22_X,
      entry: path.resolve('..', 'backend', 'src', 'scheduled-jobs-worker.ts'),
      handler: 'handler',
      timeout: cdk.Duration.minutes(5),
      memorySize: 512,
      bundling: {
        format: cdk.aws_lambda_nodejs.OutputFormat.ESM,
        target: 'node22',
        mainFields: ['module', 'main'],
        banner:
          "import { createRequire } from 'module'; const require = createRequire(import.meta.url);",
        externalModules: ['@aws-sdk/*'],
      },
      environment: {
        NODE_ENV: 'production',
        TABLE_NAME: table.tableName,
        EVENT_BUS_NAME: eventBus.eventBusName,
      },
    });

    table.grantReadWriteData(this.scheduledJobsFn);
    eventBus.grantPutEventsTo(this.scheduledJobsFn);

    // GetSecretValue reads org Strava & Teams integration config;
    // PutSecretValue persists refreshed Strava OAuth access tokens during daily sync.
    this.scheduledJobsFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['secretsmanager:GetSecretValue', 'secretsmanager:PutSecretValue'],
        resources: [orgSecretsArnPattern],
      }),
    );

    this.schedulerRole = new iam.Role(this, 'SchedulerInvokeRole', {
      roleName: `TeamManager-SchedulerInvoke-${stageName}`,
      assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com'),
      description: 'Allows EventBridge Scheduler to invoke SquadLogic scheduled jobs Lambda',
    });

    this.scheduledJobsFn.grantInvoke(this.schedulerRole);

    this.dailyStravaSyncSchedule = new scheduler.CfnSchedule(this, 'DailyStravaSyncSchedule', {
      name: `TeamManager-DailyStravaSync-${stageName}`,
      description: 'Daily Strava activity sync across all active organizations (5:00 AM MT)',
      scheduleExpression: 'cron(0 5 * * ? *)',
      scheduleExpressionTimezone: 'America/Denver',
      flexibleTimeWindow: {
        mode: 'FLEXIBLE',
        maximumWindowInMinutes: 15,
      },
      state: 'ENABLED',
      target: {
        arn: this.scheduledJobsFn.functionArn,
        roleArn: this.schedulerRole.roleArn,
        input: JSON.stringify({ jobType: 'daily_strava_sync' }),
        retryPolicy: {
          maximumRetryAttempts: 2,
          maximumEventAgeInSeconds: 3600,
        },
      },
    });

    this.weeklyCoachesBriefSchedule = new scheduler.CfnSchedule(
      this,
      'WeeklyCoachesBriefSchedule',
      {
        name: `TeamManager-WeeklyCoachesBrief-${stageName}`,
        description:
          'Friday #Coaches Teams briefing with Strava volume, watchlist, and next-7-day readiness (7:00 AM MT)',
        scheduleExpression: 'cron(0 7 ? * FRI *)',
        scheduleExpressionTimezone: 'America/Denver',
        flexibleTimeWindow: {
          mode: 'FLEXIBLE',
          maximumWindowInMinutes: 15,
        },
        state: 'ENABLED',
        target: {
          arn: this.scheduledJobsFn.functionArn,
          roleArn: this.schedulerRole.roleArn,
          input: JSON.stringify({ jobType: 'weekly_coaches_brief' }),
          retryPolicy: {
            maximumRetryAttempts: 2,
            maximumEventAgeInSeconds: 3600,
          },
        },
      },
    );
  }
}
