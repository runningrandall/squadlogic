import * as cdk from 'aws-cdk-lib';
import { Template } from 'aws-cdk-lib/assertions';
import { AuthStack } from '../lib/auth-stack.js';
import { InfraStack } from '../lib/infra-stack.js';
import { FrontendStack } from '../lib/frontend-stack.js';

interface StageTemplates {
  auth: Template;
  infra: Template;
  frontend: Template;
}

interface CfnResource {
  Type: string;
  DeletionPolicy?: string;
  UpdateReplacePolicy?: string;
  Properties?: Record<string, unknown>;
}

interface NamedResource {
  resourceType: string;
  property: string;
  value: string;
}

function synthesizeStage(stageName: 'dev' | 'prod'): StageTemplates {
  const app = new cdk.App();
  const domainName = 'squadlogic.io';
  const apiDomain =
    stageName === 'prod' ? `api.${domainName}` : `api-${stageName}.${domainName}`;
  const appDomain =
    stageName === 'prod' ? domainName : `${stageName}.${domainName}`;

  const callbackUrls =
    stageName === 'prod'
      ? [`https://${appDomain}/auth/callback`, `https://${appDomain}/`]
      : [
          `https://${appDomain}/auth/callback`,
          `https://${appDomain}/`,
          'http://localhost:3000/auth/callback',
          'http://localhost:3000/',
        ];

  const logoutUrls =
    stageName === 'prod'
      ? [`https://${appDomain}/login`, `https://${appDomain}/`]
      : [
          `https://${appDomain}/login`,
          `https://${appDomain}/`,
          'http://localhost:3000/login',
          'http://localhost:3000/',
        ];

  const tags: Record<string, string> = {
    project: 'team-manager',
    stage: stageName,
  };

  const authStack = new AuthStack(app, `TeamManager-Auth-${stageName}`, {
    stageName,
    callbackUrls,
    logoutUrls,
    tags,
  });

  const infraStack = new InfraStack(app, `TeamManager-Infra-${stageName}`, {
    stageName,
    userPoolArn: authStack.userPoolArn,
    userPoolId: authStack.userPoolId,
    userPoolClientId: authStack.userPoolClientId,
    policyStoreId: authStack.policyStoreId,
    domainName,
    apiDomainName: apiDomain,
    certificateArn: '',
    hostedZoneId: '',
    tags,
  });
  infraStack.addDependency(authStack);

  const frontendStack = new FrontendStack(
    app,
    `TeamManager-Frontend-${stageName}`,
    {
      stageName,
      domainName,
      appDomainName: appDomain,
      certificateArn: '',
      hostedZoneId: '',
      tags,
    },
  );

  return {
    auth: Template.fromStack(authStack),
    infra: Template.fromStack(infraStack),
    frontend: Template.fromStack(frontendStack),
  };
}

/**
 * Physical resource name properties that must never collide between dev and prod
 * when both stages are deployed in the same AWS account and region.
 */
const PHYSICAL_NAME_EXTRACTORS: ReadonlyArray<{
  resourceType: string;
  property: string;
  extract: (props: Record<string, unknown>) => unknown;
}> = [
  {
    resourceType: 'AWS::DynamoDB::Table',
    property: 'TableName',
    extract: (p) => p.TableName,
  },
  {
    resourceType: 'AWS::S3::Bucket',
    property: 'BucketName',
    extract: (p) => p.BucketName,
  },
  {
    resourceType: 'AWS::Lambda::Function',
    property: 'FunctionName',
    extract: (p) => p.FunctionName,
  },
  {
    resourceType: 'AWS::SQS::Queue',
    property: 'QueueName',
    extract: (p) => p.QueueName,
  },
  {
    resourceType: 'AWS::Events::EventBus',
    property: 'Name',
    extract: (p) => p.Name ?? p.EventBusName,
  },
  {
    resourceType: 'AWS::Events::Rule',
    property: 'Name',
    extract: (p) => p.Name,
  },
  {
    resourceType: 'AWS::SecretsManager::Secret',
    property: 'Name',
    extract: (p) => p.Name,
  },
  {
    resourceType: 'AWS::Cognito::UserPool',
    property: 'UserPoolName',
    extract: (p) => p.UserPoolName,
  },
  {
    resourceType: 'AWS::Cognito::UserPoolClient',
    property: 'ClientName',
    extract: (p) => p.ClientName,
  },
  {
    resourceType: 'AWS::Cognito::UserPoolDomain',
    property: 'Domain',
    extract: (p) => p.Domain,
  },
  {
    resourceType: 'AWS::ApiGatewayV2::Api',
    property: 'Name',
    extract: (p) => p.Name,
  },
  {
    resourceType: 'AWS::CloudFront::OriginAccessControl',
    property: 'OriginAccessControlConfig.Name',
    extract: (p) => {
      const cfg = p.OriginAccessControlConfig as
        | Record<string, unknown>
        | undefined;
      return cfg?.Name;
    },
  },
];

