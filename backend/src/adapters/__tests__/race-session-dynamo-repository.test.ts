import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { RaceSessionData } from '../../domain/race-event.js';

const mockPutGo = vi.fn();
const mockPut = vi.fn(() => ({ go: mockPutGo }));
const mockGetGo = vi.fn();
const mockGet = vi.fn(() => ({ go: mockGetGo }));

vi.mock('../../entities/race-session.js', () => ({
  RaceSessionEntity: {
    put: (...args: unknown[]) => mockPut(...args),
    get: (...args: unknown[]) => mockGet(...args),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { RaceSessionDynamoRepository } = await import('../race-session-dynamo-repository.js');

const sampleSession: RaceSessionData = {
  metadata: {
    eventId: 'evt-1',
    eventName: 'Test Race',
    eventDate: '2026-08-01',
    eventDates: ['2026-08-01'],
    eventLocation: 'UT',
    sourceUrl: '',
    teams: ['Team A'],
  },
  participants: [
    { firstName: 'Jane', lastName: 'Doe', team: 'Team A', category: 'JV A', bibNumber: '1', callUpNumber: '1' },
  ],
  categorySchedule: {
    'JV A': { date: '2026-08-01', stageTime: '08:00', startTime: '08:15' },
  },
};

describe('RaceSessionDynamoRepository', () => {
  let repo: InstanceType<typeof RaceSessionDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new RaceSessionDynamoRepository();
  });

  describe('set', () => {
    it('stores org-scoped serialized session data with a 2-hour TTL via ElectroDB', async () => {
      mockPutGo.mockResolvedValueOnce({});
      const before = Math.floor(Date.now() / 1000);
      await repo.set('org-1', 'evt-1', sampleSession);
      const after = Math.floor(Date.now() / 1000);

      expect(mockPut).toHaveBeenCalledOnce();
      const [item] = mockPut.mock.calls[0] as [{ organizationId: string; eventId: string; data: string; ttl: number }];
      expect(item.organizationId).toBe('org-1');
      expect(item.eventId).toBe('evt-1');
      expect(JSON.parse(item.data)).toEqual(sampleSession);
      expect(item.ttl).toBeGreaterThanOrEqual(before + 7200);
      expect(item.ttl).toBeLessThanOrEqual(after + 7200);
    });
  });

  describe('get', () => {
    it('returns parsed session when item exists for the organization and eventId', async () => {
      mockGetGo.mockResolvedValueOnce({
        data: {
          organizationId: 'org-1',
          eventId: 'evt-1',
          data: JSON.stringify(sampleSession),
          ttl: 9999999999,
        },
      });

      const result = await repo.get('org-1', 'evt-1');
      expect(mockGet).toHaveBeenCalledWith({ organizationId: 'org-1', eventId: 'evt-1' });
      expect(result).toEqual(sampleSession);
    });

    it('returns null when session is not found for the organization', async () => {
      mockGetGo.mockResolvedValueOnce({ data: null });

      const result = await repo.get('org-2', 'evt-1');
      expect(mockGet).toHaveBeenCalledWith({ organizationId: 'org-2', eventId: 'evt-1' });
      expect(result).toBeNull();
    });
  });
});
