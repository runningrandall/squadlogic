import { computeGroupCoverage, CreateGroupSchema, UpdateGroupSchema } from '../group.js';
import { trace } from '../../test-utils/trace.js';

describe('group coverage & extended schema', () => {
  it('computes explicit ratio and min leaders for empty, compliant, and understaffed groups', () => {
    trace("FR-022-AC-1", "FR-022-AC-3");
    expect(computeGroupCoverage(0, 0, 6, 2)).toEqual({
      riderCount: 0,
      leaderCount: 0,
      targetRatio: 6,
      minLeaders: 2,
      requiredLeaders: 2,
      ratio: null,
      meetsRatio: false,
      meetsTwoAdultRule: false,
      headcountForTrailSync: 0,
    });

    // Empty group with >= minLeaders is compliant
    expect(computeGroupCoverage(0, 2, 8, 2)).toEqual({
      riderCount: 0,
      leaderCount: 2,
      targetRatio: 8,
      minLeaders: 2,
      requiredLeaders: 2,
      ratio: 0,
      meetsRatio: true,
      meetsTwoAdultRule: true,
      headcountForTrailSync: 2,
    });

    // 16 riders with 2 leaders under 8:1 is compliant
    expect(computeGroupCoverage(16, 2, 8, 2)).toEqual({
      riderCount: 16,
      leaderCount: 2,
      targetRatio: 8,
      minLeaders: 2,
      requiredLeaders: 2,
      ratio: 8,
      meetsRatio: true,
      meetsTwoAdultRule: true,
      headcountForTrailSync: 18,
    });

    // Higher minLeaders (3) requires 3 leaders even when rider ratio would allow 2
    expect(computeGroupCoverage(10, 2, 8, 3)).toEqual({
      riderCount: 10,
      leaderCount: 2,
      targetRatio: 8,
      minLeaders: 3,
      requiredLeaders: 3,
      ratio: 5,
      meetsRatio: false,
      meetsTwoAdultRule: false,
      headcountForTrailSync: 12,
    });

    // Defensively clamps legacy < 2 and > 20 values
    expect(computeGroupCoverage(4, 2, 1, 1)).toEqual({
      riderCount: 4,
      leaderCount: 2,
      targetRatio: 2,
      minLeaders: 2,
      requiredLeaders: 2,
      ratio: 2,
      meetsRatio: true,
      meetsTwoAdultRule: true,
      headcountForTrailSync: 6,
    });

    expect(computeGroupCoverage(40, 2, 25, 2)).toEqual({
      riderCount: 40,
      leaderCount: 2,
      targetRatio: 20,
      minLeaders: 2,
      requiredLeaders: 2,
      ratio: 20,
      meetsRatio: true,
      meetsTwoAdultRule: true,
      headcountForTrailSync: 42,
    });
  });

  it('validates extended Group fields and ratio/leader boundaries in Create and Update schemas', () => {
    trace("FR-022-AC-4");
    const createdMin = CreateGroupSchema.parse({
      name: 'Group 1',
      teamId: 'team-1',
      sortOrder: 1,
      targetRatio: 2,
      minLeaders: 2,
      leaderCoachIds: ['c1', 'c2'],
      teamsChannelId: '19:abc',
      teamsChannelName: 'Group 1',
    });
    expect(createdMin.targetRatio).toBe(2);
    expect(createdMin.minLeaders).toBe(2);

    const createdMax = CreateGroupSchema.parse({
      name: 'Group 2',
      teamId: 'team-1',
      targetRatio: 20,
      minLeaders: 6,
    });
    expect(createdMax.targetRatio).toBe(20);
    expect(createdMax.minLeaders).toBe(6);

    const updated = UpdateGroupSchema.parse({
      targetRatio: 5,
      minLeaders: 3,
      leaderCoachIds: ['c1'],
    });
    expect(updated.targetRatio).toBe(5);
    expect(updated.minLeaders).toBe(3);

    // Out-of-bounds and non-integer inputs fail validation
    for (const badRatio of [1, 21, 4.5]) {
      expect(
        CreateGroupSchema.safeParse({
          name: 'Bad Ratio',
          teamId: 'team-1',
          targetRatio: badRatio,
        }).success,
      ).toBe(false);
      expect(
        UpdateGroupSchema.safeParse({ targetRatio: badRatio }).success,
      ).toBe(false);
    }

    for (const badMinLeaders of [1, 7, 2.5]) {
      expect(
        CreateGroupSchema.safeParse({
          name: 'Bad Min Leaders',
          teamId: 'team-1',
          minLeaders: badMinLeaders,
        }).success,
      ).toBe(false);
      expect(
        UpdateGroupSchema.safeParse({ minLeaders: badMinLeaders }).success,
      ).toBe(false);
    }
  });
});
