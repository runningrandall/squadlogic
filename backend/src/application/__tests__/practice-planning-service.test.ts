import type { Athlete } from '../../domain/athlete.js';
import type { AttendanceRecord } from '../../domain/attendance.js';
import type { Group } from '../../domain/group.js';
import type { GroupMember } from '../../domain/group-member.js';
import type { PracticeEvent } from '../../domain/practice-event.js';
import type { PracticeTemplate } from '../../domain/practice-template.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { PracticePlanningService } from '../practice-planning-service.js';
import { LeagueRulesetService } from '../league-ruleset-service.js';
import { buildDefaultLeagueRuleset } from '../../domain/league-ruleset.js';
import type { LeagueRulesetRepository } from '../../ports/league-ruleset-repository.js';
import { trace } from '../../test-utils/trace.js';

function makeCustomTemplate(overrides: Partial<PracticeTemplate> = {}): PracticeTemplate {
  return {
    organizationId: 'org-1',
    templateId: 'tpl-custom-1',
    title: 'Corner Canyon Switchback Lab',
    category: 'cornering_switchbacks',
    skillLevel: 'intermediate',
    durationMinutes: 85,
    summary: 'Focused switchback repetitions on Rush Trail',
    equipmentNeeded: ['10 cones', 'First-aid kit'],
    drills: [
      {
        name: 'Warmup Spin',
        durationMinutes: 15,
        focus: 'Loosen hips and shoulders',
        coachingCues: ['Level pedals'],
      },
      {
        name: 'Wide Entry Hairpins',
        durationMinutes: 40,
        focus: 'Stay high before apex',
        coachingCues: ['Look through exit', 'Feather rear brake'],
      },
    ],
    safetyNotes: 'Spotter on upper switchback',
    createdBy: 'coach-1',
    isBuiltIn: false,
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeEvent(overrides: Partial<PracticeEvent> = {}): PracticeEvent {
  return {
    eventId: 'ev-1',
    organizationId: 'org-1',
    teamId: 'team-1',
    type: 'practice',
    title: 'Tuesday Practice',
    startsAt: '2026-05-10T23:30:00.000Z',
    endsAt: '2026-05-11T01:30:00.000Z',
    locationName: 'Corner Canyon Trailhead',
    trailSyncBooked: true,
    weatherStatus: 'scheduled',
    sessionPlan: null,
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Maya',
    lastName: 'Reyes',
    email: 'maya@example.com',
    phone: '',
    dateOfBirth: '2011-05-01',
    grade: 9,
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeGroup(overrides: Partial<Group> = {}): Group {
  return {
    groupId: 'grp-1',
    teamId: 'team-1',
    organizationId: 'org-1',
    name: 'Varsity Red',
    description: '',
    aliases: [],
    sortOrder: 1,
    targetRatio: 6,
    minLeaders: 2,
    leaderCoachIds: ['coach-1', 'coach-2'],
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeGroupMember(overrides: Partial<GroupMember> = {}): GroupMember {
  return {
    groupMemberId: 'gm-1',
    groupId: 'grp-1',
    teamId: 'team-1',
    organizationId: 'org-1',
    athleteId: 'ath-1',
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeAttendance(overrides: Partial<AttendanceRecord> = {}): AttendanceRecord {
  return {
    organizationId: 'org-1',
    eventId: 'ev-1',
    teamId: 'team-1',
    athleteId: 'ath-1',
    eventDate: '2026-05-01',
    abcdePassed: true,
    checkedInAt: '2026-05-01T23:30:00.000Z',
    checkedInBy: 'coach-1',
    clientMutationId: 'mut-1',
    createdAt: '2026-05-01T23:30:00.000Z',
    updatedAt: '2026-05-01T23:30:00.000Z',
    ...overrides,
  };
}

describe('PracticePlanningService', () => {
  const templateRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const eventRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByTeam: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const attendanceRepo = {
    upsert: vi.fn(),
    getByEventAndAthlete: vi.fn(),
    listByEvent: vi.fn(),
    listByAthlete: vi.fn(),
  };
  const groupRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByTeam: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const groupMemberRepo = {
    add: vi.fn(),
    getById: vi.fn(),
    getByGroupAndAthlete: vi.fn(),
    listByGroup: vi.fn(),
    listByAthlete: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
  };
  const athleteRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };

  let service: PracticePlanningService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PracticePlanningService(
      templateRepo,
      eventRepo,
      attendanceRepo,
      groupRepo,
      groupMemberRepo,
      athleteRepo,
    );
  });

  describe('Template Library CRUD, Cloning & Apply', () => {
    it('lists custom + built-in templates with pagination and category/skillLevel filters', async () => {
      const customA = makeCustomTemplate({ templateId: 'c-2', title: 'Zebra Trail', skillLevel: 'intermediate' });
      const customB = makeCustomTemplate({ templateId: 'c-1', title: 'Alpha Skills', skillLevel: 'beginner' });
      templateRepo.listByOrganization
        .mockResolvedValueOnce({ items: [customA], cursor: 'p2' })
        .mockResolvedValueOnce({ items: [customB], cursor: undefined });

      const all = await service.listTemplates('org-1');
      expect(all.customCount).toBe(2);
      expect(all.builtInCount).toBe(6);
      expect(all.items[0].title).toBe('Alpha Skills');
      expect(all.items[1].title).toBe('Zebra Trail');

      templateRepo.listByOrganization.mockResolvedValueOnce({ items: [customA], cursor: undefined });
      const filtered = await service.listTemplates('org-1', {
        category: 'cornering_switchbacks',
        skillLevel: 'intermediate',
      });
      expect(filtered.customCount).toBe(1);
      expect(filtered.builtInCount).toBe(1);
      expect(filtered.items.map((t) => t.templateId)).toEqual([
        'c-2',
        'nica-technical-switchbacks',
      ]);
    });

    it('creates, clones built-in/custom templates, updates, deletes, and guards built-ins', async () => {
      const custom = makeCustomTemplate();
      templateRepo.create.mockResolvedValueOnce(custom);
      const created = await service.createTemplate('org-1', 'coach-1', {
        title: custom.title,
        category: custom.category,
        skillLevel: custom.skillLevel,
        durationMinutes: custom.durationMinutes,
        summary: custom.summary,
        equipmentNeeded: custom.equipmentNeeded,
        drills: custom.drills,
        safetyNotes: custom.safetyNotes ?? undefined,
      });
      expect(created).toEqual(custom);

      // Clone built-in template with default suffix
      templateRepo.create.mockImplementationOnce(async (input) => ({
        ...input,
        isBuiltIn: false,
        createdAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z',
      }));
      const clonedBuiltIn = await service.cloneTemplate('org-1', 'coach-1', {
        cloneFromTemplateId: 'nica-neutral-ready',
      });
      expect(clonedBuiltIn.title).toBe('Neutral/Ready Position & Bike-Body Separation (Custom)');
      expect(clonedBuiltIn.isBuiltIn).toBe(false);

      // Clone with custom overrides and missing source
      templateRepo.getById.mockResolvedValueOnce(null);
      await expect(
        service.cloneTemplate('org-1', 'coach-1', { cloneFromTemplateId: 'missing-id' }),
      ).rejects.toThrow(NotFoundError);

      templateRepo.getById.mockResolvedValueOnce(makeCustomTemplate({ safetyNotes: null }));
      templateRepo.create.mockImplementationOnce(async (input) => ({
        ...input,
        isBuiltIn: false,
        createdAt: '2026-04-01T00:00:00.000Z',
        updatedAt: '2026-04-01T00:00:00.000Z',
      }));
      const clonedWithOverrides = await service.cloneTemplate('org-1', 'coach-1', {
        cloneFromTemplateId: 'tpl-custom-1',
        title: 'My Override Title',
        category: 'race_prep',
        skillLevel: 'advanced',
        durationMinutes: 60,
        summary: 'Override summary',
        equipmentNeeded: ['Whistle'],
        drills: custom.drills,
        safetyNotes: 'Custom safety',
      });
      expect(clonedWithOverrides.title).toBe('My Override Title');
      expect(clonedWithOverrides.category).toBe('race_prep');

      // Guard built-ins from update/delete
      await expect(
        service.updateTemplate('org-1', 'nica-neutral-ready', { title: 'Hacked' }),
      ).rejects.toThrow(ValidationError);
      await expect(service.deleteTemplate('org-1', 'nica-neutral-ready')).rejects.toThrow(
        ValidationError,
      );

      // Update/delete missing custom
      templateRepo.getById.mockResolvedValueOnce(null);
      await expect(service.updateTemplate('org-1', 'missing', { title: 'X' })).rejects.toThrow(
        NotFoundError,
      );
      templateRepo.getById.mockResolvedValueOnce(null);
      await expect(service.deleteTemplate('org-1', 'missing')).rejects.toThrow(NotFoundError);

      // Valid custom update and delete
      templateRepo.getById.mockResolvedValueOnce(custom);
      templateRepo.update.mockResolvedValueOnce({ ...custom, title: 'Renamed' });
      expect((await service.updateTemplate('org-1', custom.templateId, { title: 'Renamed' })).title).toBe(
        'Renamed',
      );

      templateRepo.getById.mockResolvedValueOnce(custom);
      templateRepo.delete.mockResolvedValueOnce(undefined);
      await service.deleteTemplate('org-1', custom.templateId);
      expect(templateRepo.delete).toHaveBeenCalledWith('org-1', custom.templateId);
    });

    it('applies built-in or custom template to a PracticeEvent', async () => {
      eventRepo.getById.mockResolvedValueOnce(null);
      await expect(
        service.applyTemplateToEvent('org-1', 'missing-ev', 'nica-neutral-ready'),
      ).rejects.toThrow(NotFoundError);

      const ev = makeEvent();
      eventRepo.getById.mockResolvedValueOnce(ev);
      eventRepo.update.mockImplementationOnce(async (_org, _evId, data) => ({
        ...ev,
        sessionPlan: data.sessionPlan,
      }));
      const updated = await service.applyTemplateToEvent(
        'org-1',
        'ev-1',
        'nica-braking-cornering',
      );
      expect(updated.sessionPlan?.templateId).toBe('nica-braking-cornering');
      expect(updated.sessionPlan?.templateTitle).toBe('Braking & Cornering Mechanics');
      expect(updated.sessionPlan?.mainSet).toContain('Controlled Emergency Stops');
    });
  });

  describe('getTeamAttendanceStreaks', () => {
    it('computes currentStreak, longestStreak, attendanceRatePct, lastAttendedDate, and team averages', async () => {
      const now = new Date('2026-05-20T12:00:00.000Z');
      const events = [
        makeEvent({ eventId: 'ev-1', startsAt: '2026-05-01T23:00:00.000Z' }),
        makeEvent({ eventId: 'ev-cancelled', startsAt: '2026-05-04T23:00:00.000Z', weatherStatus: 'cancelled' }),
        makeEvent({ eventId: 'ev-2', startsAt: '2026-05-08T23:00:00.000Z' }),
        makeEvent({ eventId: 'ev-3', startsAt: '2026-05-15T23:00:00.000Z' }),
        makeEvent({ eventId: 'ev-future', startsAt: '2026-05-25T23:00:00.000Z' }),
      ];
      const athletes = [
        makeAthlete({ athleteId: 'ath-1', firstName: 'Maya', lastName: 'Reyes', grade: 10 }),
        makeAthlete({ athleteId: 'ath-2', firstName: 'Liam', lastName: 'Chen', grade: undefined }),
        makeAthlete({ athleteId: 'ath-3', firstName: 'Noah', lastName: 'Adams', status: 'inactive' }),
        makeAthlete({ athleteId: 'ath-4', firstName: 'Ava', lastName: 'Brooks', grade: 8 }),
      ];

      eventRepo.listByTeam.mockResolvedValueOnce({ items: events });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: athletes });
      groupRepo.listByTeam.mockResolvedValueOnce({
        items: [makeGroup({ groupId: 'grp-1', name: 'Varsity' }), makeGroup({ groupId: 'grp-off', status: 'inactive' })],
      });
      groupMemberRepo.listByGroup.mockResolvedValueOnce({
        items: [
          makeGroupMember({ athleteId: 'ath-1', status: 'active' }),
          makeGroupMember({ athleteId: 'ath-2', status: 'inactive' }),
        ],
      });

      // ev-1: ath-1, ath-2 attended; ath-4 absent (stub record with neither checkedInAt nor abcdePassed)
      // ev-2: ath-1 attended (via abcdePassed), ath-2 missed, ath-4 attended
      // ev-3: ath-1 attended, ath-2 attended, ath-4 missed
      attendanceRepo.listByEvent
        .mockResolvedValueOnce({
          items: [
            makeAttendance({ eventId: 'ev-1', athleteId: 'ath-1' }),
            makeAttendance({ eventId: 'ev-1', athleteId: 'ath-2' }),
            makeAttendance({ eventId: 'ev-1', athleteId: 'ath-4', checkedInAt: null, abcdePassed: false }),
          ],
        })
        .mockResolvedValueOnce({
          items: [
            makeAttendance({ eventId: 'ev-2', athleteId: 'ath-1', checkedInAt: null, abcdePassed: true }),
            makeAttendance({ eventId: 'ev-2', athleteId: 'ath-4' }),
          ],
        })
        .mockResolvedValueOnce({
          items: [
            makeAttendance({ eventId: 'ev-3', athleteId: 'ath-1' }),
            makeAttendance({ eventId: 'ev-3', athleteId: 'ath-2' }),
          ],
        });

      const report = await service.getTeamAttendanceStreaks('org-1', 'team-1', now);
      expect(report.totalCompletedSessions).toBe(3);
      expect(report.activeRiderCount).toBe(3);
      // Total attended: Maya 3 + Liam 2 + Ava 1 = 6 out of 9 => 67%, avg 2.0/session
      expect(report.averageTurnoutRatePct).toBe(67);
      expect(report.averageRidersPerSession).toBe(2);
      expect(report.topStreakLeaders.map((r) => r.athleteId)).toEqual(['ath-1', 'ath-2']);

      const maya = report.riders.find((r) => r.athleteId === 'ath-1')!;
      expect(maya.currentStreak).toBe(3);
      expect(maya.longestStreak).toBe(3);
      expect(maya.attendanceRatePct).toBe(100);
      expect(maya.lastAttendedDate).toBe('2026-05-15');
      expect(maya.groupName).toBe('Varsity');

      const liam = report.riders.find((r) => r.athleteId === 'ath-2')!;
      expect(liam.currentStreak).toBe(1);
      expect(liam.longestStreak).toBe(1);
      expect(liam.attendanceRatePct).toBe(67);
      expect(liam.grade).toBeNull();
      expect(liam.groupName).toBe('Unassigned');

      const ava = report.riders.find((r) => r.athleteId === 'ath-4')!;
      expect(ava.currentStreak).toBe(0);
      expect(ava.longestStreak).toBe(1);
      expect(ava.lastAttendedDate).toBe('2026-05-08');
    });

    it('handles teams with zero completed sessions and zero active riders cleanly', async () => {
      eventRepo.listByTeam.mockResolvedValueOnce({ items: [] });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [] });
      groupRepo.listByTeam.mockResolvedValueOnce({ items: [] });

      const report = await service.getTeamAttendanceStreaks('org-1', 'team-1');
      expect(report.totalCompletedSessions).toBe(0);
      expect(report.activeRiderCount).toBe(0);
      expect(report.averageTurnoutRatePct).toBe(0);
      expect(report.averageRidersPerSession).toBe(0);
      expect(report.topStreakLeaders).toEqual([]);
      expect(report.riders).toEqual([]);
    });

    it('handles active riders when zero completed sessions exist yet', async () => {
      eventRepo.listByTeam.mockResolvedValueOnce({ items: [] });
      athleteRepo.listByOrganization.mockResolvedValueOnce({
        items: [
          makeAthlete({ athleteId: 'a-2', firstName: 'Zoe', lastName: 'Smith' }),
          makeAthlete({ athleteId: 'a-1', firstName: 'Ben', lastName: 'Smith' }),
        ],
      });
      groupRepo.listByTeam.mockResolvedValueOnce({ items: [] });

      const report = await service.getTeamAttendanceStreaks('org-1', 'team-1');
      expect(report.riders[0].firstName).toBe('Ben');
      expect(report.riders[0].attendanceRatePct).toBe(0);
      expect(report.riders[0].lastAttendedDate).toBeNull();
    });
  });

  describe('getTeamTurnoutForecast', () => {
    it('uses 75% default fallback when no historical attendance exists and flags Two-Adult, 6:1 ratio, session plan, and TrailSync alerts', async () => {
      const now = new Date('2026-05-10T12:00:00.000Z');
      // 20 active athletes => 75% = 15 expected total riders
      const athletes = Array.from({ length: 20 }, (_, i) =>
        makeAthlete({ athleteId: `ath-${i + 1}`, firstName: `Rider${i + 1}`, lastName: 'Test' }),
      );
      const groups = [
        // Group 1: 16 riders => 12 expected, only 1 leader => CRITICAL Two-Adult (+1) AND WARNING 6:1 (+1)
        makeGroup({
          groupId: 'grp-1',
          name: 'Devo Trail',
          sortOrder: 1,
          leaderCoachIds: ['coach-1'],
          minLeaders: 2,
          targetRatio: 6,
        }),
        // Group 2: 0 riders, 2 leaders => ready
        makeGroup({
          groupId: 'grp-2',
          name: 'Varsity Blue',
          sortOrder: 2,
          leaderCoachIds: ['coach-2', 'coach-3'],
          minLeaders: undefined,
          targetRatio: undefined,
        }),
      ];

      const events = [
        // Upcoming in 3 days, missing plan and TrailSync
        makeEvent({
          eventId: 'ev-up-1',
          title: 'Tuesday Skills',
          startsAt: '2026-05-13T23:30:00.000Z',
          endsAt: '2026-05-14T01:30:00.000Z',
          trailSyncBooked: false,
          sessionPlan: null,
        }),
        // Cancelled upcoming (should be ignored)
        makeEvent({
          eventId: 'ev-cancelled',
          startsAt: '2026-05-15T23:30:00.000Z',
          weatherStatus: 'cancelled',
        }),
        // Beyond lookahead window (should be ignored)
        makeEvent({
          eventId: 'ev-far',
          startsAt: '2026-07-15T23:30:00.000Z',
        }),
      ];

      eventRepo.listByTeam.mockResolvedValueOnce({ items: events });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: athletes });
      groupRepo.listByTeam.mockResolvedValueOnce({ items: groups });
      groupMemberRepo.listByGroup
        .mockResolvedValueOnce({
          items: athletes.slice(0, 16).map((a, idx) =>
            makeGroupMember({ groupMemberId: `gm-${idx}`, groupId: 'grp-1', athleteId: a.athleteId }),
          ),
        })
        .mockResolvedValueOnce({ items: [] });

      const forecast = await service.getTeamTurnoutForecast('org-1', 'team-1', 21, now);
      expect(forecast.rateSource).toBe('default_75_pct');
      expect(forecast.historicalAttendanceRatePct).toBe(75);
      expect(forecast.activeRosterSize).toBe(20);
      expect(forecast.totalAssignedLeaders).toBe(3);
      expect(forecast.upcomingEvents).toHaveLength(1);

      const ev = forecast.upcomingEvents[0];
      expect(ev.expectedTotalRiders).toBe(15);
      expect(ev.status).toBe('critical');
      expect(ev.hasSessionPlan).toBe(false);
      expect(ev.trailSyncBooked).toBe(false);
      expect(ev.alerts.map((a) => a.code)).toEqual([
        'TWO_ADULT_RULE',
        'RATIO_EXCEEDED',
        'MISSING_SESSION_PLAN',
        'TRAILSYNC_NOT_BOOKED',
      ]);
      expect(ev.groups[0].meetsTwoAdultRule).toBe(false);
      expect(ev.groups[0].meetsRatio).toBe(false);
      expect(ev.groups[0].additionalLeadersNeeded).toBe(1);
      expect(forecast.summary).toEqual({
        upcomingEventCount: 1,
        criticalAlertCount: 1,
        warningAlertCount: 1,
        eventsNeedingStaffing: 1,
        eventsMissingSessionPlan: 1,
        eventsMissingTrailSync: 1,
      });
    });

    it('uses historical rolling attendance rate and flags team-wide 6:1 shortfall & ready events', async () => {
      const now = new Date('2026-05-20T12:00:00.000Z');
      // 10 active athletes, 100% historical attendance => 10 expected riders
      const athletes = Array.from({ length: 10 }, (_, i) =>
        makeAthlete({ athleteId: `ath-${i + 1}` }),
      );
      // 1 group with 2 leaders (meets Two-Adult, capacity 12) but only 1 leader on team? Let's test warning-only!
      // Group has 10 riders assigned, 2 leaders, targetRatio 4 => capacity 8 < 10 => WARNING only!
      // And let's have 10 unassigned? No, let's test TEAM_RATIO_EXCEEDED with 14 active athletes and 2 leaders (team capacity 12 < 14).
      const fourteenAthletes = Array.from({ length: 14 }, (_, i) =>
        makeAthlete({ athleteId: `ath-${i + 1}` }),
      );
      const group = makeGroup({
        groupId: 'grp-1',
        name: 'Varsity',
        leaderCoachIds: ['coach-1', 'coach-2'],
        targetRatio: 6,
        minLeaders: 2,
      });

      const events = [
        makeEvent({ eventId: 'ev-past', startsAt: '2026-05-15T23:00:00.000Z' }),
        makeEvent({ eventId: 'ev-past-empty', startsAt: '2026-05-10T23:00:00.000Z' }),
        makeEvent({
          eventId: 'ev-upcoming',
          title: 'Thursday Endurance',
          startsAt: '2026-05-22T23:00:00.000Z',
          trailSyncBooked: true,
          sessionPlan: {
            warmup: '10m spin',
            skillFocus: 'Pacing',
            mainSet: 'Z2 loop',
            coachNotes: '',
            templateId: 'nica-endurance-etiquette',
            templateTitle: 'Endurance Group Ride & Trail Etiquette',
          },
        }),
      ];

      eventRepo.listByTeam.mockResolvedValueOnce({ items: events });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: fourteenAthletes });
      groupRepo.listByTeam.mockResolvedValueOnce({ items: [group] });
      // Only 6 riders assigned to group; 8 unassigned => group is fine (6 <= 12), team overall exceeds (14 > 12)!
      groupMemberRepo.listByGroup.mockResolvedValueOnce({
        items: fourteenAthletes.slice(0, 6).map((a, idx) =>
          makeGroupMember({ groupMemberId: `gm-${idx}`, athleteId: a.athleteId }),
        ),
      });

      // ev-past: all 14 attended; ev-past-empty: 0 attended (ignored in sample)
      attendanceRepo.listByEvent
        .mockResolvedValueOnce({
          items: fourteenAthletes.map((a) =>
            makeAttendance({ eventId: 'ev-past', athleteId: a.athleteId }),
          ),
        })
        .mockResolvedValueOnce({ items: [] });

      const forecast = await service.getTeamTurnoutForecast('org-1', 'team-1', 21, now);
      expect(forecast.rateSource).toBe('historical_rolling');
      expect(forecast.historicalAttendanceRatePct).toBe(100);
      expect(forecast.historicalSessionsSampled).toBe(1);
      const ev = forecast.upcomingEvents[0];
      expect(ev.status).toBe('warning');
      expect(ev.hasSessionPlan).toBe(true);
      expect(ev.sessionPlanTitle).toBe('Endurance Group Ride & Trail Etiquette');
      expect(ev.alerts).toHaveLength(1);
      expect(ev.alerts[0].code).toBe('TEAM_RATIO_EXCEEDED');
      expect(ev.alerts[0].additionalLeadersNeeded).toBe(1);
      expect(ev.totalAdditionalLeadersNeeded).toBe(1);

      // Now verify a completely 'ready' event with no alerts
      eventRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeEvent({
            eventId: 'ev-ready',
            startsAt: '2026-05-22T23:00:00.000Z',
            trailSyncBooked: true,
            sessionPlan: { warmup: '', skillFocus: 'Cornering', mainSet: '', coachNotes: '' },
          }),
        ],
      });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: athletes.slice(0, 6) });
      groupRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeGroup({ groupId: 'g-b', name: 'Beta', sortOrder: undefined, leaderCoachIds: undefined }),
          makeGroup({ groupId: 'g-a', name: 'Alpha', sortOrder: undefined, leaderCoachIds: ['c1', 'c2'] }),
        ],
      });
      groupMemberRepo.listByGroup
        .mockResolvedValueOnce({ items: [] })
        .mockResolvedValueOnce({ items: [] });

      const readyCheck = await service.getTeamTurnoutForecast('org-1', 'team-1', 21, now);
      expect(readyCheck.upcomingEvents[0].groups[0].groupName).toBe('Alpha');
      expect(readyCheck.upcomingEvents[0].sessionPlanTitle).toBe('Cornering');

      // Pure ready event (all groups have >=2 leaders & ratio met & plan & trailsync)
      eventRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeEvent({
            eventId: 'ev-all-green',
            startsAt: '2026-05-22T23:00:00.000Z',
            trailSyncBooked: true,
            sessionPlan: { warmup: '', skillFocus: 'Skills', mainSet: '', coachNotes: '' },
          }),
        ],
      });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: athletes.slice(0, 6) });
      groupRepo.listByTeam.mockResolvedValueOnce({
        items: [makeGroup({ leaderCoachIds: ['c1', 'c2'] })],
      });
      groupMemberRepo.listByGroup.mockResolvedValueOnce({ items: [] });
      const green = await service.getTeamTurnoutForecast('org-1', 'team-1', 21, now);
      expect(green.upcomingEvents[0].status).toBe('ready');
      expect(green.upcomingEvents[0].alerts).toEqual([]);
      expect(green.summary.eventsNeedingStaffing).toBe(0);
    });

    it('computes turnout forecast and staffing alerts from active 5:1 LeagueRuleset with zero hardcoded 6:1 strings', async () => {
      trace("FR-022-AC-2");
      const now = new Date('2026-05-10T12:00:00.000Z');
      const rulesetRepo: vi.Mocked<LeagueRulesetRepository> = {
        get: vi.fn().mockResolvedValueOnce({
          ...buildDefaultLeagueRuleset('org-1', 'team-1'),
          maxRiderToLeaderRatio: 5,
          minLeadersPerGroup: 2,
        }),
        listByOrganization: vi.fn(),
        upsert: vi.fn(),
        delete: vi.fn(),
      };
      const rulesetService = new LeagueRulesetService(rulesetRepo);
      const dynamicService = new PracticePlanningService(
        templateRepo,
        eventRepo,
        attendanceRepo,
        groupRepo,
        groupMemberRepo,
        athleteRepo,
        rulesetService,
      );

      // 16 active athletes * 75% default = 12 expected riders; 2 assigned leaders => 5:1 capacity is 10 => +1 leader needed
      const athletes = Array.from({ length: 16 }, (_, i) =>
        makeAthlete({ athleteId: `ath-${i + 1}`, firstName: `Rider${i + 1}`, lastName: 'Test' }),
      );
      const group = makeGroup({
        groupId: 'grp-1',
        name: 'Varsity Blue',
        leaderCoachIds: ['coach-1', 'coach-2'],
        targetRatio: undefined,
        minLeaders: undefined,
      });

      eventRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeEvent({
            eventId: 'ev-5to1',
            title: 'Wednesday Skills',
            startsAt: '2026-05-13T23:30:00.000Z',
            trailSyncBooked: true,
            sessionPlan: { warmup: '', skillFocus: 'Cornering', mainSet: '', coachNotes: '' },
          }),
        ],
      });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: athletes });
      groupRepo.listByTeam.mockResolvedValueOnce({ items: [group] });
      groupMemberRepo.listByGroup.mockResolvedValueOnce({
        items: athletes.map((a, idx) =>
          makeGroupMember({ groupMemberId: `gm-${idx}`, groupId: 'grp-1', athleteId: a.athleteId }),
        ),
      });

      const forecast = await dynamicService.getTeamTurnoutForecast('org-1', 'team-1', 21, now);
      expect(forecast.effectiveMaxRiderToLeaderRatio).toBe(5);
      expect(forecast.effectiveMinLeadersPerGroup).toBe(2);

      const ev = forecast.upcomingEvents[0];
      expect(ev.expectedTotalRiders).toBe(12);
      expect(ev.teamMaxRiderCapacity).toBe(10);
      expect(ev.groups[0].targetRatio).toBe(5);
      expect(ev.groups[0].maxRiderCapacity).toBe(10);
      expect(ev.groups[0].additionalLeadersNeeded).toBe(1);

      const groupAlert = ev.alerts.find((a) => a.code === 'RATIO_EXCEEDED');
      const teamAlert = ev.alerts.find((a) => a.code === 'TEAM_RATIO_EXCEEDED');
      expect(groupAlert?.message).toContain('5:1 capacity of 10');
      expect(groupAlert?.message).toContain('+1 leader(s) needed');
      expect(teamAlert?.message).toContain('5:1 capacity 10');
      expect(teamAlert?.message).toContain('+1 leader(s) needed');
      for (const alert of ev.alerts) {
        expect(alert.message).not.toContain('6:1');
      }
    });

    it('respects per-group 4:1 override over team 8:1 ruleset and falls back cleanly for unconfigured orgs', async () => {
      trace("FR-022-AC-3");
      const now = new Date('2026-05-10T12:00:00.000Z');
      const rulesetRepo: vi.Mocked<LeagueRulesetRepository> = {
        get: vi.fn(),
        listByOrganization: vi.fn(),
        upsert: vi.fn(),
        delete: vi.fn(),
      };
      const rulesetService = new LeagueRulesetService(rulesetRepo);
      const dynamicService = new PracticePlanningService(
        templateRepo,
        eventRepo,
        attendanceRepo,
        groupRepo,
        groupMemberRepo,
        athleteRepo,
        rulesetService,
      );

      // Team ruleset 8:1; group A overrides to 4:1, group B inherits 8:1
      rulesetRepo.get.mockResolvedValueOnce({
        ...buildDefaultLeagueRuleset('org-1', 'team-1'),
        maxRiderToLeaderRatio: 8,
        minLeadersPerGroup: 2,
      });
      const athletes = Array.from({ length: 16 }, (_, i) =>
        makeAthlete({ athleteId: `ath-${i + 1}` }),
      );
      eventRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeEvent({
            eventId: 'ev-mix',
            startsAt: '2026-05-13T23:30:00.000Z',
            trailSyncBooked: true,
            sessionPlan: { warmup: '', skillFocus: 'Skills', mainSet: '', coachNotes: '' },
          }),
        ],
      });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: athletes });
      groupRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeGroup({ groupId: 'grp-override', name: 'Devo', sortOrder: 1, targetRatio: 4, leaderCoachIds: ['c1', 'c2'] }),
          makeGroup({ groupId: 'grp-inherit', name: 'Varsity', sortOrder: 2, targetRatio: undefined, leaderCoachIds: ['c3', 'c4'] }),
        ],
      });
      groupMemberRepo.listByGroup
        .mockResolvedValueOnce({
          items: athletes.slice(0, 12).map((a, idx) =>
            makeGroupMember({ groupMemberId: `gm-o-${idx}`, groupId: 'grp-override', athleteId: a.athleteId }),
          ),
        })
        .mockResolvedValueOnce({
          items: athletes.slice(0, 12).map((a, idx) =>
            makeGroupMember({ groupMemberId: `gm-i-${idx}`, groupId: 'grp-inherit', athleteId: a.athleteId }),
          ),
        });

      const mixedForecast = await dynamicService.getTeamTurnoutForecast('org-1', 'team-1', 21, now);
      expect(mixedForecast.effectiveMaxRiderToLeaderRatio).toBe(8);
      expect(mixedForecast.upcomingEvents[0].groups[0].targetRatio).toBe(4);
      expect(mixedForecast.upcomingEvents[0].groups[0].meetsRatio).toBe(false);
      expect(mixedForecast.upcomingEvents[0].groups[1].targetRatio).toBe(8);
      expect(mixedForecast.upcomingEvents[0].groups[1].meetsRatio).toBe(true);

      // Unconfigured org with zero persisted ruleset rows falls back cleanly
      rulesetRepo.get.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
      eventRepo.listByTeam.mockResolvedValueOnce({
        items: [
          makeEvent({
            eventId: 'ev-default',
            startsAt: '2026-05-13T23:30:00.000Z',
            trailSyncBooked: true,
            sessionPlan: { warmup: '', skillFocus: 'Skills', mainSet: '', coachNotes: '' },
          }),
        ],
      });
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [] });
      groupRepo.listByTeam.mockResolvedValueOnce({
        items: [makeGroup({ groupId: 'grp-1', targetRatio: undefined, leaderCoachIds: ['c1', 'c2'] })],
      });
      groupMemberRepo.listByGroup.mockResolvedValueOnce({ items: [] });

      const defaultForecast = await dynamicService.getTeamTurnoutForecast('org-unconfigured', 'team-9', 21, now);
      expect(Number.isFinite(defaultForecast.effectiveMaxRiderToLeaderRatio)).toBe(true);
      expect(defaultForecast.effectiveMaxRiderToLeaderRatio).toBeGreaterThanOrEqual(2);
      expect(defaultForecast.upcomingEvents[0].status).toBe('ready');
    });
  });
});
