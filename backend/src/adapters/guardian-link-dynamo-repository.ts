import type { GuardianLink } from '../domain/guardian-link.js';
import { GuardianLinkEntity } from '../entities/guardian-link.js';
import type {
  GuardianLinkRepository,
  UpsertGuardianLinkInput,
} from '../ports/guardian-link-repository.js';

export class GuardianLinkDynamoRepository implements GuardianLinkRepository {
  async upsert(input: UpsertGuardianLinkInput): Promise<GuardianLink> {
    const result = await GuardianLinkEntity.put({
      organizationId: input.organizationId,
      parentUserId: input.parentUserId,
      athleteId: input.athleteId,
      relationship: input.relationship ?? 'parent',
      status: 'active',
    }).go();

    return result.data as unknown as GuardianLink;
  }

  async get(
    organizationId: string,
    parentUserId: string,
    athleteId: string,
  ): Promise<GuardianLink | null> {
    const result = await GuardianLinkEntity.get({
      organizationId,
      parentUserId,
      athleteId,
    }).go();

    return (result.data as unknown as GuardianLink) ?? null;
  }

  async listByParent(
    organizationId: string,
    parentUserId: string,
  ): Promise<GuardianLink[]> {
    const result = await GuardianLinkEntity.query
      .primary({ organizationId, parentUserId })
      .go({ pages: 'all' });

    return result.data as unknown as GuardianLink[];
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
  ): Promise<GuardianLink[]> {
    const result = await GuardianLinkEntity.query
      .byAthlete({ organizationId, athleteId })
      .go({ pages: 'all' });

    return result.data as unknown as GuardianLink[];
  }

  async softRevoke(
    organizationId: string,
    parentUserId: string,
    athleteId: string,
  ): Promise<GuardianLink | null> {
    const existing = await this.get(organizationId, parentUserId, athleteId);
    if (!existing) {
      return null;
    }

    const result = await GuardianLinkEntity.patch({
      organizationId,
      parentUserId,
      athleteId,
    })
      .set({
        status: 'revoked',
      })
      .go({ response: 'all_new' });

    return (result.data as unknown as GuardianLink) ?? null;
  }
}
