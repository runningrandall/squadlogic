import type { ResourcesConfig } from 'aws-amplify';

const rawSignIn =
  process.env.NEXT_PUBLIC_REDIRECT_SIGN_IN ?? 'http://localhost:3000/auth/callback';
const rawSignOut =
  process.env.NEXT_PUBLIC_REDIRECT_SIGN_OUT ?? 'http://localhost:3000/login';

export const isGoogleAuthEnabled =
  process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === 'true';

export const amplifyConfig: ResourcesConfig = {
  Auth: {
    Cognito: {
      userPoolId: process.env.NEXT_PUBLIC_USER_POOL_ID ?? '',
      userPoolClientId: process.env.NEXT_PUBLIC_USER_POOL_CLIENT_ID ?? '',
      loginWith: {
        oauth: {
          domain: process.env.NEXT_PUBLIC_COGNITO_DOMAIN ?? '',
          scopes: ['openid', 'email', 'profile'] as const,
          redirectSignIn: [rawSignIn],
          redirectSignOut: [rawSignOut],
          responseType: 'code',
        },
      },
    },
  },
};
