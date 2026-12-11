import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  SetupChecklistCard,
  getDismissStorageKey,
  type TeamSetupChecklist,
} from '../SetupChecklistCard';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

function buildChecklist(
  overrides: Partial<TeamSetupChecklist> = {},
): TeamSetupChecklist {
  return {
    teamId: 'team-1',
    teamName: 'Lehi High Pioneers',
    completedRequiredCount: 2,
    totalRequiredCount: 5,
    completedOptionalCount: 0,
    totalOptionalCount: 1,
    percentComplete: 40,
    isComplete: false,
    estimatedMinutesRemaining: 3,
    steps: [
      {
        id: 'coaches_invited',
        title: 'Invite Coaches & Ride Leaders',
        description: 'Add at least 2 coaches or send ride-leader invites.',
        completed: false,
        optional: false,
        estimatedMinutes: 1,
        href: '/coaches',
        ctaLabel: 'Invite Coaches',
        metricSummary: '1 active coach',
        warning:
          'Two-Adult Rule: Youth rides and Microsoft Teams channels require at least 2 adult coaches or ride leaders.',
      },
      {
        id: 'roster_imported',
        title: 'Import Your Athlete Roster',
        description: 'Add riders or import your PitZone roster.',
        completed: true,
        optional: false,
        estimatedMinutes: 1,
        href: '/athletes',
        ctaLabel: 'View Roster',
        metricSummary: '14 active athletes · 10 PitZone verified',
      },
      {
        id: 'ride_groups_ready',
        title: 'Create Ride Groups & Assign Leaders',
        description: 'Set up ride groups and assign at least 2 adult leaders.',
        completed: false,
        optional: false,
        estimatedMinutes: 1,
        href: '/teams/team-1/ride-groups',
        ctaLabel: 'Set Up Ride Groups',
        metricSummary: '2 ride groups · 1/2 meet Two-Adult Rule',
        warning:
          'Two-Adult Rule: 1 ride group needs at least 2 assigned leaders (Devo).',
      },
      {
        id: 'first_practice_scheduled',
        title: 'Schedule Your First Practice',
        description: 'Create your first practice to activate the .ics feed.',
        completed: true,
        optional: false,
        estimatedMinutes: 1,
        href: '/schedule',
        ctaLabel: 'View Schedule',
        metricSummary: '1 event scheduled · Public .ics feed active',
      },
      {
        id: 'comms_connected',
        title: 'Connect Team Communications',
        description: 'Enable Microsoft Teams webhooks or Graph sync.',
        completed: false,
        optional: false,
        estimatedMinutes: 1,
        href: '/communications',
        ctaLabel: 'Connect Teams',
        metricSummary: 'Microsoft Teams not connected',
      },
      {
        id: 'strava_configured',
        title: 'Connect Strava Volume Tracking',
        description: 'Optional aggregate-only mileage tracking.',
        completed: false,
        optional: true,
        estimatedMinutes: 2,
        href: '/strava',
        ctaLabel: 'Configure Strava',
        metricSummary: 'Optional · Not configured',
      },
    ],
    ...overrides,
  };
}

