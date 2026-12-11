import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import CommunicationsPage, { type PublicTeamIntegrationsConfig } from '../page';

const mockSelectTeam = vi.fn();

const mockNavState = {
  teams: [
    { teamId: 'team-1', name: 'Lehi HS MTB', sport: 'mtb' },
    { teamId: 'team-2', name: 'Lehi Devo MTB', sport: 'mtb' },
  ],
  selectedTeam: { teamId: 'team-1', name: 'Lehi HS MTB', sport: 'mtb' },
  selectTeam: mockSelectTeam,
  isLoadingTeams: false,
};

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { email: 'admin@squadlogic.io', role: 'OrgAdmin' }, signOut: vi.fn() }),
}));

vi.mock('@/lib/nav-context', () => ({
  useNav: () => mockNavState,
}));

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: mockApi,
}));

const sampleConfig: PublicTeamIntegrationsConfig = {
  teamId: 'team-1',
  msTeams: {
    enabled: true,
    tenantId: 'ten-1',
    clientId: 'cli-1',
    teamId: 'guid-1',
    inviteMode: 'guardians_and_riders',
    clientSecretConfigured: true,
    hasClientSecret: true,
    configured: true,
    inheritedFromOrg: true,
    webhooks: {
      announcements: { configured: true, maskedUrl: 'https://teams.example.com/••••1111' },
      practices: { configured: false },
      races: { configured: false },
      coaches: { configured: false },
    },
  },
  slack: {
    enabled: true,
    botTokenConfigured: true,
    defaultChannelId: 'C12345',
    configured: true,
    webhooks: {
      announcements: { configured: true, maskedUrl: 'https://hooks.slack.com/••••2222' },
      practices: { configured: false },
      races: { configured: false },
      coaches: { configured: false },
    },
  },
  sesEmail: {
    enabled: true,
    senderEmail: 'alerts@squadlogic.io',
    senderName: 'Lehi MTB Alerts',
    replyToEmail: 'coach@squadlogic.io',
    audienceMode: 'guardians_and_riders',
    configured: true,
  },
};

function mockInitialLoad() {
  mockApi.get
    .mockResolvedValueOnce(sampleConfig)
    .mockResolvedValueOnce({ items: [] });
}

describe('CommunicationsPage (Unified Team Integrations Hub)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads team integrations config, shows provider badges, and dispatches urgent announcement with SES', async () => {
    mockInitialLoad();
    mockApi.post.mockResolvedValueOnce({
      channel: 'announcements',
      title: 'Lightning Delay',
      urgentEmailRequested: true,
      deliveredCount: 3,
      results: [
        { provider: 'ms_teams', status: 'delivered', message: 'Delivered to Teams #announcements.' },
        { provider: 'slack', status: 'delivered', message: 'Delivered to Slack #announcements.' },
        {
          provider: 'ses_email',
          status: 'delivered',
          recipientCount: 42,
          batchCount: 1,
          message: 'Sent BCC urgent email to 42 recipient(s) in 1 batch(es).',
        },
      ],
    });
    // Reload after dispatch
    mockInitialLoad();

    render(<CommunicationsPage />);

    await waitFor(() => {
      expect(screen.getByText('Teams: Active')).toBeInTheDocument();
      expect(screen.getByText('Slack: Active')).toBeInTheDocument();
      expect(screen.getByText('SES Email: Active')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Lightning Delay' } });
    fireEvent.change(screen.getByLabelText('Message'), {
      target: { value: 'Shelter at trailhead immediately.' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Also send one-way urgent email via AWS SES/i }));
    fireEvent.click(screen.getByRole('button', { name: /Send to #announcements/i }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/teams/team-1/integrations/announce', {
        channel: 'announcements',
        title: 'Lightning Delay',
        message: 'Shelter at trailhead immediately.',
        urgentEmail: true,
        facts: [],
      });
      expect(screen.getByText('Delivery Summary (3 delivered)')).toBeInTheDocument();
      expect(
        screen.getByText('Sent BCC urgent email to 42 recipient(s) in 1 batch(es).'),
      ).toBeInTheDocument();
    });
  });

  it('switches to Slack and AWS SES tabs, saves configuration, and sends test messages', async () => {
    mockInitialLoad();
    render(<CommunicationsPage />);

    await waitFor(() => {
      expect(screen.getByText('Team Integrations Hub')).toBeInTheDocument();
    });

    // Switch to Slack tab and test webhook
    fireEvent.click(screen.getByRole('tab', { name: 'Slack' }));
    expect(screen.getByText('Slack Integration')).toBeInTheDocument();

    mockApi.put.mockResolvedValueOnce(sampleConfig);
    fireEvent.change(screen.getByLabelText(/Default Channel ID/i), {
      target: { value: 'C99999' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Slack Settings' }));

    await waitFor(() => {
      expect(mockApi.put).toHaveBeenCalledWith(
        '/teams/team-1/integrations',
        expect.objectContaining({
          slack: expect.objectContaining({
            enabled: true,
            defaultChannelId: 'C99999',
          }),
        }),
      );
    });

    mockApi.post.mockResolvedValueOnce({
      provider: 'slack',
      delivered: true,
      message: 'Test Block Kit message sent to Slack #announcements.',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Test Message' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/teams/team-1/integrations/test', {
        provider: 'slack',
        channel: 'announcements',
      });
      expect(
        screen.getByText('Test Block Kit message sent to Slack #announcements.'),
      ).toBeInTheDocument();
    });

    // Switch to AWS SES tab and send test email
    fireEvent.click(screen.getByRole('tab', { name: 'AWS SES Urgent Email' }));
    expect(screen.getByText('AWS SES Urgent Email (One-Way BCC)')).toBeInTheDocument();

    mockApi.post.mockResolvedValueOnce({
      provider: 'ses_email',
      delivered: true,
      message: 'Test urgent email sent via AWS SES to coach@example.com.',
    });
    fireEvent.change(screen.getByLabelText('Test recipient email'), {
      target: { value: 'coach@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Test Email' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/teams/team-1/integrations/test', {
        provider: 'ses_email',
        recipientEmail: 'coach@example.com',
      });
      expect(
        screen.getByText('Test urgent email sent via AWS SES to coach@example.com.'),
      ).toBeInTheDocument();
    });
  });

  it('switches teams via the team selector and supports Slack ride-group dry run', async () => {
    mockInitialLoad();
    render(<CommunicationsPage />);

    await waitFor(() => {
      expect(screen.getByLabelText('Team')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'team-2' } });
    expect(mockSelectTeam).toHaveBeenCalledWith({
      teamId: 'team-2',
      name: 'Lehi Devo MTB',
      sport: 'mtb',
    });

    mockApi.post.mockResolvedValueOnce({
      dryRun: true,
      groupCount: 1,
      results: [
        {
          groupId: 'grp-1',
          groupName: 'Devo Red',
          blockedByTwoAdultRule: true,
          eligibleCount: 0,
          invitedCount: 0,
          warnings: ['Requires at least 2 assigned ride leaders (Two-Adult Rule)'],
        },
      ],
      warnings: ['Requires at least 2 assigned ride leaders (Two-Adult Rule)'],
    });
    mockInitialLoad();

    fireEvent.click(screen.getByRole('button', { name: 'Preview Slack Sync' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/teams/team-1/integrations/slack/sync-channels', {
        dryRun: true,
      });
      expect(screen.getByText(/Blocked \(Two-Adult Rule\)/i)).toBeInTheDocument();
    });
  });
});
