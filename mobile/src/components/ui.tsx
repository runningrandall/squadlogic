/**
 * SquadLogic "Uinta Pine & Sandstone" Reusable UI Primitives (`mobile/src/components/ui.tsx`).
 *
 * Strictly enforces:
 * - Canonical Light (`#F6F5F1` / `#FFFFFF`) & Dark (`#131615` / `#1C201E`) tokens
 * - >= 44pt minimum touch targets across standard controls
 * - >= 56pt primary targets when `gloved` is enabled for Trailhead & Lap Tapper
 */

import React from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useMobileApp } from '../state/mobile-app-context.js';

export interface ScreenContainerProps {
  children: React.ReactNode;
  scrollable?: boolean;
  edges?: Edge[];
  contentStyle?: StyleProp<ViewStyle>;
}

export function ScreenContainer({
  children,
  scrollable = false,
  edges = ['top', 'left', 'right'],
  contentStyle,
}: ScreenContainerProps) {
  const { theme } = useMobileApp();

  if (scrollable) {
    return (
      <SafeAreaView
        edges={edges}
        style={[styles.screenBase, { backgroundColor: theme.colors.bg }]}
      >
        <ScrollView
          style={styles.flexOne}
          contentContainerStyle={[styles.scrollContent, contentStyle]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      edges={edges}
      style={[styles.screenBase, { backgroundColor: theme.colors.bg }, contentStyle]}
    >
      {children}
    </SafeAreaView>
  );
}

export interface CardProps {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  subtle?: boolean;
}

export function Card({ children, style, subtle = false }: CardProps) {
  const { theme } = useMobileApp();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: subtle
            ? theme.colors.surfaceSubtle
            : theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.spacing.radius.lg,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export type BadgeTone =
  | 'pine'
  | 'sandstone'
  | 'success'
  | 'warning'
  | 'danger'
  | 'neutral';

export interface BadgeProps {
  label: string;
  tone?: BadgeTone;
  iconName?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
}

export function Badge({ label, tone = 'neutral', iconName, style }: BadgeProps) {
  const { theme } = useMobileApp();

  const palette = (() => {
    switch (tone) {
      case 'pine':
        return {
          bg: theme.colors.pineSoft,
          fg: theme.colors.pine,
          border: theme.colors.pine,
        };
      case 'sandstone':
        return {
          bg: theme.colors.sandstoneSoft,
          fg: theme.colors.sandstone,
          border: theme.colors.sandstone,
        };
      case 'success':
        return {
          bg: theme.isDark ? '#103526' : '#E7F6EE',
          fg: theme.colors.success,
          border: theme.colors.success,
        };
      case 'warning':
        return {
          bg: theme.isDark ? '#3B2C11' : '#FEF3C7',
          fg: theme.colors.warning,
          border: theme.colors.warning,
        };
      case 'danger':
        return {
          bg: theme.isDark ? '#3D1919' : '#FEE2E2',
          fg: theme.colors.danger,
          border: theme.colors.danger,
        };
      default:
        return {
          bg: theme.colors.surfaceSubtle,
          fg: theme.colors.inkMuted,
          border: theme.colors.border,
        };
    }
  })();

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: palette.bg,
          borderColor: palette.border,
        },
        style,
      ]}
    >
      {iconName ? (
        <Ionicons
          name={iconName}
          size={12}
          color={palette.fg}
          style={styles.badgeIcon}
        />
      ) : null}
      <Text style={[styles.badgeText, { color: palette.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export interface ActionButtonProps {
  label: string;
  onPress: () => void;
  gloved?: boolean;
  disabled?: boolean;
  iconName?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  testID?: string;
}

export function PrimaryButton({
  label,
  onPress,
  gloved = false,
  disabled = false,
  iconName,
  style,
  textStyle,
  testID,
}: ActionButtonProps) {
  const { theme } = useMobileApp();
  const minHeight = gloved
    ? theme.touchTargets.glovedAction
    : theme.touchTargets.minimum;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        {
          minHeight,
          backgroundColor: pressed ? theme.colors.pineHover : theme.colors.pine,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {iconName ? (
        <Ionicons
          name={iconName}
          size={gloved ? 20 : 18}
          color={theme.colors.onPine}
          style={styles.buttonIcon}
        />
      ) : null}
      <Text
        style={[
          styles.buttonText,
          gloved ? styles.buttonTextGloved : undefined,
          { color: theme.colors.onPine },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function SecondaryButton({
  label,
  onPress,
  gloved = false,
  disabled = false,
  iconName,
  style,
  textStyle,
  testID,
}: ActionButtonProps) {
  const { theme } = useMobileApp();
  const minHeight = gloved
    ? theme.touchTargets.glovedAction
    : theme.touchTargets.minimum;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        styles.secondaryButtonBorder,
        {
          minHeight,
          backgroundColor: pressed
            ? theme.colors.surfaceSubtle
            : theme.colors.surface,
          borderColor: theme.colors.borderStrong,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {iconName ? (
        <Ionicons
          name={iconName}
          size={gloved ? 20 : 18}
          color={theme.colors.ink}
          style={styles.buttonIcon}
        />
      ) : null}
      <Text
        style={[
          styles.buttonText,
          gloved ? styles.buttonTextGloved : undefined,
          { color: theme.colors.ink },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function DangerButton({
  label,
  onPress,
  gloved = false,
  disabled = false,
  iconName,
  style,
  textStyle,
  testID,
}: ActionButtonProps) {
  const { theme } = useMobileApp();
  const minHeight = gloved
    ? theme.touchTargets.glovedAction
    : theme.touchTargets.minimum;

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.buttonBase,
        {
          minHeight,
          backgroundColor: theme.colors.danger,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        style,
      ]}
    >
      {iconName ? (
        <Ionicons
          name={iconName}
          size={gloved ? 20 : 18}
          color={theme.colors.onDanger}
          style={styles.buttonIcon}
        />
      ) : null}
      <Text
        style={[
          styles.buttonText,
          gloved ? styles.buttonTextGloved : undefined,
          { color: theme.colors.onDanger },
          textStyle,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export interface SectionHeaderProps {
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

export function SectionHeader({
  title,
  subtitle,
  right,
  style,
}: SectionHeaderProps) {
  const { theme } = useMobileApp();
  return (
    <View style={[styles.sectionHeaderRow, style]}>
      <View style={styles.sectionHeaderTextCol}>
        <Text style={[styles.sectionTitle, { color: theme.colors.ink }]}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.sectionSubtitle, { color: theme.colors.inkMuted }]}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right ? <View style={styles.sectionRight}>{right}</View> : null}
    </View>
  );
}

export function OfflineBanner() {
  const {
    theme,
    isOfflineSimulated,
    pendingOutboxCount,
    lastSyncBanner,
    syncOutbox,
    setOfflineSimulated,
  } = useMobileApp();

  if (!isOfflineSimulated && pendingOutboxCount === 0 && !lastSyncBanner) {
    return null;
  }

  const isWarning = isOfflineSimulated || pendingOutboxCount > 0;
  const bgColor = isWarning ? theme.colors.sandstoneSoft : theme.colors.pineSoft;
  const borderColor = isWarning ? theme.colors.sandstone : theme.colors.pine;
  const fgColor = isWarning ? theme.colors.sandstone : theme.colors.pine;

  return (
    <View
      style={[
        styles.offlineBanner,
        {
          backgroundColor: bgColor,
          borderColor,
        },
      ]}
    >
      <View style={styles.offlineBannerTop}>
        <Ionicons
          name={isOfflineSimulated ? 'airplane' : pendingOutboxCount > 0 ? 'cloud-upload-outline' : 'checkmark-circle'}
          size={18}
          color={fgColor}
        />
        <View style={styles.offlineBannerTextCol}>
          <Text style={[styles.offlineBannerTitle, { color: fgColor }]}>
            {isOfflineSimulated
              ? 'Offline Canyon Mode Active'
              : pendingOutboxCount > 0
                ? `${pendingOutboxCount} ${pendingOutboxCount === 1 ? 'record' : 'records'} queued in Offline Outbox`
                : 'Synced'}
          </Text>
          <Text style={[styles.offlineBannerSub, { color: theme.colors.inkMuted }]}>
            {isOfflineSimulated
              ? `${pendingOutboxCount} queued locally · changes will replay when back online.`
              : pendingOutboxCount > 0
                ? 'Tap Sync Outbox to upload queued trailhead & lap splits.'
                : lastSyncBanner}
          </Text>
        </View>
      </View>

      {isOfflineSimulated || pendingOutboxCount > 0 ? (
        <View style={styles.offlineBannerActions}>
          {isOfflineSimulated ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setOfflineSimulated(false)}
              style={[
                styles.offlineMiniBtn,
                { borderColor: theme.colors.borderStrong, backgroundColor: theme.colors.surface },
              ]}
            >
              <Text style={[styles.offlineMiniBtnText, { color: theme.colors.ink }]}>
                Reconnect
              </Text>
            </Pressable>
          ) : null}
          {pendingOutboxCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void syncOutbox();
              }}
              style={[
                styles.offlineMiniBtn,
                {
                  borderColor: theme.colors.pine,
                  backgroundColor: theme.colors.pine,
                },
              ]}
            >
              <Text style={[styles.offlineMiniBtnText, { color: theme.colors.onPine }]}>
                Sync Outbox ({pendingOutboxCount})
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screenBase: {
    flex: 1,
  },
  flexOne: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 32,
    gap: 14,
  },
  card: {
    borderWidth: 1,
    padding: 16,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 9,
    paddingVertical: 3,
  },
  badgeIcon: {
    marginRight: 4,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  buttonBase: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  secondaryButtonBorder: {
    borderWidth: 1,
  },
  buttonIcon: {
    marginRight: 8,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  buttonTextGloved: {
    fontSize: 16,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionHeaderTextCol: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sectionSubtitle: {
    fontSize: 13,
    marginTop: 2,
    lineHeight: 18,
  },
  sectionRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  offlineBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  offlineBannerTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  offlineBannerTextCol: {
    flex: 1,
    gap: 2,
  },
  offlineBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  offlineBannerSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  offlineBannerActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  offlineMiniBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineMiniBtnText: {
    fontSize: 13,
    fontWeight: '700',
  },
});
