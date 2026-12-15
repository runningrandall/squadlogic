/**
 * Rich synthetic Utah MTB demo dataset for **Wasatch Trail MTB Squad**.
 *
 * 100% synthetic demo data — zero real personal, medical, or minor records.
 * Used by Demo Mode so coaches, parents, athletes, and App Store reviewers can
 * explore every SquadLogic workflow offline or online with zero backend setup.
 */

import type { UserRole } from '@squadlogic/shared';

export type DemoChannelType = 'announcements' | 'general' | 'group' | 'supervised';

export interface DemoSupervisedParticipant {
  readonly userId: string;
  readonly name: string;
  readonly roleLabel: string;
}

export interface DemoChatChannel {
  readonly channelId: string;
  readonly name: string;
  readonly type: DemoChannelType;
  readonly description: string;
  readonly unreadCount: number;
  readonly isMuted: boolean;
  readonly supervisedParticipants?: readonly DemoSupervisedParticipant[];
}

export interface DemoChatReply {
  readonly replyId: string;
  readonly authorUserId: string;
  readonly authorName: string;
  readonly authorRole: UserRole;
  readonly body: string;
  readonly timestampLabel: string;
}

export interface DemoChatMessage {
  readonly messageId: string;
  readonly channelId: string;
  readonly authorUserId: string;
  readonly authorName: string;
  readonly authorRole: UserRole;
  readonly body: string;
  readonly timestampLabel: string;
  readonly replies: DemoChatReply[];
}

export type DemoEventKind = 'practice' | 'clinic' | 'race';

export interface DemoScheduleEvent {
  readonly eventId: string;
  readonly title: string;
  readonly kind: DemoEventKind;
  readonly timing: 'upcoming' | 'past';
  readonly dateLabel: string;
  readonly timeLabel: string;
  readonly locationName: string;
  readonly weatherChip: string;
  readonly detailSummary: string;
  readonly waveChips?: readonly string[];
}

export type TrailheadAttendanceStatus = 'checked_in' | 'checked_out' | 'absent';

export interface DemoRiderMedicalCard {
  readonly allergies: string;
  readonly medications: string;
  readonly medicalConditions: string;
  readonly emergencyContactName: string;
  readonly emergencyContactRelation: string;
  readonly emergencyContactPhone: string;
  readonly lastVerifiedLabel: string;
}

export interface DemoYouthRider {
  readonly athleteId: string;
  readonly fullName: string;
  readonly age: number;
  readonly grade: number;
  readonly rideGroup: string;
  readonly bibNumber: string;
  readonly raceCategory: string;
  readonly linkedParentName: string;
  readonly linkedParentUserId: string;
  readonly attendance: TrailheadAttendanceStatus;
  readonly abcdeChecked: boolean;
  readonly lastCheckLabel: string;
  readonly medicalCard: DemoRiderMedicalCard;
}

export interface DemoLapSplit {
  readonly splitId: string;
  readonly athleteId: string;
  readonly athleteName: string;
  readonly bibNumber: string;
  readonly lapNumber: number;
  readonly splitMs: number;
  readonly cumulativeMs: number;
  readonly recordedAtLabel: string;
  readonly queuedOffline: boolean;
}

export interface DemoNotificationPreferences {
  announcements: boolean;
  chatMessages: boolean;
  mentions: boolean;
  practiceWeatherAlerts: boolean;
  raceDayUpdates: boolean;
}

export const DEMO_TEAM = {
  organizationId: 'org-wasatch-trail-demo',
  organizationName: 'Wasatch Cycling Coalition',
  teamId: 'team-wasatch-mtb-demo',
  teamName: 'Wasatch Trail MTB Squad',
  regionLabel: 'Utah NICA Region 2',
  activePracticeEventId: 'evt-corner-canyon-practice',
  activeRaceEventId: 'race-corner-canyon-classic',
} as const;

export function createInitialDemoChannels(): DemoChatChannel[] {
  return [
    {
      channelId: 'chan-announcements',
      name: '#announcements',
      type: 'announcements',
      description: 'Official coach alerts, TrailSync trailhead updates & race logistics',
      unreadCount: 1,
      isMuted: false,
    },
    {
      channelId: 'chan-general',
      name: '#general',
      type: 'general',
      description: 'Squad-wide chatter, carpools, and trail maintenance days',
      unreadCount: 2,
      isMuted: false,
    },
    {
      channelId: 'chan-var-enduro',
      name: '#var-enduro-group',
      type: 'group',
      description: 'Varsity & JV Enduro climb intervals and tech descent notes',
      unreadCount: 0,
      isMuted: false,
    },
    {
      channelId: 'chan-supervised-maya',
      name: 'Maya Chen — Supervised Thread',
      type: 'supervised',
      description: 'SafeSport supervised thread — Parent automatically copied on every message',
      unreadCount: 1,
      isMuted: false,
      supervisedParticipants: [
        { userId: 'coach-alex', name: 'Coach Alex Rivera', roleLabel: 'RideLeader' },
        { userId: 'ath-maya-user', name: 'Maya Chen (14)', roleLabel: 'Athlete' },
        { userId: 'parent-sarah', name: 'Sarah Chen', roleLabel: 'Linked Parent' },
      ],
    },
  ];
}

