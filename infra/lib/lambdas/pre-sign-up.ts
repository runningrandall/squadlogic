/**
 * Pre Sign-Up Lambda trigger for Amazon Cognito.
 *
 * When a user signs in via an external identity provider (e.g. Google or Sign in
 * with Apple) and a native Cognito user already exists with the same verified
 * email address, automatically links the external provider to the existing
 * Cognito user so they keep their organizationId, teamId, and Cognito role groups.
 */
import {
  AdminLinkProviderForUserCommand,
  AdminUpdateUserAttributesCommand,
  CognitoIdentityProviderClient,
  ListUsersCommand,
} from '@aws-sdk/client-cognito-identity-provider';

const cognitoClient = new CognitoIdentityProviderClient({});

const PROVIDER_NAME_MAP: Record<string, string> = {
  google: 'Google',
  facebook: 'Facebook',
  loginwithamazon: 'LoginWithAmazon',
  signinwithapple: 'SignInWithApple',
  apple: 'SignInWithApple',
};

export interface PreSignUpEvent {
  triggerSource: string;
  userPoolId: string;
  userName: string;
  request: {
    userAttributes: Record<string, string>;
  };
  response: {
    autoConfirmUser: boolean;
    autoVerifyEmail: boolean;
    autoVerifyPhone: boolean;
  };
  [key: string]: unknown;
}

function parseExternalUserName(userName: string): {
  providerName: string;
  providerUserId: string;
} | null {
  const sepIndex = userName.indexOf('_');
  if (sepIndex <= 0 || sepIndex === userName.length - 1) {
    return null;
  }
  const rawProvider = userName.slice(0, sepIndex);
  const providerUserId = userName.slice(sepIndex + 1);
  const providerName =
    PROVIDER_NAME_MAP[rawProvider.toLowerCase()] ?? rawProvider;
  return { providerName, providerUserId };
}

export const handler = async (
  event: PreSignUpEvent,
): Promise<PreSignUpEvent> => {
  if (event.triggerSource !== 'PreSignUp_ExternalProvider') {
    return event;
  }

  if (event.request.userAttributes?.email_verified === 'false') {
    return event;
  }

  const email = event.request.userAttributes?.email?.trim().toLowerCase();
  if (!email) {
    return event;
  }

  const parsed = parseExternalUserName(event.userName);
  if (!parsed) {
    return event;
  }

  const escapedEmail = email.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const listRes = await cognitoClient.send(
    new ListUsersCommand({
      UserPoolId: event.userPoolId,
      Filter: `email = "${escapedEmail}"`,
      Limit: 10,
    }),
  );

  // Prefer linking to an existing native Cognito user (not another external provider)
  const existingNativeUser = (listRes.Users ?? []).find(
    (u) => u.Username && u.UserStatus !== 'EXTERNAL_PROVIDER',
  );

  if (existingNativeUser?.Username) {
    await cognitoClient.send(
      new AdminLinkProviderForUserCommand({
        UserPoolId: event.userPoolId,
        DestinationUser: {
          ProviderName: 'Cognito',
          ProviderAttributeValue: existingNativeUser.Username,
        },
        SourceUser: {
          ProviderName: parsed.providerName,
          ProviderAttributeName: 'Cognito_Subject',
          ProviderAttributeValue: parsed.providerUserId,
        },
      }),
    );

    const isEmailVerified = existingNativeUser.Attributes?.some(
      (a) => a.Name === 'email_verified' && a.Value === 'true',
    );
    if (!isEmailVerified) {
      await cognitoClient.send(
        new AdminUpdateUserAttributesCommand({
          UserPoolId: event.userPoolId,
          Username: existingNativeUser.Username,
          UserAttributes: [{ Name: 'email_verified', Value: 'true' }],
        }),
      );
    }
  }

  return event;
};
