import type {
  GuardianLink,
  GuardianRelationship,
} from '../domain/guardian-link.js';

export interface UpsertGuardianLinkInput {
  organizationId: string;
  parentUserId: string;
  athleteId: string;
  relationship?: GuardianRelationship;
}

export interface GuardianLinkRepository {
  upsert(input: UpsertGuardianLinkInput): Promise<GuardianLink>;
  get(
    organizationId: string,
    parentUserId: string,
    athleteId: string,
  ): Promise<GuardianLink | null>;
  listByParent(
    organizationId: string,
    parentUserId: string,
  ): Promise<GuardianLink[]>;
  listByAthlete(
    organizationId: string,
    athleteId: string,
  ): Promise<GuardianLink[]>;
  softRevoke(
    organizationId: string,
    parentUserId: string,
    athleteId: string,
  ): Promise<GuardianLink | null>;
}
