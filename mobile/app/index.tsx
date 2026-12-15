/**
 * Expo Router entry redirect (`mobile/app/index.tsx`).
 *
 * Routes authenticated/demo sessions directly to `/(tabs)/chat` and
 * unauthenticated sessions to `/login`.
 */

import { Redirect } from 'expo-router';
import { useMobileApp } from '../src/state/mobile-app-context.js';

export default function IndexRoute() {
  const { session } = useMobileApp();

  if (session.mode === 'signed_out') {
    return <Redirect href="/login" />;
  }

  return <Redirect href="/(tabs)/chat" />;
}
