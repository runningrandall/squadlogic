import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import TeamChatPage from '../page';

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiPut = vi.fn();
const mockApiDelete = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: 'team-1' }),
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
    put: (...args: unknown[]) => mockApiPut(...args),
    delete: (...args: unknown[]) => mockApiDelete(...args),
  },
}));

let mockRole: 'TeamManager' | 'Parent' = 'TeamManager';
let mockUserId = 'mgr-1';

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: {
      userId: mockUserId,
      email: mockRole === 'Parent' ? 'parent@family.org' : 'coach@squadlogic.io',
      role: mockRole,
      organizationId: 'org-1',
      groups: [mockRole],
    },
    getEffectiveRole: () => mockRole,
  }),
}));

vi.mock('@/lib/nav-context', () => ({
  useNav: () => ({
    teams: [{ teamId: 'team-1', name: 'Wasatch Trail Blazers', sport: 'Mountain Biking' }],
  }),
}));

const sampleChannels = [
  {
    organizationId: 'org-1',
    teamId: 'team-1',
    channelId: 'announcements',
    type: 'announcements' as const,
    name: 'Announcements',
    description: 'Official coach updates.',
    createdByUserId: 'system',
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
    unreadCount: 1,
    isMuted: false,
  },
  {
    organizationId: 'org-1',
    teamId: 'team-1',
    channelId: 'general',
    type: 'general' as const,
    name: 'General',
    description: 'Team-wide discussion.',
    createdByUserId: 'system',
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
    unreadCount: 0,
    isMuted: false,
  },
  {
    organizationId: 'org-1',
    teamId: 'team-1',
    channelId: 'supervised-1',
    type: 'supervised' as const,
    name: 'Supervised: Maya Lin',
    description: 'SafeSport supervised thread for Maya Lin',
    athleteId: 'ath-1',
    participantUserIds: ['mgr-1', 'parent-1', 'ath-u1'],
    createdByUserId: 'mgr-1',
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
    unreadCount: 0,
    isMuted: false,
  },
];

const sampleMessage = {
  organizationId: 'org-1',
  channelId: 'announcements',
  messageId: '0000000100-aaaa1111',
  teamId: 'team-1',
  authorUserId: 'coach-2',
  authorName: 'headcoach@squadlogic.io',
  authorRole: 'TeamAdmin',
  body: 'Trailhead practice moved to 4:30 PM at Corner Canyon.',
  replyCount: 1,
  reportedCount: 0,
  isDeleted: false,
  createdAt: '2026-12-14T10:00:00.000Z',
};

const sampleReply = {
  organizationId: 'org-1',
  channelId: 'announcements',
  messageId: '0000000101-bbbb2222',
  teamId: 'team-1',
  parentMessageId: '0000000100-aaaa1111',
  authorUserId: 'parent-1',
  authorName: 'parent@family.org',
  authorRole: 'Parent',
  body: 'Got it, thanks Coach!',
  replyCount: 0,
  reportedCount: 0,
  isDeleted: false,
  createdAt: '2026-12-14T10:05:00.000Z',
};

const sampleReport = {
  organizationId: 'org-1',
  teamId: 'team-1',
  reportId: 'rep-1',
  channelId: 'general',
  messageId: '0000000100-aaaa1111',
  reporterUserId: 'parent-1',
  reason: 'Needs coach review',
  status: 'open' as const,
  createdAt: '2026-12-14T11:00:00.000Z',
  messageAuthorName: 'headcoach@squadlogic.io',
  messageBody: 'Flagged text',
};