export function createInitialDemoMessages(): DemoChatMessage[] {
  return [
    {
      messageId: 'msg-ann-1',
      channelId: 'chan-announcements',
      authorUserId: 'coach-alex',
      authorName: 'Coach Alex Rivera',
      authorRole: 'RideLeader',
      body: 'Corner Canyon Equestrian Trailhead is HERO DIRT after last night’s shower. Meet at the upper kiosk by 5:15 PM for ABCDE bike checks and group rollouts.',
      timestampLabel: 'Today · 2:10 PM',
      replies: [
        {
          replyId: 'rep-ann-1',
          authorUserId: 'parent-sarah',
          authorName: 'Sarah Chen',
          authorRole: 'Parent',
          body: 'Thanks Coach! Bringing extra tubes and electrolyte packs for the Varsity cooler.',
          timestampLabel: 'Today · 2:24 PM',
        },
      ],
    },
    {
      messageId: 'msg-ann-2',
      channelId: 'chan-announcements',
      authorUserId: 'admin-jordan',
      authorName: 'Jordan Hale',
      authorRole: 'TeamAdmin',
      body: 'Corner Canyon Classic NICA Race Day wave sheet is locked: Freshman 8:30 AM, JV Girls 9:45 AM, Varsity Boys 11:15 AM. Pit tent opens at 7:00 AM sharp.',
      timestampLabel: 'Yesterday · 6:40 PM',
      replies: [],
    },
    {
      messageId: 'msg-gen-1',
      channelId: 'chan-general',
      authorUserId: 'parent-david',
      authorName: 'David Brooks',
      authorRole: 'Parent',
      body: 'Anyone from Sandy / Draper have room for 1 bike on a hitch rack for Saturday’s Draper Cycle Park clinic?',
      timestampLabel: 'Today · 11:05 AM',
      replies: [
        {
          replyId: 'rep-gen-1',
          authorUserId: 'parent-elena',
          authorName: 'Elena Morales',
          authorRole: 'Parent',
          body: 'We have two open trays on our 1UP rack! Leaving Draper Pkwy at 8:20 AM.',
          timestampLabel: 'Today · 11:19 AM',
        },
      ],
    },
    {
      messageId: 'msg-gen-2',
      channelId: 'chan-general',
      authorUserId: 'guest-spammer',
      authorName: 'TrailGearPromo99',
      authorRole: 'TeamUser',
      body: 'Check out unofficial discounted carbon bars DM me for a promo link (demo moderation test message — tap Report or Block!).',
      timestampLabel: 'Today · 12:42 PM',
      replies: [],
    },
    {
      messageId: 'msg-end-1',
      channelId: 'chan-var-enduro',
      authorUserId: 'coach-alex',
      authorName: 'Coach Alex Rivera',
      authorRole: 'RideLeader',
      body: 'Tonight’s route: Rush uphill -> Jacob’s Ladder warm-up -> Ghost Falls descent. Pack a wind vest, temps drop fast near the ridge.',
      timestampLabel: 'Today · 1:15 PM',
      replies: [
        {
          replyId: 'rep-end-1',
          authorUserId: 'ath-liam-user',
          authorName: 'Liam Brooks',
          authorRole: 'Athlete',
          body: 'Fresh sealant in both tires — ready to roll!',
          timestampLabel: 'Today · 1:32 PM',
        },
      ],
    },
    {
      messageId: 'msg-sup-1',
      channelId: 'chan-supervised-maya',
      authorUserId: 'coach-alex',
      authorName: 'Coach Alex Rivera',
      authorRole: 'RideLeader',
      body: 'Hi Maya & Sarah — great pacing on Tuesday’s threshold climbs! For Saturday’s skills clinic, let’s work on high-speed berm entry and front-wheel lifts.',
      timestampLabel: 'Today · 3:05 PM',
      replies: [
        {
          replyId: 'rep-sup-1',
          authorUserId: 'parent-sarah',
          authorName: 'Sarah Chen',
          authorRole: 'Parent',
          body: 'Awesome, thanks Coach Alex! Maya will have her knee pads and EpiPen in her hip pack.',
          timestampLabel: 'Today · 3:18 PM',
        },
        {
          replyId: 'rep-sup-2',
          authorUserId: 'ath-maya-user',
          authorName: 'Maya Chen',
          authorRole: 'Athlete',
          body: 'Stoked for berm drills — see you at Draper Cycle Park!',
          timestampLabel: 'Today · 3:22 PM',
        },
      ],
    },
  ];
}

