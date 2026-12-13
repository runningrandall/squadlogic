import { randomUUID } from 'node:crypto';
import {
  ORG_DEFAULT_WAVE_TEAM_ID,
  type CreateWaveConfigDto,
  type UpdateWaveConfigDto,
  type WaveConfig,
} from '../domain/wave-config.js';
import { NotFoundError } from '../lib/errors.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { WaveConfigRepository } from '../ports/wave-config-repository.js';

const DEFAULT_WAVES: CreateWaveConfigDto[] = [
  {
    waveName: 'Wave 1 - HS',
    entries: [
      { categoryName: 'JV B Boys', stageTime: '07:40', startTime: '08:00', laps: 2 },
      { categoryName: 'JV C Boys', stageTime: '07:45', startTime: '08:05', laps: 2 },
    ],
  },
  {
    waveName: 'Wave 2 - HS',
    entries: [
      { categoryName: 'JV A Boys', stageTime: '08:35', startTime: '08:55', laps: 3 },
      { categoryName: 'Freshman A Boys', stageTime: '08:40', startTime: '09:00', laps: 2 },
    ],
  },
  {
    waveName: 'Wave 3 - HS',
    entries: [
      { categoryName: 'Varsity Boys', stageTime: '09:50', startTime: '10:10', laps: 4 },
      { categoryName: 'Varsity Girls', stageTime: '09:55', startTime: '10:15', laps: 3 },
    ],
  },
  {
    waveName: 'Wave 4 - HS',
    entries: [
      { categoryName: 'JV A Girls', stageTime: '11:15', startTime: '11:35', laps: 2 },
      { categoryName: 'JV B Girls', stageTime: '10:00', startTime: '11:40', laps: 2 },
      { categoryName: 'JV C Girls', stageTime: '10:05', startTime: '11:45', laps: 2 },
    ],
  },
  {
    waveName: 'Wave 5 - HS',
    entries: [
      { categoryName: 'Freshman B Boys', stageTime: '12:20', startTime: '12:40', laps: 2 },
      { categoryName: 'JV D Boys', stageTime: '12:25', startTime: '12:45', laps: 2 },
    ],
  },
  {
    waveName: 'Wave 6 - HS',
    entries: [
      { categoryName: 'JV E Boys', stageTime: '13:15', startTime: '13:35', laps: 1 },
      { categoryName: 'Freshman C Boys', stageTime: '13:18', startTime: '13:38', laps: 1 },
      { categoryName: 'JV D Girls', stageTime: '13:21', startTime: '13:41', laps: 1 },
      { categoryName: 'Adventure', stageTime: '13:25', startTime: '13:45', laps: 1 },
    ],
  },
  {
    waveName: 'Wave 7 - JD',
    entries: [
      { categoryName: 'Advanced Boys', stageTime: '14:15', startTime: '14:30', laps: 1 },
      { categoryName: 'Intermediate 8th Grade Boys', stageTime: '14:20', startTime: '14:35', laps: 1 },
      { categoryName: 'Intermediate 7th Grade Boys', stageTime: '14:25', startTime: '14:40', laps: 1 },
    ],
  },
  {
    waveName: 'Wave 8 - JD',
    entries: [
      { categoryName: 'Advanced Girls', stageTime: '14:55', startTime: '15:10', laps: 1 },
      { categoryName: 'Intermediate Girls', stageTime: '15:00', startTime: '15:15', laps: 1 },
      { categoryName: 'Beginner Girls', stageTime: '15:05', startTime: '15:20', laps: 1 },
    ],
  },
  {
    waveName: 'Wave 9 - JD',
    entries: [
      { categoryName: 'Beginner 8th Grade Boys', stageTime: '15:35', startTime: '15:50', laps: 1 },
      { categoryName: 'Beginner 7th Grade Boys', stageTime: '15:40', startTime: '15:55', laps: 1 },
    ],
  },
];

export class WaveConfigService {
  constructor(
    private readonly repository: WaveConfigRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  private async listScope(
    organizationId: string,
    teamId: string,
  ): Promise<WaveConfig[]> {
    if (this.repository.listByTeam) {
      const result = await this.repository.listByTeam(organizationId, teamId, {
        limit: 100,
      });
      return result.items;
    }

    const result = await this.repository.listByOrganization(organizationId, {
      limit: 100,
    });
    return result.items.filter(
      (item) => (item.teamId ?? ORG_DEFAULT_WAVE_TEAM_ID) === teamId,
    );
  }

  async getConfig(
    organizationId: string,
    teamId?: string,
  ): Promise<WaveConfig[]> {
    if (teamId && teamId !== ORG_DEFAULT_WAVE_TEAM_ID) {
      const teamItems = await this.listScope(organizationId, teamId);
      if (teamItems.length > 0) {
        return teamItems;
      }
    }

    const orgItems = await this.listScope(
      organizationId,
      ORG_DEFAULT_WAVE_TEAM_ID,
    );
    if (orgItems.length > 0) {
      return orgItems;
    }

    return this.seedDefaults(organizationId, ORG_DEFAULT_WAVE_TEAM_ID);
  }

  async updateWave(
    organizationId: string,
    configId: string,
    dto: UpdateWaveConfigDto,
    teamId: string = ORG_DEFAULT_WAVE_TEAM_ID,
  ): Promise<WaveConfig> {
    const existing = await this.repository.getById(
      organizationId,
      configId,
      teamId,
    );

    if (existing) {
      const updated = await this.repository.update(
        organizationId,
        configId,
        dto,
        teamId,
      );

      await this.eventPublisher.publish('WaveConfigUpdated', {
        configId,
        organizationId,
        teamId,
        changes: Object.keys(dto),
      });

      return updated;
    }

    if (teamId !== ORG_DEFAULT_WAVE_TEAM_ID) {
      const orgDefaults = await this.listScope(
        organizationId,
        ORG_DEFAULT_WAVE_TEAM_ID,
      );
      const targetOrgWave = orgDefaults.find((w) => w.configId === configId);

      if (targetOrgWave) {
        let updatedTarget: WaveConfig | undefined;

        for (const wave of orgDefaults) {
          const isTarget = wave.configId === configId;
          const created = await this.repository.create({
            configId: wave.configId,
            organizationId,
            teamId,
            waveName: isTarget && dto.waveName !== undefined ? dto.waveName : wave.waveName,
            entries: isTarget && dto.entries !== undefined ? dto.entries : wave.entries,
          });
          if (isTarget) {
            updatedTarget = created;
          }
        }

        await this.eventPublisher.publish('WaveConfigUpdated', {
          configId,
          organizationId,
          teamId,
          changes: Object.keys(dto),
        });

        return updatedTarget!;
      }
    }

    throw new NotFoundError(`WaveConfig ${configId} not found`);
  }

  async seedDefaults(
    organizationId: string,
    teamId: string = ORG_DEFAULT_WAVE_TEAM_ID,
  ): Promise<WaveConfig[]> {
    const configs: WaveConfig[] = [];

    for (const wave of DEFAULT_WAVES) {
      const configId = randomUUID();
      const config = await this.repository.create({
        ...wave,
        configId,
        organizationId,
        teamId,
      });
      configs.push(config);
    }

    await this.eventPublisher.publish('WaveConfigSeeded', {
      organizationId,
      teamId,
      count: configs.length,
    });

    return configs;
  }
}
