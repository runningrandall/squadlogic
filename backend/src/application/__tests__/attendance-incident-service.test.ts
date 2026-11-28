import { AttendanceService } from '../attendance-service.js';
import { IncidentService } from '../incident-service.js';
import { NotFoundError } from '../../lib/errors.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { AttendanceRepository } from '../../ports/attendance-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { GroupMemberRepository } from '../../ports/group-member-repository.js';
import type { GroupRepository } from '../../ports/group-repository.js';
import type { IncidentRepository } from '../../ports/incident-repository.js';
import type { PracticeEventRepository } from '../../ports/practice-event-repository.js';

const attendanceRepo: vi.Mocked<AttendanceRepository> = {
  upsert: vi.fn(),
  getByEventAndAthlete: vi.fn(),
  listByEvent: vi.fn(),
  listByAthlete: vi.fn(),
};
const eventRepo: vi.Mocked<PracticeEventRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByTeam: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};
const groupRepo: vi.Mocked<GroupRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByTeam: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};
const groupMemberRepo: vi.Mocked<GroupMemberRepository> = {
  add: vi.fn(),
  getById: vi.fn(),
  getByGroupAndAthlete: vi.fn(),
  listByGroup: vi.fn(),
  listByAthlete: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
};
const athleteRepo: vi.Mocked<AthleteRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByOrganization: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};
const incidentRepo: vi.Mocked<IncidentRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByTeam: vi.fn(),
  update: vi.fn(),
};
const publisher: vi.Mocked<EventPublisher> = { publish: vi.fn() };

const mockEvent = {
  eventId: 'ev-1',
  organizationId: 'org-1',
  teamId: 't1',
  type: 'practice' as const,
  title: 'Practice',
  startsAt: '2027-06-01T23:30:00.000Z',
  endsAt: '2027-06-02T01:30:00.000Z',
  locationName: 'Trailhead',
  trailSyncBooked: true,
  weatherStatus: 'scheduled' as const,
  createdAt: '',
  updatedAt: '',
};

