/**
 * Expo Router Race Day Lap Tapper Screen (`mobile/app/(tabs)/lap-tapper.tsx`).
 *
 * Implements FR-030-AC-3 & FR-030-AC-4:
 * - Strictly role-gated to `RideLeader`+ (`isFieldOpsRole`)
 * - Live running Race Day stopwatch (`00:00.0`, Start / Pause / Reset) + Offline queue pill
 * - Huge gloved-friendly (>= 56pt, 84pt tall!) rider tap tiles (`#104 Maya Chen`, etc.)
 *   showing category tags, lap count, and last split time
 * - Every tap triggers `LapHaptics.onLapTap()`, queues split to offline outbox when offline,
 *   and updates the live split feed with one-tap **Undo Last Lap** (`LapHaptics.onLapUndo()`)
 */

import { useMemo } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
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
import { formatStopwatchMs } from '../../src/state/demo-data.js';
import { useMobileApp } from '../../src/state/mobile-app-context.js';

export { lapTapperTabRoute } from '../../src/navigation/route-manifests.js';

export default function LapTapperScreen() {
  const router = useRouter();
  const {
    session,
    theme,
    riders,
    stopwatchMs,
    stopwatchRunning,
    lapSplits,
    isOfflineSimulated,
    pendingOutboxCount,
    setOfflineSimulated,
    startStopwatch,
    pauseStopwatch,
    resetStopwatch,
    recordLapTap,
    undoLastLap,
  } = useMobileApp();

  const canAccess = isFieldOpsRole(session.role);

  const riderLapStats = useMemo(() => {
    const map = new Map<string, { laps: number; lastSplitMs: number | null }>();
    for (const rider of riders) {
      map.set(rider.athleteId, { laps: 0, lastSplitMs: null });
    }
    for (const split of lapSplits) {
      const current = map.get(split.athleteId);
      if (current) {
        current.laps += 1;
        if (current.lastSplitMs === null) {
          current.lastSplitMs = split.splitMs;
        }
      }
    }
    return map;
  }, [lapSplits, riders]);

  if (!canAccess) {
    return (
      <ScreenContainer scrollable>
        <Card style={styles.gateCard}>
          <Badge label="Field Ops Restricted" tone="sandstone" iconName="lock-closed" />
          <Text style={[styles.gateTitle, { color: theme.colors.ink }]}>
            Race Day Lap Tapper Requires RideLeader+
          </Text>
          <Text style={[styles.gateBody, { color: theme.colors.inkMuted }]}>
            Your active role ({session.role}) does not have permission to record
            race-day timing splits.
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

  return (
    <ScreenContainer scrollable>
      <SectionHeader
        title="Lap Tapper"
        subtitle="Corner Canyon Classic NICA Race · Haptic Field Timing"
        right={
          <Badge
            label={
              pendingOutboxCount > 0
                ? `${pendingOutboxCount} Queued`
                : isOfflineSimulated
                  ? 'Offline Ready'
                  : 'Live Sync'
            }
            tone={
              pendingOutboxCount > 0 || isOfflineSimulated
                ? 'sandstone'
                : 'pine'
            }
            iconName={
              isOfflineSimulated ? 'airplane' : 'cloud-done-outline'
            }
          />
        }
      />

      <OfflineBanner />

      {/* Live Stopwatch Console */}
      <Card
        style={[
          styles.stopwatchCard,
          {
            borderColor: stopwatchRunning
              ? theme.colors.pine
              : theme.colors.border,
            borderWidth: stopwatchRunning ? 1.5 : 1,
          },
        ]}
      >
        <View style={styles.stopwatchTopRow}>
          <Badge
            label={stopwatchRunning ? 'RACE CLOCK LIVE' : 'CLOCK PAUSED'}
            tone={stopwatchRunning ? 'success' : 'neutral'}
            iconName="stopwatch-outline"
          />
          <View style={styles.inlineOfflineToggle}>
            <Text
              style={[styles.inlineOfflineText, { color: theme.colors.inkMuted }]}
            >
              Offline
            </Text>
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
        </View>

        <Text style={[styles.stopwatchDigits, { color: theme.colors.ink }]}>
          {formatStopwatchMs(stopwatchMs)}
        </Text>

        <View style={styles.stopwatchControlsRow}>
          {stopwatchRunning ? (
            <SecondaryButton
              label="Pause"
              iconName="pause"
              gloved
              onPress={pauseStopwatch}
              style={styles.flexOne}
            />
          ) : (
            <PrimaryButton
              label={stopwatchMs > 0 ? 'Resume' : 'Start Clock'}
              iconName="play"
              gloved
              onPress={startStopwatch}
              style={styles.flexOne}
            />
          )}
          <SecondaryButton
            label="Reset"
            iconName="refresh"
            gloved
            onPress={resetStopwatch}
            style={styles.resetBtn}
          />
        </View>
      </Card>

      {/* Gloved 56pt+ Rider Tap Tiles */}
      <View style={styles.tilesHeaderRow}>
        <Text style={[styles.sectionLabel, { color: theme.colors.ink }]}>
          Tap Rider Crossing Finish Chute
        </Text>
        <Text style={[styles.sectionHint, { color: theme.colors.inkMuted }]}>
          Heavy haptic on tap
        </Text>
      </View>

      <View style={styles.riderGrid}>
        {riders.map((rider) => {
          const stats = riderLapStats.get(rider.athleteId) ?? {
            laps: 0,
            lastSplitMs: null,
          };
          return (
            <Pressable
              key={rider.athleteId}
              accessibilityRole="button"
              onPress={() => {
                void recordLapTap(rider.athleteId);
              }}
              style={({ pressed }) => [
                styles.riderTapTile,
                {
                  backgroundColor: pressed
                    ? theme.colors.pineSoft
                    : theme.colors.surface,
                  borderColor:
                    stats.laps > 0 ? theme.colors.pine : theme.colors.borderStrong,
                },
              ]}
            >
              <View style={styles.tileTopRow}>
                <Text style={[styles.tileBib, { color: theme.colors.pine }]}>
                  {rider.bibNumber}
                </Text>
                <Badge
                  label={`${stats.laps} ${stats.laps === 1 ? 'Lap' : 'Laps'}`}
                  tone={stats.laps > 0 ? 'sandstone' : 'neutral'}
                />
              </View>
              <Text
                style={[styles.tileName, { color: theme.colors.ink }]}
                numberOfLines={1}
              >
                {rider.fullName}
              </Text>
              <Text
                style={[styles.tileCategory, { color: theme.colors.inkMuted }]}
                numberOfLines={1}
              >
                {rider.raceCategory}
              </Text>
              <View
                style={[
                  styles.tileFooter,
                  { borderTopColor: theme.colors.border },
                ]}
              >
                <Text
                  style={[
                    styles.tileLastSplit,
                    { color: theme.colors.inkMuted },
                  ]}
                >
                  {stats.lastSplitMs !== null
                    ? `Last ${formatStopwatchMs(stats.lastSplitMs)}`
                    : 'Tap to record lap'}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Split Feed + One-Tap Undo Last Lap */}
      <Card style={styles.splitsFeedCard}>
        <View style={styles.splitsHeaderRow}>
          <View style={styles.flexOne}>
            <Text style={[styles.splitsTitle, { color: theme.colors.ink }]}>
              Live Split Feed ({lapSplits.length})
            </Text>
            <Text
              style={[styles.splitsSubtitle, { color: theme.colors.inkMuted }]}
            >
              Most recent crossings appear first
            </Text>
          </View>
          <SecondaryButton
            label="Undo Last Lap"
            iconName="arrow-undo-outline"
            disabled={lapSplits.length === 0}
            onPress={() => {
              void undoLastLap();
            }}
          />
        </View>

        {lapSplits.length === 0 ? (
          <View
            style={[
              styles.emptyFeedBox,
              {
                backgroundColor: theme.colors.surfaceSubtle,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Ionicons
              name="stopwatch-outline"
              size={22}
              color={theme.colors.inkMuted}
            />
            <Text
              style={[styles.emptyFeedText, { color: theme.colors.inkMuted }]}
            >
              Tap any rider tile above to log a lap split with haptic feedback.
            </Text>
          </View>
        ) : (
          <View style={styles.splitsList}>
            {lapSplits.slice(0, 10).map((split) => (
              <View
                key={split.splitId}
                style={[
                  styles.splitRow,
                  { borderBottomColor: theme.colors.border },
                ]}
              >
                <View style={styles.splitRowLeft}>
                  <Text
                    style={[styles.splitBibName, { color: theme.colors.ink }]}
                  >
                    {split.bibNumber} {split.athleteName}
                  </Text>
                  <Text
                    style={[styles.splitMeta, { color: theme.colors.inkMuted }]}
                  >
                    Lap {split.lapNumber} · {split.recordedAtLabel}
                  </Text>
                </View>
                <View style={styles.splitRowRight}>
                  <Text
                    style={[styles.splitDigits, { color: theme.colors.pine }]}
                  >
                    {formatStopwatchMs(split.splitMs)}
                  </Text>
                  {split.queuedOffline ? (
                    <Badge label="Queued" tone="sandstone" />
                  ) : (
                    <Badge label="Synced" tone="success" />
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
      </Card>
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
  stopwatchCard: {
    gap: 12,
  },
  stopwatchTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  inlineOfflineToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  inlineOfflineText: {
    fontSize: 12,
    fontWeight: '700',
  },
  stopwatchDigits: {
    fontSize: 46,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
    paddingVertical: 4,
  },
  stopwatchControlsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  resetBtn: {
    minWidth: 108,
  },
  tilesHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 2,
  },
  sectionLabel: {
    fontSize: 15,
    fontWeight: '800',
  },
  sectionHint: {
    fontSize: 12,
    fontWeight: '600',
  },
  riderGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  riderTapTile: {
    width: '48.2%',
    minHeight: 112,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
    justifyContent: 'space-between',
    gap: 6,
  },
  tileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  tileBib: {
    fontSize: 18,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  tileName: {
    fontSize: 15,
    fontWeight: '800',
  },
  tileCategory: {
    fontSize: 12,
    fontWeight: '600',
  },
  tileFooter: {
    borderTopWidth: 1,
    paddingTop: 6,
    marginTop: 2,
  },
  tileLastSplit: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  splitsFeedCard: {
    gap: 12,
  },
  splitsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  splitsTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  splitsSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  emptyFeedBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  emptyFeedText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  splitsList: {
    gap: 2,
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    gap: 10,
  },
  splitRowLeft: {
    flex: 1,
    gap: 2,
  },
  splitBibName: {
    fontSize: 14,
    fontWeight: '700',
  },
  splitMeta: {
    fontSize: 12,
  },
  splitRowRight: {
    alignItems: 'flex-end',
    gap: 4,
  },
  splitDigits: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
