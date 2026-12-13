import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WaveConfigService } from '../wave-config-service.js';
import type { WaveConfigRepository } from '../../ports/wave-config-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import {
  ORG_DEFAULT_WAVE_TEAM_ID,
  type WaveConfig,
} from '../../domain/wave-config.js';
import { NotFoundError } from '../../lib/errors.js';
import { trace } from '../../test-utils/trace.js';

function createMockWaveConfig(
  overrides: Partial<WaveConfig> = {},
): WaveConfig {
  return {
    configId: 'config-123',
    organizationId: 'org-1',
    teamId: ORG_DEFAULT_WAVE_TEAM_ID,
    waveName: 'Wave 1 - HS',
    entries: [
      {
        categoryName: 'JV B Boys',
        stageTime: '07:40',
        startTime: '08:00',
        laps: 2,
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function createMockRepository(): WaveConfigRepository & {
  listByTeam: ReturnType<typeof vi.fn>;
} {
  return {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    listByTeam: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
}

function createMockPublisher(): EventPublisher {
  return {
    publish: vi.fn(),
  };
}

describe('WaveConfigService', () => {
  let service: WaveConfigService;
  let repository: ReturnType<typeof createMockRepository>;
  let publisher: EventPublisher;

  beforeEach(() => {
    repository = createMockRepository();
    publisher = createMockPublisher();
    service = new WaveConfigService(repository, publisher);
  });

  describe('getConfig', () => {
    it('returns existing org-default configs partitioned by organizationId', async () => {
      trace("FR-008-AC-7");
      const mockConfigs = [
        createMockWaveConfig({ configId: 'config-1', organizationId: 'org-1' }),
        createMockWaveConfig({ configId: 'config-2', organizationId: 'org-1', waveName: 'Wave 2 - HS' }),
      ];

      repository.listByTeam.mockResolvedValue({
        items: mockConfigs,
        cursor: undefined,
      });

      const result = await service.getConfig('org-1');

      expect(result).toEqual(mockConfigs);
      expect(repository.listByTeam).toHaveBeenCalledWith('org-1', ORG_DEFAULT_WAVE_TEAM_ID, {
        limit: 100,
      });
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('returns team-specific wave configs when present and falls back to __org_default__ otherwise', async () => {
      trace("FR-008-AC-7");
      const teamConfigs = [
        createMockWaveConfig({ configId: 't-1', organizationId: 'org-1', teamId: 'team-a', waveName: 'Team A Wave 1' }),
      ];
      repository.listByTeam.mockResolvedValueOnce({ items: teamConfigs, cursor: undefined });

      const teamResult = await service.getConfig('org-1', 'team-a');
      expect(teamResult).toEqual(teamConfigs);
      expect(repository.listByTeam).toHaveBeenCalledWith('org-1', 'team-a', { limit: 100 });

      // team-b has no override -> falls back to org-1 __org_default__
      const orgConfigs = [
        createMockWaveConfig({ configId: 'o-1', organizationId: 'org-1', teamId: ORG_DEFAULT_WAVE_TEAM_ID }),
      ];
      repository.listByTeam
        .mockResolvedValueOnce({ items: [], cursor: undefined })
        .mockResolvedValueOnce({ items: orgConfigs, cursor: undefined });

      const fallbackResult = await service.getConfig('org-1', 'team-b');
      expect(fallbackResult).toEqual(orgConfigs);
    });

    it('seeds defaults into (organizationId, __org_default__) on first access when no configs exist', async () => {
      trace("FR-008-AC-1", "FR-008-AC-7");
      repository.listByTeam.mockResolvedValue({
        items: [],
        cursor: undefined,
      });

      vi.mocked(repository.create).mockImplementation(async (config) =>
        createMockWaveConfig({
          configId: config.configId,
          organizationId: config.organizationId,
          teamId: config.teamId,
          waveName: config.waveName,
          entries: config.entries,
        }),
      );

      const result = await service.getConfig('org-alpha');

      expect(result).toHaveLength(9);
      expect(repository.create).toHaveBeenCalledTimes(9);
      for (const [created] of vi.mocked(repository.create).mock.calls) {
        expect(created.organizationId).toBe('org-alpha');
        expect(created.teamId).toBe(ORG_DEFAULT_WAVE_TEAM_ID);
      }
      expect(publisher.publish).toHaveBeenCalledWith(
        'WaveConfigSeeded',
        expect.objectContaining({
          organizationId: 'org-alpha',
          teamId: ORG_DEFAULT_WAVE_TEAM_ID,
          count: 9,
        }),
      );
    });

    it('falls back to listByOrganization filtering when repository does not implement listByTeam', async () => {
      const legacyRepo: WaveConfigRepository = {
        create: vi.fn(),
        getById: vi.fn(),
        listByOrganization: vi.fn().mockResolvedValue({
          items: [
            createMockWaveConfig({ configId: 'w-org', teamId: undefined }),
            createMockWaveConfig({ configId: 'w-a', teamId: 'team-a' }),
          ],
        }),
        update: vi.fn(),
        delete: vi.fn(),
      };
      const legacyService = new WaveConfigService(legacyRepo, publisher);
      const res = await legacyService.getConfig('org-1', 'team-a');
      expect(res).toHaveLength(1);
      expect(res[0].configId).toBe('w-a');

      const orgRes = await legacyService.getConfig('org-1');
      expect(orgRes).toHaveLength(1);
      expect(orgRes[0].configId).toBe('w-org');
    });
  });

  describe('updateWave', () => {
    it('updates an existing org-default wave and publishes event with organizationId and teamId', async () => {
      trace("FR-008-AC-2", "FR-008-AC-7");
      const mockConfig = createMockWaveConfig();
      const updatedConfig = createMockWaveConfig({ waveName: 'Updated Wave' });

      vi.mocked(repository.getById).mockResolvedValue(mockConfig);
      vi.mocked(repository.update).mockResolvedValue(updatedConfig);

      const result = await service.updateWave('org-1', 'config-123', {
        waveName: 'Updated Wave',
      });

      expect(result.waveName).toBe('Updated Wave');
      expect(repository.getById).toHaveBeenCalledWith('org-1', 'config-123', ORG_DEFAULT_WAVE_TEAM_ID);
      expect(repository.update).toHaveBeenCalledWith(
        'org-1',
        'config-123',
        { waveName: 'Updated Wave' },
        ORG_DEFAULT_WAVE_TEAM_ID,
      );
      expect(publisher.publish).toHaveBeenCalledWith(
        'WaveConfigUpdated',
        expect.objectContaining({
          configId: 'config-123',
          organizationId: 'org-1',
          teamId: ORG_DEFAULT_WAVE_TEAM_ID,
          changes: ['waveName'],
        }),
      );
    });

    it('copy-on-write forks org-default waves into team partition when updating a team without prior overrides', async () => {
      trace("FR-008-AC-7");
      const orgWave1 = createMockWaveConfig({ configId: 'w1', waveName: 'Wave 1 - HS' });
      const orgWave2 = createMockWaveConfig({ configId: 'w2', waveName: 'Wave 2 - HS' });

      vi.mocked(repository.getById).mockResolvedValueOnce(null);
      repository.listByTeam.mockResolvedValueOnce({ items: [orgWave1, orgWave2] });
      vi.mocked(repository.create).mockImplementation(async (cfg) =>
        createMockWaveConfig({
          configId: cfg.configId,
          organizationId: cfg.organizationId,
          teamId: cfg.teamId,
          waveName: cfg.waveName,
          entries: cfg.entries,
        }),
      );

      const newEntries = [
        { categoryName: 'Varsity Boys', stageTime: '10:00', startTime: '10:20', laps: 4 },
      ];
      const result = await service.updateWave(
        'org-1',
        'w1',
        { waveName: 'Team A Wave 1', entries: newEntries },
        'team-a',
      );

      expect(result.teamId).toBe('team-a');
      expect(result.waveName).toBe('Team A Wave 1');
      expect(result.entries).toEqual(newEntries);
      expect(repository.create).toHaveBeenCalledTimes(2);
      expect(repository.update).not.toHaveBeenCalled();
      expect(publisher.publish).toHaveBeenCalledWith(
        'WaveConfigUpdated',
        expect.objectContaining({
          configId: 'w1',
          organizationId: 'org-1',
          teamId: 'team-a',
        }),
      );
    });

    it('copy-on-write preserves existing waveName/entries when partial update is provided', async () => {
      const orgWave1 = createMockWaveConfig({ configId: 'w1', waveName: 'Wave 1 - HS' });
      vi.mocked(repository.getById).mockResolvedValueOnce(null);
      repository.listByTeam.mockResolvedValueOnce({ items: [orgWave1] });
      vi.mocked(repository.create).mockImplementation(async (cfg) =>
        createMockWaveConfig({
          configId: cfg.configId,
          organizationId: cfg.organizationId,
          teamId: cfg.teamId,
          waveName: cfg.waveName,
          entries: cfg.entries,
        }),
      );

      const result = await service.updateWave('org-1', 'w1', {}, 'team-a');
      expect(result.waveName).toBe('Wave 1 - HS');
      expect(result.entries).toEqual(orgWave1.entries);
    });

    it('throws NotFoundError if config does not exist in team or org default', async () => {
      vi.mocked(repository.getById).mockResolvedValue(null);
      repository.listByTeam.mockResolvedValue({ items: [] });

      await expect(
        service.updateWave('org-1', 'non-existent', { waveName: 'Test' }, 'team-a'),
      ).rejects.toThrow(NotFoundError);

      await expect(
        service.updateWave('org-1', 'non-existent', { waveName: 'Test' }),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('seedDefaults', () => {
    it('creates 9 default wave configs scoped to organizationId and teamId', async () => {
      vi.mocked(repository.create).mockImplementation(async (config) =>
        createMockWaveConfig({
          configId: config.configId,
          organizationId: config.organizationId,
          teamId: config.teamId,
          waveName: config.waveName,
          entries: config.entries,
        }),
      );

      const result = await service.seedDefaults('org-2', 'team-z');

      expect(result).toHaveLength(9);
      expect(repository.create).toHaveBeenCalledTimes(9);
      for (const [created] of vi.mocked(repository.create).mock.calls) {
        expect(created.organizationId).toBe('org-2');
        expect(created.teamId).toBe('team-z');
      }
      expect(publisher.publish).toHaveBeenCalledWith(
        'WaveConfigSeeded',
        expect.objectContaining({
          organizationId: 'org-2',
          teamId: 'team-z',
          count: 9,
        }),
      );
    });
  });
});
