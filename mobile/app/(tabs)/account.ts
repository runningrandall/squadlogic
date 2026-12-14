/**
 * Expo Router Account tab entry (`mobile/app/(tabs)/account.ts`).
 */

import {
  AccountScreenController,
  type AccountScreenControllerDeps,
} from '../../src/screens/account-screen.js';
import { MOBILE_LEGAL_LINKS } from '../../src/screens/auth-screen.js';

export const accountTabRoute = {
  id: 'account' as const,
  route: '/(tabs)/account' as const,
  title: 'Account',
  requiresFieldOps: false,
  legalLinks: MOBILE_LEGAL_LINKS,
  createController(deps: AccountScreenControllerDeps): AccountScreenController {
    return new AccountScreenController(deps);
  },
} as const;

export default accountTabRoute;
