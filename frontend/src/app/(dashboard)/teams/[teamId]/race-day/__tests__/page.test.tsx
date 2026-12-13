import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamRaceDayPage from '../page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: 'team-a' }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ user: { email: 'test@test.com', role: 'OrgAdmin' }, signOut: vi.fn() }),
}));

vi.mock('@/lib/nav-context', () => ({
  useNav: () => ({
    teams: [{ teamId: 'team-a', name: 'Team Alpha', sport: 'mtb' }],
    selectedTeam: { teamId: 'team-a', name: 'Team Alpha', sport: 'mtb' },
  }),
}));

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
  postBlob: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: mockApi,
}));

function getFileInput(container: HTMLElement): HTMLInputElement {
  return container.querySelector('input[type="file"]') as HTMLInputElement;
}

async function chooseFile(container: HTMLElement) {
  const file = new File(['fake xlsx content'], 'callup.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const input = getFileInput(container);
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => {
    expect(screen.getByRole('button', { name: /^Import$/ })).not.toBeDisabled();
  });
}

describe('TeamRaceDayPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders the upload step and team-scoped Race Day links by default', () => {
    render(<TeamRaceDayPage />);
    expect(screen.getByText('Race Day Schedule')).toBeInTheDocument();
    expect(screen.getByText('Choose file')).toBeInTheDocument();
    expect(screen.getByText('No file selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Import$/ })).toBeDisabled();

    expect(screen.getByText('Season Race Results').closest('a')).toHaveAttribute(
      'href',
      '/teams/team-a/race-day/results',
    );
    expect(screen.getByText('Feed-Zone Lap Tapper').closest('a')).toHaveAttribute(
      'href',
      '/teams/team-a/race-day/lap-tapper',
    );
    expect(screen.getByText('Team Branding').closest('a')).toHaveAttribute(
      'href',
      '/teams/team-a/branding',
    );
  });

  it('imports call-up list, generates schedule, exports PDF/Sheets, and checks eligibility via canonical /teams/:teamId/* endpoints', async () => {
    mockApi.post.mockResolvedValueOnce({
      eventId: 'evt-2',
      eventName: 'UTAH HS MTB 2026',
      eventDate: '2026-08-02',
      eventDates: ['2026-08-02', '2026-08-03'],
      eventLocation: 'American Fork, UT',
      teams: ['Brighton'],
      participantCount: 10,
    });
    mockApi.get.mockResolvedValueOnce({
      teams: [{ name: 'Brighton', count: 10 }],
    });

    const { container } = render(<TeamRaceDayPage />);
    await chooseFile(container);
    fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => {
      expect(screen.getByText('Select Your Team')).toBeInTheDocument();
    });

    expect(mockApi.post).toHaveBeenCalledWith(
      '/teams/team-a/race-events/import/callup',
      expect.objectContaining({ fileData: expect.any(String) }),
    );
    expect(mockApi.get).toHaveBeenCalledWith('/teams/team-a/race-events/evt-2/teams');

    mockApi.post.mockResolvedValueOnce({
      teamName: 'Brighton',
      eventName: 'UTAH HS MTB 2026',
      eventDate: '2026-08-02',
      eventDates: ['2026-08-02', '2026-08-03'],
      totalAthletes: 1,
      waves: [
        {
          waveName: 'Wave 1 - HS',
          categories: [
            {
              categoryName: 'JV B Boys',
              stageTime: '07:40',
              startTime: '08:00',
              laps: 2,
              athletes: [
                {
                  firstName: 'John',
                  lastName: 'Adams',
                  bibNumber: '101',
                  callUpNumber: '5',
                  logistics: {
                    waveMeetingTime: '07:00',
                    warmupStart: '07:00',
                    warmupEnd: '07:30',
                    stagingTime: '07:40',
                    raceStart: '08:00',
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Brighton' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate Schedule' }));

    await waitFor(() => {
      expect(screen.getByText('Adams, John')).toBeInTheDocument();
    });
    expect(mockApi.post).toHaveBeenCalledWith('/teams/team-a/race-events/evt-2/schedule', {
      teamName: 'Brighton',
    });

    // PDF export
    mockApi.postBlob.mockResolvedValueOnce(new Blob(['%PDF-1.4'], { type: 'application/pdf' }));
    fireEvent.click(screen.getByText('Check-In Roster'));
    await waitFor(() => {
      expect(mockApi.postBlob).toHaveBeenCalledWith(
        '/teams/team-a/race-events/evt-2/export/pdf',
        expect.objectContaining({ teamName: 'Brighton', variant: 'roster' }),
      );
    });

    // Sheets export
    mockApi.post.mockResolvedValueOnce({ spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1' });
    fireEvent.click(screen.getByText('Export Sheets'));
    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/teams/team-a/race-events/evt-2/export/sheets',
        expect.objectContaining({ schedule: expect.any(Object) }),
      );
    });

    // Eligibility check
    mockApi.post.mockResolvedValueOnce({
      seasonYear: 2026,
      summary: { total: 1, eligible: 0, actionNeeded: 1, unmatched: 0 },
      results: {
        'adams|john': {
          key: 'adams|john',
          matched: true,
          status: 'action_needed',
          issues: ['PitZone pending'],
        },
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check Eligibility' }));
    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/teams/team-a/race-eligibility/check',
        expect.objectContaining({ seasonYear: 2026 }),
      );
      expect(screen.getByText('PitZone pending')).toBeInTheDocument();
    });
  });

  it('shows error message on import failure', async () => {
    mockApi.post.mockRejectedValueOnce(new Error('Network error'));

    const { container } = render(<TeamRaceDayPage />);
    await chooseFile(container);
    fireEvent.click(screen.getByRole('button', { name: /^Import$/ }));

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument();
    });
  });
});
