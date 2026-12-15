/**
 * Expo Router Account, Demo Role Switcher, Theme, Notifications & Account Deletion Screen
 * (`mobile/app/(tabs)/account.tsx`).
 *
 * Implements:
 * - Profile header with active role badge, team name, and Demo Mode indicator
 * - Interactive Demo Role Switcher (`RideLeader`, `TeamAdmin`, `Parent`, `Athlete`)
 *   that live-updates bottom tab visibility and re-locks `BiometricMedicalGate`
 * - Appearance Switcher (`System` | `Light` | `Dark`) flipping Uinta Pine & Sandstone theme
 * - Push Notification Preferences toggles
 * - Legal & Privacy Links (`/privacy`, `/terms`)
 * - Sign Out and Apple Guideline 5.1.1(v) permanent Delete Account modal requiring `DELETE`
 */

import { useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  isFieldOpsRole,
  type ThemePreference,
  type UserRole,
} from '@squadlogic/shared';
import {
  Badge,
  Card,
  DangerButton,
  OfflineBanner,
  ScreenContainer,
  SecondaryButton,
  SectionHeader,
} from '../../src/components/ui.js';
import { MOBILE_LEGAL_LINKS } from '../../src/screens/auth-screen.js';
import type { DemoNotificationPreferences } from '../../src/state/demo-data.js';
import { useMobileApp } from '../../src/state/mobile-app-context.js';

export { accountTabRoute } from '../../src/navigation/route-manifests.js';

const DEMO_SWITCH_ROLES: readonly {
  readonly role: UserRole;
  readonly caption: string;
}[] = [
  { role: 'RideLeader', caption: '5 tabs · Field Ops' },
  { role: 'TeamAdmin', caption: '5 tabs · Admin' },
  { role: 'Parent', caption: '3 tabs · Family' },
  { role: 'Athlete', caption: '3 tabs · 13+ Youth' },
] as const;

