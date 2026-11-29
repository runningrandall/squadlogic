import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { PracticeEventEntity } = await import('../practice-event.js');
const { AttendanceEntity } = await import('../attendance.js');
const { IncidentEntity } = await import('../incident.js');

describe('Plan-005 entities (PracticeEvent, Attendance, Incident)', () => {
  it('defines PracticeEventEntity metadata, indexes, and timestamps', () => {
    expect(PracticeEventEntity.schema.model.entity).toBe('practiceEvent');
    expect(PracticeEventEntity.schema.indexes.byTeam.pk.composite).toEqual(['organizationId', 'teamId']);
    const c = PracticeEventEntity.schema.attributes.createdAt as any;
    const u = PracticeEventEntity.schema.attributes.updatedAt as any;
    expect(typeof c.default()).toBe('string');
    expect(typeof c.set()).toBe('string');
    expect(typeof u.default()).toBe('string');
    expect(typeof u.set()).toBe('string');
  });

  it('defines AttendanceEntity metadata, indexes, and timestamps', () => {
    expect(AttendanceEntity.schema.model.entity).toBe('attendance');
    expect(AttendanceEntity.schema.indexes.byAthlete.pk.composite).toEqual(['organizationId', 'athleteId']);
    const c = AttendanceEntity.schema.attributes.createdAt as any;
    const u = AttendanceEntity.schema.attributes.updatedAt as any;
    expect(typeof c.default()).toBe('string');
    expect(typeof c.set()).toBe('string');
    expect(typeof u.default()).toBe('string');
    expect(typeof u.set()).toBe('string');
  });

  it('defines IncidentEntity metadata, indexes, and timestamps', () => {
    expect(IncidentEntity.schema.model.entity).toBe('incident');
    expect(IncidentEntity.schema.indexes.byTeam.pk.composite).toEqual(['organizationId', 'teamId']);
    const c = IncidentEntity.schema.attributes.createdAt as any;
    const u = IncidentEntity.schema.attributes.updatedAt as any;
    expect(typeof c.default()).toBe('string');
    expect(typeof c.set()).toBe('string');
    expect(typeof u.default()).toBe('string');
    expect(typeof u.set()).toBe('string');
  });
});
