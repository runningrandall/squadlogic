import {
  AdminAddUserToGroupCommand,
  AdminDeleteUserAttributesCommand,
  AdminDeleteUserCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminUpdateUserAttributesCommand,
  AdminUserGlobalSignOutCommand,
  ListUsersCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoIdentityAdapter } from '../cognito-identity-adapter.js';
import { trace } from '../../test-utils/trace.js';

describe('CognitoIdentityAdapter', () => {
  it('updates Cognito custom attributes and adds user to role group', async () => {
    const send = vi.fn().mockResolvedValue({});
    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, 'us-east-1_TestPool');

    await adapter.assignUserOrganization({
      username: 'Google_123456',
      organizationId: 'org-1',
      teamId: 'team-1',
      role: 'OrgAdmin',
    });

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminUpdateUserAttributesCommand);
    expect(send.mock.calls[0]?.[0].input).toEqual({
      UserPoolId: 'us-east-1_TestPool',
      Username: 'Google_123456',
      UserAttributes: [
        { Name: 'custom:organizationId', Value: 'org-1' },
        { Name: 'custom:teamId', Value: 'team-1' },
      ],
    });
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
    expect(send.mock.calls[1]?.[0].input).toEqual({
      UserPoolId: 'us-east-1_TestPool',
      Username: 'Google_123456',
      GroupName: 'OrgAdmin',
    });
  });

  it('omits custom:teamId when teamId is not provided', async () => {
    const send = vi.fn().mockResolvedValue({});
    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, 'us-east-1_TestPool');

    await adapter.assignUserOrganization({
      username: 'user-1',
      organizationId: 'org-1',
      role: 'RideLeader',
    });

    expect(send.mock.calls[0]?.[0].input.UserAttributes).toEqual([
      { Name: 'custom:organizationId', Value: 'org-1' },
    ]);
  });

  it('deletes stale custom:teamId and reconciles superseded Cognito groups when transitioning to multi-team/org-wide', async () => {
    trace("FR-020-AC-2");
    const send = vi
      .fn()
      .mockResolvedValueOnce({}) // AdminUpdateUserAttributesCommand
      .mockResolvedValueOnce({}) // AdminDeleteUserAttributesCommand
      .mockResolvedValueOnce({
        Groups: [
          { GroupName: 'RideLeader' },
          { GroupName: 'SuperAdmin' },
          { GroupName: undefined },
        ],
      }) // AdminListGroupsForUserCommand
      .mockResolvedValue({});

    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, 'us-east-1_TestPool');

    await adapter.assignUserOrganization({
      username: 'alex',
      organizationId: 'org-1',
      teamId: 'team-should-be-ignored',
      role: 'TeamManager',
      removeTeamIdAttribute: true,
      reconcileGroups: true,
    });

    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminUpdateUserAttributesCommand);
    expect(send.mock.calls[0]?.[0].input.UserAttributes).toEqual([
      { Name: 'custom:organizationId', Value: 'org-1' },
    ]);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminDeleteUserAttributesCommand);
    expect(send.mock.calls[1]?.[0].input).toEqual({
      UserPoolId: 'us-east-1_TestPool',
      Username: 'alex',
      UserAttributeNames: ['custom:teamId'],
    });
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(AdminListGroupsForUserCommand);
    expect(send.mock.calls[3]?.[0]).toBeInstanceOf(AdminRemoveUserFromGroupCommand);
    expect(send.mock.calls[3]?.[0].input).toMatchObject({ GroupName: 'RideLeader' });
    // SuperAdmin is never removed; TeamManager is added
    expect(send.mock.calls[4]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
    expect(send.mock.calls[4]?.[0].input).toMatchObject({ GroupName: 'TeamManager' });
    expect(send).toHaveBeenCalledTimes(5);
  });

  it('skips adding group when user is already in target role group during assignUserOrganization reconciliation', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({}) // AdminUpdateUserAttributesCommand
      .mockResolvedValueOnce({
        Groups: [{ GroupName: 'TeamAdmin' }],
      }); // AdminListGroupsForUserCommand

    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, 'us-east-1_TestPool');

    await adapter.assignUserOrganization({
      username: 'maya',
      organizationId: 'org-1',
      teamId: 'team-a',
      role: 'TeamAdmin',
      removeTeamIdAttribute: false,
      reconcileGroups: true,
    });

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminUpdateUserAttributesCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminListGroupsForUserCommand);
  });

  it('handles empty group list response during assignUserOrganization reconciliation', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({}) // AdminUpdateUserAttributesCommand
      .mockResolvedValueOnce({}) // AdminListGroupsForUserCommand (no Groups property)
      .mockResolvedValueOnce({}); // AdminAddUserToGroupCommand

    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, 'us-east-1_TestPool');

    await adapter.assignUserOrganization({
      username: 'new-user',
      organizationId: 'org-1',
      role: 'TeamUser',
      reconcileGroups: true,
    });

    expect(send).toHaveBeenCalledTimes(3);
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
  });

  it('no-ops cleanly when COGNITO_USER_POOL_ID is empty (local dev)', async () => {
    const send = vi.fn();
    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, '');

    await adapter.assignUserOrganization({
      username: 'dev-user',
      organizationId: 'org-1',
      role: 'OrgAdmin',
    });

    expect(send).not.toHaveBeenCalled();
  });

  it('constructs with default client and env userPoolId', async () => {
    const prev = process.env.COGNITO_USER_POOL_ID;
    delete process.env.COGNITO_USER_POOL_ID;
    try {
      const adapter = new CognitoIdentityAdapter();
      await expect(
        adapter.assignUserOrganization({
          username: 'dev-user',
          organizationId: 'org-1',
          role: 'OrgAdmin',
        }),
      ).resolves.toBeUndefined();
      await expect(
        adapter.reconcileUserGroups({
          username: 'dev-user',
          organizationId: 'org-1',
        }),
      ).resolves.toBeUndefined();
    } finally {
      if (prev !== undefined) process.env.COGNITO_USER_POOL_ID = prev;
    }
  });

  it('reconciles Cognito team groups and deletes custom:teamId when multi-team or revoked', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({
        Groups: [
          { GroupName: 'TeamAdmin' },
          { GroupName: 'OrgUser' },
          { GroupName: undefined },
        ],
      })
      .mockResolvedValue({});
    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, 'us-east-1_TestPool');

    await adapter.reconcileUserGroups({
      username: 'user-1',
      organizationId: 'org-1',
      role: 'RideLeader',
      removeTeamIdAttribute: true,
    });

    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminListGroupsForUserCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminRemoveUserFromGroupCommand);
    expect(send.mock.calls[1]?.[0].input).toMatchObject({ GroupName: 'TeamAdmin' });
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
    expect(send.mock.calls[2]?.[0].input).toMatchObject({ GroupName: 'RideLeader' });
    expect(send.mock.calls[3]?.[0]).toBeInstanceOf(AdminDeleteUserAttributesCommand);
    expect(send.mock.calls[3]?.[0].input).toMatchObject({
      UserAttributeNames: ['custom:teamId'],
    });
  });

  it('updates custom:teamId when single active team remains and handles empty group list', async () => {
    const send = vi.fn().mockResolvedValueOnce({}).mockResolvedValue({});
    const mockClient = { send } as unknown as CognitoIdentityProviderClient;
    const adapter = new CognitoIdentityAdapter(mockClient, 'us-east-1_TestPool');

    await adapter.reconcileUserGroups({
      username: 'user-2',
      organizationId: 'org-1',
      role: 'TeamManager',
      teamId: 'team-1',
      removeTeamIdAttribute: false,
    });

    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminListGroupsForUserCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(AdminUpdateUserAttributesCommand);
    expect(send.mock.calls[2]?.[0].input).toMatchObject({
      UserAttributes: [{ Name: 'custom:teamId', Value: 'team-1' }],
    });
  });

  it('listOrganizationUsers returns empty array when userPoolId is empty', async () => {
    const send = vi.fn();
    const adapter = new CognitoIdentityAdapter(
      { send } as unknown as CognitoIdentityProviderClient,
      '',
    );

    expect(await adapter.listOrganizationUsers('org-1')).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('listOrganizationUsers paginates, filters strictly by custom:organizationId, and resolves orgRole', async () => {
    trace("FR-024-AC-1");
    const send = vi
      .fn()
      // Page 1
      .mockResolvedValueOnce({
        Users: [
          {
            Username: 'u-admin',
            Enabled: true,
            Attributes: [
              { Name: 'sub', Value: 'sub-admin' },
              { Name: 'email', Value: 'Admin@Example.com' },
              { Name: 'custom:organizationId', Value: 'org-1' },
            ],
          },
          {
            Username: 'u-other-org',
            Enabled: true,
            Attributes: [
              { Name: 'sub', Value: 'sub-other' },
              { Name: 'email', Value: 'other@example.com' },
              { Name: 'custom:organizationId', Value: 'org-2' },
            ],
          },
          {
            // Missing Username -> skipped
            Enabled: true,
            Attributes: [{ Name: 'custom:organizationId', Value: 'org-1' }],
          },
        ],
        PaginationToken: 'page-2-token',
      })
      // AdminListGroupsForUser for u-admin
      .mockResolvedValueOnce({
        Groups: [
          { GroupName: 'OrgManager' },
          { GroupName: 'OrgAdmin' },
          { GroupName: undefined },
        ],
      })
      // Page 2
      .mockResolvedValueOnce({
        Users: [
          {
            Username: 'u-team-only',
            Attributes: [
              { Name: 'custom:organizationId', Value: 'org-1' },
            ],
          },
        ],
      })
      // AdminListGroupsForUser for u-team-only
      .mockResolvedValueOnce({
        Groups: [{ GroupName: 'TeamAdmin' }],
      });

    const adapter = new CognitoIdentityAdapter(
      { send } as unknown as CognitoIdentityProviderClient,
      'us-east-1_TestPool',
    );

    const users = await adapter.listOrganizationUsers('org-1');
    expect(users).toEqual([
      {
        userId: 'sub-admin',
        username: 'u-admin',
        email: 'admin@example.com',
        enabled: true,
        groups: ['OrgManager', 'OrgAdmin'],
        orgRole: 'OrgAdmin',
      },
      {
        userId: 'u-team-only',
        username: 'u-team-only',
        email: '',
        enabled: true,
        groups: ['TeamAdmin'],
        orgRole: null,
      },
    ]);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(ListUsersCommand);
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(ListUsersCommand);
    expect(send.mock.calls[2]?.[0].input).toMatchObject({
      PaginationToken: 'page-2-token',
    });
  });

  it('updateUserOrgRole no-ops cleanly when userPoolId is empty', async () => {
    const send = vi.fn();
    const adapter = new CognitoIdentityAdapter(
      { send } as unknown as CognitoIdentityProviderClient,
      '',
    );

    await adapter.updateUserOrgRole({
      username: 'u-1',
      orgRole: 'OrgManager',
      revokeSessions: true,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('updateUserOrgRole replaces org groups, adds fallbackTeamRole on revoke, and calls AdminUserGlobalSignOut', async () => {
    trace("FR-024-AC-2", "FR-024-AC-4");
    const send = vi
      .fn()
      .mockResolvedValueOnce({
        Groups: [
          { GroupName: 'OrgAdmin' },
          { GroupName: 'SuperAdmin' },
          { GroupName: undefined },
        ],
      })
      .mockResolvedValue({});

    const adapter = new CognitoIdentityAdapter(
      { send } as unknown as CognitoIdentityProviderClient,
      'us-east-1_TestPool',
    );

    await adapter.updateUserOrgRole({
      username: 'u-revoke',
      orgRole: null,
      fallbackTeamRole: 'TeamAdmin',
      revokeSessions: true,
    });

    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminListGroupsForUserCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminRemoveUserFromGroupCommand);
    expect(send.mock.calls[1]?.[0].input).toMatchObject({ GroupName: 'OrgAdmin' });
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
    expect(send.mock.calls[2]?.[0].input).toMatchObject({ GroupName: 'TeamAdmin' });
    expect(send.mock.calls[3]?.[0]).toBeInstanceOf(AdminUserGlobalSignOutCommand);
    expect(send.mock.calls[3]?.[0].input).toEqual({
      UserPoolId: 'us-east-1_TestPool',
      Username: 'u-revoke',
    });
  });

  it('updateUserOrgRole promotes org role without global sign-out and swallows sign-out failures', async () => {
    trace("FR-024-AC-4");
    const sendPromote = vi
      .fn()
      .mockResolvedValueOnce({ Groups: [{ GroupName: 'OrgUser' }] })
      .mockResolvedValue({});

    const promoteAdapter = new CognitoIdentityAdapter(
      { send: sendPromote } as unknown as CognitoIdentityProviderClient,
      'us-east-1_TestPool',
    );

    await promoteAdapter.updateUserOrgRole({
      username: 'u-promote',
      orgRole: 'OrgManager',
      revokeSessions: false,
    });

    expect(sendPromote).toHaveBeenCalledTimes(3);
    expect(sendPromote.mock.calls[1]?.[0]).toBeInstanceOf(AdminRemoveUserFromGroupCommand);
    expect(sendPromote.mock.calls[2]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
    expect(sendPromote.mock.calls[2]?.[0].input).toMatchObject({ GroupName: 'OrgManager' });

    // Demotion where AdminUserGlobalSignOut fails should log warning and still resolve
    const sendDemote = vi
      .fn()
      .mockResolvedValueOnce({ Groups: [{ GroupName: 'OrgManager' }] })
      .mockResolvedValueOnce({}) // remove OrgManager
      .mockResolvedValueOnce({}) // add OrgUser
      .mockRejectedValueOnce(new Error('Cognito throttling'));

    const demoteAdapter = new CognitoIdentityAdapter(
      { send: sendDemote } as unknown as CognitoIdentityProviderClient,
      'us-east-1_TestPool',
    );

    await expect(
      demoteAdapter.updateUserOrgRole({
        username: 'u-demote',
        orgRole: 'OrgUser',
        revokeSessions: true,
      }),
    ).resolves.toBeUndefined();
    expect(sendDemote.mock.calls[3]?.[0]).toBeInstanceOf(AdminUserGlobalSignOutCommand);
  });

  it('deleteUser no-ops cleanly when userPoolId is empty', async () => {
    const send = vi.fn();
    const adapter = new CognitoIdentityAdapter(
      { send } as unknown as CognitoIdentityProviderClient,
      '',
    );

    await adapter.deleteUser('u-delete');
    expect(send).not.toHaveBeenCalled();
  });

  it('deleteUser calls AdminUserGlobalSignOut followed by AdminDeleteUser and continues deletion if sign-out fails', async () => {
    trace("FR-025-AC-2");
    const send = vi.fn().mockResolvedValue({});
    const adapter = new CognitoIdentityAdapter(
      { send } as unknown as CognitoIdentityProviderClient,
      'us-east-1_TestPool',
    );

    await adapter.deleteUser('u-delete');

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminUserGlobalSignOutCommand);
    expect(send.mock.calls[0]?.[0].input).toEqual({
      UserPoolId: 'us-east-1_TestPool',
      Username: 'u-delete',
    });
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminDeleteUserCommand);
    expect(send.mock.calls[1]?.[0].input).toEqual({
      UserPoolId: 'us-east-1_TestPool',
      Username: 'u-delete',
    });

    // Global sign-out failure must not block AdminDeleteUser
    const sendWithSignOutError = vi
      .fn()
      .mockRejectedValueOnce(new Error('Sign-out failed'))
      .mockResolvedValueOnce({});
    const adapterWithError = new CognitoIdentityAdapter(
      { send: sendWithSignOutError } as unknown as CognitoIdentityProviderClient,
      'us-east-1_TestPool',
    );

    await expect(adapterWithError.deleteUser('u-delete-2')).resolves.toBeUndefined();
    expect(sendWithSignOutError).toHaveBeenCalledTimes(2);
    expect(sendWithSignOutError.mock.calls[0]?.[0]).toBeInstanceOf(AdminUserGlobalSignOutCommand);
    expect(sendWithSignOutError.mock.calls[1]?.[0]).toBeInstanceOf(AdminDeleteUserCommand);
    expect(sendWithSignOutError.mock.calls[1]?.[0].input).toEqual({
      UserPoolId: 'us-east-1_TestPool',
      Username: 'u-delete-2',
    });
  });

  it('reconciles Parent group as a managed team and role group without touching unmanaged groups', async () => {
    trace("FR-026-AC-1");
    const send = vi
      .fn()
      .mockResolvedValueOnce({
        Groups: [{ GroupName: 'Parent' }, { GroupName: 'SuperAdmin' }],
      })
      .mockResolvedValue({});

    const adapter = new CognitoIdentityAdapter(
      { send } as unknown as CognitoIdentityProviderClient,
      'us-east-1_TestPool',
    );

    await adapter.reconcileUserGroups({
      username: 'parent-user-1',
      organizationId: 'org-1',
      role: 'RideLeader',
      teamId: 'team-1',
    });

    expect(send.mock.calls[0]?.[0]).toBeInstanceOf(AdminListGroupsForUserCommand);
    expect(send.mock.calls[1]?.[0]).toBeInstanceOf(AdminRemoveUserFromGroupCommand);
    expect(send.mock.calls[1]?.[0].input).toMatchObject({ GroupName: 'Parent' });
    expect(send.mock.calls[2]?.[0]).toBeInstanceOf(AdminAddUserToGroupCommand);
    expect(send.mock.calls[2]?.[0].input).toMatchObject({ GroupName: 'RideLeader' });
    expect(send.mock.calls[3]?.[0]).toBeInstanceOf(AdminUpdateUserAttributesCommand);
  });
});
