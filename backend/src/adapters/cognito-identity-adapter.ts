import {
  AdminAddUserToGroupCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import type {
  AssignUserOrganizationParams,
  IdentityProviderPort,
} from '../ports/identity-provider.js';

export class CognitoIdentityAdapter implements IdentityProviderPort {
  private readonly client: CognitoIdentityProviderClient;
  private readonly userPoolId: string;

  constructor(
    client?: CognitoIdentityProviderClient,
    userPoolId?: string,
  ) {
    this.client = client ?? new CognitoIdentityProviderClient({});
    this.userPoolId = userPoolId ?? process.env.COGNITO_USER_POOL_ID ?? '';
  }

  async assignUserOrganization(
    params: AssignUserOrganizationParams,
  ): Promise<void> {
    if (!this.userPoolId) {
      return;
    }

    const userAttributes = [
      { Name: 'custom:organizationId', Value: params.organizationId },
    ];

    if (params.teamId) {
      userAttributes.push({ Name: 'custom:teamId', Value: params.teamId });
    }

    await this.client.send(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: this.userPoolId,
        Username: params.username,
        UserAttributes: userAttributes,
      }),
    );

    await this.client.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: this.userPoolId,
        Username: params.username,
        GroupName: params.role,
      }),
    );
  }
}
