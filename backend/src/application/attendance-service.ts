import type { AttendanceBatchDto, AttendanceRecord } from '../domain/attendance.js';
import type { PracticeEvent } from '../domain/practice-event.js';
import { NotFoundError } from '../lib/errors.js';
import { loadAllPages, loadTeamActiveMemberIds } from '../lib/team-scoping.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { AttendanceRepository } from '../ports/attendance-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { GroupMemberRepository } from '../ports/group-member-repository.js';
import type { GroupRepository } from '../ports/group-repository.js';
import type { PracticeEventRepository } from '../ports/practice-event-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';

export interface AttendanceBatchSyncResult {
  synced: number;
  skipped: number;
  items: AttendanceRecord[];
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

export interface TrailheadPack {
  generatedAt: string;
  event: PracticeEvent;
  groups: { groupId: string; name: string }[];
  riders: TrailheadMedicalCard[];
  attendance: AttendanceRecord[];
}

export class AttendanceService {
  constructor(
    private readonly attendanceRepo: AttendanceRepository,
    private readonly eventRepo: PracticeEventRepository,
    private readonly groupRepo: GroupRepository,
    private readonly groupMemberRepo: GroupMemberRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly eventPublisher: EventPublisher,
    private readonly teamMemberRepo?: TeamMemberRepository,
  ) {}

  async getEvent(organizationId: string, eventId: string): Promise<PracticeEvent> {
    const event = await this.eventRepo.getById(organizationId, eventId);
    if (!event) {
      throw new NotFoundError(`PracticeEvent ${eventId} not found`);
    }
    return event;
  }

  async syncBatch(
    organizationId: string,
    eventId: string,
    checkedInBy: string,
    dto: AttendanceBatchDto,
  ): Promise<AttendanceBatchSyncResult> {
    const event = await this.eventRepo.getById(organizationId, eventId);
    if (!event) {
      throw new NotFoundError(`PracticeEvent ${eventId} not found`);
    }

    const eventDate = event.startsAt.slice(0, 10);
    let synced = 0;
    let skipped = 0;
    const items: AttendanceRecord[] = [];

    for (const item of dto.records) {
      const existing = await this.attendanceRepo.getByEventAndAthlete(
        organizationId,
        eventId,
        item.athleteId,
      );

      if (existing && existing.clientMutationId === item.clientMutationId) {
        skipped++;
        items.push(existing);
        continue;
      }

      const merged = {
        ...item,
        checkedInAt: item.checkedInAt ?? existing?.checkedInAt ?? null,
        checkedOutAt: item.checkedOutAt ?? existing?.checkedOutAt ?? null,
        groupId: item.groupId ?? existing?.groupId ?? null,
      };

      const saved = await this.attendanceRepo.upsert(
        organizationId,
        eventId,
        event.teamId,
        eventDate,
        checkedInBy,
        merged,
      );
      synced++;
      items.push(saved);
    }

    await this.eventPublisher.publish('AttendanceSynced', {
      organizationId,
      teamId: event.teamId,
      eventId,
      synced,
      skipped,
    });

    return { synced, skipped, items };
  }

  async listByEvent(organizationId: string, eventId: string): Promise<AttendanceRecord[]> {
    const { items } = await this.attendanceRepo.listByEvent(organizationId, eventId, { limit: 200 });
    return items;
  }

  async listByAthlete(organizationId: string, athleteId: string): Promise<AttendanceRecord[]> {
    const { items } = await this.attendanceRepo.listByAthlete(organizationId, athleteId, { limit: 100 });
    return items;
  }

  async getTrailheadPack(organizationId: string, eventId: string): Promise<TrailheadPack> {
    const event = await this.eventRepo.getById(organizationId, eventId);
    if (!event) {
      throw new NotFoundError(`PracticeEvent ${eventId} not found`);
    }

    const [groupsPage, athletes, attendancePage, teamMemberIds] = await Promise.all([
      this.groupRepo.listByTeam(organizationId, event.teamId, { limit: 100 }),
      loadAllPages((cursor) =>
        this.athleteRepo.listByOrganization(organizationId, { limit: 200, cursor }),
      ),
      this.attendanceRepo.listByEvent(organizationId, eventId, { limit: 200 }),
      this.teamMemberRepo
        ? loadTeamActiveMemberIds(this.teamMemberRepo, organizationId, event.teamId)
        : Promise.resolve(null),
    ]);

    const activeGroups = groupsPage.items
      .filter((g) => g.status === 'active')
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name));

    const membersPerGroup = await Promise.all(
      activeGroups.map((g) =>
        this.groupMemberRepo.listByGroup(organizationId, g.groupId, { limit: 100 }),
      ),
    );

    const athleteGroupMap = new Map<string, { groupId: string; groupName: string }>();
    activeGroups.forEach((g, idx) => {
      for (const m of membersPerGroup[idx].items) {
        if (m.status === 'active') {
          athleteGroupMap.set(m.athleteId, { groupId: g.groupId, groupName: g.name });
        }
      }
    });

    const riders: TrailheadMedicalCard[] = athletes
      .filter(
        (a) =>
          a.status === 'active' &&
          (!teamMemberIds || teamMemberIds.athleteIds.has(a.athleteId)),
      )
      .map((a) => {
        const assignment = athleteGroupMap.get(a.athleteId);
        const primaryGuardian = a.guardians?.find((g) => g.isPrimary) ?? a.guardians?.[0];
        return {
          athleteId: a.athleteId,
          firstName: a.firstName,
          lastName: a.lastName,
          grade: a.grade ?? null,
          groupId: assignment?.groupId ?? null,
          groupName: assignment?.groupName ?? 'Unassigned',
          emergencyContactName: primaryGuardian?.name ?? a.emergencyContactName ?? null,
          emergencyContactPhone: primaryGuardian?.phone || a.emergencyContactPhone || null,
          allergies: a.allergies ?? null,
          medicalConditions: a.medicalConditions ?? null,
          medications: a.medications ?? null,
          dietaryNotes: a.dietaryNotes ?? null,
        };
      })
      .sort((a, b) => a.lastName.localeCompare(b.lastName));

    return {
      generatedAt: new Date().toISOString(),
      event,
      groups: activeGroups.map((g) => ({ groupId: g.groupId, name: g.name })),
      riders,
      attendance: attendancePage.items,
    };
  }
}
