/**
 * Zero-dependency typed REST API client for SquadLogic web and Expo mobile apps.
 *
 * - Attaches `Authorization: Bearer <token>` when a token is provided.
 * - Sets `Content-Type: application/json` ONLY when `body !== undefined`
 *   so bodyless `DELETE` and `POST`/`PUT` calls never trigger Fastify empty-body errors.
 * - Handles `204 No Content`, invokes `onUnauthorized` on `401`, and throws `ApiClientError`.
 */

import type { FamilyTeamRole, OrgRole, StaffTeamRole, UserRole } from './roles.js';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export interface SquadLogicApiClientOptions {
  baseUrl: string;
  getAccessToken: () => Promise<string | null>;
  getExtraHeaders?: () =>
    | Promise<Record<string, string | undefined>>
    | Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  onUnauthorized?: () => void;
}

export interface PaginatedResponse<T> {
  items: T[];
  cursor?: string;
}

// ── Onboarding & Organization ────────────────────────────────────────────────

export interface TeamMembershipSummary {
  teamId: string;
  teamName: string;
  role: UserRole;
}

export interface InvitationTeamAssignment {
  teamId: string;
  teamName: string;
  role: StaffTeamRole;
}

export interface InvitationSummary {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  teamId?: string;
  teamName?: string;
  orgRole?: OrgRole;
  teamAssignments?: InvitationTeamAssignment[];
  familyRole?: FamilyTeamRole;
  linkedAthleteIds?: string[];
  email?: string;
  code: string;
  role: UserRole;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface OnboardingStatus {
  hasOrganization: boolean;
  organizationId?: string;
  organizationName?: string;
  teamId?: string;
  role: string;
  orgRole?: OrgRole;
  teamMemberships: TeamMembershipSummary[];
  email: string;
  pendingInvitations: InvitationSummary[];
}

export interface JoinInvitationInput {
  code?: string;
  invitationId?: string;
}

export interface JoinInvitationResult {
  organizationId: string;
  organizationName: string;
  orgRole?: OrgRole;
  teamId?: string;
  teamName?: string;
  role: UserRole;
  familyRole?: FamilyTeamRole;
  linkedAthleteIds?: string[];
  teamAssignments: InvitationTeamAssignment[];
}

// ── Teams & Athletes ─────────────────────────────────────────────────────────

export interface TeamSummary {
  teamId: string;
  organizationId: string;
  name: string;
  sport: string;
  season: string;
  status: 'active' | 'inactive' | 'archived';
  description: string;
  maxRosterSize: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface AthleteSummary {
  athleteId: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  dateOfBirth: string | null;
  grade?: number | null;
  positions: string[];
  jerseyNumber: string | null;
  status: 'active' | 'inactive' | 'injured' | 'suspended';
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  allergies?: string | null;
  medicalConditions?: string | null;
  medications?: string | null;
  dietaryNotes?: string | null;
  userId?: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

// ── Team Chat ────────────────────────────────────────────────────────────────

export type ChatChannelType = 'announcements' | 'general' | 'ride_group' | 'supervised';

export interface ChatChannel {
  organizationId: string;
  teamId: string;
  channelId: string;
  type: ChatChannelType;
  name: string;
  description?: string;
  groupId?: string;
  athleteId?: string;
  participantUserIds?: string[];
  lastMessageAt?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatChannelSummary extends ChatChannel {
  unreadCount: number;
  isMuted: boolean;
}

export interface PublicChatMessage {
  organizationId: string;
  channelId: string;
  messageId: string;
  teamId: string;
  parentMessageId?: string;
  authorUserId: string;
  authorName: string;
  authorRole: string;
  body: string;
  replyCount: number;
  reportedCount: number;
  isDeleted: boolean;
  deletedAt?: string;
  deletedByUserId?: string;
  createdAt: string;
}

export interface ListChatMessagesOptions {
  after?: string;
  limit?: number;
}

export interface ListChatMessagesResult {
  items: PublicChatMessage[];
  latestMessageId?: string;
}

export interface ListChatRepliesResult {
  parent: PublicChatMessage;
  items: PublicChatMessage[];
}

export interface PostChatMessageInput {
  body: string;
  parentMessageId?: string;
}

export interface CreateChatChannelInput {
  type?: 'general' | 'ride_group';
  name: string;
  description?: string;
  groupId?: string;
  participantUserIds?: string[];
}

export interface CreateSupervisedThreadInput {
  athleteId: string;
  additionalAdultUserIds?: string[];
  name?: string;
}

export interface ChatReport {
  organizationId: string;
  teamId: string;
  reportId: string;
  channelId: string;
  messageId: string;
  reporterUserId: string;
  reason: string;
  status: 'open' | 'reviewed' | 'dismissed';
  reviewedByUserId?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatReadCursor {
  organizationId: string;
  userId: string;
  channelId: string;
  lastReadAt: string;
  lastReadMessageId: string;
}

export interface ChatMuteBlock {
  organizationId: string;
  userId: string;
  kind: 'mute_channel' | 'block_user';
  targetId: string;
  createdAt: string;
}

// ── Schedule, Trailhead & Race Day ───────────────────────────────────────────

export type PracticeEventType =
  | 'practice'
  | 'skills'
  | 'time_trial'
  | 'trail_work'
  | 'race'
  | 'social';

export type WeatherStatus = 'scheduled' | 'modified' | 'cancelled';

export interface SessionPlan {
  warmup: string;
  skillFocus: string;
  mainSet: string;
  coachNotes: string;
  templateId?: string;
  templateTitle?: string;
}

export interface PracticeEvent {
  eventId: string;
  organizationId: string;
  teamId: string;
  type: PracticeEventType;
  title: string;
  startsAt: string;
  endsAt: string;
  locationName: string;
  trailheadUrl?: string | null;
  trailSyncBooked: boolean;
  weatherStatus: WeatherStatus;
  weatherNote?: string | null;
  sessionPlan?: SessionPlan | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrailheadMedicalCard {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade: number | null;
  groupId: string | null;
  groupName: string;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  allergies: string | null;
  medicalConditions: string | null;
  medications: string | null;
  dietaryNotes: string | null;
}

export interface AttendanceRecord {
  organizationId: string;
  eventId: string;
  teamId: string;
  athleteId: string;
  eventDate: string;
  groupId?: string | null;
  abcdePassed: boolean;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  checkedInBy: string;
  clientMutationId: string;
  notes?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrailheadPack {
  generatedAt: string;
  event: PracticeEvent;
  groups: { groupId: string; name: string }[];
  riders: TrailheadMedicalCard[];
  attendance: AttendanceRecord[];
}

export interface AttendanceBatchItemInput {
  athleteId: string;
  groupId?: string | null;
  abcdePassed?: boolean;
  checkedInAt?: string | null;
  checkedOutAt?: string | null;
  clientMutationId: string;
  notes?: string;
}

export interface SubmitAttendanceInput {
  records: AttendanceBatchItemInput[];
}

export interface AttendanceBatchSyncResult {
  synced: number;
  skipped: number;
  items: AttendanceRecord[];
}

export type SeriesStage =
  | 'region_1'
  | 'region_2'
  | 'region_3'
  | 'region_4'
  | 'state'
  | 'other';

export type RaceResultStatus = 'finished' | 'dns' | 'dnf';

export interface RaceSummary {
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  totalEntries: number;
  starters: number;
  finishers: number;
  dnsCount: number;
  dnfCount: number;
  totalTeamPoints: number;
  podiums: number;
}

export interface RaceResult {
  organizationId: string;
  teamId: string;
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  athleteId: string;
  athleteName: string;
  category: string;
  status: RaceResultStatus;
  finishPlace?: number;
  categorySize?: number;
  callUpPosition?: number;
  teamPoints: number;
  totalTimeSeconds?: number;
  lapSplitsSeconds: number[];
  source: 'manual' | 'csv_import' | 'lap_tapper';
  clientMutationId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeamRaceSeasonOverview {
  teamId: string;
  seasonYear: number | null;
  raceId: string | null;
  availableSeasons: number[];
  teamSeasonPoints: number;
  races: RaceSummary[];
  results: RaceResult[];
}

export interface LapTapperEntryInput {
  athleteId: string;
  athleteName?: string;
  category?: string;
  status?: RaceResultStatus;
  lapSplitsSeconds?: number[];
  totalTimeSeconds?: number;
  clientMutationId: string;
  notes?: string;
}

export interface SubmitRaceLapInput {
  raceId?: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  laps: LapTapperEntryInput[];
}

export interface LapTapperSyncReport {
  raceId: string;
  synced: number;
  skipped: number;
  results: RaceResult[];
}

// ── Push Devices, Notification Preferences & Account ─────────────────────────

export type DevicePlatform = 'ios' | 'android' | 'web';
export type PushProvider = 'expo' | 'apns' | 'fcm';

export interface DeviceToken {
  organizationId: string;
  userId: string;
  deviceId: string;
  platform: DevicePlatform;
  provider: PushProvider;
  pushToken: string;
  enabled: boolean;
  disabledReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegisterDeviceInput {
  deviceId: string;
  platform: DevicePlatform;
  provider: PushProvider;
  pushToken: string;
}

export interface NotificationPreferences {
  weatherAlerts: boolean;
  practiceChanges: boolean;
  urgentAnnouncements: boolean;
  chatMessages: boolean;
  updatedAt?: string;
}

export interface UpdateNotificationPreferencesInput {
  weatherAlerts?: boolean;
  practiceChanges?: boolean;
  urgentAnnouncements?: boolean;
  chatMessages?: boolean;
}

export interface DeleteAccountResult {
  deleted: true;
}

// ── Client Implementation ────────────────────────────────────────────────────

function enc(segment: string): string {
  return encodeURIComponent(segment);
}

function buildQueryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
}

async function parseErrorBody(
  response: Response,
): Promise<{ message?: string; code?: string }> {
  try {
    const text = await response.text();
    if (!text) return {};
    const parsed = JSON.parse(text) as Record<string, unknown>;
    return {
      message: typeof parsed.message === 'string' ? parsed.message : undefined,
      code: typeof parsed.code === 'string' ? parsed.code : undefined,
    };
  } catch {
    return {};
  }
}

export class SquadLogicApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken: () => Promise<string | null>;
  private readonly getExtraHeaders?: SquadLogicApiClientOptions['getExtraHeaders'];
  private readonly fetchImpl: typeof fetch;
  private readonly onUnauthorized?: () => void;

  constructor(options: SquadLogicApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.getAccessToken = options.getAccessToken;
    this.getExtraHeaders = options.getExtraHeaders;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.onUnauthorized = options.onUnauthorized;
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<T> {
    const hasBody = body !== undefined;
    const headers: Record<string, string> = {};

    if (this.getExtraHeaders) {
      const extra = await this.getExtraHeaders();
      for (const [key, value] of Object.entries(extra)) {
        if (value !== undefined && value !== '') {
          headers[key] = value;
        }
      }
    }

    const token = await this.getAccessToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    // Critical Fastify safety: only emit Content-Type when a JSON payload is actually sent.
    if (hasBody) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers,
      ...(hasBody ? { body: JSON.stringify(body) } : {}),
    });

    if (response.status === 401) {
      const errBody = await parseErrorBody(response);
      this.onUnauthorized?.();
      throw new ApiClientError(
        errBody.message ?? 'Unauthorized',
        401,
        errBody.code,
      );
    }

    if (!response.ok) {
      const errBody = await parseErrorBody(response);
      throw new ApiClientError(
        errBody.message ?? `Request failed with status ${response.status}`,
        response.status,
        errBody.code,
      );
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const text = await response.text();
    if (!text) {
      return undefined as T;
    }

    return JSON.parse(text) as T;
  }

  // ── Onboarding ─────────────────────────────────────────────────────────────

  getOnboardingStatus(): Promise<OnboardingStatus> {
    return this.request<OnboardingStatus>('GET', '/onboarding/status');
  }

  joinInvitation(payload: JoinInvitationInput): Promise<JoinInvitationResult> {
    return this.request<JoinInvitationResult>('POST', '/onboarding/join', payload);
  }

  // ── Teams & My Athletes ────────────────────────────────────────────────────

  listTeams(options?: {
    cursor?: string;
    limit?: number;
  }): Promise<PaginatedResponse<TeamSummary>> {
    const qs = buildQueryString({
      cursor: options?.cursor,
      limit: options?.limit,
    });
    return this.request<PaginatedResponse<TeamSummary>>('GET', `/teams${qs}`);
  }

  listMyAthletes(): Promise<{ items: AthleteSummary[] }> {
    return this.request<{ items: AthleteSummary[] }>('GET', '/me/athletes');
  }

  // ── Team Chat & SafeSport Moderation ───────────────────────────────────────

  listChatChannels(teamId: string): Promise<{ items: ChatChannelSummary[] }> {
    return this.request<{ items: ChatChannelSummary[] }>(
      'GET',
      `/teams/${enc(teamId)}/chat/channels`,
    );
  }

  createChatChannel(
    teamId: string,
    payload: CreateChatChannelInput,
  ): Promise<ChatChannel> {
    return this.request<ChatChannel>(
      'POST',
      `/teams/${enc(teamId)}/chat/channels`,
      payload,
    );
  }

  addChatChannelMember(
    teamId: string,
    channelId: string,
    userId: string,
  ): Promise<ChatChannel> {
    return this.request<ChatChannel>(
      'POST',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/members`,
      { userId },
    );
  }

  removeChatChannelMember(
    teamId: string,
    channelId: string,
    userId: string,
  ): Promise<ChatChannel> {
    return this.request<ChatChannel>(
      'DELETE',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/members/${enc(userId)}`,
    );
  }

  listChatMessages(
    teamId: string,
    channelId: string,
    options?: ListChatMessagesOptions,
  ): Promise<ListChatMessagesResult> {
    const qs = buildQueryString({
      after: options?.after,
      limit: options?.limit,
    });
    return this.request<ListChatMessagesResult>(
      'GET',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/messages${qs}`,
    );
  }

  listChatReplies(
    teamId: string,
    channelId: string,
    messageId: string,
  ): Promise<ListChatRepliesResult> {
    return this.request<ListChatRepliesResult>(
      'GET',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/messages/${enc(messageId)}/replies`,
    );
  }

  postChatMessage(
    teamId: string,
    channelId: string,
    payload: PostChatMessageInput,
  ): Promise<PublicChatMessage> {
    return this.request<PublicChatMessage>(
      'POST',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/messages`,
      payload,
    );
  }

  createSupervisedThread(
    teamId: string,
    payload: CreateSupervisedThreadInput,
  ): Promise<ChatChannel> {
    return this.request<ChatChannel>(
      'POST',
      `/teams/${enc(teamId)}/chat/supervised-threads`,
      payload,
    );
  }

  deleteChatMessage(
    teamId: string,
    channelId: string,
    messageId: string,
  ): Promise<PublicChatMessage> {
    return this.request<PublicChatMessage>(
      'DELETE',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/messages/${enc(messageId)}`,
    );
  }

  reportChatMessage(
    teamId: string,
    channelId: string,
    messageId: string,
    reason: string,
  ): Promise<ChatReport> {
    return this.request<ChatReport>(
      'POST',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/messages/${enc(messageId)}/report`,
      { reason },
    );
  }

  markChatChannelRead(
    teamId: string,
    channelId: string,
    lastReadMessageId: string,
  ): Promise<ChatReadCursor> {
    return this.request<ChatReadCursor>(
      'PUT',
      `/teams/${enc(teamId)}/chat/channels/${enc(channelId)}/read`,
      { lastReadMessageId },
    );
  }

  muteChatChannel(channelId: string): Promise<ChatMuteBlock> {
    return this.request<ChatMuteBlock>(
      'PUT',
      `/me/chat-mutes/${enc(channelId)}`,
    );
  }

  unmuteChatChannel(channelId: string): Promise<void> {
    return this.request<void>('DELETE', `/me/chat-mutes/${enc(channelId)}`);
  }

  blockChatUser(targetUserId: string): Promise<ChatMuteBlock> {
    return this.request<ChatMuteBlock>(
      'PUT',
      `/me/chat-blocks/${enc(targetUserId)}`,
    );
  }

  unblockChatUser(targetUserId: string): Promise<void> {
    return this.request<void>('DELETE', `/me/chat-blocks/${enc(targetUserId)}`);
  }

  // ── Schedule, Trailhead & Race Day ─────────────────────────────────────────

  listTeamEvents(
    teamId: string,
    options?: { cursor?: string; limit?: number },
  ): Promise<PaginatedResponse<PracticeEvent>> {
    const qs = buildQueryString({
      cursor: options?.cursor,
      limit: options?.limit,
    });
    return this.request<PaginatedResponse<PracticeEvent>>(
      'GET',
      `/teams/${enc(teamId)}/events${qs}`,
    );
  }

  listRaceEvents(
    teamId: string,
    options?: { seasonYear?: number; raceId?: string },
  ): Promise<TeamRaceSeasonOverview> {
    const qs = buildQueryString({
      seasonYear: options?.seasonYear,
      raceId: options?.raceId,
    });
    return this.request<TeamRaceSeasonOverview>(
      'GET',
      `/teams/${enc(teamId)}/race-results${qs}`,
    );
  }

  getTrailheadPack(teamId: string, eventId: string): Promise<TrailheadPack> {
    void teamId;
    return this.request<TrailheadPack>(
      'GET',
      `/events/${enc(eventId)}/trailhead-pack`,
    );
  }

  submitAttendance(
    teamId: string,
    eventId: string,
    payload: SubmitAttendanceInput,
  ): Promise<AttendanceBatchSyncResult> {
    void teamId;
    return this.request<AttendanceBatchSyncResult>(
      'POST',
      `/events/${enc(eventId)}/attendance/batch`,
      payload,
    );
  }

  submitRaceLap(
    teamId: string,
    raceEventId: string,
    payload: SubmitRaceLapInput,
  ): Promise<LapTapperSyncReport> {
    return this.request<LapTapperSyncReport>(
      'POST',
      `/teams/${enc(teamId)}/race-results/lap-tapper/sync`,
      {
        ...payload,
        raceId: payload.raceId ?? raceEventId,
      },
    );
  }

  // ── Devices, Notification Preferences & Account ────────────────────────────

  listDevices(): Promise<{ items: DeviceToken[] }> {
    return this.request<{ items: DeviceToken[] }>('GET', '/me/devices');
  }

  registerDevice(dto: RegisterDeviceInput): Promise<DeviceToken> {
    return this.request<DeviceToken>('POST', '/me/devices', dto);
  }

  deleteDevice(deviceId: string): Promise<void> {
    return this.request<void>('DELETE', `/me/devices/${enc(deviceId)}`);
  }

  getNotificationPreferences(): Promise<NotificationPreferences> {
    return this.request<NotificationPreferences>(
      'GET',
      '/me/notification-preferences',
    );
  }

  updateNotificationPreferences(
    dto: UpdateNotificationPreferencesInput,
  ): Promise<NotificationPreferences> {
    return this.request<NotificationPreferences>(
      'PUT',
      '/me/notification-preferences',
      dto,
    );
  }

  deleteOwnAccount(): Promise<DeleteAccountResult> {
    return this.request<DeleteAccountResult>('DELETE', '/me/account', {
      confirmation: 'DELETE',
    });
  }
}
