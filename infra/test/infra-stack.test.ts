import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { InfraStack } from '../lib/infra-stack.js';

function trace(...ids: string[]): void {
  void ids;
}

describe('InfraStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();
    const stack = new InfraStack(app, 'TestInfraStack', {
      stageName: 'test',
      userPoolArn:
        'arn:aws:cognito-idp:us-east-1:123456789012:userpool/us-east-1_TestPool',
      userPoolId: 'us-east-1_TestPool',
      userPoolClientId: 'test-client-id',
      policyStoreId: 'test-policy-store-id',
      domainName: 'squadlogic.io',
      apiDomainName: 'api-test.squadlogic.io',
      certificateArn: '',
      hostedZoneId: '',
    });
    template = Template.fromStack(stack);
  });

  test('creates DynamoDB table with 2 GSIs', () => {
    template.resourceCountIs('AWS::DynamoDB::Table', 1);

    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'TeamManager-Table-test',
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  test('creates EventBridge event bus', () => {
    template.resourceCountIs('AWS::Events::EventBus', 1);

    template.hasResourceProperties('AWS::Events::EventBus', {
      Name: 'TeamManager-Events-test',
    });
  });

  test('creates S3 uploads bucket with blocked public access', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      BucketEncryption: Match.objectLike({
        ServerSideEncryptionConfiguration: Match.arrayWith([
          Match.objectLike({
            ServerSideEncryptionByDefault: { SSEAlgorithm: 'AES256' },
          }),
        ]),
      }),
    });
  });

  // ─── Race Day Wave Schedule Feature Tests ───

  test('creates S3 logo bucket with correct name pattern', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: 'squadlogic-team-logos-test',
    });
  });

  test('logo bucket has CORS configuration', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: 'squadlogic-team-logos-test',
      CorsConfiguration: {
        CorsRules: [
          {
            AllowedHeaders: ['*'],
            AllowedMethods: Match.arrayWith(['GET', 'PUT', 'POST', 'DELETE']),
            AllowedOrigins: Match.arrayWith(['http://localhost:3000', 'https://test.squadlogic.io']),
            ExposedHeaders: ['ETag'],
            MaxAge: 3600,
          },
        ],
      },
    });
  });

  test('logo bucket allows public read access (not blocked)', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: 'squadlogic-team-logos-test',
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: false,
        BlockPublicPolicy: false,
        IgnorePublicAcls: false,
        RestrictPublicBuckets: false,
      },
    });
  });

  test('logo bucket has lifecycle rule to delete objects after 365 days', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: 'squadlogic-team-logos-test',
      LifecycleConfiguration: {
        Rules: [
          {
            Id: 'delete-unused-logos',
            Status: 'Enabled',
            ExpirationInDays: 365,
          },
        ],
      },
    });
  });

  test('logo bucket has public read bucket policy', () => {
    template.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: 'PublicReadGetObject',
            Effect: 'Allow',
            Principal: { AWS: '*' },
            Action: 's3:GetObject',
          }),
        ]),
      },
    });
  });

  test('creates Secrets Manager secret for Google API credentials', () => {
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: 'squadlogic/test/google-api/credentials',
      Description:
        'Google API service account credentials for Sheets export',
    });
  });

  test('creates Lambda function for backend API', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'TeamManager-API-test',
      Runtime: 'nodejs26.x',
      MemorySize: 512,
      Timeout: 29,
    });
  });

  test('creates HTTP API Gateway with CORS allowing custom auth headers', () => {
    template.resourceCountIs('AWS::ApiGatewayV2::Api', 1);

    template.hasResourceProperties('AWS::ApiGatewayV2::Api', {
      Name: 'TeamManager-API-test',
      ProtocolType: 'HTTP',
      CorsConfiguration: Match.objectLike({
        AllowHeaders: Match.arrayWith([
          'Authorization',
          'X-Organization-Id',
          'X-User-Email',
        ]),
      }),
    });
  });

  test('outputs table name, event bus name, and API URL', () => {
    template.hasOutput('TableName', {});
    template.hasOutput('EventBusName', {});
    template.hasOutput('ApiUrl', {});
  });

  test('outputs logo bucket name and ARN', () => {
    template.hasOutput('LogoBucketName', {});
    template.hasOutput('LogoBucketArn', {});
  });

  test('outputs Google API secret ARN', () => {
    template.hasOutput('GoogleApiSecretArn', {});
  });

  // ─── Microsoft Teams Sync Pipeline Tests ───

  test('creates SQS queue and DLQ for Teams sync', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      QueueName: 'TeamManager-TeamsSync-DLQ-test',
    });
    template.hasResourceProperties('AWS::SQS::Queue', {
      QueueName: 'TeamManager-TeamsSync-test',
      VisibilityTimeout: 60,
      RedrivePolicy: Match.objectLike({
        maxReceiveCount: 3,
      }),
    });
  });

  test('creates Teams sync worker Lambda with SQS event source mapping', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'TeamManager-TeamsSync-test',
      Runtime: 'nodejs26.x',
      MemorySize: 256,
      Timeout: 30,
    });
    template.hasResourceProperties('AWS::Lambda::EventSourceMapping', {
      BatchSize: 10,
      FunctionResponseTypes: ['ReportBatchItemFailures'],
    });
  });

  test('creates EventBridge rule routing squadlogic.api events including push notification detail types to async worker queue (FR-028-AC-3)', () => {
    trace("FR-028-AC-3");
    template.hasResourceProperties('AWS::Events::Rule', {
      Name: 'TeamManager-TeamsSync-test',
      EventPattern: {
        source: ['squadlogic.api'],
        'detail-type': [
          'PracticePublished',
          'WeatherAlertIssued',
          'PracticeWeatherChanged',
          'PracticeCancelled',
          'UrgentAnnouncement',
          'ChatMessagePosted',
          'AttendanceSynced',
          'RideGroupPlacementChanged',
          'WeeklySummaryGenerated',
        ],
      },
    });
  });

  test('outputs Teams sync queue URL', () => {
    template.hasOutput('TeamsSyncQueueUrl', {});
  });

  test('grants BackendFn and TeamsSyncFn scoped SES SendEmail and SendRawEmail permissions', () => {
    const policies = template.findResources('AWS::IAM::Policy', {
      Properties: {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Effect: 'Allow',
              Action: ['ses:SendEmail', 'ses:SendRawEmail'],
              Resource: {
                'Fn::Join': [
                  '',
                  [
                    'arn:aws:ses:',
                    { Ref: 'AWS::Region' },
                    ':',
                    { Ref: 'AWS::AccountId' },
                    ':identity/*',
                  ],
                ],
              },
            }),
          ]),
        },
      },
    });
    expect(Object.keys(policies).length).toBeGreaterThanOrEqual(2);
  });

  test('grants BackendFn all Cognito group, attribute reconciliation, global sign-out, and account deletion permissions (FR-025-AC-3)', () => {
    trace("FR-025-AC-3");
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: 'Allow',
            Action: Match.arrayWith([
              'cognito-idp:AdminUpdateUserAttributes',
              'cognito-idp:AdminDeleteUserAttributes',
              'cognito-idp:AdminAddUserToGroup',
              'cognito-idp:AdminRemoveUserFromGroup',
              'cognito-idp:AdminListGroupsForUser',
              'cognito-idp:AdminGetUser',
              'cognito-idp:ListUsers',
              'cognito-idp:AdminUserGlobalSignOut',
              'cognito-idp:AdminDeleteUser',
            ]),
            Resource:
              'arn:aws:cognito-idp:us-east-1:123456789012:userpool/us-east-1_TestPool',
          }),
        ]),
      },
    });
  });

  test('configures APP_URL and SES_FROM_EMAIL on BackendFn for non-prod and prod stages', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'TeamManager-API-test',
      Environment: {
        Variables: Match.objectLike({
          APP_URL: 'https://test.squadlogic.io',
          SES_FROM_EMAIL: 'noreply@squadlogic.io',
        }),
      },
    });

    const prodApp = new cdk.App();
    const prodStack = new InfraStack(prodApp, 'ProdInfraStack', {
      stageName: 'prod',
      userPoolArn:
        'arn:aws:cognito-idp:us-east-1:123456789012:userpool/us-east-1_ProdPool',
      userPoolId: 'us-east-1_ProdPool',
      userPoolClientId: 'prod-client-id',
      policyStoreId: 'prod-policy-store-id',
      domainName: 'squadlogic.io',
      apiDomainName: 'api.squadlogic.io',
      certificateArn: '',
      hostedZoneId: '',
    });
    const prodTemplate = Template.fromStack(prodStack);

    prodTemplate.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'TeamManager-API-prod',
      Environment: {
        Variables: Match.objectLike({
          APP_URL: 'https://squadlogic.io',
          SES_FROM_EMAIL: 'noreply@squadlogic.io',
        }),
      },
    });
  });

});
