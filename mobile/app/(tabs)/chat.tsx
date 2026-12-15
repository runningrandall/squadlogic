/**
 * Expo Router Team Chat & SafeSport Supervised Threads Screen (`mobile/app/(tabs)/chat.tsx`).
 *
 * Implements:
 * - Channel selector pills (`#announcements`, `#general`, `#var-enduro-group`, SafeSport Supervised Threads)
 * - SafeSport banner displaying auto-attached Parent + Coach + 13+ Athlete (`Zero 1-on-1 adult↔minor DMs`)
 * - Message list with threaded reply counts, expandable inline reply composer, and message send bar
 * - Per-message Apple Guideline 1.2 moderation actions (Report, Mute Channel, Block User — immediate local hiding)
 * - New Supervised Thread modal with automatic Parent attachment & COPPA/SafeSport guard
 */

import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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

export { chatTabRoute } from '../../src/navigation/route-manifests.js';

export default function ChatScreen() {
  const {
    session,
    theme,
    channels,
    messages,
    riders,
    blockedUserIds,
    reportedMessageIds,
    sendChatMessage,
    sendChatReply,
    createSupervisedThread,
    reportMessage,
    toggleMuteChannel,
    blockUser,
  } = useMobileApp();

  const [selectedChannelId, setSelectedChannelId] = useState<string>(
    channels[0]?.channelId ?? 'chan-announcements',
  );
  const [composerText, setComposerText] = useState('');
  const [expandedMessageId, setExpandedMessageId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [moderationNotice, setModerationNotice] = useState<string | null>(null);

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

  const visibleMessages = useMemo(() => {
    if (!activeChannel) return [];
    return messages
      .filter(
        (m) =>
          m.channelId === activeChannel.channelId &&
          !blockedUserIds.includes(m.authorUserId),
      )
      .map((m) => ({
        ...m,
        replies: m.replies.filter((r) => !blockedUserIds.includes(r.authorUserId)),
      }));
  }, [activeChannel, blockedUserIds, messages]);

  const selectedRiderForModal = useMemo(
    () => riders.find((r) => r.athleteId === selectedAthleteId) ?? riders[0],
    [riders, selectedAthleteId],
  );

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

  const handleCreateSupervisedThread = () => {
    if (!selectedRiderForModal) return;
    const created = createSupervisedThread(
      selectedRiderForModal.athleteId,
      threadTopic || 'Practice & Race Check-In',
    );
    if (created) {
      setSelectedChannelId(created.channelId);
    }
    setThreadTopic('');
    setShowNewThreadModal(false);
  };

  return (
    <ScreenContainer>
      <KeyboardAvoidingView
        style={styles.flexOne}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        <View style={styles.headerPad}>
          <SectionHeader
            title="Team Chat"
            subtitle={`${session.teamName} · ${session.role}`}
            right={
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowNewThreadModal(true)}
                style={[
                  styles.newThreadPill,
                  {
                    backgroundColor: theme.colors.pineSoft,
                    borderColor: theme.colors.pine,
                  },
                ]}
              >
                <Ionicons
                  name="shield-checkmark"
                  size={15}
                  color={theme.colors.pine}
                />
                <Text
                  style={[
                    styles.newThreadPillText,
                    { color: theme.colors.pine },
                  ]}
                >
                  Supervised
                </Text>
              </Pressable>
            }
          />
        </View>

        {/* Channel Selector Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.channelPillsRow}
          style={styles.channelPillsScroll}
        >
          {channels.map((channel) => {
            const isSelected = channel.channelId === activeChannel?.channelId;
            const isSupervised = channel.type === 'supervised';
            return (
              <Pressable
                key={channel.channelId}
                accessibilityRole="button"
                onPress={() => {
                  setSelectedChannelId(channel.channelId);
                  setModerationNotice(null);
                }}
                style={[
                  styles.channelPill,
                  {
                    backgroundColor: isSelected
                      ? isSupervised
                        ? theme.colors.sandstone
                        : theme.colors.pine
                      : theme.colors.surface,
                    borderColor: isSelected
                      ? isSupervised
                        ? theme.colors.sandstone
                        : theme.colors.pine
                      : theme.colors.borderStrong,
                  },
                ]}
              >
                {isSupervised ? (
                  <Ionicons
                    name="shield-checkmark"
                    size={14}
                    color={
                      isSelected ? theme.colors.onSandstone : theme.colors.sandstone
                    }
                    style={styles.pillIcon}
                  />
                ) : null}
                <Text
                  style={[
                    styles.channelPillText,
                    {
                      color: isSelected
                        ? isSupervised
                          ? theme.colors.onSandstone
                          : theme.colors.onPine
                        : theme.colors.ink,
                    },
                  ]}
                  numberOfLines={1}
                >
                  {channel.name}
                </Text>
                {channel.isMuted ? (
                  <Ionicons
                    name="notifications-off-outline"
                    size={13}
                    color={
                      isSelected ? theme.colors.onPine : theme.colors.inkMuted
                    }
                    style={styles.pillTrailingIcon}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Scrollable Channel Body */}
        <ScrollView
          style={styles.flexOne}
          contentContainerStyle={styles.messagesScrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <OfflineBanner />

          {/* Active Channel Banner / SafeSport Guard */}
          {activeChannel?.type === 'supervised' ? (
            <Card
              style={[
                styles.safeSportBanner,
                {
                  backgroundColor: theme.colors.pineSoft,
                  borderColor: theme.colors.pine,
                },
              ]}
            >
              <View style={styles.safeSportHeaderRow}>
                <Ionicons
                  name="shield-checkmark"
                  size={18}
                  color={theme.colors.pine}
                />
                <Text
                  style={[styles.safeSportTitle, { color: theme.colors.pine }]}
                >
                  SafeSport Supervised Thread · Zero 1-on-1 adult↔minor DMs
                </Text>
              </View>
              <Text
                style={[styles.safeSportSub, { color: theme.colors.inkMuted }]}
              >
                Linked parent/guardian is automatically attached and copied on
                every message.
              </Text>
              <View style={styles.participantChipsRow}>
                {(activeChannel.supervisedParticipants ?? []).map((p) => (
                  <Badge
                    key={p.userId}
                    label={`${p.name} · ${p.roleLabel}`}
                    tone="pine"
                  />
                ))}
              </View>
            </Card>
          ) : activeChannel ? (
            <View style={styles.channelDescRow}>
              <Text
                style={[styles.channelDescText, { color: theme.colors.inkMuted }]}
              >
                {activeChannel.description}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => toggleMuteChannel(activeChannel.channelId)}
                style={[
                  styles.muteChannelBtn,
                  {
                    borderColor: theme.colors.borderStrong,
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
                  color={theme.colors.ink}
                />
                <Text style={[styles.muteChannelText, { color: theme.colors.ink }]}>
                  {activeChannel.isMuted ? 'Muted' : 'Mute'}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {moderationNotice ? (
            <Card
              style={[
                styles.noticeCard,
                {
                  backgroundColor: theme.colors.sandstoneSoft,
                  borderColor: theme.colors.sandstone,
                },
              ]}
            >
              <Text
                style={[styles.noticeText, { color: theme.colors.sandstone }]}
              >
                {moderationNotice}
              </Text>
            </Card>
          ) : null}

          {visibleMessages.length === 0 ? (
            <Card>
              <Text style={[styles.emptyTitle, { color: theme.colors.ink }]}>
                No visible messages in this channel
              </Text>
              <Text style={[styles.emptySub, { color: theme.colors.inkMuted }]}>
                Messages from blocked users are immediately hidden per Apple
                Guideline 1.2.
              </Text>
            </Card>
          ) : (
            visibleMessages.map((msg) => {
              const isExpanded = expandedMessageId === msg.messageId;
              const isReported = reportedMessageIds.includes(msg.messageId);
              const isOwnMessage = msg.authorUserId === session.userId;

              return (
                <Card key={msg.messageId} style={styles.messageCard}>
                  <View style={styles.msgHeaderRow}>
                    <View style={styles.msgAuthorRow}>
                      <Text
                        style={[styles.msgAuthor, { color: theme.colors.ink }]}
                      >
                        {msg.authorName}
                      </Text>
                      <Badge
                        label={msg.authorRole}
                        tone={
                          msg.authorRole === 'RideLeader' ||
                          msg.authorRole === 'TeamAdmin'
                            ? 'pine'
                            : 'neutral'
                        }
                      />
                    </View>
                    <Text
                      style={[styles.msgTime, { color: theme.colors.inkMuted }]}
                    >
                      {msg.timestampLabel}
                    </Text>
                  </View>

                  <Text style={[styles.msgBody, { color: theme.colors.ink }]}>
                    {msg.body}
                  </Text>

                  {isReported ? (
                    <Badge
                      label="Reported to team admins"
                      tone="warning"
                      iconName="flag"
                    />
                  ) : null}

                  {/* Message Actions: Replies + Apple 1.2 Report / Mute / Block */}
                  <View
                    style={[
                      styles.msgFooterRow,
                      { borderTopColor: theme.colors.border },
                    ]}
                  >
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        setExpandedMessageId(isExpanded ? null : msg.messageId)
                      }
                      style={styles.msgActionTouch}
                    >
                      <Ionicons
                        name="chatbubble-ellipses-outline"
                        size={15}
                        color={theme.colors.pine}
                      />
                      <Text
                        style={[
                          styles.msgActionText,
                          { color: theme.colors.pine },
                        ]}
                      >
                        {msg.replies.length}{' '}
                        {msg.replies.length === 1 ? 'Reply' : 'Replies'}
                      </Text>
                    </Pressable>

                    {!isOwnMessage ? (
                      <View style={styles.moderationActionsRow}>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            reportMessage(msg.messageId, 'Inappropriate content');
                            setModerationNotice(
                              `Reported message from ${msg.authorName} to team admins.`,
                            );
                          }}
                          style={styles.msgActionTouch}
                        >
                          <Ionicons
                            name="flag-outline"
                            size={14}
                            color={theme.colors.warning}
                          />
                          <Text
                            style={[
                              styles.msgActionText,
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
                          }}
                          style={styles.msgActionTouch}
                        >
                          <Ionicons
                            name="notifications-off-outline"
                            size={14}
                            color={theme.colors.inkMuted}
                          />
                          <Text
                            style={[
                              styles.msgActionText,
                              { color: theme.colors.inkMuted },
                            ]}
                          >
                            Mute
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            blockUser(msg.authorUserId);
                            setModerationNotice(
                              `Blocked ${msg.authorName}. Their messages have been hidden immediately.`,
                            );
                          }}
                          style={styles.msgActionTouch}
                        >
                          <Ionicons
                            name="ban-outline"
                            size={14}
                            color={theme.colors.danger}
                          />
                          <Text
                            style={[
                              styles.msgActionText,
                              { color: theme.colors.danger },
                            ]}
                          >
                            Block
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>

                  {/* Expandable Threaded Replies */}
                  {isExpanded ? (
                    <View
                      style={[
                        styles.repliesContainer,
                        {
                          backgroundColor: theme.colors.surfaceSubtle,
                          borderColor: theme.colors.border,
                        },
                      ]}
                    >
                      {msg.replies.map((reply) => (
                        <View key={reply.replyId} style={styles.replyItem}>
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
                      ))}

                      <View style={styles.replyInputRow}>
                        <TextInput
                          value={replyDrafts[msg.messageId] ?? ''}
                          onChangeText={(text) =>
                            setReplyDrafts((prev) => ({
                              ...prev,
                              [msg.messageId]: text,
                            }))
                          }
                          placeholder="Write a threaded reply..."
                          placeholderTextColor={theme.colors.inkMuted}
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
                          onPress={() => handleSendReply(msg.messageId)}
                          style={[
                            styles.replySendBtn,
                            { backgroundColor: theme.colors.pine },
                          ]}
                        >
                          <Ionicons
                            name="send"
                            size={16}
                            color={theme.colors.onPine}
                          />
                        </Pressable>
                      </View>
                    </View>
                  ) : null}
                </Card>
              );
            })
          )}
        </ScrollView>

        {/* Bottom Message Composer */}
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
            onPress={handleSendMessage}
            style={[
              styles.composerSendBtn,
              { backgroundColor: theme.colors.pine },
            ]}
          >
            <Ionicons name="send" size={18} color={theme.colors.onPine} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* New SafeSport Supervised Thread Modal */}
      <Modal
        visible={showNewThreadModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowNewThreadModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <Card style={styles.modalCard}>
            <View style={styles.modalHeaderRow}>
              <Badge
                label="SafeSport & COPPA Guard"
                tone="pine"
                iconName="shield-checkmark"
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowNewThreadModal(false)}
                style={styles.modalCloseTouch}
              >
                <Ionicons name="close" size={22} color={theme.colors.ink} />
              </Pressable>
            </View>

            <Text style={[styles.modalTitle, { color: theme.colors.ink }]}>
              New Supervised Thread
            </Text>
            <Text style={[styles.modalBody, { color: theme.colors.inkMuted }]}>
              SquadLogic prohibits 1-on-1 adult↔minor direct messages. Select an
              athlete (13+) and their linked Parent is attached automatically.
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
                const chosen = rider.athleteId === selectedRiderForModal?.athleteId;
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
                          color: chosen ? theme.colors.onPine : theme.colors.ink,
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
                  style={[styles.autoParentText, { color: theme.colors.pine }]}
                >
                  Auto-Attached Guardian: {selectedRiderForModal.linkedParentName}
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
  headerPad: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 6,
  },
  newThreadPill: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 9999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  newThreadPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  channelPillsScroll: {
    maxHeight: 54,
  },
  channelPillsRow: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    gap: 8,
    alignItems: 'center',
  },
  channelPill: {
    minHeight: 40,
    paddingHorizontal: 13,
    borderRadius: 9999,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  pillIcon: {
    marginRight: 5,
  },
  pillTrailingIcon: {
    marginLeft: 5,
  },
  channelPillText: {
    fontSize: 13,
    fontWeight: '700',
  },
  messagesScrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 20,
    gap: 12,
  },
  safeSportBanner: {
    gap: 8,
  },
  safeSportHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  safeSportTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '800',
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
  channelDescRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  channelDescText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
  },
  muteChannelBtn: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  muteChannelText: {
    fontSize: 12,
    fontWeight: '700',
  },
  noticeCard: {
    paddingVertical: 10,
  },
  noticeText: {
    fontSize: 13,
    fontWeight: '700',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    marginTop: 4,
    lineHeight: 18,
  },
  messageCard: {
    gap: 8,
  },
  msgHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  msgAuthorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  msgAuthor: {
    fontSize: 15,
    fontWeight: '800',
  },
  msgTime: {
    fontSize: 11,
    fontWeight: '500',
  },
  msgBody: {
    fontSize: 15,
    lineHeight: 21,
  },
  msgFooterRow: {
    borderTopWidth: 1,
    paddingTop: 8,
    marginTop: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  moderationActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  msgActionTouch: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  msgActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  repliesContainer: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    gap: 10,
  },
  replyItem: {
    gap: 3,
  },
  replyHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  replyAuthor: {
    fontSize: 13,
    fontWeight: '700',
  },
  replyBody: {
    fontSize: 14,
    lineHeight: 19,
  },
  replyInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  replyInput: {
    flex: 1,
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
  },
  replySendBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerBar: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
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
  modalBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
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
  modalInput: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  modalButtonsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
});