function collectPhysicalNames(templates: StageTemplates): NamedResource[] {
  const results: NamedResource[] = [];

  for (const template of [templates.auth, templates.infra, templates.frontend]) {
    const json = template.toJSON() as {
      Resources?: Record<string, CfnResource>;
    };
    for (const resource of Object.values(json.Resources ?? {})) {
      const props = resource.Properties ?? {};
      for (const extractor of PHYSICAL_NAME_EXTRACTORS) {
        if (resource.Type !== extractor.resourceType) continue;
        const raw = extractor.extract(props);
        if (raw !== undefined) {
          results.push({
            resourceType: extractor.resourceType,
            property: extractor.property,
            value: typeof raw === 'string' ? raw : JSON.stringify(raw),
          });
        }
      }
    }
  }

  return results;
}

describe('Cross-stage CDK synthesis & prod isolation (dev vs prod)', () => {
  let dev: StageTemplates;
  let prod: StageTemplates;

  beforeAll(() => {
    dev = synthesizeStage('dev');
    prod = synthesizeStage('prod');
  });

  test('both dev and prod stages synthesize AuthStack, InfraStack, and FrontendStack cleanly', () => {
    expect(dev.auth.toJSON().Resources).toBeDefined();
    expect(dev.infra.toJSON().Resources).toBeDefined();
    expect(dev.frontend.toJSON().Resources).toBeDefined();

    expect(prod.auth.toJSON().Resources).toBeDefined();
    expect(prod.infra.toJSON().Resources).toBeDefined();
    expect(prod.frontend.toJSON().Resources).toBeDefined();
  });

  test('no physical resource names collide between dev and prod', () => {
    const devNames = collectPhysicalNames(dev);
    const prodNames = collectPhysicalNames(prod);

    // Sanity check that every tracked resource type is present in both stages
    for (const { resourceType } of PHYSICAL_NAME_EXTRACTORS) {
      expect(
        devNames.some((n) => n.resourceType === resourceType),
      ).toBe(true);
      expect(
        prodNames.some((n) => n.resourceType === resourceType),
      ).toBe(true);
    }

    const devKeyMap = new Map<string, NamedResource>();
    for (const item of devNames) {
      devKeyMap.set(`${item.resourceType}::${item.property}::${item.value}`, item);
    }

    const collisions: string[] = [];
    for (const item of prodNames) {
      const key = `${item.resourceType}::${item.property}::${item.value}`;
      if (devKeyMap.has(key)) {
        collisions.push(`${item.resourceType}.${item.property} = ${item.value}`);
      }
    }

    expect(collisions).toEqual([]);
  });

  test('prod DynamoDB table enables PointInTimeRecovery and DeletionPolicy Retain, while dev uses DeletionPolicy Delete', () => {
    prod.infra.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Retain',
      UpdateReplacePolicy: 'Retain',
      Properties: {
        TableName: 'TeamManager-Table-prod',
        PointInTimeRecoverySpecification: {
          PointInTimeRecoveryEnabled: true,
        },
      },
    });

    dev.infra.hasResource('AWS::DynamoDB::Table', {
      DeletionPolicy: 'Delete',
      Properties: {
        TableName: 'TeamManager-Table-dev',
        PointInTimeRecoverySpecification: {
          PointInTimeRecoveryEnabled: false,
        },
      },
    });
  });

  test('prod stateful resources (UserPool, S3 buckets, SecretsManager secret) retain on delete while dev deletes', () => {
    prod.auth.hasResource('AWS::Cognito::UserPool', {
      DeletionPolicy: 'Retain',
      Properties: { UserPoolName: 'TeamManager-Users-prod' },
    });
    dev.auth.hasResource('AWS::Cognito::UserPool', {
      DeletionPolicy: 'Delete',
      Properties: { UserPoolName: 'TeamManager-Users-dev' },
    });

    prod.infra.hasResource('AWS::SecretsManager::Secret', {
      DeletionPolicy: 'Retain',
      Properties: { Name: 'squadlogic/prod/google-api/credentials' },
    });
    dev.infra.hasResource('AWS::SecretsManager::Secret', {
      DeletionPolicy: 'Delete',
      Properties: { Name: 'squadlogic/google-api/credentials' },
    });

    const prodBuckets = Object.values(
      prod.infra.findResources('AWS::S3::Bucket'),
    ).concat(Object.values(prod.frontend.findResources('AWS::S3::Bucket')));
    expect(prodBuckets.length).toBeGreaterThanOrEqual(3);
    for (const bucket of prodBuckets) {
      expect(bucket.DeletionPolicy).toBe('Retain');
    }

    const devBuckets = Object.values(
      dev.infra.findResources('AWS::S3::Bucket'),
    ).concat(Object.values(dev.frontend.findResources('AWS::S3::Bucket')));
    expect(devBuckets.length).toBeGreaterThanOrEqual(3);
    for (const bucket of devBuckets) {
      expect(bucket.DeletionPolicy).toBe('Delete');
    }
  });
});
