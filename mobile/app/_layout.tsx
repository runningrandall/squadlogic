/**
 * Expo Router Root Layout (`mobile/app/_layout.tsx`).
 *
 * Wraps the entire app in `<SafeAreaProvider>` and `<MobileAppProvider>`,
 * syncs `<StatusBar>` to the resolved Uinta Pine & Sandstone Light/Dark theme,
 * and mounts the root `<Stack>` (`index`, `login`, `(tabs)`).
 */

import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { MobileAppProvider, useMobileApp } from '../src/state/mobile-app-context.js';

export {
  attachAuthorizedDeepLinkListener,
  createRootAuthController,
  createRootLayoutConfig,
  handleIncomingNotificationTap,
  resolveRootDeepLink,
  rootLayoutManifest,
} from '../src/navigation/route-manifests.js';

function RootNavigator() {
  const { theme } = useMobileApp();

  return (
    <>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.bg },
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="login" />
        <Stack.Screen name="(tabs)" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <MobileAppProvider>
        <RootNavigator />
      </MobileAppProvider>
    </SafeAreaProvider>
  );
}
