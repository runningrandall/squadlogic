/**
 * Expo Router login & onboarding screen entry (`mobile/app/login.ts`).
 */

import {
  AuthScreenController,
  MOBILE_LEGAL_LINKS,
  type AuthScreenControllerDeps,
} from '../src/screens/auth-screen.js';

export const loginRoute = {
  name: 'login',
  path: '/login',
  title: 'Sign in to SquadLogic',
  providers: ['SignInWithApple', 'Google'] as const,
  legalLinks: MOBILE_LEGAL_LINKS,
  createController(deps: AuthScreenControllerDeps): AuthScreenController {
    return new AuthScreenController(deps);
  },
} as const;

export default loginRoute;
