/**
 * Expo Router Role-Aware Bottom Tab Layout (`mobile/app/(tabs)/_layout.tsx`).
 *
 * Uses `getVisibleTabs(session.role)` and `isFieldOpsRole(session.role)` to
 * dynamically gate the `trailhead` and `lap-tapper` tabs via `href: null`
 * whenever the active role is not `RideLeader`+. Switching between Coach and
 * Parent in Account immediately shows or hides those two tabs in real time.
 */

import { Redirect, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { isFieldOpsRole } from '@squadlogic/shared';
import { getVisibleTabs } from '../../src/navigation/tabs.js';
import { useMobileApp } from '../../src/state/mobile-app-context.js';

export {
  createTabsLayoutConfig,
  tabsLayoutManifest,
} from '../../src/navigation/route-manifests.js';

export default function TabsLayout() {
  const { session, theme, channels, pendingOutboxCount } = useMobileApp();

  if (session.mode === 'signed_out') {
    return <Redirect href="/login" />;
  }

  const visibleTabIds = new Set(
    getVisibleTabs(session.role).map((tab) => tab.id),
  );
  const canAccessFieldOps =
    isFieldOpsRole(session.role) &&
    visibleTabIds.has('trailhead') &&
    visibleTabIds.has('lap-tapper');

  const totalUnreadChat = channels.reduce(
    (sum, c) => sum + (c.isMuted ? 0 : c.unreadCount),
    0,
  );

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.pine,
        tabBarInactiveTintColor: theme.colors.inkMuted,
        tabBarStyle: {
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
          borderTopWidth: 1,
          minHeight: 60,
          paddingTop: 6,
          paddingBottom: 6,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
        },
        tabBarBadgeStyle: {
          backgroundColor: theme.colors.sandstone,
          color: theme.colors.onSandstone,
          fontSize: 10,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="chat"
        options={{
          title: 'Chat',
          tabBarBadge: totalUnreadChat > 0 ? totalUnreadChat : undefined,
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="chatbubbles"
              size={size}
              color={typeof color === 'string' ? color : theme.colors.inkMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="schedule"
        options={{
          title: 'Schedule',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="calendar"
              size={size}
              color={typeof color === 'string' ? color : theme.colors.inkMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="trailhead"
        options={{
          title: 'Trailhead',
          href: canAccessFieldOps ? undefined : null,
          tabBarBadge:
            canAccessFieldOps && pendingOutboxCount > 0
              ? pendingOutboxCount
              : undefined,
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="trail-sign"
              size={size}
              color={typeof color === 'string' ? color : theme.colors.inkMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="lap-tapper"
        options={{
          title: 'Lap Tapper',
          href: canAccessFieldOps ? undefined : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="stopwatch"
              size={size}
              color={typeof color === 'string' ? color : theme.colors.inkMuted}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="account"
        options={{
          title: 'Account',
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              name="person-circle"
              size={size}
              color={typeof color === 'string' ? color : theme.colors.inkMuted}
            />
          ),
        }}
      />
    </Tabs>
  );
}
