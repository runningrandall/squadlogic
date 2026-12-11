import * as cdk from 'aws-cdk-lib';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatchActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as snsSubscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';

export interface ObservabilityConstructProps {
  stageName: string;
  api: apigwv2.IHttpApi;
  backendFn: lambda.IFunction;
  teamsSyncFn: lambda.IFunction;
  teamsSyncQueue: sqs.IQueue;
  teamsSyncDlq: sqs.IQueue;
  /**
   * Optional alert email address (or comma-separated addresses).
   * Falls back to CDK context `-c alertEmail=tx@example.com` when omitted.
   */
  alertEmail?: string;
  /**
   * Threshold for HTTP API 5xx errors within a 5-minute window before alarming.
   * Defaults to 3 (balances immediate visibility with low false-positive noise).
   */
  api5xxThreshold?: number;
}

export class ObservabilityConstruct extends Construct {
  public readonly alertsTopic: sns.Topic;
  public readonly teamsSyncDlqAlarm: cloudwatch.Alarm;
  public readonly api5xxAlarm: cloudwatch.Alarm;
  public readonly backendFnErrorsAlarm: cloudwatch.Alarm;
  public readonly teamsSyncFnErrorsAlarm: cloudwatch.Alarm;
  public readonly dashboard: cloudwatch.Dashboard;

