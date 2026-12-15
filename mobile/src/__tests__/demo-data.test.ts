import { describe, expect, it } from 'vitest';
import {
  DEMO_TEAM,
  addChannelMember,
  createInitialDemoChannels,
  createInitialDemoDirectory,
  createInitialDemoMessages,
  createInitialDemoRiders,
  createInitialDemoSchedule,
  createInitialNotificationPreferences,
  formatStopwatchMs,
  normalizeChannelSlug,
  removeChannelMember,
} from '../state/demo-data.js';
import { trace } from '../test-utils/trace.js';

describe('Utah MTB Demo Mode dataset (Wasatch Trail MTB Squad)', () => {
  it('provides channels including a SafeSport supervised thread with linked Parent, 6 synthetic riders with medical cards & bibs, and upcoming/past schedule', () => {
    trace("FR-030-AC-6");

    expect(DEMO_TEAM.teamName).toBe('Wasatch Trail MTB Squad');

    const directory = createInitialDemoDirectory();
    expect(directory).toHaveLength(11);
    expect(directory.map((m) => m.name)).toEqual(
      expect.arrayContaining([
        'Coach Alex Rivera',
        'Jordan Hale',
        'Coach Sam Ortiz',
        'Sarah Chen',
        'David Brooks',
        'Elena Morales',
        'Marcus Patel',
        'Maya Chen (14)',
        'Liam Brooks (16)',
        'Sofia Morales (15)',
        'Noah Patel (13)',
      ]),
    );

    const channels = createInitialDemoChannels();
    expect(channels.map((c) => c.name)).toContain('#announcements');
    expect(channels.map((c) => c.name)).toContain('#general');
    expect(channels.map((c) => c.name)).toContain('#var-enduro-group');

    const announcements = channels.find((c) => c.channelId === 'chan-announcements');
    const general = channels.find((c) => c.channelId === 'chan-general');
    const varEnduro = channels.find((c) => c.channelId === 'chan-var-enduro');
    expect(announcements?.isTeamWide).toBe(true);
    expect(announcements?.memberUserIds).toHaveLength(directory.length);
    expect(general?.isTeamWide).toBe(true);
    expect(general?.memberUserIds).toHaveLength(directory.length);
    expect(varEnduro?.isTeamWide).toBe(false);
    expect(varEnduro?.memberUserIds).toEqual([
      'coach-alex',
      'ath-maya-user',
      'ath-liam-user',
      'parent-sarah',
      'parent-david',
    ]);

    const supervised = channels.find((c) => c.type === 'supervised');
    expect(supervised).toBeDefined();
    expect(supervised?.name).toContain('Maya Chen');
    expect(supervised?.athleteId).toBe('ath-maya');
    expect(supervised?.memberUserIds).toEqual([
      'coach-alex',
      'ath-maya-user',
      'parent-sarah',
    ]);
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

  it('adds and removes scoped channel members with deduplication and enforces team-wide & SafeSport guardrails', () => {
    trace("FR-030-AC-5");
    const directory = createInitialDemoDirectory();
    const riders = createInitialDemoRiders();
    const channels = createInitialDemoChannels();

    const announcements = channels.find((c) => c.channelId === 'chan-announcements')!;
    const general = channels.find((c) => c.channelId === 'chan-general')!;
    const varEnduro = channels.find((c) => c.channelId === 'chan-var-enduro')!;
    const supervised = channels.find((c) => c.channelId === 'chan-supervised-maya')!;

    // 1. Add member to #var-enduro-group and verify deduplication
    const addJordan = addChannelMember(varEnduro, 'admin-jordan', directory, riders);
    expect(addJordan.ok).toBe(true);
    expect(addJordan.changed).toBe(true);
    expect(addJordan.channel.memberUserIds).toContain('admin-jordan');
    expect(addJordan.channel.memberUserIds).toHaveLength(varEnduro.memberUserIds.length + 1);

    const addJordanAgain = addChannelMember(
      addJordan.channel,
      'admin-jordan',
      directory,
      riders,
    );
    expect(addJordanAgain.ok).toBe(true);
    expect(addJordanAgain.changed).toBe(false);
    expect(addJordanAgain.channel.memberUserIds).toHaveLength(
      addJordan.channel.memberUserIds.length,
    );

    // 2. Remove member from #var-enduro-group
    const removeJordan = removeChannelMember(
      addJordan.channel,
      'admin-jordan',
      directory,
      riders,
    );
    expect(removeJordan.ok).toBe(true);
    expect(removeJordan.changed).toBe(true);
    expect(removeJordan.channel.memberUserIds).not.toContain('admin-jordan');

    // 3. Add extra coach to supervised thread, deduplicate, then remove extra coach
    const addCoachSam = addChannelMember(supervised, 'coach-sam', directory, riders);
    expect(addCoachSam.ok).toBe(true);
    expect(addCoachSam.changed).toBe(true);
    expect(addCoachSam.channel.memberUserIds).toContain('coach-sam');
    expect(addCoachSam.channel.supervisedParticipants?.map((p) => p.userId)).toContain(
      'coach-sam',
    );

    const addCoachSamAgain = addChannelMember(
      addCoachSam.channel,
      'coach-sam',
      directory,
      riders,
    );
    expect(addCoachSamAgain.ok).toBe(true);
    expect(addCoachSamAgain.changed).toBe(false);

    const removeCoachSam = removeChannelMember(
      addCoachSam.channel,
      'coach-sam',
      directory,
      riders,
    );
    expect(removeCoachSam.ok).toBe(true);
    expect(removeCoachSam.changed).toBe(true);
    expect(removeCoachSam.channel.memberUserIds).not.toContain('coach-sam');
    expect(
      removeCoachSam.channel.supervisedParticipants?.map((p) => p.userId),
    ).not.toContain('coach-sam');

    // 4. SafeSport blocks removing the last linked Parent from a supervised thread
    const removeParent = removeChannelMember(
      supervised,
      'parent-sarah',
      directory,
      riders,
    );
    expect(removeParent.ok).toBe(false);
    expect(removeParent.error).toBe(
      'SafeSport requires at least one linked Parent on every thread with a minor athlete.',
    );
    expect(removeParent.channel.memberUserIds).toContain('parent-sarah');

    // 5. SafeSport blocks removing the minor athlete from a supervised thread
    const removeAthlete = removeChannelMember(
      supervised,
      'ath-maya-user',
      directory,
      riders,
    );
    expect(removeAthlete.ok).toBe(false);
    expect(removeAthlete.error).toBe(
      'Cannot remove the youth athlete from their SafeSport supervised thread.',
    );
    expect(removeAthlete.channel.memberUserIds).toContain('ath-maya-user');

    // 6. Team-wide default channels block member removal
    const removeFromAnnouncements = removeChannelMember(
      announcements,
      'coach-sam',
      directory,
      riders,
    );
    expect(removeFromAnnouncements.ok).toBe(false);
    expect(removeFromAnnouncements.error).toBe(
      'Default team-wide channels include everyone on the squad automatically.',
    );

    const removeFromGeneral = removeChannelMember(
      general,
      'parent-david',
      directory,
      riders,
    );
    expect(removeFromGeneral.ok).toBe(false);
    expect(removeFromGeneral.error).toBe(
      'Default team-wide channels include everyone on the squad automatically.',
    );

    // 7. Channel slug normalization
    expect(normalizeChannelSlug('Varsity Climbers!')).toBe('#varsity-climbers');
    expect(normalizeChannelSlug('##Trail   Work 2026')).toBe('#trail-work-2026');
    expect(normalizeChannelSlug('   ')).toBe('');
  });
});
