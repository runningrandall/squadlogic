/**
 * Expo Router Trailhead Check-In & Biometric Medical Cards Screen
 * (`mobile/app/(tabs)/trailhead.tsx`).
 *
 * Implements FR-030-AC-3 & FR-030-AC-4:
 * - Strictly role-gated to `RideLeader`+ (`isFieldOpsRole`)
 * - Interactive Offline / Airplane Mode toggle + OfflineStoreEngine outbox sync bar
 * - Gloved-friendly (>= 56pt) rider attendance check-in / check-out / not-here controls
 * - Biometric / Face ID protected Medical & Allergy Card drawer/modal wired directly
 *   to `BiometricMedicalGate` + `createExpoBiometricProvider` (with Simulator/Web
 *   fallback, manual Lock button, and automatic AppState background relock)
 */

import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { isFieldOpsRole } from '@squadlogic/shared';
import {
  Badge,
  Card,
  OfflineBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
  SectionHeader,
} from '../../src/components/ui.js';
import {
  type DemoRiderMedicalCard,
  type DemoYouthRider,
  type TrailheadAttendanceStatus,
} from '../../src/state/demo-data.js';
import { useMobileApp } from '../../src/state/mobile-app-context.js';

export { trailheadTabRoute } from '../../src/navigation/route-manifests.js';

