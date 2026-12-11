import type { ListOptions, ListResult } from '../domain/pagination.js';
import type {
  Petition,
  PetitionEvidenceSnapshot,
  PetitionStatus,
  PetitionType,
} from '../domain/petition.js';

export interface CreatePetitionRecord {
  organizationId: string;
  petitionId: string;
  teamId: string;
  athleteId: string;
  athleteName: string;
  petitionType: PetitionType;
  status: PetitionStatus;
  currentGroupId?: string;
  currentGroupName?: string;
  requestedGroupId?: string;
  requestedGroupName?: string;
  currentCategory?: string;
  requestedCategory?: string;
  rationale: string;
  evidenceSnapshot: PetitionEvidenceSnapshot;
  createdBy: string;
  submittedAt?: string;
  submittedBy?: string;
  appliedToGroup?: boolean;
}

export interface UpdatePetitionRecord {
  petitionType?: PetitionType;
  status?: PetitionStatus;
  currentGroupId?: string;
  currentGroupName?: string;
  requestedGroupId?: string;
  requestedGroupName?: string;
  currentCategory?: string;
  requestedCategory?: string;
  rationale?: string;
  evidenceSnapshot?: PetitionEvidenceSnapshot;
  submittedAt?: string;
  submittedBy?: string;
  decidedAt?: string;
  decidedBy?: string;
  decisionNotes?: string;
  appliedToGroup?: boolean;
}

export interface PetitionRepository {
  create(record: CreatePetitionRecord): Promise<Petition>;
  getById(organizationId: string, petitionId: string): Promise<Petition | null>;
  listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<Petition>>;
  listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<Petition>>;
  update(
    organizationId: string,
    petitionId: string,
    data: UpdatePetitionRecord,
  ): Promise<Petition>;
}
