import type { ListOptions, ListResult } from '../domain/pagination.js';
import type { Petition } from '../domain/petition.js';
import { PetitionEntity } from '../entities/petition.js';
import { NotFoundError } from '../lib/errors.js';
import type {
  CreatePetitionRecord,
  PetitionRepository,
  UpdatePetitionRecord,
} from '../ports/petition-repository.js';

export class PetitionDynamoRepository implements PetitionRepository {
  async create(record: CreatePetitionRecord): Promise<Petition> {
    const result = await PetitionEntity.create({
      organizationId: record.organizationId,
      petitionId: record.petitionId,
      teamId: record.teamId,
      athleteId: record.athleteId,
      athleteName: record.athleteName,
      petitionType: record.petitionType,
      status: record.status,
      rationale: record.rationale,
      evidenceSnapshot: record.evidenceSnapshot,
      createdBy: record.createdBy,
      appliedToGroup: record.appliedToGroup ?? false,
      ...(record.currentGroupId !== undefined && { currentGroupId: record.currentGroupId }),
      ...(record.currentGroupName !== undefined && { currentGroupName: record.currentGroupName }),
      ...(record.requestedGroupId !== undefined && { requestedGroupId: record.requestedGroupId }),
      ...(record.requestedGroupName !== undefined && {
        requestedGroupName: record.requestedGroupName,
      }),
      ...(record.currentCategory !== undefined && { currentCategory: record.currentCategory }),
      ...(record.requestedCategory !== undefined && {
        requestedCategory: record.requestedCategory,
      }),
      ...(record.submittedAt !== undefined && { submittedAt: record.submittedAt }),
      ...(record.submittedBy !== undefined && { submittedBy: record.submittedBy }),
    }).go();

    return result.data as unknown as Petition;
  }

  async getById(organizationId: string, petitionId: string): Promise<Petition | null> {
    const result = await PetitionEntity.get({ organizationId, petitionId }).go();
    return (result.data as unknown as Petition) ?? null;
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<Petition>> {
    const result = await PetitionEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as Petition[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<Petition>> {
    const result = await PetitionEntity.query
      .byAthlete({ organizationId, athleteId })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as Petition[],
      cursor: result.cursor ?? undefined,
    };
  }

  async update(
    organizationId: string,
    petitionId: string,
    data: UpdatePetitionRecord,
  ): Promise<Petition> {
    const result = await PetitionEntity.patch({ organizationId, petitionId })
      .set(data)
      .go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`Petition ${petitionId} not found`);
    }

    return result.data as unknown as Petition;
  }
}
