import {
  AdminAddUserToGroupCommand,
  AdminUpdateUserAttributesCommand,
  type CognitoIdentityProviderClient,
} from '@aws-sdk/client-cognito-identity-provider';
import { CognitoIdentityAdapter } from '../cognito-identity-adapter.js';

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
    } finally {
      if (prev !== undefined) process.env.COGNITO_USER_POOL_ID = prev;
    }
  });
});
