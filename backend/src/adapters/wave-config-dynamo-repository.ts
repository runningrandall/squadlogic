import {
  ORG_DEFAULT_WAVE_TEAM_ID,
  type CreateWaveConfigDto,
  type UpdateWaveConfigDto,
  type WaveConfig,
} from '../domain/wave-config.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { WaveConfigEntity } from '../entities/wave-config.js';
import { NotFoundError } from '../lib/errors.js';
import type { WaveConfigRepository } from '../ports/wave-config-repository.js';

export class WaveConfigDynamoRepository implements WaveConfigRepository {
  async create(
    config: CreateWaveConfigDto & {
      configId: string;
      organizationId: string;
      teamId?: string;
    },
  ): Promise<WaveConfig> {
    const result = await WaveConfigEntity.create({
      configId: config.configId,
      organizationId: config.organizationId,
      teamId: config.teamId ?? ORG_DEFAULT_WAVE_TEAM_ID,
      waveName: config.waveName,
      entries: config.entries.map((e) => ({
        categoryName: e.categoryName,
        stageTime: e.stageTime,
        startTime: e.startTime,
        laps: e.laps ?? undefined,
      })),
    }).go();

    return result.data as unknown as WaveConfig;
  }

  async getById(
    organizationId: string,
    configId: string,
    teamId: string = ORG_DEFAULT_WAVE_TEAM_ID,
  ): Promise<WaveConfig | null> {
    const result = await WaveConfigEntity.get({
      organizationId,
      teamId,
      configId,
    }).go();

    return (result.data as unknown as WaveConfig) ?? null;
  }

  async listByOrganization(
    organizationId: string,
    options?: ListOptions,
  ): Promise<ListResult<WaveConfig>> {
    const query = WaveConfigEntity.query
      .byOrganization({ organizationId })
      .go({
        limit: options?.limit ?? 25,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    const result = await query;

    return {
      items: result.data as unknown as WaveConfig[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<WaveConfig>> {
    const query = WaveConfigEntity.query
      .primary({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    const result = await query;

    return {
      items: result.data as unknown as WaveConfig[],
      cursor: result.cursor ?? undefined,
    };
  }

  async update(
    organizationId: string,
    configId: string,
    data: UpdateWaveConfigDto,
    teamId: string = ORG_DEFAULT_WAVE_TEAM_ID,
  ): Promise<WaveConfig> {
    const setData: Record<string, unknown> = {};
    if (data.waveName !== undefined) {
      setData.waveName = data.waveName;
    }
    if (data.entries !== undefined) {
      setData.entries = data.entries;
    }

    const result = await WaveConfigEntity.patch({
      organizationId,
      teamId,
      configId,
    })
      .set(setData)
      .go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`WaveConfig ${configId} not found`);
    }

    return result.data as unknown as WaveConfig;
  }

  async delete(
    organizationId: string,
    configId: string,
    teamId: string = ORG_DEFAULT_WAVE_TEAM_ID,
  ): Promise<void> {
    await WaveConfigEntity.delete({
      organizationId,
      teamId,
      configId,
    }).go();
  }
}
