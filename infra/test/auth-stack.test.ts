import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { AuthStack } from '../lib/auth-stack.js';

describe('AuthStack', () => {
  let template: Template;

  beforeAll(() => {
    const app = new cdk.App();
    const stack = new AuthStack(app, 'TestAuthStack', {
      stageName: 'test',
    });
    template = Template.fromStack(stack);
  });

  test('creates Cognito User Pool with custom attributes', () => {
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      UserPoolName: 'TeamManager-Users-test',
      Schema: Match.arrayWith([
        Match.objectLike({
          Name: 'organizationId',
          AttributeDataType: 'String',
          Mutable: true,
        }),
        Match.objectLike({
          Name: 'teamId',
          AttributeDataType: 'String',
          Mutable: true,
        }),
      ]),
    });
  });

  test('creates User Pool Client', () => {
    template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      ClientName: 'TeamManager-Client-test',
    });
  });

  test('creates 10 User Pool Groups including RideLeader and Parent', () => {
    template.resourceCountIs('AWS::Cognito::UserPoolGroup', 10);

    const expectedGroups = [
      'SuperAdmin',
      'OrgAdmin',
      'OrgManager',
      'OrgUser',
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Parent',
      'Athlete',
    ];

    for (const groupName of expectedGroups) {
      template.hasResourceProperties('AWS::Cognito::UserPoolGroup', {
        GroupName: groupName,
      });
    }
  });

  test('creates Verified Permissions Policy Store with STRICT validation', () => {
    template.hasResourceProperties(
      'AWS::VerifiedPermissions::PolicyStore',
      {
        ValidationSettings: {
          Mode: 'STRICT',
        },
      },
    );
  });

  test('creates 11 Cedar policies including RideLeader and Parent policies', () => {
    template.resourceCountIs('AWS::VerifiedPermissions::Policy', 11);

    const policies = template.findResources('AWS::VerifiedPermissions::Policy');
    const parentPolicyEntry = Object.entries(policies).find(([logicalId]) =>
      logicalId.startsWith('PolicyParent'),
    );
    expect(parentPolicyEntry).toBeDefined();
    const parentStatement: string =
      parentPolicyEntry?.[1].Properties?.Definition?.Static?.Statement ?? '';
    expect(parentStatement).toContain('SquadLogic::Role::"Parent"');
    expect(parentStatement).toContain('SquadLogic::Action::"View"');
    expect(parentStatement).toContain('resource.teamId != ""');
    expect(parentStatement).toContain('principal.teamId == resource.teamId');
  });

  test('enforces fail-closed teamId checks with zero empty-string wildcards on all team-scoped Cedar policies', () => {
    const policies = template.findResources('AWS::VerifiedPermissions::Policy');
    const teamPolicyIds = [
      'PolicyTeamAdmin',
      'PolicyTeamManager',
      'PolicyTeamUser',
      'PolicyParent',
      'PolicyAthlete',
      'PolicyRideLeaderView',
      'PolicyRideLeaderFieldOps',
    ];

    for (const [logicalId, resource] of Object.entries(policies)) {
      const statement: string =
        resource.Properties?.Definition?.Static?.Statement ?? '';
      expect(statement).not.toContain('principal.teamId == ""');
      expect(statement).not.toContain('resource.teamId == ""');

      if (teamPolicyIds.some((prefix) => logicalId.startsWith(prefix))) {
        expect(statement).toContain('resource.teamId != ""');
        expect(statement).toContain('principal.teamId == resource.teamId');
      }
    }
  });

  test('creates Cognito Identity Source for Verified Permissions', () => {
    template.hasResourceProperties(
      'AWS::VerifiedPermissions::IdentitySource',
      {
        PrincipalEntityType: 'SquadLogic::User',
      },
    );
  });

  test('creates Pre Token Generation and Pre Sign-Up Lambda functions', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'TeamManager-PreTokenGen-test',
      Runtime: 'nodejs26.x',
      Handler: 'index.handler',
    });
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'TeamManager-PreSignUp-test',
      Runtime: 'nodejs26.x',
      Handler: 'index.handler',
    });
  });

  test('outputs UserPoolId, UserPoolClientId, PolicyStoreId, and GoogleAuthEnabled', () => {
    template.hasOutput('UserPoolId', {});
    template.hasOutput('UserPoolClientId', {});
    template.hasOutput('PolicyStoreId', {});
    template.hasOutput('GoogleAuthEnabled', { Value: 'false' });
  });

  test('configures Google IdP and custom callback URLs when credentials are provided', () => {
    const googleApp = new cdk.App({
      context: {
        googleClientId: 'test-google-client-id',
        googleClientSecret: 'test-google-client-secret',
      },
    });
    const googleStack = new AuthStack(googleApp, 'TestGoogleAuthStack', {
      stageName: 'dev',
      callbackUrls: ['https://dev.squadlogic.io/auth/callback'],
      logoutUrls: ['https://dev.squadlogic.io/login'],
    });
    const googleTemplate = Template.fromStack(googleStack);

    googleTemplate.hasResourceProperties('AWS::Cognito::UserPoolIdentityProvider', {
      ProviderName: 'Google',
      ProviderType: 'Google',
      ProviderDetails: Match.objectLike({
        client_id: 'test-google-client-id',
        client_secret: 'test-google-client-secret',
      }),
      AttributeMapping: Match.objectLike({
        email: 'email',
        name: 'name',
      }),
    });

    googleTemplate.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      SupportedIdentityProviders: Match.arrayWith(['COGNITO', 'Google']),
      CallbackURLs: ['https://dev.squadlogic.io/auth/callback'],
      LogoutURLs: ['https://dev.squadlogic.io/login'],
    });

    googleTemplate.hasOutput('GoogleAuthEnabled', { Value: 'true' });
  });
});
