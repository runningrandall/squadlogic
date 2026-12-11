import * as cdk from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as events from 'aws-cdk-lib/aws-events';
import { ScheduledJobsConstruct } from '../lib/scheduled-jobs-construct.js';

describe('ScheduledJobsConstruct', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();
    const stack = new cdk.Stack(app, 'TestScheduledJobsStack', {
      env: { account: '123456789012', region: 'us-east-1' },
    });

    const table = new dynamodb.Table(stack, 'Table', {
      tableName: 'TeamManager-Table-dev',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
    });

    const eventBus = new events.EventBus(stack, 'Bus', {
      eventBusName: 'TeamManager-Events-dev',
    });

    new ScheduledJobsConstruct(stack, 'ScheduledJobs', {
      stageName: 'dev',
      table,
      eventBus,
    });

    template = Template.fromStack(stack);
  });

  test('creates ScheduledJobsFn Lambda with Node.js 22, 5-minute timeout, 512MB memory, and stage-scoped name', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'TeamManager-ScheduledJobs-dev',
      Runtime: 'nodejs22.x',
      MemorySize: 512,
      Timeout: 300,
      Environment: {
        Variables: Match.objectLike({
          NODE_ENV: 'production',
        }),
      },
    });
  });

  test('grants ScheduledJobsFn least-privilege IAM for DynamoDB, EventBridge, and org Secrets Manager', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Allow',
            Action: Match.arrayWith(['dynamodb:Query', 'dynamodb:GetItem', 'dynamodb:PutItem']),
          }),
          Match.objectLike({
            Effect: 'Allow',
            Action: 'events:PutEvents',
          }),
          Match.objectLike({
            Effect: 'Allow',
            Action: ['secretsmanager:GetSecretValue', 'secretsmanager:PutSecretValue'],
            Resource: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:squadlogic/org/*',
          }),
        ]),
      },
    });
  });

  test('creates EventBridge Scheduler invoke role with lambda:InvokeFunction permission', () => {
    template.hasResourceProperties('AWS::IAM::Role', {
      RoleName: 'TeamManager-SchedulerInvoke-dev',
      AssumeRolePolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: 'sts:AssumeRole',
            Effect: 'Allow',
            Principal: {
              Service: 'scheduler.amazonaws.com',
            },
          }),
        ]),
      },
    });

    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Allow',
            Action: 'lambda:InvokeFunction',
          }),
        ]),
      },
    });
  });

  test('creates DailyStravaSyncSchedule at 5:00 AM America/Denver with daily_strava_sync payload', () => {
    template.resourceCountIs('AWS::Scheduler::Schedule', 2);

    template.hasResourceProperties('AWS::Scheduler::Schedule', {
      Name: 'TeamManager-DailyStravaSync-dev',
      ScheduleExpression: 'cron(0 5 * * ? *)',
      ScheduleExpressionTimezone: 'America/Denver',
      State: 'ENABLED',
      FlexibleTimeWindow: {
        Mode: 'FLEXIBLE',
        MaximumWindowInMinutes: 15,
      },
      Target: Match.objectLike({
        Input: JSON.stringify({ jobType: 'daily_strava_sync' }),
      }),
    });
  });

  test('creates WeeklyCoachesBriefSchedule on Fridays at 7:00 AM America/Denver with weekly_coaches_brief payload', () => {
    template.hasResourceProperties('AWS::Scheduler::Schedule', {
      Name: 'TeamManager-WeeklyCoachesBrief-dev',
      ScheduleExpression: 'cron(0 7 ? * FRI *)',
      ScheduleExpressionTimezone: 'America/Denver',
      State: 'ENABLED',
      FlexibleTimeWindow: {
        Mode: 'FLEXIBLE',
        MaximumWindowInMinutes: 15,
      },
      Target: Match.objectLike({
        Input: JSON.stringify({ jobType: 'weekly_coaches_brief' }),
      }),
    });
  });
});