  constructor(scope: Construct, id: string, props: ObservabilityConstructProps) {
    super(scope, id);

    const {
      stageName,
      api,
      backendFn,
      teamsSyncFn,
      teamsSyncQueue,
      teamsSyncDlq,
    } = props;
    const api5xxThreshold = props.api5xxThreshold ?? 3;
    const fiveMinutes = cdk.Duration.minutes(5);

    // ── SNS Ops Alerts Topic ──
    this.alertsTopic = new sns.Topic(this, 'OpsAlertsTopic', {
      topicName: `TeamManager-Alerts-${stageName}`,
      displayName: `SquadLogic Ops Alerts (${stageName})`,
    });

    const rawAlertEmail: unknown =
      props.alertEmail ?? this.node.tryGetContext('alertEmail');
    if (typeof rawAlertEmail === 'string') {
      const emails = rawAlertEmail
        .split(',')
        .map((email) => email.trim())
        .filter((email) => email.length > 0);
      for (const email of emails) {
        this.alertsTopic.addSubscription(
          new snsSubscriptions.EmailSubscription(email),
        );
      }
    }

    const snsAction = new cloudwatchActions.SnsAction(this.alertsTopic);

    // ── CloudWatch Alarms ──
    this.teamsSyncDlqAlarm = new cloudwatch.Alarm(this, 'TeamsSyncDlqAlarm', {
      alarmName: `TeamManager-TeamsSyncDLQ-Messages-${stageName}`,
      alarmDescription:
        'Alerts immediately when any failed Teams sync message lands in the TeamsSync DLQ.',
      metric: teamsSyncDlq.metricApproximateNumberOfMessagesVisible({
        period: fiveMinutes,
        statistic: 'Maximum',
      }),
      threshold: 1,
      evaluationPeriods: 1,
      comparisonOperator:
        cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    this.teamsSyncDlqAlarm.addAlarmAction(snsAction);

    this.api5xxAlarm = new cloudwatch.Alarm(this, 'Api5xxAlarm', {
      alarmName: `TeamManager-Api-5xx-${stageName}`,
      alarmDescription: `Alerts when HTTP API Gateway returns >= ${api5xxThreshold} 5xx server errors in 5 minutes.`,
      metric: api.metricServerError({
        period: fiveMinutes,
        statistic: 'Sum',
      }),
      threshold: api5xxThreshold,
      evaluationPeriods: 1,
      comparisonOperator:
        cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    this.api5xxAlarm.addAlarmAction(snsAction);

    this.backendFnErrorsAlarm = new cloudwatch.Alarm(
      this,
      'BackendFnErrorsAlarm',
      {
        alarmName: `TeamManager-BackendFn-Errors-${stageName}`,
        alarmDescription:
          'Alerts when BackendFn Fastify Lambda records >= 3 errors in 5 minutes.',
        metric: backendFn.metricErrors({
          period: fiveMinutes,
          statistic: 'Sum',
        }),
        threshold: 3,
        evaluationPeriods: 1,
        comparisonOperator:
          cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      },
    );
    this.backendFnErrorsAlarm.addAlarmAction(snsAction);

    this.teamsSyncFnErrorsAlarm = new cloudwatch.Alarm(
      this,
      'TeamsSyncFnErrorsAlarm',
      {
        alarmName: `TeamManager-TeamsSyncFn-Errors-${stageName}`,
        alarmDescription:
          'Alerts when TeamsSyncFn async worker Lambda records >= 1 error in 5 minutes.',
        metric: teamsSyncFn.metricErrors({
          period: fiveMinutes,
          statistic: 'Sum',
        }),
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator:
          cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      },
    );
    this.teamsSyncFnErrorsAlarm.addAlarmAction(snsAction);

    // ── CloudWatch Ops Dashboard ──
    this.dashboard = new cloudwatch.Dashboard(this, 'OpsDashboard', {
      dashboardName: `TeamManager-Ops-${stageName}`,
    });

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'HTTP API — Requests & Errors',
        width: 12,
        left: [
          api.metricCount({
            period: fiveMinutes,
            statistic: 'Sum',
            label: 'Requests',
          }),
        ],
        right: [
          api.metricClientError({
            period: fiveMinutes,
            statistic: 'Sum',
            label: '4xx Errors',
          }),
          api.metricServerError({
            period: fiveMinutes,
            statistic: 'Sum',
            label: '5xx Errors',
          }),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'HTTP API — Latency (p50 / p95)',
        width: 12,
        left: [
          api.metricLatency({
            period: fiveMinutes,
            statistic: 'p50',
            label: 'Latency p50 (ms)',
          }),
          api.metricLatency({
            period: fiveMinutes,
            statistic: 'p95',
            label: 'Latency p95 (ms)',
          }),
        ],
      }),
    );

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'BackendFn — Invocations, Errors & Throttles',
        width: 12,
        left: [
          backendFn.metricInvocations({
            period: fiveMinutes,
            statistic: 'Sum',
            label: 'Invocations',
          }),
        ],
        right: [
          backendFn.metricErrors({
            period: fiveMinutes,
            statistic: 'Sum',
            label: 'Errors',
          }),
          backendFn.metricThrottles({
            period: fiveMinutes,
            statistic: 'Sum',
            label: 'Throttles',
          }),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'BackendFn — Duration (p95)',
        width: 12,
        left: [
          backendFn.metricDuration({
            period: fiveMinutes,
            statistic: 'p95',
            label: 'Duration p95 (ms)',
          }),
        ],
      }),
    );

    this.dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'TeamsSyncFn — Invocations & Errors',
        width: 12,
        left: [
          teamsSyncFn.metricInvocations({
            period: fiveMinutes,
            statistic: 'Sum',
            label: 'Invocations',
          }),
        ],
        right: [
          teamsSyncFn.metricErrors({
            period: fiveMinutes,
            statistic: 'Sum',
            label: 'Errors',
          }),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'Teams Sync Queues — Depth (Queue & DLQ)',
        width: 12,
        left: [
          teamsSyncQueue.metricApproximateNumberOfMessagesVisible({
            period: fiveMinutes,
            statistic: 'Maximum',
            label: 'TeamsSyncQueue Visible',
          }),
          teamsSyncQueue.metricApproximateNumberOfMessagesNotVisible({
            period: fiveMinutes,
            statistic: 'Maximum',
            label: 'TeamsSyncQueue In-Flight',
          }),
          teamsSyncDlq.metricApproximateNumberOfMessagesVisible({
            period: fiveMinutes,
            statistic: 'Maximum',
            label: 'TeamsSyncDLQ Visible',
          }),
        ],
      }),
    );
  }
}