describe('TeamChatPage (/teams/[teamId]/chat)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRole = 'TeamManager';
    mockUserId = 'mgr-1';

    mockApiGet.mockImplementation((path: string) => {
      if (path === '/teams/team-1/chat/channels') {
        return Promise.resolve({ items: sampleChannels });
      }
      if (path.startsWith('/teams/team-1/chat/channels/announcements/messages') && !path.includes('/replies')) {
        return Promise.resolve({
          items: [sampleMessage],
          latestMessageId: sampleMessage.messageId,
        });
      }
      if (path.includes('/replies')) {
        return Promise.resolve({
          parent: sampleMessage,
          items: [sampleReply],
        });
      }
      if (path.startsWith('/teams/team-1/chat/channels/')) {
        return Promise.resolve({ items: [], latestMessageId: undefined });
      }
      if (path === '/me/chat-blocks') {
        return Promise.resolve({ items: [] });
      }
      if (path.startsWith('/athletes?teamId=team-1')) {
        return Promise.resolve({
          items: [{ athleteId: 'ath-1', firstName: 'Maya', lastName: 'Lin' }],
        });
      }
      if (path === '/teams/team-1/chat/reports') {
        return Promise.resolve({ items: [sampleReport] });
      }
      return Promise.resolve({ items: [] });
    });

    mockApiPut.mockResolvedValue({});
    mockApiDelete.mockResolvedValue({
      ...sampleMessage,
      body: '[Message removed]',
      isDeleted: true,
    });
  });

  it('renders channels with SafeSport Supervised badge, message feed, threaded reply drawer, report/delete controls, and moderation queue', async () => {
    trace("FR-027-AC-5");
    render(<TeamChatPage />);

    // Channels load with SafeSport badge and messages
    await waitFor(() => {
      const channelNav = screen.getByRole('navigation', {
        name: 'Team chat channels',
      });
      expect(within(channelNav).getByText('#Announcements')).toBeInTheDocument();
      expect(within(channelNav).getByText('#General')).toBeInTheDocument();
      expect(
        within(channelNav).getByText('Supervised: Maya Lin'),
      ).toBeInTheDocument();
      expect(
        within(channelNav).getByText('SafeSport Supervised'),
      ).toBeInTheDocument();
      expect(
        screen.getByText('Trailhead practice moved to 4:30 PM at Corner Canyon.'),
      ).toBeInTheDocument();
    });

    // Open threaded reply drawer
    fireEvent.click(screen.getByRole('button', { name: '1 reply' }));
    await waitFor(() => {
      expect(screen.getByText('Got it, thanks Coach!')).toBeInTheDocument();
    });

    // Post a threaded reply
    mockApiPost.mockResolvedValueOnce({
      ...sampleReply,
      messageId: '0000000102-cccc3333',
      body: 'Bringing spare tubes too.',
    });
    const replyInput = screen.getByLabelText('Reply in thread');
    fireEvent.change(replyInput, { target: { value: 'Bringing spare tubes too.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post Reply' }));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/teams/team-1/chat/channels/announcements/messages',
        {
          body: 'Bringing spare tubes too.',
          parentMessageId: sampleMessage.messageId,
        },
      );
      expect(screen.getByText('Bringing spare tubes too.')).toBeInTheDocument();
    });

    // Mute channel
    fireEvent.click(screen.getByRole('button', { name: 'Mute Channel' }));
    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith('/me/chat-mutes/announcements', {});
      expect(screen.getByRole('button', { name: 'Unmute Channel' })).toBeInTheDocument();
    });

    // Report a message
    const feedList = screen.getByRole('list', { name: 'Channel messages' });
    fireEvent.click(within(feedList).getByRole('button', { name: 'Report' }));
    mockApiPost.mockResolvedValueOnce({ reportId: 'rep-2', status: 'open' });
    fireEvent.change(screen.getByLabelText('Reason for report'), {
      target: { value: 'Off-topic spam' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit Report' }));
    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        `/teams/team-1/chat/channels/announcements/messages/${sampleMessage.messageId}/report`,
        { reason: 'Off-topic spam' },
      );
    });

    // Delete a message (manager soft-delete)
    fireEvent.click(within(feedList).getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(mockApiDelete).toHaveBeenCalledWith(
        `/teams/team-1/chat/channels/announcements/messages/${sampleMessage.messageId}`,
      );
      expect(screen.getAllByText('[Message removed]').length).toBeGreaterThan(0);
    });

    // Create a SafeSport Supervised thread via modal
    fireEvent.click(screen.getByRole('button', { name: 'New Supervised Thread' }));
    mockApiPost.mockResolvedValueOnce({
      ...sampleChannels[2],
      channelId: 'supervised-2',
      name: 'Race Week Check-In',
    });
    fireEvent.change(screen.getByLabelText('Athlete'), {
      target: { value: 'ath-1' },
    });
    fireEvent.change(screen.getByLabelText('Thread Name (optional)'), {
      target: { value: 'Race Week Check-In' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Supervised Thread' }));
    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/teams/team-1/chat/supervised-threads',
        {
          athleteId: 'ath-1',
          name: 'Race Week Check-In',
        },
      );
    });

    // Open Moderation Queue and mark report reviewed
    fireEvent.click(screen.getByRole('button', { name: /Moderation Queue/i }));
    await waitFor(() => {
      expect(screen.getByText('Reason: Needs coach review')).toBeInTheDocument();
    });
    mockApiPut.mockResolvedValueOnce({ ...sampleReport, status: 'reviewed' });
    fireEvent.click(screen.getByRole('button', { name: 'Mark Reviewed' }));
    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith(
        '/teams/team-1/chat/reports/rep-1',
        { status: 'reviewed' },
      );
    });
  });

  it('shows threaded-reply notice on #announcements for Parent role and hides coach-only controls', async () => {
    trace("FR-027-AC-5");
    mockRole = 'Parent';
    mockUserId = 'parent-1';

    render(<TeamChatPage />);

    await waitFor(() => {
      expect(
        screen.getByText('Announcement channel — threaded replies enabled'),
      ).toBeInTheDocument();
    });

    expect(
      screen.queryByRole('button', { name: 'New Channel' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Moderation Queue/i }),
    ).not.toBeInTheDocument();
  });
});
