import {
  GuardianLinkStatusSchema,
  GuardianRelationshipSchema,
  UpsertGuardianLinkSchema,
} from '../guardian-link.js';
import { trace } from '../../test-utils/trace.js';

describe('domain/guardian-link', () => {
  it('validates relationship and status enums', () => {
    trace("FR-026-AC-1");
    expect(GuardianRelationshipSchema.parse('parent')).toBe('parent');
    expect(GuardianRelationshipSchema.parse('guardian')).toBe('guardian');
    expect(() => GuardianRelationshipSchema.parse('coach')).toThrow();

    expect(GuardianLinkStatusSchema.parse('active')).toBe('active');
    expect(GuardianLinkStatusSchema.parse('revoked')).toBe('revoked');
    expect(() => GuardianLinkStatusSchema.parse('deleted')).toThrow();
  });

  it('validates UpsertGuardianLinkSchema with default relationship', () => {
    expect(
      UpsertGuardianLinkSchema.parse({
        organizationId: 'org-1',
        parentUserId: 'parent-1',
        athleteId: 'ath-1',
      }),
    ).toEqual({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
      relationship: 'parent',
    });

    expect(
      UpsertGuardianLinkSchema.parse({
        organizationId: 'org-1',
        parentUserId: 'parent-1',
        athleteId: 'ath-1',
        relationship: 'guardian',
      }),
    ).toEqual({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
      relationship: 'guardian',
    });

    expect(() =>
      UpsertGuardianLinkSchema.parse({
        organizationId: '',
        parentUserId: 'parent-1',
        athleteId: 'ath-1',
      }),
    ).toThrow();
  });
});