describe('SetupChecklistCard', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders team name, progress summary, metrics, CTAs, and Two-Adult Rule warnings', () => {
    render(<SetupChecklistCard checklist={buildChecklist()} />);

    expect(screen.getByText('Lehi High Pioneers')).toBeInTheDocument();
    expect(
      screen.getByText('2 of 5 required steps complete · ~3 min left'),
    ).toBeInTheDocument();
    expect(screen.getByText('40%')).toBeInTheDocument();

    const progress = screen.getByRole('progressbar');
    expect(progress).toHaveAttribute('value', '2');
    expect(progress).toHaveAttribute('max', '5');

    // Live metrics and warnings
    expect(
      screen.getByText('14 active athletes · 10 PitZone verified'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Two-Adult Rule: Youth rides and Microsoft Teams/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Two-Adult Rule: 1 ride group needs at least 2 assigned leaders \(Devo\)/i,
      ),
    ).toBeInTheDocument();

    // Direct CTA links
    expect(
      screen.getByRole('link', { name: 'Set Up Ride Groups' }),
    ).toHaveAttribute('href', '/teams/team-1/ride-groups');
    expect(
      screen.getByRole('link', { name: 'Invite Coaches' }),
    ).toHaveAttribute('href', '/coaches');
    expect(
      screen.getByRole('link', { name: 'Configure Strava' }),
    ).toHaveAttribute('href', '/strava');
  });

  it('supports collapsing and expanding the checklist body', () => {
    render(<SetupChecklistCard checklist={buildChecklist()} />);

    const toggle = screen.getByRole('button', { name: 'Collapse' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen.getByText('Invite Coaches & Ride Leaders'),
    ).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Expand' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(
      screen.queryByText('Invite Coaches & Ride Leaders'),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand' }));
    expect(
      screen.getByText('Invite Coaches & Ride Leaders'),
    ).toBeInTheDocument();
  });

  it('persists per-team dismissal in localStorage and shows a restore pill when incomplete', () => {
    const checklist = buildChecklist();
    const { rerender } = render(<SetupChecklistCard checklist={checklist} />);

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss checklist' }));

    expect(window.localStorage.getItem(getDismissStorageKey('team-1'))).toBe(
      '1',
    );
    expect(
      screen.queryByText('Invite Coaches & Ride Leaders'),
    ).not.toBeInTheDocument();

    const restoreBtn = screen.getByRole('button', {
      name: 'Show Setup Checklist',
    });
    expect(restoreBtn).toBeInTheDocument();

    // Switching to another non-dismissed team shows the full checklist for that team
    const team2Checklist = buildChecklist({
      teamId: 'team-2',
      teamName: 'Lehi Middle School',
    });
    rerender(<SetupChecklistCard checklist={team2Checklist} />);
    expect(screen.getByText('Lehi Middle School')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Show Setup Checklist' }),
    ).not.toBeInTheDocument();

    // Switching back to team-1 remembers its dismissed state, and clicking restore brings it back
    rerender(<SetupChecklistCard checklist={checklist} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Show Setup Checklist' }),
    );
    expect(
      window.localStorage.getItem(getDismissStorageKey('team-1')),
    ).toBeNull();
    expect(
      screen.getByText('Invite Coaches & Ride Leaders'),
    ).toBeInTheDocument();
  });

  it('renders the green celebration state when all required steps are complete and hides completely when dismissed', () => {
    const completeChecklist = buildChecklist({
      completedRequiredCount: 5,
      percentComplete: 100,
      isComplete: true,
      estimatedMinutesRemaining: 0,
      steps: buildChecklist().steps.map((s) =>
        s.optional ? s : { ...s, completed: true, warning: undefined },
      ),
    });

    const { container } = render(
      <SetupChecklistCard checklist={completeChecklist} />,
    );

    expect(screen.getByText('Your team is ready to roll!')).toBeInTheDocument();
    expect(
      screen.getByText('5 of 5 required steps complete · 100% ready'),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss checklist' }));
    expect(container.firstChild).toBeNull();
  });

  it('allows switching between multiple teams when teams prop is provided', () => {
    const onSelectTeam = vi.fn();
    render(
      <SetupChecklistCard
        checklist={buildChecklist()}
        teams={[
          { teamId: 'team-1', name: 'Lehi High Pioneers' },
          { teamId: 'team-2', name: 'Lehi Middle School' },
        ]}
        onSelectTeam={onSelectTeam}
      />,
    );

    const select = screen.getByLabelText('Select team');
    fireEvent.change(select, { target: { value: 'team-2' } });
    expect(onSelectTeam).toHaveBeenCalledWith('team-2');
  });
});
