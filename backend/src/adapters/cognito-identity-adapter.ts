import {
  AdminAddUserToGroupCommand,
  AdminDeleteUserAttributesCommand,
  AdminDeleteUserCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminUpdateUserAttributesCommand,
  AdminUserGlobalSignOutCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { STAFF_TEAM_ROLES } from '../domain/auth.js';
import {
  INVITABLE_ORG_ROLES,
  type InvitableOrgRole,
} from '../domain/invitation.js';
import { logger } from '../lib/logger.js';
import type {
  AssignUserOrganizationParams,
  CognitoOrgUser,
  IdentityProviderPort,
  ReconcileUserGroupsParams,
  UpdateUserOrgRoleParams,
} from '../ports/identity-provider.js';

const MANAGED_ORG_GROUPS: ReadonlySet<string> = new Set(INVITABLE_ORG_ROLES);

function resolveInvitableOrgRole(groups: string[]): InvitableOrgRole | null {
  for (const role of INVITABLE_ORG_ROLES) {
    if (groups.includes(role)) {
      return role;
    }
  }
  return null;
}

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

  async listOrganizationUsers(organizationId: string): Promise<CognitoOrgUser[]> {
    if (!this.userPoolId) {
      return [];
    }

    const users: CognitoOrgUser[] = [];
    let paginationToken: string | undefined;

    do {
      const response = await this.client.send(
        new ListUsersCommand({
          UserPoolId: this.userPoolId,
          PaginationToken: paginationToken,
        }),
      );

      for (const user of response.Users ?? []) {
        const username = user.Username;
        if (!username) {
          continue;
        }

        const attrs = new Map<string, string>();
        for (const attr of user.Attributes ?? []) {
          if (attr.Name && attr.Value !== undefined) {
            attrs.set(attr.Name, attr.Value);
          }
        }

        if (attrs.get('custom:organizationId') !== organizationId) {
          continue;
        }

        const listed = await this.client.send(
          new AdminListGroupsForUserCommand({
            UserPoolId: this.userPoolId,
            Username: username,
          }),
        );

        const groups = (listed.Groups ?? [])
          .map((g) => g.GroupName)
          .filter((name): name is string => Boolean(name));

        users.push({
          userId: attrs.get('sub') ?? username,
          username,
          email: (attrs.get('email') ?? '').trim().toLowerCase(),
          enabled: user.Enabled ?? true,
          groups,
          orgRole: resolveInvitableOrgRole(groups),
        });
      }

      paginationToken = response.PaginationToken;
    } while (paginationToken);

    return users;
  }

  async updateUserOrgRole(params: UpdateUserOrgRoleParams): Promise<void> {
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
      if (MANAGED_ORG_GROUPS.has(groupName) && groupName !== params.orgRole) {
        await this.client.send(
          new AdminRemoveUserFromGroupCommand({
            UserPoolId: this.userPoolId,
            Username: params.username,
            GroupName: groupName,
          }),
        );
      }
    }

    if (params.orgRole !== null && !currentGroups.includes(params.orgRole)) {
      await this.client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: this.userPoolId,
          Username: params.username,
          GroupName: params.orgRole,
        }),
      );
    }

    if (
      params.orgRole === null &&
      params.fallbackTeamRole &&
      !currentGroups.includes(params.fallbackTeamRole)
    ) {
      await this.client.send(
        new AdminAddUserToGroupCommand({
          UserPoolId: this.userPoolId,
          Username: params.username,
          GroupName: params.fallbackTeamRole,
        }),
      );
    }

    if (params.revokeSessions) {
      try {
        await this.client.send(
          new AdminUserGlobalSignOutCommand({
            UserPoolId: this.userPoolId,
            Username: params.username,
          }),
        );
      } catch (error) {
        logger.warn('Failed to revoke Cognito user sessions via AdminUserGlobalSignOut', {
          username: params.username,
          error,
        });
      }
    }
  }

  async deleteUser(username: string): Promise<void> {
    if (!this.userPoolId) {
      return;
    }

    try {
      await this.client.send(
        new AdminUserGlobalSignOutCommand({
          UserPoolId: this.userPoolId,
          Username: username,
        }),
      );
    } catch (error) {
      logger.warn('Failed to revoke Cognito user sessions before deletion via AdminUserGlobalSignOut', {
        username,
        error,
      });
    }

    await this.client.send(
      new AdminDeleteUserCommand({
        UserPoolId: this.userPoolId,
        Username: username,
      }),
    );
  }
}
