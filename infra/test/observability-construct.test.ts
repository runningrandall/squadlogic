import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Template, Match, Capture } from 'aws-cdk-lib/assertions';
import { InfraStack } from '../lib/infra-stack.js';
import { ObservabilityConstruct } from '../lib/observability-construct.js';

function createInfraStack(
  stageName: string,
  context?: Record<string, unknown>,
): Template {
  const app = new cdk.App({ context });
  const stack = new InfraStack(app, `TestInfraStack-${stageName}`, {
    stageName,
    userPoolArn:
      'arn:aws:cognito-idp:us-east-1:123456789012:userpool/us-east-1_TestPool',
    userPoolId: 'us-east-1_TestPool',
    userPoolClientId: 'test-client-id',
    policyStoreId: 'test-policy-store-id',
    domainName: 'squadlogic.io',
    apiDomainName:
      stageName === 'prod'
        ? 'api.squadlogic.io'
        : `api-${stageName}.squadlogic.io`,
    certificateArn: '',
    hostedZoneId: '',
  });
  return Template.fromStack(stack);
}

function createStandaloneObservabilityTemplate(options?: {
  stageName?: string;
  context?: Record<string, unknown>;
  alertEmail?: string;
  api5xxThreshold?: number;
}): Template {
  const stageName = options?.stageName ?? 'dev';
  const app = new cdk.App({ context: options?.context });
  const stack = new cdk.Stack(app, `StandaloneObsStack-${stageName}`);
  const api = new apigwv2.HttpApi(stack, 'Api');
  const backendFn = new lambda.Function(stack, 'BackendFn', {
    runtime: lambda.Runtime.NODEJS_22_X,
    handler: 'index.handler',
    code: lambda.Code.fromInline('exports.handler = async () => {};'),
  });
  const teamsSyncFn = new lambda.Function(stack, 'TeamsSyncFn', {
    runtime: lambda.Runtime.NODEJS_22_X,
    handler: 'index.handler',
    code: lambda.Code.fromInline('exports.handler = async () => {};'),
  });
  const teamsSyncDlq = new sqs.Queue(stack, 'TeamsSyncDLQ');
  const teamsSyncQueue = new sqs.Queue(stack, 'TeamsSyncQueue', {
    deadLetterQueue: { queue: teamsSyncDlq, maxReceiveCount: 3 },
  });

  new ObservabilityConstruct(stack, 'Observability', {
    stageName,
    api,
    backendFn,
    teamsSyncFn,
    teamsSyncQueue,
    teamsSyncDlq,
    alertEmail: options?.alertEmail,
    api5xxThreshold: options?.api5xxThreshold,
  });

  return Template.fromStack(stack);
}

