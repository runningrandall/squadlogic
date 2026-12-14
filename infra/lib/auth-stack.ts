import * as cdk from 'aws-cdk-lib';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as path from 'node:path';
import * as avp from 'aws-cdk-lib/aws-verifiedpermissions';
import type { Construct } from 'constructs';

export const MOBILE_OAUTH_CALLBACK_URL = 'squadlogic://auth/callback';
export const MOBILE_OAUTH_LOGOUT_URL = 'squadlogic://login';

export function buildOAuthUrls(
  stageName: string,
  domainName: string,
): { callbackUrls: string[]; logoutUrls: string[] } {
  const appDomain =
    stageName === 'prod' ? domainName : `${stageName}.${domainName}`;

  const callbackUrls =
    stageName === 'prod'
      ? [
          `https://${appDomain}/auth/callback`,
          `https://${appDomain}/`,
          MOBILE_OAUTH_CALLBACK_URL,
        ]
      : [
          `https://${appDomain}/auth/callback`,
          `https://${appDomain}/`,
          'http://localhost:3000/auth/callback',
          'http://localhost:3000/',
          MOBILE_OAUTH_CALLBACK_URL,
        ];

  const logoutUrls =
    stageName === 'prod'
      ? [
          `https://${appDomain}/login`,
          `https://${appDomain}/`,
          MOBILE_OAUTH_LOGOUT_URL,
        ]
      : [
          `https://${appDomain}/login`,
          `https://${appDomain}/`,
          'http://localhost:3000/login',
          'http://localhost:3000/',
          MOBILE_OAUTH_LOGOUT_URL,
        ];

  return { callbackUrls, logoutUrls };
}

export interface AuthStackProps extends cdk.StackProps {
  stageName: string;
  callbackUrls?: string[];
  logoutUrls?: string[];
}

export class AuthStack extends cdk.Stack {
  public readonly userPoolArn: string;
  public readonly userPoolId: string;
  public readonly userPoolClientId: string;
  public readonly policyStoreId: string;

