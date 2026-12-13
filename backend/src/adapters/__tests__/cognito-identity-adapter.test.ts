import {
  AdminAddUserToGroupCommand,
  AdminDeleteUserAttributesCommand,
  AdminListGroupsForUserCommand,
  AdminRemoveUserFromGroupCommand,
  AdminUpdateUserAttributesCommand,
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
});