describe('ObservabilityConstruct (via InfraStack)', () => {
  let devTemplate: Template;
  let prodTemplate: Template;
  let prodWithEmailTemplate: Template;
  let prodTopicLogicalId: string;

  beforeAll(() => {
    devTemplate = createInfraStack('dev');
    prodTemplate = createInfraStack('prod');
    prodWithEmailTemplate = createInfraStack('prod', {
      alertEmail: 'ops@squadlogic.io',
    });

    const topicLogicalIds = Object.keys(
      prodTemplate.findResources('AWS::SNS::Topic'),
    );
    expect(topicLogicalIds).toHaveLength(1);
    prodTopicLogicalId = topicLogicalIds[0];
  });

  describe('SNS ops alerts topic and optional email subscription', () => {
    test('creates stage-namespaced SNS topic with no email subscription when alertEmail is omitted', () => {
      devTemplate.resourceCountIs('AWS::SNS::Topic', 1);
      devTemplate.hasResourceProperties('AWS::SNS::Topic', {
        TopicName: 'TeamManager-Alerts-dev',
        DisplayName: 'SquadLogic Ops Alerts (dev)',
      });
      devTemplate.resourceCountIs('AWS::SNS::Subscription', 0);
      devTemplate.hasOutput('AlertsTopicArn', {});
    });

    test('attaches EmailSubscription when alertEmail CDK context is provided', () => {
      const topicLogicalIds = Object.keys(
        prodWithEmailTemplate.findResources('AWS::SNS::Topic'),
      );
      expect(topicLogicalIds).toHaveLength(1);

      prodWithEmailTemplate.resourceCountIs('AWS::SNS::Subscription', 1);
      prodWithEmailTemplate.hasResourceProperties('AWS::SNS::Subscription', {
        Protocol: 'email',
        Endpoint: 'ops@squadlogic.io',
        TopicArn: { Ref: topicLogicalIds[0] },
      });
    });

    test('supports comma-separated alertEmail context for primary and backup TX addresses', () => {
      const template = createStandaloneObservabilityTemplate({
        stageName: 'prod',
        context: {
          alertEmail: 'tx-primary@squadlogic.io, tx-backup@squadlogic.io',
        },
      });

      template.resourceCountIs('AWS::SNS::Subscription', 2);
      template.hasResourceProperties('AWS::SNS::Subscription', {
        Protocol: 'email',
        Endpoint: 'tx-primary@squadlogic.io',
      });
      template.hasResourceProperties('AWS::SNS::Subscription', {
        Protocol: 'email',
        Endpoint: 'tx-backup@squadlogic.io',
      });
    });

    test('ignores blank alertEmail context values', () => {
      const template = createStandaloneObservabilityTemplate({
        stageName: 'dev',
        context: { alertEmail: '   ' },
      });
      template.resourceCountIs('AWS::SNS::Subscription', 0);
    });
  });

  describe('CloudWatch alarms', () => {
    test('creates exactly 4 CloudWatch alarms', () => {
      prodTemplate.resourceCountIs('AWS::CloudWatch::Alarm', 4);
    });

    test('creates TeamsSyncDlqAlarm alerting on >= 1 visible DLQ message', () => {
      prodTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'TeamManager-TeamsSyncDLQ-Messages-prod',
        Namespace: 'AWS/SQS',
        MetricName: 'ApproximateNumberOfMessagesVisible',
        Statistic: 'Maximum',
        Period: 300,
        Threshold: 1,
        EvaluationPeriods: 1,
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        TreatMissingData: 'notBreaching',
        AlarmActions: [{ Ref: prodTopicLogicalId }],
      });
    });

    test('creates Api5xxAlarm alerting on >= 3 HTTP API 5xx errors in 5 minutes', () => {
      prodTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'TeamManager-Api-5xx-prod',
        Namespace: 'AWS/ApiGateway',
        MetricName: '5xx',
        Statistic: 'Sum',
        Period: 300,
        Threshold: 3,
        EvaluationPeriods: 1,
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        TreatMissingData: 'notBreaching',
        AlarmActions: [{ Ref: prodTopicLogicalId }],
      });
    });

    test('allows configuring custom api5xxThreshold', () => {
      const template = createStandaloneObservabilityTemplate({
        stageName: 'prod',
        api5xxThreshold: 5,
      });

      template.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'TeamManager-Api-5xx-prod',
        Threshold: 5,
      });
    });

    test('creates BackendFnErrorsAlarm alerting on >= 3 BackendFn Lambda errors in 5 minutes', () => {
      prodTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'TeamManager-BackendFn-Errors-prod',
        Namespace: 'AWS/Lambda',
        MetricName: 'Errors',
        Statistic: 'Sum',
        Period: 300,
        Threshold: 3,
        EvaluationPeriods: 1,
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        TreatMissingData: 'notBreaching',
        AlarmActions: [{ Ref: prodTopicLogicalId }],
      });
    });

    test('creates TeamsSyncFnErrorsAlarm alerting on >= 1 TeamsSyncFn Lambda error in 5 minutes', () => {
      prodTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: 'TeamManager-TeamsSyncFn-Errors-prod',
        Namespace: 'AWS/Lambda',
        MetricName: 'Errors',
        Statistic: 'Sum',
        Period: 300,
        Threshold: 1,
        EvaluationPeriods: 1,
        ComparisonOperator: 'GreaterThanOrEqualToThreshold',
        TreatMissingData: 'notBreaching',
        AlarmActions: [{ Ref: prodTopicLogicalId }],
      });
    });
  });

  describe('CloudWatch ops dashboard', () => {
    test('creates stage-namespaced Ops dashboard with API, BackendFn, TeamsSyncFn, and SQS widgets', () => {
      const bodyCapture = new Capture();

      prodTemplate.resourceCountIs('AWS::CloudWatch::Dashboard', 1);
      prodTemplate.hasResourceProperties('AWS::CloudWatch::Dashboard', {
        DashboardName: 'TeamManager-Ops-prod',
        DashboardBody: bodyCapture,
      });

      const serializedBody = JSON.stringify(bodyCapture.asObject());
      expect(serializedBody).toContain('HTTP API — Requests & Errors');
      expect(serializedBody).toContain('HTTP API — Latency (p50 / p95)');
      expect(serializedBody).toContain(
        'BackendFn — Invocations, Errors & Throttles',
      );
      expect(serializedBody).toContain('BackendFn — Duration (p95)');
      expect(serializedBody).toContain('TeamsSyncFn — Invocations & Errors');
      expect(serializedBody).toContain(
        'Teams Sync Queues — Depth (Queue & DLQ)',
      );
    });
  });

  describe('stage isolation (dev vs prod)', () => {
    test('synthesizes dev and prod cleanly with distinct stage-namespaced resource names', () => {
      devTemplate.hasResourceProperties('AWS::SNS::Topic', {
        TopicName: 'TeamManager-Alerts-dev',
      });
      prodTemplate.hasResourceProperties('AWS::SNS::Topic', {
        TopicName: 'TeamManager-Alerts-prod',
      });

      devTemplate.hasResourceProperties('AWS::CloudWatch::Dashboard', {
        DashboardName: 'TeamManager-Ops-dev',
      });
      prodTemplate.hasResourceProperties('AWS::CloudWatch::Dashboard', {
        DashboardName: 'TeamManager-Ops-prod',
      });

      for (const prefix of [
        'TeamManager-TeamsSyncDLQ-Messages',
        'TeamManager-Api-5xx',
        'TeamManager-BackendFn-Errors',
        'TeamManager-TeamsSyncFn-Errors',
      ]) {
        devTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
          AlarmName: `${prefix}-dev`,
          AlarmActions: Match.arrayWith([
            Match.objectLike({ Ref: Match.anyValue() }),
          ]),
        });
        prodTemplate.hasResourceProperties('AWS::CloudWatch::Alarm', {
          AlarmName: `${prefix}-prod`,
          AlarmActions: Match.arrayWith([
            Match.objectLike({ Ref: Match.anyValue() }),
          ]),
        });
      }
    });
  });
});
