import { describe, expect, it } from 'vitest';
import {
  DEMO_TEAM,
  createInitialDemoChannels,
  createInitialDemoMessages,
  createInitialDemoRiders,
  createInitialDemoSchedule,
  createInitialNotificationPreferences,
  formatStopwatchMs,
} from '../state/demo-data.js';
import { trace } from '../test-utils/trace.js';

describe('Utah MTB Demo Mode dataset (Wasatch Trail MTB Squad)', () => {
  it('provides channels including a SafeSport supervised thread with linked Parent, 6 synthetic riders with medical cards & bibs, and upcoming/past schedule', () => {
    trace('FR-030-AC-4');

    expect(DEMO_TEAM.teamName).toBe('Wasatch Trail MTB Squad');

    const channels = createInitialDemoChannels();
    expect(channels.map((c) => c.name)).toContain('#announcements');
    expect(channels.map((c) => c.name)).toContain('#general');
    expect(channels.map((c) => c.name)).toContain('#var-enduro-group');

    const supervised = channels.find((c) => c.type === 'supervised');
    expect(supervised).toBeDefined();
    expect(supervised?.name).toContain('Maya Chen');
    expect(supervised?.supervisedParticipants).toHaveLength(3);
    expect(
      supervised?.supervisedParticipants?.some((p) => p.roleLabel.includes('Parent')),
    ).toBe(true);

    const messages = createInitialDemoMessages();
    expect(messages.length).toBeGreaterThanOrEqual(5);

    const riders = createInitialDemoRiders();
    expect(riders).toHaveLength(6);
    expect(riders.map((r) => r.bibNumber)).toEqual([
      '#104',
      '#118',
      '#207',
      '#215',
      '#302',
      '#319',
    ]);
    for (const rider of riders) {
      expect(rider.medicalCard.allergies.length).toBeGreaterThan(0);
      expect(rider.medicalCard.emergencyContactPhone).toMatch(/^\(801\) 555-/);
    }

    const schedule = createInitialDemoSchedule();
    expect(schedule.some((e) => e.timing === 'upcoming' && e.kind === 'practice')).toBe(
      true,
    );
    expect(schedule.some((e) => e.timing === 'upcoming' && e.kind === 'race')).toBe(
      true,
    );
    expect(schedule.some((e) => e.timing === 'past')).toBe(true);

    const prefs = createInitialNotificationPreferences();
    expect(prefs.announcements).toBe(true);
    expect(prefs.practiceWeatherAlerts).toBe(true);

    expect(formatStopwatchMs(0)).toBe('00:00.0');
    expect(formatStopwatchMs(65_430)).toBe('01:05.4');
  });
});
