/**
 * Expo Router Slack-Style Team Chat & SafeSport Supervised Threads Screen (`mobile/app/(tabs)/chat.tsx`).
 *
 * Implements:
 * - Compact Slack top bar with hamburger drawer trigger (+ Sandstone unread pill),
 *   tappable channel header, and direct Manage Members trigger
 * - Animated slide-over left workspace drawer with channel filter, vertical `CHANNELS`
 *   & `SUPERVISED THREADS` sections, and `+` channel/thread creation triggers
 * - Manage Channel Members modal sheet with Add/Remove people, team-wide default notice,
 *   and live SafeSport guardrails protecting minor athletes & their linked Parents
 * - New Scoped Channel modal with live `#slug` preview & multi-select member checklist
 * - New Supervised Thread modal with automatic Parent attachment & COPPA/SafeSport guard
 * - Slack-style message feed with avatar initials, inline system events, threaded replies,
 *   and Apple Guideline 1.2 moderation actions (Report, Mute Channel, Block User)
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { UserRole } from '@squadlogic/shared';
import {
  Badge,
  OfflineBanner,
  PrimaryButton,
  ScreenContainer,
  SecondaryButton,
} from '../../src/components/ui.js';
import {
  DEMO_TEAM,
  getMemberInitials,
  isProtectedSupervisedMember,
  isTeamWideChannel,
  normalizeChannelSlug,
  type DemoChatChannel,
  type DemoTeamMember,
} from '../../src/state/demo-data.js';
import { useMobileApp } from '../../src/state/mobile-app-context.js';

export { chatTabRoute } from '../../src/navigation/route-manifests.js';

interface ResolvedMemberRow {
  readonly userId: string;
  readonly name: string;
  readonly role: UserRole;
  readonly roleLabel: string;
  readonly avatarInitials: string;
  readonly subtitle?: string;
}

interface InlineFeedback {
  readonly tone: 'pine' | 'sandstone' | 'danger';
  readonly text: string;
}

function isStaffRole(role: UserRole): boolean {
  return (
    role === 'RideLeader' ||
    role === 'TeamAdmin' ||
    role === 'TeamManager' ||
    role === 'OrgAdmin' ||
    role === 'OrgManager' ||
    role === 'SuperAdmin'
  );
}

function stripLeadingHash(channelName: string): string {
  return channelName.startsWith('#') ? channelName.slice(1) : channelName;
}

function channelIconName(
  channel: DemoChatChannel,
): keyof typeof Ionicons.glyphMap | null {
  switch (channel.type) {
    case 'announcements':
      return 'megaphone-outline';
    case 'group':
      return 'lock-closed-outline';
    case 'supervised':
      return 'shield-checkmark';
    default:
      return null;
  }
}

export default function ChatScreen() {
  const {
    session,
    isFieldOps,
    theme,
    teamDirectory,
    channels,
    messages,
    riders,
    blockedUserIds,
    reportedMessageIds,
    sendChatMessage,
    sendChatReply,
    markChannelRead,
    createChannel,
    addMemberToChannel,
    removeMemberFromChannel,
    createSupervisedThread,
    reportMessage,
    toggleMuteChannel,
    blockUser,
  } = useMobileApp();

  const { width: windowWidth } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const drawerWidth = Math.min(Math.round(windowWidth * 0.82), 340);

  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    channels[0]?.channelId ?? 'chan-announcements',
  );
  const [composerText, setComposerText] = useState('');
  const [expandedMessageId, setExpandedMessageId] = useState<string | null>(null);
  const [openMenuMessageId, setOpenMenuMessageId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [moderationNotice, setModerationNotice] = useState<string | null>(null);

  // Slide-over workspace drawer state
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [channelFilter, setChannelFilter] = useState('');
  const drawerTranslateX = useRef(new Animated.Value(-340)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  // Manage Channel Members modal sheet state
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFeedback, setMemberFeedback] = useState<InlineFeedback | null>(null);

  // New Scoped Channel modal state
  const [showNewChannelModal, setShowNewChannelModal] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [newChannelMemberIds, setNewChannelMemberIds] = useState<string[]>([]);
  const [newChannelError, setNewChannelError] = useState<string | null>(null);

  // New Supervised Thread modal state
  const [showNewThreadModal, setShowNewThreadModal] = useState(false);
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    riders[0]?.athleteId ?? 'ath-maya',
  );
  const [threadTopic, setThreadTopic] = useState('');

  const activeChannel = useMemo(
    () =>
      channels.find((c) => c.channelId === selectedChannelId) ?? channels[0],
    [channels, selectedChannelId],
  );

  // Mark the active channel read whenever user opens/switches to it
  useEffect(() => {
    if (activeChannel && activeChannel.unreadCount > 0) {
      markChannelRead(activeChannel.channelId);
    }
  }, [activeChannel, markChannelRead]);

  const otherChannelsUnreadCount = useMemo(
    () =>
      channels.reduce(
        (sum, c) =>
          sum +
          (c.channelId !== activeChannel?.channelId && !c.isMuted
            ? c.unreadCount
            : 0),
        0,
      ),
    [activeChannel?.channelId, channels],
  );

  const directoryById = useMemo(() => {
    const map = new Map<string, DemoTeamMember>();
    for (const member of teamDirectory) {
      map.set(member.userId, member);
    }
    return map;
  }, [teamDirectory]);

  const resolveMemberRow = useCallback(
    (userId: string, channel?: DemoChatChannel): ResolvedMemberRow => {
      const fromDir = directoryById.get(userId);
      const protection = channel
        ? isProtectedSupervisedMember(channel, userId, teamDirectory, riders)
        : null;

      if (fromDir) {
        return {
          userId: fromDir.userId,
          name: fromDir.name,
          role: fromDir.role,
          roleLabel:
            protection === 'linked_parent' ? 'Linked Parent' : fromDir.roleLabel,
          avatarInitials: fromDir.avatarInitials,
          subtitle: fromDir.subtitle,
        };
      }

      const riderMatch = riders.find(
        (r) => `${r.athleteId}-user` === userId || r.linkedParentUserId === userId,
      );
      if (riderMatch) {
        if (riderMatch.linkedParentUserId === userId) {
          return {
            userId,
            name: riderMatch.linkedParentName,
            role: 'Parent',
            roleLabel: protection === 'linked_parent' ? 'Linked Parent' : 'Parent',
            avatarInitials: getMemberInitials(riderMatch.linkedParentName),
            subtitle: `Parent of ${riderMatch.fullName}`,
          };
        }
        return {
          userId,
          name: `${riderMatch.fullName} (${riderMatch.age})`,
          role: 'Athlete',
          roleLabel: 'Athlete',
          avatarInitials: getMemberInitials(riderMatch.fullName),
          subtitle: `${riderMatch.rideGroup} · Grade ${riderMatch.grade}`,
        };
      }

      const participant = channel?.supervisedParticipants?.find(
        (p) => p.userId === userId,
      );
      if (participant) {
        const inferredRole: UserRole = participant.roleLabel
          .toLowerCase()
          .includes('parent')
          ? 'Parent'
          : participant.roleLabel.toLowerCase().includes('athlete')
            ? 'Athlete'
            : 'RideLeader';
        return {
          userId: participant.userId,
          name: participant.name,
          role: inferredRole,
          roleLabel: participant.roleLabel,
          avatarInitials: getMemberInitials(participant.name),
        };
      }

      return {
        userId,
        name: userId,
        role: 'TeamUser',
        roleLabel: 'Member',
        avatarInitials: getMemberInitials(userId),
      };
    },
    [directoryById, riders, teamDirectory],
  );

  const avatarPaletteForRole = useCallback(
    (role: UserRole) => {
      if (isStaffRole(role)) {
        return {
          bg: theme.colors.pineSoft,
          fg: theme.colors.pine,
          border: theme.colors.pine,
        };
      }
      if (role === 'Parent') {
        return {
          bg: theme.colors.sandstoneSoft,
          fg: theme.colors.sandstone,
          border: theme.colors.sandstone,
        };
      }
      return {
        bg: theme.colors.surfaceSubtle,
        fg: theme.colors.ink,
        border: theme.colors.border,
      };
    },
    [theme.colors],
  );

  const openDrawer = useCallback(() => {
    drawerTranslateX.setValue(-drawerWidth);
    backdropOpacity.setValue(0);
    setDrawerMounted(true);
    const useNativeDriver = Platform.OS !== 'web';
    Animated.parallel([
      Animated.timing(drawerTranslateX, {
        toValue: 0,
        duration: 220,
        useNativeDriver,
      }),
      Animated.timing(backdropOpacity, {
        toValue: 1,
        duration: 200,
        useNativeDriver,
      }),
    ]).start();
  }, [backdropOpacity, drawerTranslateX, drawerWidth]);

  const closeDrawer = useCallback(
    (afterClose?: () => void) => {
      const useNativeDriver = Platform.OS !== 'web';
      Animated.parallel([
        Animated.timing(drawerTranslateX, {
          toValue: -drawerWidth,
          duration: 180,
          useNativeDriver,
        }),
        Animated.timing(backdropOpacity, {
          toValue: 0,
          duration: 160,
          useNativeDriver,
        }),
      ]).start(() => {
        setDrawerMounted(false);
        afterClose?.();
      });
    },
    [backdropOpacity, drawerTranslateX, drawerWidth],
  );

  const handleSelectChannel = useCallback(
    (channelId: string) => {
      setSelectedChannelId(channelId);
      markChannelRead(channelId);
      setModerationNotice(null);
      setOpenMenuMessageId(null);
      setExpandedMessageId(null);
      closeDrawer();
    },
    [closeDrawer, markChannelRead],
  );

  const openMembersSheet = useCallback(() => {
    setMemberSearch('');
    setMemberFeedback(null);
    setShowMembersModal(true);
  }, []);

  const openNewChannelModal = useCallback(() => {
    setNewChannelName('');
    setNewChannelDesc('');
    setNewChannelMemberIds([session.userId]);
    setNewChannelError(null);
    setShowNewChannelModal(true);
  }, [session.userId]);

  const normalizedFilter = channelFilter.trim().toLowerCase();

  const standardChannels = useMemo(
    () =>
      channels.filter(
        (c) =>
          c.type !== 'supervised' &&
          (!normalizedFilter ||
            c.name.toLowerCase().includes(normalizedFilter) ||
            c.description.toLowerCase().includes(normalizedFilter)),
      ),
    [channels, normalizedFilter],
  );

  const supervisedChannels = useMemo(
    () =>
      channels.filter(
        (c) =>
          c.type === 'supervised' &&
          (!normalizedFilter ||
            c.name.toLowerCase().includes(normalizedFilter) ||
            c.description.toLowerCase().includes(normalizedFilter)),
      ),
    [channels, normalizedFilter],
  );

  const visibleMessages = useMemo(() => {
    if (!activeChannel) return [];
    return messages
      .filter(
        (m) =>
          m.channelId === activeChannel.channelId &&
          (m.isSystemEvent || !blockedUserIds.includes(m.authorUserId)),
      )
      .map((m) => ({
        ...m,
        replies: m.replies.filter((r) => !blockedUserIds.includes(r.authorUserId)),
      }));
  }, [activeChannel, blockedUserIds, messages]);

  const activeChannelMembers = useMemo(() => {
    if (!activeChannel) return [];
    return activeChannel.memberUserIds.map((userId) =>
      resolveMemberRow(userId, activeChannel),
    );
  }, [activeChannel, resolveMemberRow]);

  const addableDirectoryMembers = useMemo(() => {
    if (!activeChannel) return [];
    const currentSet = new Set(activeChannel.memberUserIds);
    const query = memberSearch.trim().toLowerCase();
    return teamDirectory.filter((member) => {
      if (currentSet.has(member.userId)) return false;
      if (!query) return true;
      return (
        member.name.toLowerCase().includes(query) ||
        member.roleLabel.toLowerCase().includes(query) ||
        (member.subtitle?.toLowerCase().includes(query) ?? false)
      );
    });
  }, [activeChannel, memberSearch, teamDirectory]);

  const selectedRiderForModal = useMemo(
    () => riders.find((r) => r.athleteId === selectedAthleteId) ?? riders[0],
    [riders, selectedAthleteId],
  );

  const activeIsTeamWide = activeChannel ? isTeamWideChannel(activeChannel) : false;

  const handleSendMessage = () => {
    if (!activeChannel || !composerText.trim()) return;
    sendChatMessage(activeChannel.channelId, composerText);
    setComposerText('');
  };

  const handleSendReply = (messageId: string) => {
    const draft = replyDrafts[messageId] ?? '';
    if (!draft.trim()) return;
    sendChatReply(messageId, draft);
    setReplyDrafts((prev) => ({ ...prev, [messageId]: '' }));
  };

  const handleAddMember = (member: DemoTeamMember) => {
    if (!activeChannel) return;
    const res = addMemberToChannel(activeChannel.channelId, member.userId);
    if (!res.ok) {
      setMemberFeedback({
        tone: 'danger',
        text: res.error ?? 'Could not add member to channel.',
      });
      return;
    }
    setMemberFeedback({
      tone: 'pine',
      text: `Added ${member.name} to ${activeChannel.name}.`,
    });
  };

  const handleRemoveMember = (member: ResolvedMemberRow) => {
    if (!activeChannel) return;
    const res = removeMemberFromChannel(activeChannel.channelId, member.userId);
    if (!res.ok) {
      setMemberFeedback({
        tone: 'sandstone',
        text: res.error ?? 'Could not remove member from channel.',
      });
      return;
    }
    setMemberFeedback({
      tone: 'pine',
      text: `Removed ${member.name} from ${activeChannel.name}.`,
    });
  };

  const handleToggleNewChannelMember = (userId: string) => {
    if (userId === session.userId) return;
    setNewChannelMemberIds((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    );
  };

  const handleCreateChannel = () => {
    const slug = normalizeChannelSlug(newChannelName);
    if (!slug) {
      setNewChannelError('Enter a channel name (letters or numbers).');
      return;
    }
    const created = createChannel({
      name: newChannelName,
      description: newChannelDesc,
      memberUserIds: newChannelMemberIds,
    });
    if (!created) {
      setNewChannelError('Enter a valid channel name.');
      return;
    }
    setSelectedChannelId(created.channelId);
    markChannelRead(created.channelId);
    setShowNewChannelModal(false);
    setModerationNotice(null);
  };

  const handleCreateSupervisedThread = () => {
    if (!selectedRiderForModal) return;
    const created = createSupervisedThread(
      selectedRiderForModal.athleteId,
      threadTopic || 'Practice & Race Check-In',
    );
    if (created) {
      setSelectedChannelId(created.channelId);
      markChannelRead(created.channelId);
    }
    setThreadTopic('');
    setShowNewThreadModal(false);
  };

  const slugPreview = normalizeChannelSlug(newChannelName);
  const activePrefixIcon = activeChannel ? channelIconName(activeChannel) : null;

  return (
    <ScreenContainer>
      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        {/* Compact Slack Top Header Bar */}
        <View
          style={[
            styles.slackHeader,
            {
              backgroundColor: theme.colors.surface,
              borderBottomColor: theme.colors.border,
            },
          ]}
        >
          {/* Left: Hamburger Drawer Button with Sandstone Unread Pill */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open channels menu"
            onPress={openDrawer}
            style={({ pressed }) => [
              styles.hamburgerBtn,
              {
                backgroundColor: pressed
                  ? theme.colors.surfaceSubtle
                  : 'transparent',
              },
            ]}
          >
            <Ionicons name="menu" size={24} color={theme.colors.ink} />
            {otherChannelsUnreadCount > 0 ? (
              <View
                style={[
                  styles.hamburgerUnreadBadge,
                  {
                    backgroundColor: theme.colors.sandstone,
                    borderColor: theme.colors.surface,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.hamburgerUnreadText,
                    { color: theme.colors.onSandstone },
                  ]}
                >
                  {otherChannelsUnreadCount > 99 ? '99+' : otherChannelsUnreadCount}
                </Text>
              </View>
            ) : null}
          </Pressable>

          {/* Center: Tappable Channel Title & Subtitle */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View channel info and members"
            onPress={openMembersSheet}
            style={({ pressed }) => [
              styles.headerCenterBtn,
              { opacity: pressed ? 0.72 : 1 },
            ]}
          >
            <View style={styles.headerTitleRow}>
              {activePrefixIcon ? (
                <Ionicons
                  name={activePrefixIcon}
                  size={16}
                  color={
                    activeChannel?.type === 'supervised'
                      ? theme.colors.sandstone
                      : theme.colors.pine
                  }
                />
              ) : (
                <Text style={[styles.headerHash, { color: theme.colors.pine }]}>
                  #
                </Text>
              )}
              <Text
                style={[styles.headerChannelName, { color: theme.colors.ink }]}
                numberOfLines={1}
              >
                {activeChannel ? stripLeadingHash(activeChannel.name) : 'general'}
              </Text>
              {activeChannel?.isMuted ? (
                <Ionicons
                  name="notifications-off-outline"
                  size={14}
                  color={theme.colors.inkMuted}
                />
              ) : null}
              <Ionicons
                name="chevron-down"
                size={14}
                color={theme.colors.inkMuted}
              />
            </View>
            <Text
              style={[styles.headerSubtitle, { color: theme.colors.inkMuted }]}
              numberOfLines={1}
            >
              {activeChannel?.type === 'supervised'
                ? `SafeSport Supervised · ${activeChannelMembers.length} members`
                : `${session.teamName} · ${activeChannelMembers.length} members`}
            </Text>
          </Pressable>

          {/* Right: Direct Manage Members Button */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Manage channel members"
            onPress={openMembersSheet}
            style={({ pressed }) => [
              styles.headerMembersBtn,
              {
                backgroundColor: pressed
                  ? theme.colors.pineSoft
                  : theme.colors.surfaceSubtle,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Ionicons
              name="people-outline"
              size={17}
              color={theme.colors.ink}
            />
            <Text
              style={[styles.headerMembersCount, { color: theme.colors.ink }]}
            >
              {activeChannelMembers.length}
            </Text>
          </Pressable>
        </View>

        {/* Scrollable Slack Message Feed */}
        <ScrollView
          style={styles.flexOne}
          contentContainerStyle={styles.feedContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.feedTopPad}>
            <OfflineBanner />
          </View>

          {/* SafeSport Supervision Banner OR Clean Channel Topic Strip */}
          {activeChannel?.type === 'supervised' ? (
            <View
              style={[
                styles.safeSportStrip,
                {
                  backgroundColor: theme.colors.pineSoft,
                  borderColor: theme.colors.pine,
                },
              ]}
            >
              <View style={styles.safeSportTopRow}>
                <View style={styles.safeSportHeaderLeft}>
                  <Ionicons
                    name="shield-checkmark"
                    size={16}
                    color={theme.colors.pine}
                  />
                  <Text
                    style={[
                      styles.safeSportTitle,
                      { color: theme.colors.pine },
                    ]}
                  >
                    SafeSport Supervised · Zero 1-on-1 minor DMs
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={openMembersSheet}
                  style={styles.safeSportManageLink}
                >
                  <Text
                    style={[
                      styles.safeSportManageText,
                      { color: theme.colors.pine },
                    ]}
                  >
                    Manage
                  </Text>
                </Pressable>
              </View>
              <Text
                style={[styles.safeSportSub, { color: theme.colors.inkMuted }]}
              >
                Linked parent/guardian is automatically attached and copied on
                every message.
              </Text>
              <View style={styles.participantChipsRow}>
                {activeChannelMembers.map((member) => (
                  <Badge
                    key={member.userId}
                    label={`${member.name} · ${member.roleLabel}`}
                    tone={
                      member.roleLabel.includes('Parent') ? 'sandstone' : 'pine'
                    }
                  />
                ))}
              </View>
            </View>
          ) : activeChannel ? (
            <View
              style={[
                styles.channelIntroStrip,
                { borderBottomColor: theme.colors.border },
              ]}
            >
              <View style={styles.channelIntroRow}>
                <View style={styles.channelIntroTextCol}>
                  <Text
                    style={[
                      styles.channelIntroTitle,
                      { color: theme.colors.ink },
                    ]}
                  >
                    {activeChannel.name}
                  </Text>
                  <Text
                    style={[
                      styles.channelIntroDesc,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    {activeChannel.description}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    toggleMuteChannel(activeChannel.channelId);
                    setModerationNotice(
                      `${activeChannel.isMuted ? 'Unmuted' : 'Muted'} notifications for ${activeChannel.name}.`,
                    );
                  }}
                  style={[
                    styles.mutePillBtn,
                    {
                      borderColor: theme.colors.border,
                      backgroundColor: theme.colors.surface,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      activeChannel.isMuted
                        ? 'notifications-off'
                        : 'notifications-outline'
                    }
                    size={14}
                    color={theme.colors.inkMuted}
                  />
                  <Text
                    style={[
                      styles.mutePillText,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    {activeChannel.isMuted ? 'Muted' : 'Mute'}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {moderationNotice ? (
            <View
              style={[
                styles.inlineNoticeBanner,
                {
                  backgroundColor: theme.colors.sandstoneSoft,
                  borderColor: theme.colors.sandstone,
                },
              ]}
            >
              <Ionicons
                name="information-circle-outline"
                size={16}
                color={theme.colors.sandstone}
              />
              <Text
                style={[
                  styles.inlineNoticeText,
                  { color: theme.colors.sandstone },
                ]}
              >
                {moderationNotice}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss notice"
                onPress={() => setModerationNotice(null)}
                hitSlop={8}
              >
                <Ionicons
                  name="close"
                  size={16}
                  color={theme.colors.sandstone}
                />
              </Pressable>
            </View>
          ) : null}

          {/* Messages */}
          {visibleMessages.length === 0 ? (
            <View style={styles.emptyFeedBox}>
              <Ionicons
                name="chatbubbles-outline"
                size={28}
                color={theme.colors.inkMuted}
              />
              <Text style={[styles.emptyTitle, { color: theme.colors.ink }]}>
                No visible messages yet
              </Text>
              <Text style={[styles.emptySub, { color: theme.colors.inkMuted }]}>
                Start the conversation below. Messages from blocked users are
                immediately hidden per Apple Guideline 1.2.
              </Text>
            </View>
          ) : (
            visibleMessages.map((msg) => {
              if (msg.isSystemEvent) {
                const sysIcon: keyof typeof Ionicons.glyphMap = msg.body.includes(
                  'removed',
                )
                  ? 'person-remove-outline'
                  : msg.body.includes('added')
                    ? 'person-add-outline'
                    : msg.body.includes('supervised')
                      ? 'shield-checkmark-outline'
                      : 'sparkles-outline';
                return (
                  <View
                    key={msg.messageId}
                    style={[
                      styles.systemEventRow,
                      { borderBottomColor: theme.colors.border },
                    ]}
                  >
                    <View
                      style={[
                        styles.systemEventPill,
                        {
                          backgroundColor: theme.colors.surfaceSubtle,
                          borderColor: theme.colors.border,
                        },
                      ]}
                    >
                      <Ionicons
                        name={sysIcon}
                        size={13}
                        color={theme.colors.inkMuted}
                      />
                      <Text
                        style={[
                          styles.systemEventText,
                          { color: theme.colors.inkMuted },
                        ]}
                      >
                        {msg.body}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.systemEventTime,
                        { color: theme.colors.inkMuted },
                      ]}
                    >
                      {msg.timestampLabel}
                    </Text>
                  </View>
                );
              }

              const isExpanded = expandedMessageId === msg.messageId;
              const isMenuOpen = openMenuMessageId === msg.messageId;
              const isReported = reportedMessageIds.includes(msg.messageId);
              const isOwnMessage = msg.authorUserId === session.userId;
              const dirMember = directoryById.get(msg.authorUserId);
              const avatarInitials =
                dirMember?.avatarInitials ?? getMemberInitials(msg.authorName);
              const avatarColors = avatarPaletteForRole(msg.authorRole);

              return (
                <View
                  key={msg.messageId}
                  style={[
                    styles.slackMsgRow,
                    { borderBottomColor: theme.colors.border },
                  ]}
                >
                  {/* Avatar Initials */}
                  <View
                    style={[
                      styles.msgAvatar,
                      {
                        backgroundColor: avatarColors.bg,
                        borderColor: avatarColors.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.msgAvatarText,
                        { color: avatarColors.fg },
                      ]}
                    >
                      {avatarInitials}
                    </Text>
                  </View>

                  {/* Message Column */}
                  <View style={styles.msgCol}>
                    {/* Line 1: Bold author + compact role pill + muted timestamp */}
                    <View style={styles.msgMetaLine}>
                      <Text
                        style={[styles.msgAuthor, { color: theme.colors.ink }]}
                        numberOfLines={1}
                      >
                        {msg.authorName}
                      </Text>
                      <View
                        style={[
                          styles.compactRolePill,
                          {
                            backgroundColor: isStaffRole(msg.authorRole)
                              ? theme.colors.pineSoft
                              : msg.authorRole === 'Parent'
                                ? theme.colors.sandstoneSoft
                                : theme.colors.surfaceSubtle,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.compactRoleText,
                            {
                              color: isStaffRole(msg.authorRole)
                                ? theme.colors.pine
                                : msg.authorRole === 'Parent'
                                  ? theme.colors.sandstone
                                  : theme.colors.inkMuted,
                            },
                          ]}
                        >
                          {msg.authorRole}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.msgTime,
                          { color: theme.colors.inkMuted },
                        ]}
                      >
                        {msg.timestampLabel}
                      </Text>
                    </View>

                    {/* Line 2: Message body */}
                    <Text style={[styles.msgBody, { color: theme.colors.ink }]}>
                      {msg.body}
                    </Text>

                    {isReported ? (
                      <View style={styles.reportedWrap}>
                        <Badge
                          label="Reported to team admins"
                          tone="warning"
                          iconName="flag"
                        />
                      </View>
                    ) : null}

                    {/* Compact Action Bar: Reply pill + ··· Moderation Toggle */}
                    <View style={styles.msgActionBar}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          setExpandedMessageId(
                            isExpanded ? null : msg.messageId,
                          )
                        }
                        style={[
                          styles.replyCountPill,
                          {
                            backgroundColor:
                              msg.replies.length > 0 || isExpanded
                                ? theme.colors.pineSoft
                                : theme.colors.surfaceSubtle,
                            borderColor:
                              msg.replies.length > 0 || isExpanded
                                ? theme.colors.pine
                                : theme.colors.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name="chatbubble-ellipses-outline"
                          size={13}
                          color={
                            msg.replies.length > 0 || isExpanded
                              ? theme.colors.pine
                              : theme.colors.inkMuted
                          }
                        />
                        <Text
                          style={[
                            styles.replyCountText,
                            {
                              color:
                                msg.replies.length > 0 || isExpanded
                                  ? theme.colors.pine
                                  : theme.colors.inkMuted,
                            },
                          ]}
                        >
                          {msg.replies.length > 0
                            ? `${msg.replies.length} ${msg.replies.length === 1 ? 'reply' : 'replies'}`
                            : 'Reply'}
                        </Text>
                      </Pressable>

                      {!isOwnMessage ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Moderation actions for ${msg.authorName}`}
                          onPress={() =>
                            setOpenMenuMessageId(
                              isMenuOpen ? null : msg.messageId,
                            )
                          }
                          style={[
                            styles.moreDotsBtn,
                            {
                              backgroundColor: isMenuOpen
                                ? theme.colors.surfaceSubtle
                                : 'transparent',
                            },
                          ]}
                        >
                          <Ionicons
                            name="ellipsis-horizontal"
                            size={16}
                            color={theme.colors.inkMuted}
                          />
                        </Pressable>
                      ) : null}
                    </View>

                    {/* Lightweight Inline Moderation Actions (Apple Guideline 1.2) */}
                    {isMenuOpen && !isOwnMessage ? (
                      <View
                        style={[
                          styles.inlineModerationRow,
                          {
                            backgroundColor: theme.colors.surface,
                            borderColor: theme.colors.border,
                          },
                        ]}
                      >
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            reportMessage(msg.messageId, 'Inappropriate content');
                            setModerationNotice(
                              `Reported message from ${msg.authorName} to team admins.`,
                            );
                            setOpenMenuMessageId(null);
                          }}
                          style={styles.modChipBtn}
                        >
                          <Ionicons
                            name="flag-outline"
                            size={14}
                            color={theme.colors.warning}
                          />
                          <Text
                            style={[
                              styles.modChipText,
                              { color: theme.colors.warning },
                            ]}
                          >
                            Report
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            if (activeChannel) {
                              toggleMuteChannel(activeChannel.channelId);
                              setModerationNotice(
                                `${activeChannel.isMuted ? 'Unmuted' : 'Muted'} notifications for ${activeChannel.name}.`,
                              );
                            }
                            setOpenMenuMessageId(null);
                          }}
                          style={styles.modChipBtn}
                        >
                          <Ionicons
                            name="notifications-off-outline"
                            size={14}
                            color={theme.colors.inkMuted}
                          />
                          <Text
                            style={[
                              styles.modChipText,
                              { color: theme.colors.inkMuted },
                            ]}
                          >
                            {activeChannel?.isMuted ? 'Unmute' : 'Mute Channel'}
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            blockUser(msg.authorUserId);
                            setModerationNotice(
                              `Blocked ${msg.authorName}. Their messages have been hidden immediately.`,
                            );
                            setOpenMenuMessageId(null);
                          }}
                          style={styles.modChipBtn}
                        >
                          <Ionicons
                            name="ban-outline"
                            size={14}
                            color={theme.colors.danger}
                          />
                          <Text
                            style={[
                              styles.modChipText,
                              { color: theme.colors.danger },
                            ]}
                          >
                            Block User
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}

                    {/* Expandable Inline Thread Replies */}
                    {isExpanded ? (
                      <View
                        style={[
                          styles.threadContainer,
                          {
                            borderLeftColor: theme.colors.pine,
                            backgroundColor: theme.colors.surfaceSubtle,
                          },
                        ]}
                      >
                        {msg.replies.map((reply) => {
                          const replyAvatarColors = avatarPaletteForRole(
                            reply.authorRole,
                          );
                          const replyMember = directoryById.get(
                            reply.authorUserId,
                          );
                          const replyInitials =
                            replyMember?.avatarInitials ??
                            getMemberInitials(reply.authorName);

                          return (
                            <View key={reply.replyId} style={styles.replyRow}>
                              <View
                                style={[
                                  styles.replyAvatar,
                                  {
                                    backgroundColor: replyAvatarColors.bg,
                                    borderColor: replyAvatarColors.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.replyAvatarText,
                                    { color: replyAvatarColors.fg },
                                  ]}
                                >
                                  {replyInitials}
                                </Text>
                              </View>
                              <View style={styles.flexOne}>
                                <View style={styles.replyHeaderRow}>
                                  <Text
                                    style={[
                                      styles.replyAuthor,
                                      { color: theme.colors.ink },
                                    ]}
                                  >
                                    {reply.authorName}
                                  </Text>
                                  <Text
                                    style={[
                                      styles.msgTime,
                                      { color: theme.colors.inkMuted },
                                    ]}
                                  >
                                    {reply.timestampLabel}
                                  </Text>
                                </View>
                                <Text
                                  style={[
                                    styles.replyBody,
                                    { color: theme.colors.ink },
                                  ]}
                                >
                                  {reply.body}
                                </Text>
                              </View>
                            </View>
                          );
                        })}

                        <View style={styles.replyInputRow}>
                          <TextInput
                            value={replyDrafts[msg.messageId] ?? ''}
                            onChangeText={(text) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [msg.messageId]: text,
                              }))
                            }
                            placeholder="Reply in thread..."
                            placeholderTextColor={theme.colors.inkMuted}
                            onSubmitEditing={() =>
                              handleSendReply(msg.messageId)
                            }
                            returnKeyType="send"
                            style={[
                              styles.replyInput,
                              {
                                color: theme.colors.ink,
                                backgroundColor: theme.colors.surface,
                                borderColor: theme.colors.borderStrong,
                              },
                            ]}
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Send thread reply"
                            onPress={() => handleSendReply(msg.messageId)}
                            style={[
                              styles.replySendBtn,
                              { backgroundColor: theme.colors.pine },
                            ]}
                          >
                            <Ionicons
                              name="send"
                              size={15}
                              color={theme.colors.onPine}
                            />
                          </Pressable>
                        </View>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>

        {/* Sticky Slack Bottom Composer */}
        <View
          style={[
            styles.composerBar,
            {
              backgroundColor: theme.colors.surface,
              borderTopColor: theme.colors.border,
            },
          ]}
        >
          <TextInput
            value={composerText}
            onChangeText={setComposerText}
            placeholder={
              activeChannel
                ? `Message ${activeChannel.name}...`
                : 'Message channel...'
            }
            placeholderTextColor={theme.colors.inkMuted}
            onSubmitEditing={handleSendMessage}
            returnKeyType="send"
            style={[
              styles.composerInput,
              {
                color: theme.colors.ink,
                backgroundColor: theme.colors.bg,
                borderColor: theme.colors.borderStrong,
              },
            ]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Send message"
            onPress={handleSendMessage}
            style={[
              styles.composerSendBtn,
              {
                backgroundColor: theme.colors.pine,
                opacity: composerText.trim().length > 0 ? 1 : 0.55,
              },
            ]}
          >
            <Ionicons name="send" size={18} color={theme.colors.onPine} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* Slide-Over Left Navigation Drawer (Slack Workspace Sidebar) */}
      <Modal
        visible={drawerMounted}
        transparent
        animationType="none"
        onRequestClose={() => closeDrawer()}
      >
        <View style={styles.drawerOverlayRoot}>
          <Animated.View
            style={[styles.drawerBackdrop, { opacity: backdropOpacity }]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close channels menu"
              style={styles.flexOne}
              onPress={() => closeDrawer()}
            />
          </Animated.View>

          <Animated.View
            style={[
              styles.drawerPanel,
              {
                width: drawerWidth,
                backgroundColor: theme.colors.surface,
                borderRightColor: theme.colors.border,
                paddingTop: Math.max(insets.top, 14),
                paddingBottom: Math.max(insets.bottom, 14),
                transform: [{ translateX: drawerTranslateX }],
              },
            ]}
          >
            {/* Workspace Header */}
            <View
              style={[
                styles.workspaceHeader,
                { borderBottomColor: theme.colors.border },
              ]}
            >
              <View style={styles.workspaceTopRow}>
                <View
                  style={[
                    styles.workspaceIconBox,
                    { backgroundColor: theme.colors.pine },
                  ]}
                >
                  <Ionicons
                    name="trail-sign"
                    size={20}
                    color={theme.colors.onPine}
                  />
                </View>
                <View style={styles.workspaceTitleCol}>
                  <Text
                    style={[
                      styles.workspaceName,
                      { color: theme.colors.ink },
                    ]}
                    numberOfLines={1}
                  >
                    {session.teamName}
                  </Text>
                  <Text
                    style={[
                      styles.workspaceRegion,
                      { color: theme.colors.inkMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {DEMO_TEAM.regionLabel}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close menu"
                  onPress={() => closeDrawer()}
                  style={styles.drawerCloseBtn}
                >
                  <Ionicons name="close" size={22} color={theme.colors.ink} />
                </Pressable>
              </View>

              <View
                style={[
                  styles.signedInStrip,
                  { backgroundColor: theme.colors.surfaceSubtle },
                ]}
              >
                <View
                  style={[
                    styles.onlineDot,
                    { backgroundColor: theme.colors.success },
                  ]}
                />
                <Text
                  style={[styles.signedInName, { color: theme.colors.ink }]}
                  numberOfLines={1}
                >
                  {session.userName}
                </Text>
                <Badge
                  label={session.role}
                  tone={isFieldOps ? 'pine' : 'sandstone'}
                />
              </View>
            </View>

            {/* Channel Filter Input */}
            <View style={styles.drawerSearchWrap}>
              <View
                style={[
                  styles.drawerSearchBox,
                  {
                    backgroundColor: theme.colors.bg,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Ionicons
                  name="search"
                  size={16}
                  color={theme.colors.inkMuted}
                />
                <TextInput
                  value={channelFilter}
                  onChangeText={setChannelFilter}
                  placeholder="Find a channel..."
                  placeholderTextColor={theme.colors.inkMuted}
                  style={[
                    styles.drawerSearchInput,
                    { color: theme.colors.ink },
                  ]}
                />
                {channelFilter.length > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear channel filter"
                    onPress={() => setChannelFilter('')}
                    hitSlop={8}
                  >
                    <Ionicons
                      name="close-circle"
                      size={16}
                      color={theme.colors.inkMuted}
                    />
                  </Pressable>
                ) : null}
              </View>
            </View>

            {/* Vertical Channels & Supervised Threads Lists */}
            <ScrollView
              style={styles.flexOne}
              contentContainerStyle={styles.drawerScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {/* Section 1: CHANNELS */}
              <View style={styles.drawerSectionHeader}>
                <Text
                  style={[
                    styles.drawerSectionTitle,
                    { color: theme.colors.inkMuted },
                  ]}
                >
                  CHANNELS
                </Text>
                {isFieldOps ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Create new channel"
                    onPress={() => closeDrawer(openNewChannelModal)}
                    style={styles.drawerSectionAddBtn}
                  >
                    <Ionicons
                      name="add"
                      size={20}
                      color={theme.colors.pine}
                    />
                  </Pressable>
                ) : null}
              </View>

              {standardChannels.length === 0 ? (
                <Text
                  style={[
                    styles.drawerEmptyText,
                    { color: theme.colors.inkMuted },
                  ]}
                >
                  No channels match &ldquo;{channelFilter}&rdquo;
                </Text>
              ) : (
                standardChannels.map((channel) => {
                  const isSelected =
                    channel.channelId === activeChannel?.channelId;
                  const icon = channelIconName(channel);
                  const hasUnread = channel.unreadCount > 0 && !channel.isMuted;

                  return (
                    <Pressable
                      key={channel.channelId}
                      accessibilityRole="button"
                      onPress={() => handleSelectChannel(channel.channelId)}
                      style={({ pressed }) => [
                        styles.drawerRow,
                        {
                          backgroundColor: isSelected
                            ? theme.colors.pine
                            : pressed
                              ? theme.colors.surfaceSubtle
                              : 'transparent',
                        },
                      ]}
                    >
                      <View style={styles.drawerRowPrefix}>
                        {icon ? (
                          <Ionicons
                            name={icon}
                            size={16}
                            color={
                              isSelected
                                ? theme.colors.onPine
                                : theme.colors.inkMuted
                            }
                          />
                        ) : (
                          <Text
                            style={[
                              styles.drawerHashPrefix,
                              {
                                color: isSelected
                                  ? theme.colors.onPine
                                  : theme.colors.inkMuted,
                              },
                            ]}
                          >
                            #
                          </Text>
                        )}
                      </View>
                      <Text
                        style={[
                          styles.drawerRowName,
                          {
                            color: isSelected
                              ? theme.colors.onPine
                              : theme.colors.ink,
                            fontWeight: isSelected || hasUnread ? '800' : '600',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {stripLeadingHash(channel.name)}
                      </Text>

                      <View style={styles.drawerRowMeta}>
                        {channel.isMuted ? (
                          <Ionicons
                            name="notifications-off-outline"
                            size={14}
                            color={
                              isSelected
                                ? theme.colors.onPine
                                : theme.colors.inkMuted
                            }
                          />
                        ) : null}
                        <Text
                          style={[
                            styles.drawerMemberCount,
                            {
                              color: isSelected
                                ? theme.colors.onPine
                                : theme.colors.inkMuted,
                            },
                          ]}
                        >
                          {channel.memberUserIds.length}
                        </Text>
                        {hasUnread ? (
                          <View
                            style={[
                              styles.drawerUnreadPill,
                              { backgroundColor: theme.colors.sandstone },
                            ]}
                          >
                            <Text
                              style={[
                                styles.drawerUnreadText,
                                { color: theme.colors.onSandstone },
                              ]}
                            >
                              {channel.unreadCount}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })
              )}

              {/* Section 2: SUPERVISED THREADS */}
              <View
                style={[styles.drawerSectionHeader, styles.drawerSectionSpaced]}
              >
                <Text
                  style={[
                    styles.drawerSectionTitle,
                    { color: theme.colors.inkMuted },
                  ]}
                >
                  SUPERVISED THREADS
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="New SafeSport supervised thread"
                  onPress={() =>
                    closeDrawer(() => setShowNewThreadModal(true))
                  }
                  style={styles.drawerSectionAddBtn}
                >
                  <Ionicons name="add" size={20} color={theme.colors.pine} />
                </Pressable>
              </View>

              {supervisedChannels.length === 0 ? (
                <Text
                  style={[
                    styles.drawerEmptyText,
                    { color: theme.colors.inkMuted },
                  ]}
                >
                  No supervised threads match &ldquo;{channelFilter}&rdquo;
                </Text>
              ) : (
                supervisedChannels.map((channel) => {
                  const isSelected =
                    channel.channelId === activeChannel?.channelId;
                  const hasUnread = channel.unreadCount > 0 && !channel.isMuted;

                  return (
                    <Pressable
                      key={channel.channelId}
                      accessibilityRole="button"
                      onPress={() => handleSelectChannel(channel.channelId)}
                      style={({ pressed }) => [
                        styles.drawerRow,
                        {
                          backgroundColor: isSelected
                            ? theme.colors.pine
                            : pressed
                              ? theme.colors.surfaceSubtle
                              : 'transparent',
                        },
                      ]}
                    >
                      <View style={styles.drawerRowPrefix}>
                        <Ionicons
                          name="shield-checkmark"
                          size={15}
                          color={
                            isSelected
                              ? theme.colors.onPine
                              : theme.colors.sandstone
                          }
                        />
                      </View>
                      <Text
                        style={[
                          styles.drawerRowName,
                          {
                            color: isSelected
                              ? theme.colors.onPine
                              : theme.colors.ink,
                            fontWeight: isSelected || hasUnread ? '800' : '600',
                          },
                        ]}
                        numberOfLines={1}
                      >
                        {channel.name}
                      </Text>

                      <View style={styles.drawerRowMeta}>
                        {channel.isMuted ? (
                          <Ionicons
                            name="notifications-off-outline"
                            size={14}
                            color={
                              isSelected
                                ? theme.colors.onPine
                                : theme.colors.inkMuted
                            }
                          />
                        ) : null}
                        <Text
                          style={[
                            styles.drawerMemberCount,
                            {
                              color: isSelected
                                ? theme.colors.onPine
                                : theme.colors.inkMuted,
                            },
                          ]}
                        >
                          {channel.memberUserIds.length}
                        </Text>
                        {hasUnread ? (
                          <View
                            style={[
                              styles.drawerUnreadPill,
                              { backgroundColor: theme.colors.sandstone },
                            ]}
                          >
                            <Text
                              style={[
                                styles.drawerUnreadText,
                                { color: theme.colors.onSandstone },
                              ]}
                            >
                              {channel.unreadCount}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>

            {/* SafeSport Footer */}
            <View
              style={[
                styles.drawerFooter,
                {
                  borderTopColor: theme.colors.border,
                  backgroundColor: theme.colors.pineSoft,
                },
              ]}
            >
              <Ionicons
                name="shield-checkmark"
                size={15}
                color={theme.colors.pine}
              />
              <Text
                style={[styles.drawerFooterText, { color: theme.colors.pine }]}
              >
                Parents auto-attached · Zero 1-on-1 minor DMs
              </Text>
            </View>
          </Animated.View>
        </View>
      </Modal>

      {/* Manage Channel Members Modal Sheet */}
      <Modal
        visible={showMembersModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowMembersModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss members sheet"
            style={styles.flexOne}
            onPress={() => setShowMembersModal(false)}
          />
          <View
            style={[
              styles.sheetContainer,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.borderStrong },
              ]}
            />

            {/* Sheet Header */}
            <View
              style={[
                styles.sheetHeader,
                { borderBottomColor: theme.colors.border },
              ]}
            >
              <View style={styles.sheetHeaderTitleCol}>
                <View style={styles.sheetChannelNameRow}>
                  {activePrefixIcon ? (
                    <Ionicons
                      name={activePrefixIcon}
                      size={18}
                      color={
                        activeChannel?.type === 'supervised'
                          ? theme.colors.sandstone
                          : theme.colors.pine
                      }
                    />
                  ) : (
                    <Text
                      style={[styles.sheetHash, { color: theme.colors.pine }]}
                    >
                      #
                    </Text>
                  )}
                  <Text
                    style={[styles.sheetTitle, { color: theme.colors.ink }]}
                    numberOfLines={1}
                  >
                    {activeChannel?.name ?? '#general'}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.sheetSubtitle,
                    { color: theme.colors.inkMuted },
                  ]}
                >
                  {activeChannelMembers.length}{' '}
                  {activeChannelMembers.length === 1 ? 'member' : 'members'} ·{' '}
                  {activeChannel?.type === 'supervised'
                    ? 'SafeSport Supervised Thread'
                    : activeIsTeamWide
                      ? 'Team-wide default channel'
                      : 'Scoped ride group channel'}
                </Text>
              </View>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close channel members"
                onPress={() => setShowMembersModal(false)}
                style={styles.modalCloseTouch}
              >
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {/* Inline Feedback / SafeSport Guardrail Warning */}
              {memberFeedback ? (
                <View
                  style={[
                    styles.feedbackBanner,
                    {
                      backgroundColor:
                        memberFeedback.tone === 'pine'
                          ? theme.colors.pineSoft
                          : theme.colors.sandstoneSoft,
                      borderColor:
                        memberFeedback.tone === 'pine'
                          ? theme.colors.pine
                          : memberFeedback.tone === 'danger'
                            ? theme.colors.danger
                            : theme.colors.sandstone,
                    },
                  ]}
                >
                  <Ionicons
                    name={
                      memberFeedback.tone === 'pine'
                        ? 'checkmark-circle'
                        : 'shield-checkmark'
                    }
                    size={18}
                    color={
                      memberFeedback.tone === 'pine'
                        ? theme.colors.pine
                        : memberFeedback.tone === 'danger'
                          ? theme.colors.danger
                          : theme.colors.sandstone
                    }
                  />
                  <Text
                    style={[
                      styles.feedbackBannerText,
                      {
                        color:
                          memberFeedback.tone === 'pine'
                            ? theme.colors.pine
                            : memberFeedback.tone === 'danger'
                              ? theme.colors.danger
                              : theme.colors.sandstone,
                      },
                    ]}
                  >
                    {memberFeedback.text}
                  </Text>
                </View>
              ) : null}

              {/* Team-Wide Channel Notice + Scoped Channel Shortcut */}
              {activeIsTeamWide ? (
                <View
                  style={[
                    styles.infoBannerBox,
                    {
                      backgroundColor: theme.colors.pineSoft,
                      borderColor: theme.colors.pine,
                    },
                  ]}
                >
                  <View style={styles.infoBannerHeader}>
                    <Ionicons
                      name="people"
                      size={18}
                      color={theme.colors.pine}
                    />
                    <Text
                      style={[
                        styles.infoBannerText,
                        { color: theme.colors.pine },
                      ]}
                    >
                      Team-wide channel — every squad member has access
                      automatically.
                    </Text>
                  </View>
                  {isFieldOps ? (
                    <PrimaryButton
                      label="Create a Scoped Channel"
                      iconName="add-circle-outline"
                      onPress={() => {
                        setShowMembersModal(false);
                        openNewChannelModal();
                      }}
                    />
                  ) : null}
                </View>
              ) : !isFieldOps ? (
                <View
                  style={[
                    styles.infoBannerBox,
                    {
                      backgroundColor: theme.colors.surfaceSubtle,
                      borderColor: theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.infoBannerText,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    Signed in as {session.role}. Coaches and team admins manage
                    channel membership.
                  </Text>
                </View>
              ) : null}

              {/* Current Members Section */}
              <Text
                style={[
                  styles.sheetSectionLabel,
                  { color: theme.colors.inkMuted },
                ]}
              >
                MEMBERS ({activeChannelMembers.length})
              </Text>

              <View
                style={[
                  styles.memberListBox,
                  {
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.bg,
                  },
                ]}
              >
                {activeChannelMembers.map((member, idx) => {
                  const avatarColors = avatarPaletteForRole(member.role);
                  const isSelf = member.userId === session.userId;
                  const protection = activeChannel
                    ? isProtectedSupervisedMember(
                        activeChannel,
                        member.userId,
                        teamDirectory,
                        riders,
                      )
                    : null;

                  return (
                    <View
                      key={member.userId}
                      style={[
                        styles.memberRow,
                        idx < activeChannelMembers.length - 1
                          ? {
                              borderBottomWidth: 1,
                              borderBottomColor: theme.colors.border,
                            }
                          : undefined,
                      ]}
                    >
                      <View
                        style={[
                          styles.memberAvatar,
                          {
                            backgroundColor: avatarColors.bg,
                            borderColor: avatarColors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.memberAvatarText,
                            { color: avatarColors.fg },
                          ]}
                        >
                          {member.avatarInitials}
                        </Text>
                      </View>

                      <View style={styles.memberInfoCol}>
                        <View style={styles.memberNameRow}>
                          <Text
                            style={[
                              styles.memberName,
                              { color: theme.colors.ink },
                            ]}
                            numberOfLines={1}
                          >
                            {member.name}
                            {isSelf ? ' (You)' : ''}
                          </Text>
                        </View>
                        <View style={styles.memberBadgesRow}>
                          <Badge
                            label={member.roleLabel}
                            tone={
                              isStaffRole(member.role)
                                ? 'pine'
                                : member.role === 'Parent'
                                  ? 'sandstone'
                                  : 'neutral'
                            }
                          />
                          {protection ? (
                            <Badge
                              label="SafeSport"
                              tone="pine"
                              iconName="shield-checkmark"
                            />
                          ) : null}
                        </View>
                      </View>

                      {!activeIsTeamWide && isFieldOps ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${member.name}`}
                          onPress={() => handleRemoveMember(member)}
                          style={({ pressed }) => [
                            styles.removeMemberBtn,
                            {
                              borderColor: protection
                                ? theme.colors.border
                                : theme.colors.danger,
                              backgroundColor: pressed
                                ? theme.colors.surfaceSubtle
                                : theme.colors.surface,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.removeMemberText,
                              {
                                color: protection
                                  ? theme.colors.inkMuted
                                  : theme.colors.danger,
                              },
                            ]}
                          >
                            Remove
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </View>

              {/* Add People to Channel Section (Staff on Scoped & Supervised Channels) */}
              {!activeIsTeamWide && isFieldOps ? (
                <View style={styles.addPeopleSection}>
                  <Text
                    style={[
                      styles.sheetSectionLabel,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    ADD PEOPLE TO CHANNEL
                  </Text>

                  <View
                    style={[
                      styles.memberSearchBox,
                      {
                        backgroundColor: theme.colors.bg,
                        borderColor: theme.colors.borderStrong,
                      },
                    ]}
                  >
                    <Ionicons
                      name="search"
                      size={16}
                      color={theme.colors.inkMuted}
                    />
                    <TextInput
                      value={memberSearch}
                      onChangeText={setMemberSearch}
                      placeholder="Search coaches, parents, athletes..."
                      placeholderTextColor={theme.colors.inkMuted}
                      style={[
                        styles.memberSearchInput,
                        { color: theme.colors.ink },
                      ]}
                    />
                    {memberSearch.length > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setMemberSearch('')}
                        hitSlop={8}
                      >
                        <Ionicons
                          name="close-circle"
                          size={16}
                          color={theme.colors.inkMuted}
                        />
                      </Pressable>
                    ) : null}
                  </View>

                  {addableDirectoryMembers.length === 0 ? (
                    <Text
                      style={[
                        styles.emptyAddText,
                        { color: theme.colors.inkMuted },
                      ]}
                    >
                      {memberSearch.trim()
                        ? `No squad members matching "${memberSearch}".`
                        : 'All squad members are already in this channel.'}
                    </Text>
                  ) : (
                    <View
                      style={[
                        styles.memberListBox,
                        {
                          borderColor: theme.colors.border,
                          backgroundColor: theme.colors.bg,
                        },
                      ]}
                    >
                      {addableDirectoryMembers.map((member, idx) => {
                        const avatarColors = avatarPaletteForRole(member.role);
                        return (
                          <View
                            key={member.userId}
                            style={[
                              styles.memberRow,
                              idx < addableDirectoryMembers.length - 1
                                ? {
                                    borderBottomWidth: 1,
                                    borderBottomColor: theme.colors.border,
                                  }
                                : undefined,
                            ]}
                          >
                            <View
                              style={[
                                styles.memberAvatar,
                                {
                                  backgroundColor: avatarColors.bg,
                                  borderColor: avatarColors.border,
                                },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.memberAvatarText,
                                  { color: avatarColors.fg },
                                ]}
                              >
                                {member.avatarInitials}
                              </Text>
                            </View>

                            <View style={styles.memberInfoCol}>
                              <Text
                                style={[
                                  styles.memberName,
                                  { color: theme.colors.ink },
                                ]}
                                numberOfLines={1}
                              >
                                {member.name}
                              </Text>
                              <View style={styles.memberBadgesRow}>
                                <Badge
                                  label={member.roleLabel}
                                  tone={
                                    isStaffRole(member.role)
                                      ? 'pine'
                                      : member.role === 'Parent'
                                        ? 'sandstone'
                                        : 'neutral'
                                  }
                                />
                              </View>
                            </View>

                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Add ${member.name}`}
                              onPress={() => handleAddMember(member)}
                              style={({ pressed }) => [
                                styles.addMemberBtn,
                                {
                                  backgroundColor: pressed
                                    ? theme.colors.pineHover
                                    : theme.colors.pine,
                                },
                              ]}
                            >
                              <Ionicons
                                name="add"
                                size={15}
                                color={theme.colors.onPine}
                              />
                              <Text
                                style={[
                                  styles.addMemberText,
                                  { color: theme.colors.onPine },
                                ]}
                              >
                                Add
                              </Text>
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : null}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* New Scoped Channel Modal (Staff) */}
      <Modal
        visible={showNewChannelModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowNewChannelModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            accessibilityRole="button"
            style={styles.flexOne}
            onPress={() => setShowNewChannelModal(false)}
          />
          <View
            style={[
              styles.sheetContainer,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.borderStrong },
              ]}
            />
            <View
              style={[
                styles.sheetHeader,
                { borderBottomColor: theme.colors.border },
              ]}
            >
              <View style={styles.sheetHeaderTitleCol}>
                <Text style={[styles.sheetTitle, { color: theme.colors.ink }]}>
                  New Channel
                </Text>
                <Text
                  style={[
                    styles.sheetSubtitle,
                    { color: theme.colors.inkMuted },
                  ]}
                >
                  Create a scoped ride group or race crew channel
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close new channel modal"
                onPress={() => setShowNewChannelModal(false)}
                style={styles.modalCloseTouch}
              >
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={[styles.fieldLabel, { color: theme.colors.ink }]}>
                Channel Name
              </Text>
              <TextInput
                value={newChannelName}
                onChangeText={(text) => {
                  setNewChannelName(text);
                  setNewChannelError(null);
                }}
                placeholder="e.g. varsity-climbers or pit-crew"
                placeholderTextColor={theme.colors.inkMuted}
                autoCapitalize="none"
                style={[
                  styles.modalInput,
                  {
                    color: theme.colors.ink,
                    backgroundColor: theme.colors.bg,
                    borderColor: theme.colors.borderStrong,
                  },
                ]}
              />

              {slugPreview ? (
                <View style={styles.slugPreviewRow}>
                  <Text
                    style={[
                      styles.slugPreviewLabel,
                      { color: theme.colors.inkMuted },
                    ]}
                  >
                    Channel slug:
                  </Text>
                  <Badge
                    label={slugPreview}
                    tone="pine"
                    iconName="lock-closed-outline"
                  />
                </View>
              ) : null}

              {newChannelError ? (
                <Text
                  style={[styles.errorText, { color: theme.colors.danger }]}
                >
                  {newChannelError}
                </Text>
              ) : null}

              <Text style={[styles.fieldLabel, { color: theme.colors.ink }]}>
                Description (Optional)
              </Text>
              <TextInput
                value={newChannelDesc}
                onChangeText={setNewChannelDesc}
                placeholder="What is this channel for?"
                placeholderTextColor={theme.colors.inkMuted}
                style={[
                  styles.modalInput,
                  {
                    color: theme.colors.ink,
                    backgroundColor: theme.colors.bg,
                    borderColor: theme.colors.borderStrong,
                  },
                ]}
              />

              <Text style={[styles.fieldLabel, { color: theme.colors.ink }]}>
                Initial Members ({newChannelMemberIds.length} selected)
              </Text>
              <View
                style={[
                  styles.memberListBox,
                  {
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.bg,
                  },
                ]}
              >
                {teamDirectory.map((member, idx) => {
                  const isSelf = member.userId === session.userId;
                  const checked =
                    isSelf || newChannelMemberIds.includes(member.userId);
                  const avatarColors = avatarPaletteForRole(member.role);

                  return (
                    <Pressable
                      key={member.userId}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      onPress={() => handleToggleNewChannelMember(member.userId)}
                      style={[
                        styles.memberRow,
                        idx < teamDirectory.length - 1
                          ? {
                              borderBottomWidth: 1,
                              borderBottomColor: theme.colors.border,
                            }
                          : undefined,
                      ]}
                    >
                      <View
                        style={[
                          styles.memberAvatar,
                          {
                            backgroundColor: avatarColors.bg,
                            borderColor: avatarColors.border,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.memberAvatarText,
                            { color: avatarColors.fg },
                          ]}
                        >
                          {member.avatarInitials}
                        </Text>
                      </View>
                      <View style={styles.memberInfoCol}>
                        <Text
                          style={[
                            styles.memberName,
                            { color: theme.colors.ink },
                          ]}
                          numberOfLines={1}
                        >
                          {member.name}
                          {isSelf ? ' (You)' : ''}
                        </Text>
                        <Text
                          style={[
                            styles.memberSubText,
                            { color: theme.colors.inkMuted },
                          ]}
                          numberOfLines={1}
                        >
                          {member.roleLabel}
                          {member.subtitle ? ` · ${member.subtitle}` : ''}
                        </Text>
                      </View>
                      <Ionicons
                        name={checked ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={
                          checked ? theme.colors.pine : theme.colors.inkMuted
                        }
                      />
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.modalButtonsRow}>
                <SecondaryButton
                  label="Cancel"
                  onPress={() => setShowNewChannelModal(false)}
                  style={styles.flexOne}
                />
                <PrimaryButton
                  label="Create Channel"
                  iconName="add-circle-outline"
                  onPress={handleCreateChannel}
                  disabled={!slugPreview}
                  style={styles.flexOne}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* New SafeSport Supervised Thread Modal */}
      <Modal
        visible={showNewThreadModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowNewThreadModal(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            accessibilityRole="button"
            style={styles.flexOne}
            onPress={() => setShowNewThreadModal(false)}
          />
          <View
            style={[
              styles.sheetContainer,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            <View
              style={[
                styles.sheetHandle,
                { backgroundColor: theme.colors.borderStrong },
              ]}
            />
            <View
              style={[
                styles.sheetHeader,
                { borderBottomColor: theme.colors.border },
              ]}
            >
              <View style={styles.sheetHeaderTitleCol}>
                <Badge
                  label="SafeSport & COPPA Guard"
                  tone="pine"
                  iconName="shield-checkmark"
                />
                <Text
                  style={[
                    styles.sheetTitle,
                    styles.sheetTitleSpaced,
                    { color: theme.colors.ink },
                  ]}
                >
                  New Supervised Thread
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close new supervised thread modal"
                onPress={() => setShowNewThreadModal(false)}
                style={styles.modalCloseTouch}
              >
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>

            <ScrollView
              style={styles.sheetScroll}
              contentContainerStyle={styles.sheetScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={[styles.modalBody, { color: theme.colors.inkMuted }]}>
                SquadLogic prohibits 1-on-1 adult↔minor direct messages. Select
                an athlete (13+) and their linked Parent is attached
                automatically.
              </Text>

              <Text style={[styles.fieldLabel, { color: theme.colors.ink }]}>
                Select Athlete (13+)
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.athletePickerRow}
              >
                {riders.map((rider) => {
                  const chosen =
                    rider.athleteId === selectedRiderForModal?.athleteId;
                  return (
                    <Pressable
                      key={rider.athleteId}
                      accessibilityRole="button"
                      onPress={() => setSelectedAthleteId(rider.athleteId)}
                      style={[
                        styles.athleteChip,
                        {
                          backgroundColor: chosen
                            ? theme.colors.pine
                            : theme.colors.surfaceSubtle,
                          borderColor: chosen
                            ? theme.colors.pine
                            : theme.colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.athleteChipText,
                          {
                            color: chosen
                              ? theme.colors.onPine
                              : theme.colors.ink,
                          },
                        ]}
                      >
                        {rider.fullName} ({rider.age})
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {selectedRiderForModal ? (
                <View
                  style={[
                    styles.autoParentBox,
                    {
                      backgroundColor: theme.colors.pineSoft,
                      borderColor: theme.colors.pine,
                    },
                  ]}
                >
                  <Ionicons
                    name="people"
                    size={16}
                    color={theme.colors.pine}
                  />
                  <Text
                    style={[
                      styles.autoParentText,
                      { color: theme.colors.pine },
                    ]}
                  >
                    Auto-Attached Guardian:{' '}
                    {selectedRiderForModal.linkedParentName}
                  </Text>
                </View>
              ) : null}

              <Text style={[styles.fieldLabel, { color: theme.colors.ink }]}>
                Topic
              </Text>
              <TextInput
                value={threadTopic}
                onChangeText={setThreadTopic}
                placeholder="e.g. Saturday Skills Clinic bike setup"
                placeholderTextColor={theme.colors.inkMuted}
                style={[
                  styles.modalInput,
                  {
                    color: theme.colors.ink,
                    backgroundColor: theme.colors.bg,
                    borderColor: theme.colors.borderStrong,
                  },
                ]}
              />

              <View style={styles.modalButtonsRow}>
                <SecondaryButton
                  label="Cancel"
                  onPress={() => setShowNewThreadModal(false)}
                  style={styles.flexOne}
                />
                <PrimaryButton
                  label="Create Thread"
                  iconName="shield-checkmark"
                  onPress={handleCreateSupervisedThread}
                  style={styles.flexOne}
                />
              </View>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  flexOne: {
    flex: 1,
  },
  // Compact Slack Top Header
  slackHeader: {
    minHeight: 58,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hamburgerBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  hamburgerUnreadBadge: {
    position: 'absolute',
    top: 4,
    right: 2,
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 9999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hamburgerUnreadText: {
    fontSize: 10,
    fontWeight: '800',
  },
  headerCenterBtn: {
    flex: 1,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  headerHash: {
    fontSize: 17,
    fontWeight: '800',
  },
  headerChannelName: {
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  headerSubtitle: {
    fontSize: 12,
    marginTop: 1,
  },
  headerMembersBtn: {
    minHeight: 44,
    minWidth: 52,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  headerMembersCount: {
    fontSize: 13,
    fontWeight: '700',
  },

  // Message Feed
  feedContent: {
    paddingBottom: 16,
  },
  feedTopPad: {
    paddingHorizontal: 14,
    paddingTop: 10,
  },
  safeSportStrip: {
    marginHorizontal: 14,
    marginTop: 8,
    marginBottom: 4,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 7,
  },
  safeSportTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  safeSportHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  safeSportTitle: {
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  safeSportManageLink: {
    minHeight: 28,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  safeSportManageText: {
    fontSize: 12,
    fontWeight: '800',
    textDecorationLine: 'underline',
  },
  safeSportSub: {
    fontSize: 12,
    lineHeight: 17,
  },
  participantChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  channelIntroStrip: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  channelIntroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  channelIntroTextCol: {
    flex: 1,
    gap: 2,
  },
  channelIntroTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  channelIntroDesc: {
    fontSize: 12,
    lineHeight: 17,
  },
  mutePillBtn: {
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: 9999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  mutePillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  inlineNoticeBanner: {
    marginHorizontal: 14,
    marginTop: 8,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inlineNoticeText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 17,
  },
  emptyFeedBox: {
    paddingHorizontal: 24,
    paddingVertical: 40,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },

  // System Event Row
  systemEventRow: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    gap: 4,
  },
  systemEventPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 9999,
    borderWidth: 1,
  },
  systemEventText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  systemEventTime: {
    fontSize: 10,
    fontWeight: '500',
  },

  // Slack Message Row
  slackMsgRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  msgAvatar: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  msgAvatarText: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  msgCol: {
    flex: 1,
    gap: 4,
  },
  msgMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  msgAuthor: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.1,
  },
  compactRolePill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  compactRoleText: {
    fontSize: 10,
    fontWeight: '700',
  },
  msgTime: {
    fontSize: 11,
    fontWeight: '500',
  },
  msgBody: {
    fontSize: 15,
    lineHeight: 21,
  },
  reportedWrap: {
    marginTop: 2,
  },
  msgActionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  replyCountPill: {
    minHeight: 30,
    paddingHorizontal: 10,
    borderRadius: 9999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  replyCountText: {
    fontSize: 12,
    fontWeight: '700',
  },
  moreDotsBtn: {
    minWidth: 36,
    minHeight: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlineModerationRow: {
    marginTop: 6,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
  },
  modChipBtn: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  modChipText: {
    fontSize: 12,
    fontWeight: '700',
  },

  // Inline Thread Replies
  threadContainer: {
    marginTop: 8,
    borderLeftWidth: 3,
    borderRadius: 8,
    padding: 10,
    gap: 10,
  },
  replyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  replyAvatar: {
    width: 26,
    height: 26,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  replyAvatarText: {
    fontSize: 10,
    fontWeight: '800',
  },
  replyHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  replyAuthor: {
    fontSize: 13,
    fontWeight: '700',
  },
  replyBody: {
    fontSize: 14,
    lineHeight: 19,
    marginTop: 2,
  },
  replyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  replyInput: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    fontSize: 14,
  },
  replySendBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Sticky Bottom Composer
  composerBar: {
    borderTopWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 15,
  },
  composerSendBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // Slide-Over Workspace Drawer
  drawerOverlayRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  drawerBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
  },
  drawerPanel: {
    height: '100%',
    borderRightWidth: 1,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 4, height: 0 },
    elevation: 12,
  },
  workspaceHeader: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  workspaceTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  workspaceIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workspaceTitleCol: {
    flex: 1,
  },
  workspaceName: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  workspaceRegion: {
    fontSize: 12,
    marginTop: 1,
  },
  drawerCloseBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signedInStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  onlineDot: {
    width: 8,
    height: 8,
    borderRadius: 9999,
  },
  signedInName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  drawerSearchWrap: {
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  drawerSearchBox: {
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  drawerSearchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 6,
  },
  drawerScrollContent: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 2,
  },
  drawerSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 2,
  },
  drawerSectionSpaced: {
    marginTop: 14,
  },
  drawerSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  drawerSectionAddBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerEmptyText: {
    fontSize: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  drawerRow: {
    minHeight: 46,
    borderRadius: 10,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  drawerRowPrefix: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerHashPrefix: {
    fontSize: 16,
    fontWeight: '800',
  },
  drawerRowName: {
    flex: 1,
    fontSize: 14,
  },
  drawerRowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  drawerMemberCount: {
    fontSize: 12,
    fontWeight: '600',
  },
  drawerUnreadPill: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  drawerUnreadText: {
    fontSize: 11,
    fontWeight: '800',
  },
  drawerFooter: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  drawerFooterText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '700',
  },

  // Bottom-Sheet Modals (Members, New Channel, New Supervised Thread)
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    maxHeight: '88%',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingTop: 8,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 9999,
    alignSelf: 'center',
    marginBottom: 8,
    opacity: 0.45,
  },
  sheetHeader: {
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  sheetHeaderTitleCol: {
    flex: 1,
  },
  sheetChannelNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sheetHash: {
    fontSize: 19,
    fontWeight: '800',
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.2,
    flexShrink: 1,
  },
  sheetTitleSpaced: {
    marginTop: 6,
  },
  sheetSubtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  modalCloseTouch: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetScroll: {
    flexGrow: 0,
  },
  sheetScrollContent: {
    padding: 16,
    gap: 12,
  },
  feedbackBanner: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  feedbackBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
  },
  infoBannerBox: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 10,
  },
  infoBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  sheetSectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    marginTop: 4,
  },
  memberListBox: {
    borderWidth: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  memberAvatar: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberAvatarText: {
    fontSize: 13,
    fontWeight: '800',
  },
  memberInfoCol: {
    flex: 1,
    gap: 4,
  },
  memberNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  memberName: {
    fontSize: 14,
    fontWeight: '700',
  },
  memberSubText: {
    fontSize: 12,
  },
  memberBadgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  removeMemberBtn: {
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeMemberText: {
    fontSize: 12,
    fontWeight: '700',
  },
  addPeopleSection: {
    marginTop: 6,
    gap: 10,
  },
  memberSearchBox: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  memberSearchInput: {
    flex: 1,
    fontSize: 14,
    paddingVertical: 8,
  },
  emptyAddText: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 12,
  },
  addMemberBtn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  addMemberText: {
    fontSize: 12,
    fontWeight: '800',
  },

  // Form Controls inside Modals
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  modalInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  slugPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  slugPreviewLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12,
    fontWeight: '700',
  },
  modalBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  athletePickerRow: {
    gap: 8,
    paddingVertical: 2,
  },
  athleteChip: {
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
  },
  athleteChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  autoParentBox: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  autoParentText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
});