const THEME_OPTIONS: readonly {
  readonly pref: ThemePreference;
  readonly label: string;
  readonly icon: keyof typeof Ionicons.glyphMap;
}[] = [
  { pref: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { pref: 'light', label: 'Light', icon: 'sunny-outline' },
  { pref: 'dark', label: 'Dark', icon: 'moon-outline' },
] as const;

const NOTIFICATION_TOGGLES: readonly {
  readonly key: keyof DemoNotificationPreferences;
  readonly label: string;
  readonly description: string;
}[] = [
  {
    key: 'announcements',
    label: 'Announcements',
    description: 'Urgent coach broadcasts and TrailSync trailhead notices',
  },
  {
    key: 'chatMessages',
    label: 'Chat Messages',
    description: 'New messages in team channels and SafeSport threads',
  },
  {
    key: 'mentions',
    label: 'Mentions & Replies',
    description: 'Direct @mentions and threaded replies to your posts',
  },
  {
    key: 'practiceWeatherAlerts',
    label: 'Practice & Weather Alerts',
    description: 'Lightning, mud-closure, and trailhead reroute alerts',
  },
  {
    key: 'raceDayUpdates',
    label: 'Race Day Updates',
    description: 'NICA wave call-ups, pit zone notes, and split summaries',
  },
] as const;

export default function AccountScreen() {
  const {
    session,
    theme,
    themePreference,
    setThemePreference,
    switchDemoRole,
    notificationPreferences,
    updateNotificationPreference,
    signOut,
    deleteDemoAccount,
  } = useMobileApp();

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const openLegalUrl = (url: string) => {
    void Linking.openURL(url).catch(() => {
      // Ignore link failures on restricted simulators
    });
  };

  const handleConfirmDelete = async () => {
    const result = await deleteDemoAccount(deleteConfirmText);
    if (!result.ok) {
      setDeleteError(result.error ?? 'Type DELETE to confirm.');
      return;
    }
    setDeleteError(null);
    setDeleteConfirmText('');
    setShowDeleteModal(false);
  };

  return (
    <ScreenContainer scrollable>
      <SectionHeader
        title="Account"
        subtitle="Profile, role preview, appearance & privacy controls"
      />

      <OfflineBanner />

      {/* Profile Header Card */}
      <Card style={styles.profileCard}>
        <View style={styles.profileRow}>
          <View
            style={[
              styles.avatarCircle,
              { backgroundColor: theme.colors.pineSoft, borderColor: theme.colors.pine },
            ]}
          >
            <Ionicons name="person" size={26} color={theme.colors.pine} />
          </View>
          <View style={styles.profileInfoCol}>
            <Text style={[styles.profileName, { color: theme.colors.ink }]}>
              {session.userName}
            </Text>
            <Text
              style={[styles.profileEmail, { color: theme.colors.inkMuted }]}
            >
              {session.email}
            </Text>
            <Text style={[styles.profileTeam, { color: theme.colors.pine }]}>
              {session.teamName}
            </Text>
          </View>
        </View>
        <View style={styles.profileBadgesRow}>
          <Badge
            label={session.role}
            tone={isFieldOpsRole(session.role) ? 'pine' : 'neutral'}
            iconName="id-card-outline"
          />
          {session.mode === 'demo' ? (
            <Badge
              label="Demo Mode Active"
              tone="sandstone"
              iconName="flask-outline"
            />
          ) : null}
          <Badge
            label={
              isFieldOpsRole(session.role)
                ? '5 Tabs Visible'
                : '3 Tabs Visible (Role-Gated)'
            }
            tone="neutral"
          />
        </View>
      </Card>

      {/* Interactive Demo Role Switcher */}
      {session.mode === 'demo' ? (
        <Card style={styles.sectionCard}>
          <Text style={[styles.cardTitle, { color: theme.colors.ink }]}>
            Demo Role Switcher
          </Text>
          <Text style={[styles.cardSub, { color: theme.colors.inkMuted }]}>
            Tap a role to immediately test bottom-tab gating (Trailhead & Lap
            Tapper appear only for RideLeader+) and biometric re-lock.
          </Text>
          <View style={styles.roleGrid}>
            {DEMO_SWITCH_ROLES.map((item) => {
              const active = session.role === item.role;
              return (
                <Pressable
                  key={item.role}
                  accessibilityRole="button"
                  onPress={() => switchDemoRole(item.role)}
                  style={[
                    styles.roleTile,
                    {
                      backgroundColor: active
                        ? theme.colors.pine
                        : theme.colors.surfaceSubtle,
                      borderColor: active
                        ? theme.colors.pine
                        : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.roleTileTitle,
                      {
                        color: active ? theme.colors.onPine : theme.colors.ink,
                      },
                    ]}
                  >
                    {item.role}
                  </Text>
                  <Text
                    style={[
                      styles.roleTileCaption,
                      {
                        color: active
                          ? theme.colors.onPine
                          : theme.colors.inkMuted,
                      },
                    ]}
                  >
                    {item.caption}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </Card>
      ) : null}

      {/* Appearance Switcher */}
      <Card style={styles.sectionCard}>
        <Text style={[styles.cardTitle, { color: theme.colors.ink }]}>
          Appearance
        </Text>
        <Text style={[styles.cardSub, { color: theme.colors.inkMuted }]}>
          Switch Uinta Pine & Sandstone Light/Dark palette immediately.
        </Text>
        <View style={styles.themeRow}>
          {THEME_OPTIONS.map((opt) => {
            const active = themePreference === opt.pref;
            return (
              <Pressable
                key={opt.pref}
                accessibilityRole="button"
                onPress={() => setThemePreference(opt.pref)}
                style={[
                  styles.themePill,
                  {
                    backgroundColor: active
                      ? theme.colors.pine
                      : theme.colors.surfaceSubtle,
                    borderColor: active
                      ? theme.colors.pine
                      : theme.colors.border,
                  },
                ]}
              >
                <Ionicons
                  name={opt.icon}
                  size={16}
                  color={active ? theme.colors.onPine : theme.colors.ink}
                />
                <Text
                  style={[
                    styles.themePillText,
                    { color: active ? theme.colors.onPine : theme.colors.ink },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </Card>

      {/* Push Notification Preferences */}
      <Card style={styles.sectionCard}>
        <Text style={[styles.cardTitle, { color: theme.colors.ink }]}>
          Push Notification Preferences
        </Text>
        <View style={styles.togglesList}>
          {NOTIFICATION_TOGGLES.map((item, idx) => (
            <View
              key={item.key}
              style={[
                styles.toggleRow,
                idx < NOTIFICATION_TOGGLES.length - 1
                  ? {
                      borderBottomWidth: 1,
                      borderBottomColor: theme.colors.border,
                    }
                  : undefined,
              ]}
            >
              <View style={styles.toggleTextCol}>
                <Text style={[styles.toggleTitle, { color: theme.colors.ink }]}>
                  {item.label}
                </Text>
                <Text
                  style={[styles.toggleDesc, { color: theme.colors.inkMuted }]}
                >
                  {item.description}
                </Text>
              </View>
              <Switch
                value={notificationPreferences[item.key]}
                onValueChange={(next) =>
                  updateNotificationPreference(item.key, next)
                }
                trackColor={{
                  false: theme.colors.borderStrong,
                  true: theme.colors.pine,
                }}
                thumbColor="#FFFFFF"
              />
            </View>
          ))}
        </View>
      </Card>

      {/* Legal & Privacy Links */}
      <Card style={styles.sectionCard}>
        <Text style={[styles.cardTitle, { color: theme.colors.ink }]}>
          Legal & Privacy
        </Text>
        <Pressable
          accessibilityRole="link"
          onPress={() => openLegalUrl(MOBILE_LEGAL_LINKS.privacyPolicyUrl)}
          style={[
            styles.legalRow,
            { borderBottomWidth: 1, borderBottomColor: theme.colors.border },
          ]}
        >
          <Ionicons
            name="shield-checkmark-outline"
            size={18}
            color={theme.colors.pine}
          />
          <Text style={[styles.legalRowText, { color: theme.colors.ink }]}>
            Privacy Policy
          </Text>
          <Ionicons
            name="open-outline"
            size={16}
            color={theme.colors.inkMuted}
          />
        </Pressable>
        <Pressable
          accessibilityRole="link"
          onPress={() => openLegalUrl(MOBILE_LEGAL_LINKS.termsOfServiceUrl)}
          style={styles.legalRow}
        >
          <Ionicons
            name="document-text-outline"
            size={18}
            color={theme.colors.pine}
          />
          <Text style={[styles.legalRowText, { color: theme.colors.ink }]}>
            Terms of Service
          </Text>
          <Ionicons
            name="open-outline"
            size={16}
            color={theme.colors.inkMuted}
          />
        </Pressable>
      </Card>

      {/* Sign Out & Danger Zone (Apple Guideline 5.1.1(v)) */}
      <Card style={styles.sectionCard}>
        <SecondaryButton
          label="Sign Out"
          iconName="log-out-outline"
          onPress={() => {
            void signOut();
          }}
        />
      </Card>

      <Card
        style={[
          styles.sectionCard,
          { borderColor: theme.colors.danger },
        ]}
      >
        <Badge
          label="Danger Zone · Apple Guideline 5.1.1(v)"
          tone="danger"
          iconName="warning-outline"
        />
        <Text style={[styles.cardTitle, { color: theme.colors.danger }]}>
          Delete Account
        </Text>
        <Text style={[styles.cardSub, { color: theme.colors.inkMuted }]}>
          Permanently deletes your SquadLogic account, unregisters push devices,
          wipes offline SQLite trailhead caches, and signs you out immediately.
        </Text>
        <DangerButton
          label="Delete My Account"
          iconName="trash-outline"
          onPress={() => {
            setDeleteConfirmText('');
            setDeleteError(null);
            setShowDeleteModal(true);
          }}
        />
      </Card>

      {/* Delete Account Confirmation Modal */}
      <Modal
        visible={showDeleteModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowDeleteModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <Badge
              label="Permanent Action"
              tone="danger"
              iconName="alert-circle"
            />
            <Text style={[styles.modalTitle, { color: theme.colors.ink }]}>
              Confirm Account Deletion
            </Text>
            <Text style={[styles.modalBody, { color: theme.colors.inkMuted }]}>
              This will wipe all cached offline packs and sign you out. Type{' '}
              <Text style={{ fontWeight: '800', color: theme.colors.danger }}>
                DELETE
              </Text>{' '}
              below to confirm.
            </Text>

            <TextInput
              value={deleteConfirmText}
              onChangeText={(text) => {
                setDeleteConfirmText(text);
                if (deleteError) setDeleteError(null);
              }}
              placeholder="Type DELETE"
              placeholderTextColor={theme.colors.inkMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              style={[
                styles.confirmInput,
                {
                  color: theme.colors.ink,
                  backgroundColor: theme.colors.bg,
                  borderColor: deleteError
                    ? theme.colors.danger
                    : theme.colors.borderStrong,
                },
              ]}
            />

            {deleteError ? (
              <Text
                style={[styles.errorText, { color: theme.colors.danger }]}
              >
                {deleteError}
              </Text>
            ) : null}

            <View style={styles.modalButtonsRow}>
              <SecondaryButton
                label="Cancel"
                onPress={() => setShowDeleteModal(false)}
                style={styles.flexOne}
              />
              <DangerButton
                label="Confirm Delete"
                iconName="trash"
                onPress={() => {
                  void handleConfirmDelete();
                }}
                style={styles.flexOne}
              />
            </View>
          </Card>
        </View>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  profileCard: {
    gap: 12,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileInfoCol: {
    flex: 1,
    gap: 2,
  },
  profileName: {
    fontSize: 19,
    fontWeight: '800',
  },
  profileEmail: {
    fontSize: 13,
  },
  profileTeam: {
    fontSize: 13,
    fontWeight: '700',
  },
  profileBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sectionCard: {
    gap: 10,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 19,
  },
  roleGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  roleTile: {
    width: '48.2%',
    minHeight: 56,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
    gap: 2,
  },
  roleTileTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  roleTileCaption: {
    fontSize: 11,
    fontWeight: '600',
  },
  themeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  themePill: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  themePillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  togglesList: {
    gap: 2,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  },
  toggleTextCol: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  toggleDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  legalRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
  },
  legalRowText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    justifyContent: 'center',
    padding: 16,
  },
  modalCard: {
    gap: 12,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  modalBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  confirmInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
