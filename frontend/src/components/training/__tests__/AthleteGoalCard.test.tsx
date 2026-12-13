import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import { AthleteGoalCard } from '../AthleteGoalCard';

const mockPost = vi.fn();
const mockPut = vi.fn();

vi.mock('@/lib/api', () => ({
  api: {
    post: (...args: unknown[]) => mockPost(...args),
    put: (...args: unknown[]) => mockPut(...args),
  },
}));

vi.mock('@/components/role-guard', () => ({
  RoleGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

describe('AthleteGoalCard canonical team-scoped intake link', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it('calls canonical POST /teams/:teamId/athletes/:athleteId/goal-intake-link when teamId is present', async () => {
    trace("FR-023-AC-3");
    mockPost.mockResolvedValueOnce({
      intakeUrl: 'https://app.squadlogic.io/goals/intake?orgId=org-1&token=tok-1',
    });

    render(
      <AthleteGoalCard
        athleteId="ath-1"
        teamId="team-a"
        seasonYear={2027}
        goalSummary={null}
        onUpdated={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Copy Athlete Goal Link/i }));

    await waitFor(() => {
      expect(mockPost).toHaveBeenCalledWith(
        '/teams/team-a/athletes/ath-1/goal-intake-link',
        expect.objectContaining({ seasonYear: 2027, teamId: 'team-a' }),
      );
    });
  });
});