  constructor(scope: Construct, id: string, props: AuthStackProps) {
    super(scope, id, props);

    const { stageName } = props;

    // Cognito User Pool
    const userPool = new cognito.UserPool(this, 'SLUserPool', {
      userPoolName: `TeamManager-Users-${stageName}`,
      selfSignUpEnabled: true,
      signInAliases: {
        email: true,
      },
      autoVerify: {
        email: true,
      },
      standardAttributes: {
        email: {
          required: true,
          mutable: true,
        },
      },
      customAttributes: {
        organizationId: new cognito.StringAttribute({
          mutable: true,
        }),
        teamId: new cognito.StringAttribute({
          mutable: true,
        }),
      },
      passwordPolicy: {
        minLength: 8,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: true,
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy:
        stageName === 'dev'
          ? cdk.RemovalPolicy.DESTROY
          : cdk.RemovalPolicy.RETAIN,
    });

    this.userPoolArn = userPool.userPoolArn;
    this.userPoolId = userPool.userPoolId;

    // Cognito User Pool Domain (required for OAuth / hosted UI)
    const userPoolDomain = userPool.addDomain('SLDomain', {
      cognitoDomain: {
        domainPrefix: `teammanager-${stageName}`,
      },
    });

    // Google Identity Provider (optional, configured via CDK context)
    const googleClientId = this.node.tryGetContext('googleClientId') ?? '';
    const googleClientSecret = this.node.tryGetContext('googleClientSecret') ?? '';

    let googleIdp: cognito.CfnUserPoolIdentityProvider | undefined;
    if (googleClientId && googleClientSecret) {
      googleIdp = new cognito.CfnUserPoolIdentityProvider(this, 'GoogleIdP', {
        userPoolId: userPool.userPoolId,
        providerName: 'Google',
        providerType: 'Google',
        providerDetails: {
          client_id: googleClientId,
          client_secret: googleClientSecret,
          authorize_scopes: 'openid email profile',
        },
        attributeMapping: {
          email: 'email',
          given_name: 'given_name',
          family_name: 'family_name',
          name: 'name',
        },
      });
    }

    // Apple Identity Provider (optional, configured via CDK context)
    const appleClientId = String(
      this.node.tryGetContext('appleClientId') ?? '',
    ).trim();
    const appleTeamId = String(
      this.node.tryGetContext('appleTeamId') ?? '',
    ).trim();
    const appleKeyId = String(
      this.node.tryGetContext('appleKeyId') ?? '',
    ).trim();
    const applePrivateKey = String(
      this.node.tryGetContext('applePrivateKey') ?? '',
    ).trim();

    let appleIdp: cognito.CfnUserPoolIdentityProvider | undefined;
    if (appleClientId && appleTeamId && appleKeyId && applePrivateKey) {
      appleIdp = new cognito.CfnUserPoolIdentityProvider(this, 'AppleIdP', {
        userPoolId: userPool.userPoolId,
        providerName: 'SignInWithApple',
        providerType: 'SignInWithApple',
        providerDetails: {
          client_id: appleClientId,
          team_id: appleTeamId,
          key_id: appleKeyId,
          private_key: applePrivateKey,
          authorize_scopes: 'email name',
        },
        attributeMapping: {
          email: 'email',
          name: 'name',
        },
      });
    }

    // OAuth configuration
    const callbackUrls = props.callbackUrls ?? ['http://localhost:3000/'];
    const logoutUrls = props.logoutUrls ?? ['http://localhost:3000/'];

    const supportedProviders = [cognito.UserPoolClientIdentityProvider.COGNITO];
    if (googleClientId && googleClientSecret) {
      supportedProviders.push(cognito.UserPoolClientIdentityProvider.GOOGLE);
    }
    if (appleIdp) {
      supportedProviders.push(cognito.UserPoolClientIdentityProvider.APPLE);
    }

    // User Pool Client
    const userPoolClient = new cognito.UserPoolClient(
      this,
      'SLUserPoolClient',
      {
        userPool,
        userPoolClientName: `TeamManager-Client-${stageName}`,
        authFlows: {
          userSrp: true,
          userPassword: true,
        },
        preventUserExistenceErrors: true,
        oAuth: {
          flows: { authorizationCodeGrant: true },
          scopes: [
            cognito.OAuthScope.OPENID,
            cognito.OAuthScope.EMAIL,
            cognito.OAuthScope.PROFILE,
          ],
          callbackUrls,
          logoutUrls,
        },
        supportedIdentityProviders: supportedProviders,
      },
    );

    // Ensure IdPs are created before client references them
    if (googleIdp) {
      userPoolClient.node.addDependency(googleIdp);
    }
    if (appleIdp) {
      userPoolClient.node.addDependency(appleIdp);
    }

    this.userPoolClientId = userPoolClient.userPoolClientId;

    // User Pool Groups (10 roles)
    const groups = [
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
    ] as const;

    for (const groupName of groups) {
      new cognito.CfnUserPoolGroup(this, `Group${groupName}`, {
        userPoolId: userPool.userPoolId,
        groupName,
        description: `${groupName} group for SquadLogic platform`,
      });
    }

    // Pre Token Generation V2 Lambda trigger
    const preTokenGenerationFn = new NodejsFunction(
      this,
      'PreTokenGenerationFn',
      {
        functionName: `TeamManager-PreTokenGen-${stageName}`,
        runtime: lambda.Runtime.NODEJS_26_X,
        entry: path.resolve('lib', 'lambdas', 'pre-token-generation.ts'),
        handler: 'handler',
        timeout: cdk.Duration.seconds(5),
        memorySize: 128,
        bundling: {
          format: cdk.aws_lambda_nodejs.OutputFormat.CJS,
          target: 'node26',
          externalModules: ['@aws-sdk/*'],
        },
        environment: {
          NODE_ENV: stageName === 'dev' ? 'development' : 'production',
        },
      },
    );

    // Use property override to set V2_0 trigger (addTrigger doesn't support V2 lambda version)
    const cfnUserPool = userPool.node.defaultChild as cognito.CfnUserPool;
    cfnUserPool.addPropertyOverride('LambdaConfig.PreTokenGenerationConfig', {
      LambdaArn: preTokenGenerationFn.functionArn,
      LambdaVersion: 'V2_0',
    });

    // Grant Cognito permission to invoke the Lambda
    preTokenGenerationFn.addPermission('CognitoInvoke', {
      principal: new cdk.aws_iam.ServicePrincipal('cognito-idp.amazonaws.com'),
      sourceArn: userPool.userPoolArn,
    });

    // Pre Sign-Up Lambda trigger — auto-links external Google and Apple sign-ins to
    // existing native Cognito users with the same verified email address
    const preSignUpFn = new NodejsFunction(this, 'PreSignUpFn', {
      functionName: `TeamManager-PreSignUp-${stageName}`,
      runtime: lambda.Runtime.NODEJS_26_X,
      entry: path.resolve('lib', 'lambdas', 'pre-sign-up.ts'),
      handler: 'handler',
      timeout: cdk.Duration.seconds(10),
      memorySize: 128,
      bundling: {
        format: cdk.aws_lambda_nodejs.OutputFormat.CJS,
        target: 'node26',
        externalModules: ['@aws-sdk/*'],
      },
      environment: {
        NODE_ENV: stageName === 'dev' ? 'development' : 'production',
      },
    });

    // Scope IAM to user pools in this account/region to avoid circular CFN dependency
    preSignUpFn.addToRolePolicy(
      new cdk.aws_iam.PolicyStatement({
        actions: [
          'cognito-idp:ListUsers',
          'cognito-idp:AdminLinkProviderForUser',
          'cognito-idp:AdminUpdateUserAttributes',
        ],
        resources: [
          `arn:aws:cognito-idp:${this.region}:${this.account}:userpool/*`,
        ],
      }),
    );

    cfnUserPool.addPropertyOverride('LambdaConfig.PreSignUp', preSignUpFn.functionArn);

    preSignUpFn.addPermission('CognitoInvokePreSignUp', {
      principal: new cdk.aws_iam.ServicePrincipal('cognito-idp.amazonaws.com'),
      sourceArn: userPool.userPoolArn,
    });

    // Verified Permissions Policy Store with Cedar Schema
    const cedarSchema: Record<string, unknown> = {
      SquadLogic: {
        entityTypes: {
          User: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
                email: { type: 'String', required: true },
              },
            },
            memberOfTypes: ['Role'],
          },
          Role: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
              },
            },
            memberOfTypes: ['Role'],
          },
          Organization: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
                status: { type: 'String', required: true },
              },
            },
          },
          Team: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
              },
            },
            memberOfTypes: ['Organization'],
          },
          Resource: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
              },
            },
            memberOfTypes: ['Team', 'Organization'],
          },
          Group: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
              },
            },
            memberOfTypes: ['Team'],
          },
          Athlete: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
              },
            },
            memberOfTypes: ['Organization'],
          },
          Coach: {
            shape: {
              type: 'Record',
              attributes: {
                organizationId: { type: 'String', required: true },
                teamId: { type: 'String', required: true },
              },
            },
            memberOfTypes: ['Organization'],
          },
        },
        actions: {
          View: {
            appliesTo: {
              principalTypes: ['User', 'Role'],
              resourceTypes: ['Organization', 'Team', 'Resource', 'Group', 'Athlete', 'Coach'],
            },
          },
          Create: {
            appliesTo: {
              principalTypes: ['User', 'Role'],
              resourceTypes: ['Organization', 'Team', 'Resource', 'Group', 'Athlete', 'Coach'],
            },
          },
          Update: {
            appliesTo: {
              principalTypes: ['User', 'Role'],
              resourceTypes: ['Organization', 'Team', 'Resource', 'Group', 'Athlete', 'Coach'],
            },
          },
          Delete: {
            appliesTo: {
              principalTypes: ['User', 'Role'],
              resourceTypes: ['Organization', 'Team', 'Resource', 'Group', 'Athlete', 'Coach'],
            },
          },
          Manage: {
            appliesTo: {
              principalTypes: ['User', 'Role'],
              resourceTypes: ['Organization', 'Team', 'Resource', 'Group', 'Athlete', 'Coach'],
            },
          },
        },
      },
    };

    const policyStore = new avp.CfnPolicyStore(this, 'SLPolicyStore', {
      validationSettings: {
        mode: 'STRICT',
      },
      schema: {
        cedarJson: JSON.stringify(cedarSchema),
      },
      description: `TeamManager policy store - ${stageName}`,
    });

    this.policyStoreId = policyStore.attrPolicyStoreId;

    // Cedar Policies

    // 1. SuperAdmin: permit all actions on all resources
    new avp.CfnPolicy(this, 'PolicySuperAdmin', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'SuperAdmin: permit all actions on all resources',
          statement:
            'permit (principal in SquadLogic::Role::"SuperAdmin", action, resource);',
        },
      },
    });

    // 2. OrgAdmin: all actions within own org
    new avp.CfnPolicy(this, 'PolicyOrgAdmin', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'OrgAdmin: all actions within own org',
          statement: [
            'permit (principal in SquadLogic::Role::"OrgAdmin", action, resource)',
            'when { principal.organizationId == resource.organizationId };',
          ].join('\n'),
        },
      },
    });

    // 3. OrgManager: View, Create, Update within own org
    new avp.CfnPolicy(this, 'PolicyOrgManager', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'OrgManager: View, Create, Update within own org',
          statement: [
            'permit (principal in SquadLogic::Role::"OrgManager", action in [SquadLogic::Action::"View", SquadLogic::Action::"Create", SquadLogic::Action::"Update"], resource)',
            'when { principal.organizationId == resource.organizationId };',
          ].join('\n'),
        },
      },
    });

    // 4. OrgUser: View only within own org
    new avp.CfnPolicy(this, 'PolicyOrgUser', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'OrgUser: View only within own org',
          statement: [
            'permit (principal in SquadLogic::Role::"OrgUser", action in [SquadLogic::Action::"View"], resource)',
            'when { principal.organizationId == resource.organizationId };',
          ].join('\n'),
        },
      },
    });

    // 5. TeamAdmin: all actions within own team
    new avp.CfnPolicy(this, 'PolicyTeamAdmin', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'TeamAdmin: all actions within own team',
          statement: [
            'permit (principal in SquadLogic::Role::"TeamAdmin", action, resource)',
            'when { principal.organizationId == resource.organizationId && resource.teamId != "" && principal.teamId == resource.teamId };',
          ].join('\n'),
        },
      },
    });

    // 6. TeamManager: View, Create, Update within own team
    new avp.CfnPolicy(this, 'PolicyTeamManager', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'TeamManager: View, Create, Update within own team',
          statement: [
            'permit (principal in SquadLogic::Role::"TeamManager", action in [SquadLogic::Action::"View", SquadLogic::Action::"Create", SquadLogic::Action::"Update"], resource)',
            'when { principal.organizationId == resource.organizationId && resource.teamId != "" && principal.teamId == resource.teamId };',
          ].join('\n'),
        },
      },
    });

    // 7. TeamUser: View within own team
    new avp.CfnPolicy(this, 'PolicyTeamUser', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'TeamUser: View within own team',
          statement: [
            'permit (principal in SquadLogic::Role::"TeamUser", action in [SquadLogic::Action::"View"], resource)',
            'when { principal.organizationId == resource.organizationId && resource.teamId != "" && principal.teamId == resource.teamId };',
          ].join('\n'),
        },
      },
    });

    // 8. Athlete: View within own team (same as TeamUser for now)
    new avp.CfnPolicy(this, 'PolicyAthlete', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'Athlete: View within own team',
          statement: [
            'permit (principal in SquadLogic::Role::"Athlete", action in [SquadLogic::Action::"View"], resource)',
            'when { principal.organizationId == resource.organizationId && resource.teamId != "" && principal.teamId == resource.teamId };',
          ].join('\n'),
        },
      },
    });

    // 9. RideLeader: View within own team (roster, groups, medical cards)
    new avp.CfnPolicy(this, 'PolicyRideLeaderView', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'RideLeader: View roster, groups, and medical cards within own team',
          statement: [
            'permit (principal in SquadLogic::Role::"RideLeader", action in [SquadLogic::Action::"View"], resource)',
            'when { principal.organizationId == resource.organizationId && resource.teamId != "" && principal.teamId == resource.teamId };',
          ].join('\n'),
        },
      },
    });

    // 10. RideLeader: Create and Update field-ops resources (attendance, trail hours, incidents) within own team
    new avp.CfnPolicy(this, 'PolicyRideLeaderFieldOps', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'RideLeader: Create and Update field-ops resources within own team',
          statement: [
            'permit (principal in SquadLogic::Role::"RideLeader", action in [SquadLogic::Action::"Create", SquadLogic::Action::"Update"], resource is SquadLogic::Resource)',
            'when { principal.organizationId == resource.organizationId && resource.teamId != "" && principal.teamId == resource.teamId };',
          ].join('\n'),
        },
      },
    });

    // 11. Parent: View within own team
    new avp.CfnPolicy(this, 'PolicyParent', {
      policyStoreId: policyStore.attrPolicyStoreId,
      definition: {
        static: {
          description: 'Parent: View within own team',
          statement: [
            'permit (principal in SquadLogic::Role::"Parent", action in [SquadLogic::Action::"View"], resource)',
            'when { principal.organizationId == resource.organizationId && resource.teamId != "" && principal.teamId == resource.teamId };',
          ].join('\n'),
        },
      },
    });

    // Cognito Identity Source for Verified Permissions
    new avp.CfnIdentitySource(this, 'CognitoIdentitySource', {
      policyStoreId: policyStore.attrPolicyStoreId,
      configuration: {
        cognitoUserPoolConfiguration: {
          userPoolArn: userPool.userPoolArn,
          clientIds: [userPoolClient.userPoolClientId],
          groupConfiguration: {
            groupEntityType: 'SquadLogic::Role',
          },
        },
      },
      principalEntityType: 'SquadLogic::User',
    });

    // Outputs
    new cdk.CfnOutput(this, 'UserPoolId', {
      value: userPool.userPoolId,
      description: 'Cognito User Pool ID',
    });

    new cdk.CfnOutput(this, 'UserPoolClientId', {
      value: userPoolClient.userPoolClientId,
      description: 'Cognito User Pool Client ID',
    });

    new cdk.CfnOutput(this, 'PolicyStoreId', {
      value: policyStore.attrPolicyStoreId,
      description: 'Verified Permissions Policy Store ID',
    });

    new cdk.CfnOutput(this, 'UserPoolDomain', {
      value: `${userPoolDomain.domainName}.auth.${this.region}.amazoncognito.com`,
      description: 'Cognito User Pool Domain',
    });

    new cdk.CfnOutput(this, 'GoogleAuthEnabled', {
      value: googleIdp ? 'true' : 'false',
      description: 'Whether Google Identity Provider is configured in Cognito',
    });

    new cdk.CfnOutput(this, 'AppleAuthEnabled', {
      value: appleIdp ? 'true' : 'false',
      description: 'Whether Sign in with Apple Identity Provider is configured in Cognito',
    });
  }
}
