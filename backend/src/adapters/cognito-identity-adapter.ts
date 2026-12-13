import {
  AdminAddUserToGroupCommand,
  AdminDeleteUserAttributesCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { STAFF_TEAM_ROLES } from '../domain/auth.js';
import type {
  AssignUserOrganizationParams,
  IdentityProviderPort,
  ReconcileUserGroupsParams,
} from '../ports/identity-provider.js';

const MANAGED_TEAM_GROUPS: ReadonlySet<string> = new Set([
  ...STAFF_TEAM_ROLES,
  'Athlete',
]);

const MANAGED_ROLE_GROUPS: ReadonlySet<string> = new Set([
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  ...STAFF_TEAM_ROLES,
  'Athlete',
]);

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

    if (params.teamId && !params.removeTeamIdAttribute) {
      userAttributes.push({ Name: 'custom:teamId', Value: params.teamId });
    }

    await this.client.send(
      new AdminUpdateUserAttributesCommand({
        UserPoolId: this.userPoolId,
        Username: params.username,
        UserAttributes: userAttributes,
      }),
    );

    if (params.removeTeamIdAttribute) {
      await this.client.send(
        new AdminDeleteUserAttributesCommand({
          UserPoolId: this.userPoolId,
          Username: params.username,
          UserAttributeNames: ['custom:teamId'],
        }),
      );
    }

    if (params.reconcileGroups) {
      const listed = await this.client.send(
        new AdminListGroupsForUserCommand({
          UserPoolId: this.userPoolId,
          Username: params.username,
        }),
      );

      const currentGroups = (listed.Groups ?? [])
        .map((g) => g.GroupName)
        .filter((name): name is string => Boolean(name));

      for (const groupName of currentGroups) {
        if (MANAGED_ROLE_GROUPS.has(groupName) && groupName !== params.role) {
          await this.client.send(
            new AdminRemoveUserFromGroupCommand({
              UserPoolId: this.userPoolId,
              Username: params.username,
              GroupName: groupName,
            }),
          );
        }
      }

      if (!currentGroups.includes(params.role)) {
        await this.client.send(
          new AdminAddUserToGroupCommand({
            UserPoolId: this.userPoolId,
            Username: params.username,
            GroupName: params.role,
          }),
        );
      }
      return;
    }

    await this.client.send(
      new AdminAddUserToGroupCommand({
        UserPoolId: this.userPoolId,
        Username: params.username,
        GroupName: params.role,
      }),
    );
  }

  async reconcileUserGroups(params: ReconcileUserGroupsParams): Promise<void> {
    if (!this.userPoolId) {
      return;
    }

    const listed = await this.client.send(
      new AdminListGroupsForUserCommand({
        UserPoolId: this.userPoolId,
        Username: params.username,
      }),
    );

    const currentGroups = (listed.Groups ?? [])
      .map((g) => g.GroupName)
      .filter((name): name is string => Boolean(name));

    for (const groupName of currentGroups) {
      if (MANAGED_TEAM_GROUPS.has(groupName) && groupName !== params.role) {
        await this.client.send(
          new AdminRemoveUserFromGroupCommand({
            UserPoolId: this.userPoolId,
            Username: params.username,
            GroupName: groupName,
          }),
        );
      }
    }

    if (params.role && !currentGroups.includes(params.role)) {
      await this.client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: this.userPoolId,
          Username: params.username,
          GroupName: params.role,
        }),
      );
    }

    if (params.removeTeamIdAttribute) {
      await this.client.send(
        new AdminDeleteUserAttributesCommand({
          UserPoolId: this.userPoolId,
          Username: params.username,
          UserAttributeNames: ['custom:teamId'],
        }),
      );
    } else if (params.teamId) {
      await this.client.send(
        new AdminUpdateUserAttributesCommand({
          UserPoolId: this.userPoolId,
          Username: params.username,
          UserAttributes: [{ Name: 'custom:teamId', Value: params.teamId }],
        }),
      );
    }
  }
}