export function createInitialDemoSchedule(): DemoScheduleEvent[] {
  return [
    {
      eventId: 'evt-corner-canyon-practice',
      title: 'Corner Canyon Trailhead Practice',
      kind: 'practice',
      timing: 'upcoming',
      dateLabel: 'Thu · Sep 17',
      timeLabel: '5:15 PM – 7:30 PM',
      locationName: 'Equestrian Trailhead, Draper UT',
      weatherChip: '71°F · Dry Hero Dirt',
      detailSummary: 'ABCDE safety check at 5:15 PM. Group rollouts on Rush, Ann’s Trail & Ghost Falls. Offline Trailhead pack ready.',
      waveChips: ['Varsity Enduro', 'JV All-Mountain', 'Devo Singletrack'],
    },
    {
      eventId: 'evt-draper-skills-clinic',
      title: 'Draper Cycle Park Skills Clinic',
      kind: 'clinic',
      timing: 'upcoming',
      dateLabel: 'Sat · Sep 19',
      timeLabel: '9:00 AM – 11:30 AM',
      locationName: 'Draper Cycle Park, Draper UT',
      weatherChip: '66°F · Sunny',
      detailSummary: 'Cornering berms, pump-track cadence, switchback balance, and quick trailside tubeless plug drill.',
      waveChips: ['All Groups', 'Flat/Clipless Optional'],
    },
    {
      eventId: 'race-corner-canyon-classic',
      title: 'Corner Canyon Classic NICA Race Day',
      kind: 'race',
      timing: 'upcoming',
      dateLabel: 'Sat · Sep 26',
      timeLabel: '7:00 AM – 2:30 PM',
      locationName: 'Corner Canyon Race Venue, UT',
      weatherChip: '64°F · Clear Skies',
      detailSummary: 'Utah High School Cycling League Region 2 Race. Pit zone B4. Offline Lap Tapper split timing active.',
      waveChips: ['Freshman · 8:30 AM', 'JV Girls · 9:45 AM', 'Varsity Boys · 11:15 AM'],
    },
    {
      eventId: 'evt-round-valley-opener',
      title: 'Round Valley Trailhead Practice',
      kind: 'practice',
      timing: 'past',
      dateLabel: 'Tue · Sep 8',
      timeLabel: '5:30 PM – 7:30 PM',
      locationName: 'Quinn’s Junction Trailhead, Park City UT',
      weatherChip: '68°F · Completed',
      detailSummary: '6 of 6 riders checked in & out cleanly with zero mechanical DNFs.',
      waveChips: ['100% Checked Out'],
    },
    {
      eventId: 'race-eagle-mountain-r1',
      title: 'Eagle Mountain Region 1 Race',
      kind: 'race',
      timing: 'past',
      dateLabel: 'Sat · Aug 29',
      timeLabel: '7:30 AM – 2:00 PM',
      locationName: 'Eagle Mountain Bike Park, UT',
      weatherChip: '74°F · 3 Podiums',
      detailSummary: 'Wasatch Trail MTB Squad finished 2nd overall in Division 1 with 18 lap splits synced offline.',
      waveChips: ['Team 2nd Place', '3 Podiums'],
    },
  ];
}

