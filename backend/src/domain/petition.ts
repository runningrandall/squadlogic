import { z } from 'zod';
import { ValidationError } from '../lib/errors.js';

export const PetitionTypeSchema = z.enum([
  'ride_group_move',
  'category_upgrade',
  'category_downgrade',
]);
export type PetitionType = z.infer<typeof PetitionTypeSchema>;

export const PetitionStatusSchema = z.enum([
  'draft',
  'submitted',
  'approved',
  'denied',
]);
export type PetitionStatus = z.infer<typeof PetitionStatusSchema>;

export interface EvidenceTimeTrialEntry {
  timeTrialId: string;
  timeTrialName: string | null;
  recordedDate: string;
  durationSeconds: number;
  lapsCompleted: number;
  rank: number | null;
  totalParticipants: number | null;
}

export interface EvidenceSkillAssessment {
  assessmentId: string;
  assessedAt: string;
  label: string;
  averageScore: number;
  scores: Record<string, number>;
}

export interface EvidencePmcMetrics {
  ctl: number;
  atl: number;
  tsb: number;
}

export interface EvidenceStravaSummary {
  connected: boolean;
  miles7d: number;
  elevationFeet7d: number;
  rides7d: number;
  miles30d: number;
  elevationFeet30d: number;
  rides30d: number;
  pmc: EvidencePmcMetrics | null;
}

export interface PetitionEvidenceSnapshot {
  capturedAt: string;
  timeTrials: EvidenceTimeTrialEntry[];
  latestTimeTrial: EvidenceTimeTrialEntry | null;
  skillAssessments: EvidenceSkillAssessment[];
  latestSkillAverage: number | null;
  strava: EvidenceStravaSummary;
}

export interface Petition {
  organizationId: string;
  petitionId: string;
  teamId: string;
  athleteId: string;
  athleteName: string;
  petitionType: PetitionType;
  status: PetitionStatus;
  currentGroupId?: string | null;
  currentGroupName?: string | null;
  requestedGroupId?: string | null;
  requestedGroupName?: string | null;
  currentCategory?: string | null;
  requestedCategory?: string | null;
  rationale: string;
  evidenceSnapshot: PetitionEvidenceSnapshot;
  createdBy: string;
  submittedAt?: string | null;
  submittedBy?: string | null;
  decidedAt?: string | null;
  decidedBy?: string | null;
  decisionNotes?: string | null;
  appliedToGroup?: boolean;
  createdAt: string;
  updatedAt: string;
}

const ALLOWED_TRANSITIONS: Record<PetitionStatus, readonly PetitionStatus[]> = {
  draft: ['submitted'],
  submitted: ['approved', 'denied', 'draft'],
  approved: [],
  denied: ['draft'],
};

export function canTransitionPetitionStatus(
  from: PetitionStatus,
  to: PetitionStatus,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertPetitionTransition(
  from: PetitionStatus,
  to: PetitionStatus,
): void {
  if (!canTransitionPetitionStatus(from, to)) {
    throw new ValidationError(
      `Invalid petition status transition from '${from}' to '${to}'`,
    );
  }
}

export const CreatePetitionSchema = z
  .object({
    athleteId: z.string().min(1),
    petitionType: PetitionTypeSchema,
    currentGroupId: z.string().min(1).optional(),
    requestedGroupId: z.string().min(1).optional(),
    currentCategory: z.string().trim().min(1).max(100).optional(),
    requestedCategory: z.string().trim().min(1).max(100).optional(),
    rationale: z.string().trim().min(1).max(2000),
    status: z.enum(['draft', 'submitted']).optional(),
    submitImmediately: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.petitionType === 'ride_group_move' && !data.requestedGroupId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requestedGroupId'],
        message: 'requestedGroupId is required for ride_group_move petitions',
      });
    }
    if (
      (data.petitionType === 'category_upgrade' ||
        data.petitionType === 'category_downgrade') &&
      !data.requestedCategory
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['requestedCategory'],
        message: 'requestedCategory is required for category petitions',
      });
    }
  });

export type CreatePetitionDto = z.output<typeof CreatePetitionSchema>;

export const UpdatePetitionSchema = z.object({
  petitionType: PetitionTypeSchema.optional(),
  currentGroupId: z.string().min(1).nullable().optional(),
  requestedGroupId: z.string().min(1).nullable().optional(),
  currentCategory: z.string().trim().min(1).max(100).nullable().optional(),
  requestedCategory: z.string().trim().min(1).max(100).nullable().optional(),
  rationale: z.string().trim().min(1).max(2000).optional(),
  refreshEvidence: z.boolean().optional(),
});

export type UpdatePetitionDto = z.output<typeof UpdatePetitionSchema>;

export const SubmitPetitionSchema = z.object({
  refreshEvidence: z.boolean().optional().default(false),
});

export type SubmitPetitionDto = z.output<typeof SubmitPetitionSchema>;

export const DecidePetitionSchema = z.object({
  decision: z.enum(['approved', 'denied']),
  decisionNotes: z.string().trim().max(2000).optional(),
  applyRideGroupMove: z.boolean().optional().default(true),
});

export type DecidePetitionDto = z.output<typeof DecidePetitionSchema>;

export const ListPetitionsQuerySchema = z.object({
  status: PetitionStatusSchema.optional(),
  type: PetitionTypeSchema.optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export type ListPetitionsQuery = z.output<typeof ListPetitionsQuerySchema>;