export default function TrailheadScreen() {
  const router = useRouter();
  const {
    session,
    theme,
    riders,
    isOfflineSimulated,
    pendingOutboxCount,
    setOfflineSimulated,
    updateRiderAttendance,
    isMedicalUnlocked,
    biometricNotice,
    unlockMedicalCards,
    lockMedicalCards,
    readRiderMedicalCard,
  } = useMobileApp();

  const [activeMedicalRider, setActiveMedicalRider] =
    useState<DemoYouthRider | null>(null);
  const [revealedCard, setRevealedCard] = useState<DemoRiderMedicalCard | null>(
    null,
  );

  const canAccess = isFieldOpsRole(session.role);

  const attendanceSummary = useMemo(() => {
    const checkedIn = riders.filter((r) => r.attendance === 'checked_in').length;
    const checkedOut = riders.filter((r) => r.attendance === 'checked_out').length;
    const absent = riders.filter((r) => r.attendance === 'absent').length;
    return { checkedIn, checkedOut, absent };
  }, [riders]);

  if (!canAccess) {
    return (
      <ScreenContainer scrollable>
        <Card style={styles.gateCard}>
          <Badge label="Field Ops Restricted" tone="sandstone" iconName="lock-closed" />
          <Text style={[styles.gateTitle, { color: theme.colors.ink }]}>
            Trailhead Check-In Requires RideLeader+
          </Text>
          <Text style={[styles.gateBody, { color: theme.colors.inkMuted }]}>
            Your active role ({session.role}) does not have access to Trailhead
            attendance or cached youth medical cards.
          </Text>
          <PrimaryButton
            label="Return to Schedule"
            iconName="calendar-outline"
            onPress={() => router.replace('/(tabs)/schedule')}
          />
        </Card>
      </ScreenContainer>
    );
  }

  const handleOpenMedicalDrawer = async (rider: DemoYouthRider) => {
    setActiveMedicalRider(rider);
    if (isMedicalUnlocked) {
      const card = await readRiderMedicalCard(rider.athleteId);
      setRevealedCard(card);
    } else {
      setRevealedCard(null);
    }
  };

  const handleBiometricUnlock = async (simulatedFallback = false) => {
    const unlocked = await unlockMedicalCards({
      allowSimulatedFallback: simulatedFallback,
    });
    if (unlocked && activeMedicalRider) {
      const card = await readRiderMedicalCard(activeMedicalRider.athleteId);
      setRevealedCard(card);
    }
  };

  const handleLockMedical = () => {
    lockMedicalCards();
    setRevealedCard(null);
  };

  return (
    <ScreenContainer scrollable>
      <SectionHeader
        title="Trailhead Check-In"
        subtitle="Corner Canyon Practice · Gloved 56pt Targets"
        right={
          <Badge
            label={isMedicalUnlocked ? 'Medical Unlocked' : 'Face ID Locked'}
            tone={isMedicalUnlocked ? 'success' : 'sandstone'}
            iconName={isMedicalUnlocked ? 'lock-open-outline' : 'lock-closed-outline'}
          />
        }
      />

      {/* Offline / Airplane Mode Simulation Control */}
      <Card style={styles.offlineToggleCard}>
        <View style={styles.offlineToggleRow}>
          <View style={styles.offlineToggleTextCol}>
            <View style={styles.offlineLabelRow}>
              <Ionicons
                name={isOfflineSimulated ? 'airplane' : 'wifi'}
                size={18}
                color={
                  isOfflineSimulated
                    ? theme.colors.sandstone
                    : theme.colors.pine
                }
              />
              <Text
                style={[styles.offlineToggleTitle, { color: theme.colors.ink }]}
              >
                Simulate Offline / Airplane Mode
              </Text>
            </View>
            <Text
              style={[styles.offlineToggleSub, { color: theme.colors.inkMuted }]}
            >
              {isOfflineSimulated
                ? `Canyon offline mode ON · ${pendingOutboxCount} queued in outbox.`
                : 'Toggle ON to test offline check-in queueing & outbox replay.'}
            </Text>
          </View>
          <Switch
            value={isOfflineSimulated}
            onValueChange={setOfflineSimulated}
            trackColor={{
              false: theme.colors.borderStrong,
              true: theme.colors.sandstone,
            }}
            thumbColor="#FFFFFF"
          />
        </View>
      </Card>

      <OfflineBanner />

      {/* Summary & Global Biometric Lock Strip */}
      <Card subtle style={styles.summaryStrip}>
        <View style={styles.summaryCountsRow}>
          <View style={styles.summaryMetric}>
            <Text style={[styles.summaryNum, { color: theme.colors.success }]}>
              {attendanceSummary.checkedIn}
            </Text>
            <Text style={[styles.summaryLbl, { color: theme.colors.inkMuted }]}>
              Checked In
            </Text>
          </View>
          <View style={styles.summaryMetric}>
            <Text style={[styles.summaryNum, { color: theme.colors.pine }]}>
              {attendanceSummary.checkedOut}
            </Text>
            <Text style={[styles.summaryLbl, { color: theme.colors.inkMuted }]}>
              Checked Out
            </Text>
          </View>
          <View style={styles.summaryMetric}>
            <Text style={[styles.summaryNum, { color: theme.colors.inkMuted }]}>
              {attendanceSummary.absent}
            </Text>
            <Text style={[styles.summaryLbl, { color: theme.colors.inkMuted }]}>
              Not Here
            </Text>
          </View>
        </View>

        {isMedicalUnlocked ? (
          <SecondaryButton
            label="Lock Medical Cards Now"
            iconName="lock-closed"
            onPress={handleLockMedical}
          />
        ) : null}
      </Card>

      {biometricNotice ? (
        <Text style={[styles.noticeLine, { color: theme.colors.inkMuted }]}>
          {biometricNotice}
        </Text>
      ) : null}

      {/* Rider Gloved Check-In Cards */}
      {riders.map((rider) => {
        const statusTone =
          rider.attendance === 'checked_in'
            ? 'success'
            : rider.attendance === 'checked_out'
              ? 'pine'
              : 'neutral';
        const statusLabel =
          rider.attendance === 'checked_in'
            ? 'Checked In'
            : rider.attendance === 'checked_out'
              ? 'Checked Out'
              : 'Not Here';

        return (
          <Card key={rider.athleteId} style={styles.riderCard}>
            <View style={styles.riderHeaderRow}>
              <View style={styles.riderInfoCol}>
                <View style={styles.riderNameRow}>
                  <Text style={[styles.riderName, { color: theme.colors.ink }]}>
                    {rider.fullName}
                  </Text>
                  <Badge label={rider.bibNumber} tone="pine" />
                </View>
                <Text
                  style={[styles.riderSub, { color: theme.colors.inkMuted }]}
                >
                  {rider.rideGroup} · Grade {rider.grade} · {rider.lastCheckLabel}
                </Text>
              </View>
              <Badge label={statusLabel} tone={statusTone} />
            </View>

            {/* 56pt Gloved Attendance Action Row */}
            <View style={styles.glovedActionsRow}>
              {(
                [
                  {
                    status: 'checked_in' as TrailheadAttendanceStatus,
                    label: 'Check In',
                    icon: 'checkmark-circle-outline' as const,
                    activeColor: theme.colors.success,
                    activeText: theme.colors.onSuccess,
                  },
                  {
                    status: 'checked_out' as TrailheadAttendanceStatus,
                    label: 'Check Out',
                    icon: 'log-out-outline' as const,
                    activeColor: theme.colors.sandstone,
                    activeText: theme.colors.onSandstone,
                  },
                  {
                    status: 'absent' as TrailheadAttendanceStatus,
                    label: 'Not Here',
                    icon: 'close-circle-outline' as const,
                    activeColor: theme.colors.danger,
                    activeText: theme.colors.onDanger,
                  },
                ] as const
              ).map((action) => {
                const isActive = rider.attendance === action.status;
                return (
                  <Pressable
                    key={action.status}
                    accessibilityRole="button"
                    onPress={() => {
                      void updateRiderAttendance(rider.athleteId, action.status);
                    }}
                    style={({ pressed }) => [
                      styles.glovedActionBtn,
                      {
                        minHeight: theme.touchTargets.glovedAction,
                        backgroundColor: isActive
                          ? action.activeColor
                          : theme.colors.surfaceSubtle,
                        borderColor: isActive
                          ? action.activeColor
                          : theme.colors.border,
                        opacity: pressed ? 0.85 : 1,
                      },
                    ]}
                  >
                    <Ionicons
                      name={action.icon}
                      size={18}
                      color={isActive ? action.activeText : theme.colors.ink}
                    />
                    <Text
                      style={[
                        styles.glovedActionText,
                        {
                          color: isActive ? action.activeText : theme.colors.ink,
                        },
                      ]}
                    >
                      {action.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Medical Card Trigger Button */}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                void handleOpenMedicalDrawer(rider);
              }}
              style={({ pressed }) => [
                styles.medicalCardTrigger,
                {
                  backgroundColor: isMedicalUnlocked
                    ? theme.colors.pineSoft
                    : theme.colors.sandstoneSoft,
                  borderColor: isMedicalUnlocked
                    ? theme.colors.pine
                    : theme.colors.sandstone,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
            >
              <Ionicons
                name={isMedicalUnlocked ? 'medkit' : 'lock-closed'}
                size={18}
                color={
                  isMedicalUnlocked
                    ? theme.colors.pine
                    : theme.colors.sandstone
                }
              />
              <Text
                style={[
                  styles.medicalTriggerText,
                  {
                    color: isMedicalUnlocked
                      ? theme.colors.pine
                      : theme.colors.sandstone,
                  },
                ]}
              >
                {isMedicalUnlocked
                  ? 'View Cached Medical & Emergency Card'
                  : 'Medical & Allergy Card (Face ID Protected)'}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={
                  isMedicalUnlocked
                    ? theme.colors.pine
                    : theme.colors.sandstone
                }
              />
            </Pressable>
          </Card>
        );
      })}

      {/* Face ID Protected Medical Card Modal */}
      <Modal
        visible={activeMedicalRider !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setActiveMedicalRider(null)}
      >
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Badge
                label={
                  isMedicalUnlocked
                    ? 'Biometric Unlocked · Auto-Relocks on Background'
                    : 'Biometric Gate Locked'
                }
                tone={isMedicalUnlocked ? 'success' : 'sandstone'}
                iconName={isMedicalUnlocked ? 'shield-checkmark' : 'lock-closed'}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setActiveMedicalRider(null)}
                style={styles.modalCloseTouch}
              >
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>

            <Text style={[styles.modalTitle, { color: theme.colors.ink }]}>
              {activeMedicalRider?.fullName ?? 'Athlete'} — Medical Card
            </Text>

            {isMedicalUnlocked && revealedCard ? (
              <View style={styles.medicalDetailsStack}>
                <View
                  style={[
                    styles.medicalFieldBox,
                    {
                      backgroundColor: theme.colors.sandstoneSoft,
                      borderColor: theme.colors.sandstone,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.medicalFieldLabel,
                      { color: theme.colors.sandstone },
                    ]}
                  >
                    ALLERGIES
                  </Text>
                  <Text
                    style={[
                      styles.medicalFieldValue,
                      { color: theme.colors.ink },
                    ]}
                  >
                    {revealedCard.allergies}
                  </Text>
                </View>

                <View
                  style={[
                    styles.medicalFieldBox,
                    {
                      backgroundColor: theme.colors.surfaceSubtle,
                      borderColor: theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.medicalFieldLabel,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    MEDICATIONS & CONDITIONS
                  </Text>
                  <Text
                    style={[
                      styles.medicalFieldValue,
                      { color: theme.colors.ink },
                    ]}
                  >
                    {revealedCard.medications}
                  </Text>
                  <Text
                    style={[
                      styles.medicalSubValue,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    {revealedCard.medicalConditions}
                  </Text>
                </View>

                <View
                  style={[
                    styles.medicalFieldBox,
                    {
                      backgroundColor: theme.colors.pineSoft,
                      borderColor: theme.colors.pine,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.medicalFieldLabel,
                      { color: theme.colors.pine },
                    ]}
                  >
                    EMERGENCY CONTACT
                  </Text>
                  <Text
                    style={[
                      styles.medicalFieldValue,
                      { color: theme.colors.ink },
                    ]}
                  >
                    {revealedCard.emergencyContactName} (
                    {revealedCard.emergencyContactRelation})
                  </Text>
                  <Text
                    style={[
                      styles.medicalPhone,
                      { color: theme.colors.pine },
                    ]}
                  >
                    {revealedCard.emergencyContactPhone}
                  </Text>
                </View>

                <Text
                  style={[styles.verifiedFoot, { color: theme.colors.inkMuted }]}
                >
                  {revealedCard.lastVerifiedLabel}
                </Text>

                <View style={styles.modalButtonsRow}>
                  <SecondaryButton
                    label="Lock Medical Cards"
                    iconName="lock-closed"
                    onPress={handleLockMedical}
                    style={styles.flexOne}
                  />
                  <PrimaryButton
                    label="Done"
                    onPress={() => setActiveMedicalRider(null)}
                    style={styles.flexOne}
                  />
                </View>
              </View>
            ) : (
              <View style={styles.lockedPromptStack}>
                <View
                  style={[
                    styles.lockedIconCircle,
                    { backgroundColor: theme.colors.sandstoneSoft },
                  ]}
                >
                  <Ionicons
                    name="finger-print"
                    size={36}
                    color={theme.colors.sandstone}
                  />
                </View>
                <Text
                  style={[styles.lockedPromptText, { color: theme.colors.ink }]}
                >
                  Youth athlete medical and allergy cards are encrypted and
                  locked behind Face ID / Device Biometrics.
                </Text>
                {biometricNotice ? (
                  <Text
                    style={[
                      styles.lockedNoticeText,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    {biometricNotice}
                  </Text>
                ) : null}

                <PrimaryButton
                  label="Unlock with Face ID / Biometrics"
                  iconName="scan-outline"
                  gloved
                  onPress={() => {
                    void handleBiometricUnlock(false);
                  }}
                />
                <SecondaryButton
                  label="Simulate Face ID Unlock (Demo)"
                  iconName="shield-checkmark-outline"
                  onPress={() => {
                    void handleBiometricUnlock(true);
                  }}
                />
              </View>
            )}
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
  gateCard: {
    gap: 12,
  },
  gateTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  gateBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  offlineToggleCard: {
    paddingVertical: 12,
  },
  offlineToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  offlineToggleTextCol: {
    flex: 1,
    gap: 3,
  },
  offlineLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  offlineToggleTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  offlineToggleSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  summaryStrip: {
    gap: 12,
  },
  summaryCountsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  summaryMetric: {
    alignItems: 'center',
  },
  summaryNum: {
    fontSize: 24,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  summaryLbl: {
    fontSize: 12,
    fontWeight: '600',
  },
  noticeLine: {
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 2,
  },
  riderCard: {
    gap: 12,
  },
  riderHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  riderInfoCol: {
    flex: 1,
    gap: 3,
  },
  riderNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  riderName: {
    fontSize: 17,
    fontWeight: '800',
  },
  riderSub: {
    fontSize: 12,
  },
  glovedActionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  glovedActionBtn: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    gap: 4,
  },
  glovedActionText: {
    fontSize: 12,
    fontWeight: '800',
  },
  medicalCardTrigger: {
    minHeight: 46,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  medicalTriggerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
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
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalCloseTouch: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  medicalDetailsStack: {
    gap: 10,
  },
  medicalFieldBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  medicalFieldLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  medicalFieldValue: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 20,
  },
  medicalSubValue: {
    fontSize: 13,
    lineHeight: 18,
  },
  medicalPhone: {
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  verifiedFoot: {
    fontSize: 11,
    textAlign: 'center',
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  lockedPromptStack: {
    gap: 12,
    alignItems: 'stretch',
  },
  lockedIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedPromptText: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    fontWeight: '600',
  },
  lockedNoticeText: {
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
});