export function createInitialDemoRiders(): DemoYouthRider[] {
  return [
    {
      athleteId: 'ath-maya',
      fullName: 'Maya Chen',
      age: 14,
      grade: 9,
      rideGroup: 'JV Girls Enduro',
      bibNumber: '#104',
      raceCategory: 'JV Girls',
      linkedParentName: 'Sarah Chen',
      linkedParentUserId: 'parent-sarah',
      attendance: 'checked_in',
      abcdeChecked: true,
      lastCheckLabel: '5:12 PM · ABCDE Pass',
      medicalCard: {
        allergies: 'Bee stings — carries Auvi-Q / EpiPen in hip pack left pocket',
        medications: 'Epinephrine auto-injector 0.3mg (expires 11/2027)',
        medicalConditions: 'Anaphylactic reaction to wasp/bee stings',
        emergencyContactName: 'Sarah Chen',
        emergencyContactRelation: 'Mother',
        emergencyContactPhone: '(801) 555-0142',
        lastVerifiedLabel: 'Verified Sep 2026 (Synthetic Demo)',
      },
    },
    {
      athleteId: 'ath-liam',
      fullName: 'Liam Brooks',
      age: 16,
      grade: 11,
      rideGroup: 'Varsity Enduro',
      bibNumber: '#118',
      raceCategory: 'Varsity Boys',
      linkedParentName: 'David Brooks',
      linkedParentUserId: 'parent-david',
      attendance: 'checked_in',
      abcdeChecked: true,
      lastCheckLabel: '5:14 PM · ABCDE Pass',
      medicalCard: {
        allergies: 'No known drug or food allergies',
        medications: 'Albuterol rescue inhaler (2 puffs pre-climb if dusty)',
        medicalConditions: 'Mild exercise-induced asthma at high altitude',
        emergencyContactName: 'David Brooks',
        emergencyContactRelation: 'Father',
        emergencyContactPhone: '(801) 555-0188',
        lastVerifiedLabel: 'Verified Sep 2026 (Synthetic Demo)',
      },
    },
    {
      athleteId: 'ath-sofia',
      fullName: 'Sofia Morales',
      age: 15,
      grade: 10,
      rideGroup: 'JV Girls Enduro',
      bibNumber: '#207',
      raceCategory: 'JV Girls',
      linkedParentName: 'Elena Morales',
      linkedParentUserId: 'parent-elena',
      attendance: 'checked_in',
      abcdeChecked: true,
      lastCheckLabel: '5:16 PM · ABCDE Pass',
      medicalCard: {
        allergies: 'Peanuts & tree nuts — strictly nut-free feed zone snacks',
        medications: 'EpiPen Jr in jersey center pocket + Zyrtec PRN',
        medicalConditions: 'Severe peanut allergy',
        emergencyContactName: 'Elena Morales',
        emergencyContactRelation: 'Mother',
        emergencyContactPhone: '(801) 555-0164',
        lastVerifiedLabel: 'Verified Sep 2026 (Synthetic Demo)',
      },
    },
    {
      athleteId: 'ath-ethan',
      fullName: 'Ethan Sorensen',
      age: 17,
      grade: 12,
      rideGroup: 'Varsity Enduro',
      bibNumber: '#215',
      raceCategory: 'Varsity Boys',
      linkedParentName: 'Mark Sorensen',
      linkedParentUserId: 'parent-mark',
      attendance: 'checked_out',
      abcdeChecked: true,
      lastCheckLabel: '6:55 PM · Checked Out',
      medicalCard: {
        allergies: 'Penicillin / Amoxicillin',
        medications: 'None daily',
        medicalConditions: 'Previous left collarbone fracture (2024, fully cleared)',
        emergencyContactName: 'Mark Sorensen',
        emergencyContactRelation: 'Father',
        emergencyContactPhone: '(801) 555-0191',
        lastVerifiedLabel: 'Verified Sep 2026 (Synthetic Demo)',
      },
    },
    {
      athleteId: 'ath-chloe',
      fullName: 'Chloe Jensen',
      age: 14,
      grade: 9,
      rideGroup: 'Freshman Devo',
      bibNumber: '#302',
      raceCategory: 'Freshman',
      linkedParentName: 'Hannah Jensen',
      linkedParentUserId: 'parent-hannah',
      attendance: 'absent',
      abcdeChecked: false,
      lastCheckLabel: 'Not checked in yet',
      medicalCard: {
        allergies: 'Seasonal sagebrush pollen',
        medications: 'Loratadine 10mg daily (spring/fall)',
        medicalConditions: 'None',
        emergencyContactName: 'Hannah Jensen',
        emergencyContactRelation: 'Mother',
        emergencyContactPhone: '(801) 555-0127',
        lastVerifiedLabel: 'Verified Sep 2026 (Synthetic Demo)',
      },
    },
    {
      athleteId: 'ath-noah',
      fullName: 'Noah Alvarez',
      age: 14,
      grade: 9,
      rideGroup: 'Freshman Devo',
      bibNumber: '#319',
      raceCategory: 'Freshman',
      linkedParentName: 'Carlos Alvarez',
      linkedParentUserId: 'parent-carlos',
      attendance: 'absent',
      abcdeChecked: false,
      lastCheckLabel: 'Not checked in yet',
      medicalCard: {
        allergies: 'Latex adhesive bandages (use silicone/fabric wrap)',
        medications: 'Glucose gel tabs in top-tube bag',
        medicalConditions: 'Type 1 Diabetes — wears CGM sensor on upper arm',
        emergencyContactName: 'Carlos Alvarez',
        emergencyContactRelation: 'Father',
        emergencyContactPhone: '(801) 555-0175',
        lastVerifiedLabel: 'Verified Sep 2026 (Synthetic Demo)',
      },
    },
  ];
}

export function createInitialNotificationPreferences(): DemoNotificationPreferences {
  return {
    announcements: true,
    chatMessages: true,
    mentions: true,
    practiceWeatherAlerts: true,
    raceDayUpdates: true,
  };
}

export function formatStopwatchMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${tenths}`;
}

export function formatClockLabel(date: Date = new Date()): string {
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const twelveHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${twelveHour}:${String(minutes).padStart(2, '0')} ${suffix}`;
}
