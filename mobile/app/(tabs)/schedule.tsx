/**
 * Expo Router Team Schedule & Race Day Calendar Screen (`mobile/app/(tabs)/schedule.tsx`).
 *
 * Implements:
 * - Upcoming vs. Past filter toggle
 * - Practice, Skills Clinic, and NICA Race Day cards with date, location, weather, and wave chips
 * - Role-gated quick-action buttons (`Open Trailhead Check-In`, `Open Lap Tapper`)
 *   strictly visible ONLY when `isFieldOpsRole(session.role)` is true
 */

import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
import { useMobileApp } from '../../src/state/mobile-app-context.js';

export { scheduleTabRoute } from '../../src/navigation/route-manifests.js';

export default function ScheduleScreen() {
  const router = useRouter();
  const { session, theme, scheduleEvents } = useMobileApp();
  const [filter, setFilter] = useState<'upcoming' | 'past'>('upcoming');

  const canOpenFieldOps = isFieldOpsRole(session.role);

  const filteredEvents = useMemo(
    () => scheduleEvents.filter((evt) => evt.timing === filter),
    [filter, scheduleEvents],
  );

  return (
    <ScreenContainer scrollable>
      <SectionHeader
        title="Schedule"
        subtitle={`${session.teamName} · Utah NICA Region 2`}
        right={
          <Badge
            label={canOpenFieldOps ? 'Coach Field Ops' : session.role}
            tone={canOpenFieldOps ? 'pine' : 'neutral'}
          />
        }
      />

      <OfflineBanner />

      {/* Upcoming / Past Segmented Filter */}
      <View
        style={[
          styles.segmentedRow,
          {
            backgroundColor: theme.colors.surfaceSubtle,
            borderColor: theme.colors.border,
          },
        ]}
      >
        {(['upcoming', 'past'] as const).map((tab) => {
          const active = filter === tab;
          return (
            <Pressable
              key={tab}
              accessibilityRole="button"
              onPress={() => setFilter(tab)}
              style={[
                styles.segmentBtn,
                active
                  ? { backgroundColor: theme.colors.pine }
                  : { backgroundColor: 'transparent' },
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  {
                    color: active ? theme.colors.onPine : theme.colors.ink,
                  },
                ]}
              >
                {tab === 'upcoming' ? 'Upcoming' : 'Past Events'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {filteredEvents.map((evt) => {
        const isRace = evt.kind === 'race';
        return (
          <Card key={evt.eventId} style={styles.eventCard}>
            <View style={styles.eventTopRow}>
              <Badge
                label={
                  evt.kind === 'race'
                    ? 'NICA Race Day'
                    : evt.kind === 'clinic'
                      ? 'Skills Clinic'
                      : 'Trailhead Practice'
                }
                tone={isRace ? 'sandstone' : 'pine'}
                iconName={
                  isRace
                    ? 'trophy-outline'
                    : evt.kind === 'clinic'
                      ? 'construct-outline'
                      : 'bicycle-outline'
                }
              />
              <Badge
                label={evt.weatherChip}
                tone="neutral"
                iconName="partly-sunny-outline"
              />
            </View>

            <Text style={[styles.eventTitle, { color: theme.colors.ink }]}>
              {evt.title}
            </Text>

            <View style={styles.metaStack}>
              <View style={styles.metaRow}>
                <Ionicons
                  name="calendar-outline"
                  size={15}
                  color={theme.colors.pine}
                />
                <Text style={[styles.metaText, { color: theme.colors.ink }]}>
                  {evt.dateLabel} · {evt.timeLabel}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Ionicons
                  name="location-outline"
                  size={15}
                  color={theme.colors.sandstone}
                />
                <Text
                  style={[styles.metaText, { color: theme.colors.inkMuted }]}
                >
                  {evt.locationName}
                </Text>
              </View>
            </View>

            <Text
              style={[styles.eventSummary, { color: theme.colors.inkMuted }]}
            >
              {evt.detailSummary}
            </Text>

            {evt.waveChips && evt.waveChips.length > 0 ? (
              <View style={styles.waveChipsRow}>
                {evt.waveChips.map((chip) => (
                  <Badge
                    key={chip}
                    label={chip}
                    tone={isRace ? 'sandstone' : 'neutral'}
                  />
                ))}
              </View>
            ) : null}

            {/* Role-Gated Field Ops Quick Actions (Strictly RideLeader+) */}
            {canOpenFieldOps && evt.timing === 'upcoming' ? (
              <View
                style={[
                  styles.quickActionsRow,
                  { borderTopColor: theme.colors.border },
                ]}
              >
                {isRace ? (
                  <PrimaryButton
                    label="Open Lap Tapper"
                    iconName="stopwatch-outline"
                    onPress={() => router.push('/(tabs)/lap-tapper')}
                    style={styles.flexOne}
                  />
                ) : (
                  <PrimaryButton
                    label="Open Trailhead Check-In"
                    iconName="trail-sign-outline"
                    onPress={() => router.push('/(tabs)/trailhead')}
                    style={styles.flexOne}
                  />
                )}
                {isRace ? (
                  <SecondaryButton
                    label="Trailhead"
                    iconName="medkit-outline"
                    onPress={() => router.push('/(tabs)/trailhead')}
                  />
                ) : null}
              </View>
            ) : null}
          </Card>
        );
      })}
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  segmentedRow: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '700',
  },
  eventCard: {
    gap: 10,
  },
  eventTopRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  eventTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  metaStack: {
    gap: 5,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  metaText: {
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  eventSummary: {
    fontSize: 13,
    lineHeight: 19,
  },
  waveChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quickActionsRow: {
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 2,
    flexDirection: 'row',
    gap: 8,
  },
});