describe('AttendanceService & IncidentService', () => {
  let attService: AttendanceService;
  let incService: IncidentService;

  beforeEach(() => {
    vi.clearAllMocks();
    attService = new AttendanceService(
      attendanceRepo,
      eventRepo,
      groupRepo,
      groupMemberRepo,
      athleteRepo,
      publisher,
    );
    incService = new IncidentService(incidentRepo, publisher);
  });

  it('syncs batch attendance idempotently and merges existing timestamps', async () => {
    eventRepo.getById.mockResolvedValueOnce(null);
    await expect(
      attService.syncBatch('org-1', 'missing', 'rl-1', {
        records: [{ athleteId: 'a1', abcdePassed: true, clientMutationId: 'm1' }],
      }),
    ).rejects.toThrow(NotFoundError);

    eventRepo.getById.mockResolvedValueOnce(mockEvent);
    attendanceRepo.getByEventAndAthlete
      .mockResolvedValueOnce({
        organizationId: 'org-1',
        eventId: 'ev-1',
        teamId: 't1',
        athleteId: 'a1',
        eventDate: '2027-06-01',
        abcdePassed: true,
        checkedInAt: '2027-06-01T23:30:00.000Z',
        checkedInBy: 'rl-1',
        clientMutationId: 'm-dup',
        createdAt: '',
        updatedAt: '',
      })
      .mockResolvedValueOnce({
        organizationId: 'org-1',
        eventId: 'ev-1',
        teamId: 't1',
        athleteId: 'a2',
        eventDate: '2027-06-01',
        groupId: 'g1',
        abcdePassed: true,
        checkedInAt: '2027-06-01T23:30:00.000Z',
        checkedInBy: 'rl-1',
        clientMutationId: 'm-old',
        createdAt: '',
        updatedAt: '',
      });
    attendanceRepo.upsert.mockResolvedValueOnce({
      organizationId: 'org-1',
      eventId: 'ev-1',
      teamId: 't1',
      athleteId: 'a2',
      eventDate: '2027-06-01',
      groupId: 'g1',
      abcdePassed: true,
      checkedInAt: '2027-06-01T23:30:00.000Z',
      checkedOutAt: '2027-06-02T01:25:00.000Z',
      checkedInBy: 'rl-1',
      clientMutationId: 'm-new',
      createdAt: '',
      updatedAt: '',
    });

    const res = await attService.syncBatch('org-1', 'ev-1', 'rl-1', {
      records: [
        { athleteId: 'a1', abcdePassed: true, clientMutationId: 'm-dup' },
        { athleteId: 'a2', abcdePassed: true, checkedOutAt: '2027-06-02T01:25:00.000Z', clientMutationId: 'm-new' },
      ],
    });
    expect(res.skipped).toBe(1);
    expect(res.synced).toBe(1);
  });

  it('lists attendance and builds offline TrailheadPack with medical cards', async () => {
    attendanceRepo.listByEvent.mockResolvedValueOnce({ items: [], cursor: undefined });
    expect(await attService.listByEvent('org-1', 'ev-1')).toEqual([]);

    attendanceRepo.listByAthlete.mockResolvedValueOnce({ items: [], cursor: undefined });
    expect(await attService.listByAthlete('org-1', 'a1')).toEqual([]);

    eventRepo.getById.mockResolvedValueOnce(null);
    await expect(attService.getTrailheadPack('org-1', 'missing')).rejects.toThrow(NotFoundError);

    eventRepo.getById.mockResolvedValueOnce(mockEvent);
    groupRepo.listByTeam.mockResolvedValueOnce({
      items: [
        { groupId: 'g1', teamId: 't1', organizationId: 'org-1', name: 'Group 1', description: '', aliases: [], sortOrder: 1, status: 'active', createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        {
          athleteId: 'a1', organizationId: 'org-1', firstName: 'Alex', lastName: 'Rider',
          email: '', phone: '', dateOfBirth: null, grade: 10, positions: [], jerseyNumber: null,
          status: 'active', emergencyContactName: 'Fallback', emergencyContactPhone: '555-0000',
          guardians: [{ name: 'Mom', email: 'm@x.com', phone: '555-1234', isPrimary: true }],
          allergies: 'Bees', medicalConditions: 'Asthma', medications: 'Inhaler', dietaryNotes: null,
          notes: null, createdAt: '', updatedAt: '',
        },
        {
          athleteId: 'a2', organizationId: 'org-1', firstName: 'Sam', lastName: 'Solo',
          email: '', phone: '', dateOfBirth: null, positions: [], jerseyNumber: null,
          status: 'active', emergencyContactName: null, emergencyContactPhone: null,
          notes: null, createdAt: '', updatedAt: '',
        },
      ],
      cursor: undefined,
    });
    attendanceRepo.listByEvent.mockResolvedValueOnce({ items: [], cursor: undefined });
    groupMemberRepo.listByGroup.mockResolvedValueOnce({
      items: [
        { groupMemberId: 'gm1', groupId: 'g1', teamId: 't1', organizationId: 'org-1', athleteId: 'a1', role: 'member', status: 'active', createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });

    const pack = await attService.getTrailheadPack('org-1', 'ev-1');
    expect(pack.riders).toHaveLength(2);
    expect(pack.riders[0]).toMatchObject({
      athleteId: 'a1',
      groupName: 'Group 1',
      emergencyContactName: 'Mom',
      emergencyContactPhone: '555-1234',
      allergies: 'Bees',
    });
    expect(pack.riders[1].groupName).toBe('Unassigned');
  });

  it('reports, lists, and updates incidents', async () => {
    incidentRepo.create.mockImplementation(async (dto) => ({
      ...dto,
      pitzoneFiled: false,
      createdAt: '',
      updatedAt: '',
    }));

    const reported = await incService.reportIncident('org-1', 't1', 'rl-1', {
      athleteId: 'a1',
      occurredAt: '2027-06-01T23:50:00.000Z',
      severity: 'minor',
      description: 'Scraped knee',
      actionTaken: 'Bandage',
    });
    expect(reported.severity).toBe('minor');
    expect(publisher.publish).toHaveBeenCalledWith('IncidentReported', expect.any(Object));

    incidentRepo.listByTeam.mockResolvedValueOnce({ items: [reported], cursor: undefined });
    expect((await incService.listByTeam('org-1', 't1')).items).toHaveLength(1);

    incidentRepo.getById.mockResolvedValueOnce(reported);
    incidentRepo.update.mockResolvedValueOnce({ ...reported, pitzoneFiled: true });
    expect((await incService.updateIncident('org-1', reported.incidentId, { pitzoneFiled: true })).pitzoneFiled).toBe(true);

    incidentRepo.getById.mockResolvedValueOnce(null);
    await expect(incService.updateIncident('org-1', 'missing', { pitzoneFiled: true })).rejects.toThrow(NotFoundError);
  });
});
