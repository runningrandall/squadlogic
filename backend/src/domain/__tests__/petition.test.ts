import {
  assertPetitionTransition,
  canTransitionPetitionStatus,
  CreatePetitionSchema,
  DecidePetitionSchema,
  ListPetitionsQuerySchema,
  SubmitPetitionSchema,
  UpdatePetitionSchema,
} from '../petition.js';
import { ValidationError } from '../../lib/errors.js';

describe('Petition domain', () => {
  it('validates allowed and disallowed status transitions', () => {
    expect(canTransitionPetitionStatus('draft', 'submitted')).toBe(true);
    expect(canTransitionPetitionStatus('submitted', 'approved')).toBe(true);
    expect(canTransitionPetitionStatus('submitted', 'denied')).toBe(true);
    expect(canTransitionPetitionStatus('submitted', 'draft')).toBe(true);
    expect(canTransitionPetitionStatus('denied', 'draft')).toBe(true);

    expect(canTransitionPetitionStatus('draft', 'approved')).toBe(false);
    expect(canTransitionPetitionStatus('draft', 'denied')).toBe(false);
    expect(canTransitionPetitionStatus('approved', 'draft')).toBe(false);
    expect(canTransitionPetitionStatus('approved', 'denied')).toBe(false);
    expect(canTransitionPetitionStatus('denied', 'approved')).toBe(false);

    expect(() => assertPetitionTransition('draft', 'submitted')).not.toThrow();
    expect(() => assertPetitionTransition('approved', 'draft')).toThrow(
      ValidationError,
    );
  });

  it('validates CreatePetitionSchema requirements per petitionType', () => {
    const validGroup = CreatePetitionSchema.parse({
      athleteId: 'ath-1',
      petitionType: 'ride_group_move',
      requestedGroupId: 'grp-1',
      rationale: 'Top 5 in TT and strong technical descending',
    });
    expect(validGroup.submitImmediately).toBe(false);

    const validUpgrade = CreatePetitionSchema.parse({
      athleteId: 'ath-1',
      petitionType: 'category_upgrade',
      currentCategory: 'JV2 Boys',
      requestedCategory: 'JV1 Boys',
      rationale: 'Consistent top-10 league finishes',
      submitImmediately: true,
    });
    expect(validUpgrade.submitImmediately).toBe(true);

    expect(() =>
      CreatePetitionSchema.parse({
        athleteId: 'ath-1',
        petitionType: 'ride_group_move',
        rationale: 'Missing target group',
      }),
    ).toThrow(/requestedGroupId/);

    expect(() =>
      CreatePetitionSchema.parse({
        athleteId: 'ath-1',
        petitionType: 'category_downgrade',
        rationale: 'Missing target category',
      }),
    ).toThrow(/requestedCategory/);
  });

  it('validates Update, Submit, Decide, and ListQuery schemas', () => {
    expect(
      UpdatePetitionSchema.parse({ rationale: 'Updated rationale', refreshEvidence: true }),
    ).toEqual({ rationale: 'Updated rationale', refreshEvidence: true });

    expect(SubmitPetitionSchema.parse({})).toEqual({ refreshEvidence: false });
    expect(DecidePetitionSchema.parse({ decision: 'approved' })).toEqual({
      decision: 'approved',
      applyRideGroupMove: true,
    });
    expect(
      ListPetitionsQuerySchema.parse({
        status: 'submitted',
        type: 'category_upgrade',
        limit: '25',
      }),
    ).toEqual({
      status: 'submitted',
      type: 'category_upgrade',
      limit: 25,
    });
  });
});
