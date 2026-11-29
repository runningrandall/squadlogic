import { computeGroupCoverage, CreateGroupSchema, UpdateGroupSchema } from '../group.js';

describe('group coverage & extended schema', () => {
  it('computes 6:1 ratio and min 2 leaders for empty, compliant, and understaffed groups', () => {
    expect(computeGroupCoverage(0, 0)).toEqual({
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

    expect(computeGroupCoverage(12, 2)).toEqual({
      riderCount: 12,
      leaderCount: 2,
      targetRatio: 6,
      minLeaders: 2,
      requiredLeaders: 2,
      ratio: 6,
      meetsRatio: true,
      meetsTwoAdultRule: true,
      headcountForTrailSync: 14,
    });

    expect(computeGroupCoverage(13, 2)).toEqual({
      riderCount: 13,
      leaderCount: 2,
      targetRatio: 6,
      minLeaders: 2,
      requiredLeaders: 3,
      ratio: 6.5,
      meetsRatio: false,
      meetsTwoAdultRule: true,
      headcountForTrailSync: 15,
    });
  });

  it('validates extended Group fields in Create and Update schemas', () => {
    const created = CreateGroupSchema.parse({
      name: 'Group 1',
      teamId: 'team-1',
      sortOrder: 1,
      targetRatio: 6,
      minLeaders: 2,
      leaderCoachIds: ['c1', 'c2'],
      teamsChannelId: '19:abc',
      teamsChannelName: 'Group 1',
    });
    expect(created.leaderCoachIds).toEqual(['c1', 'c2']);

    const updated = UpdateGroupSchema.parse({ targetRatio: 5, leaderCoachIds: ['c1'] });
    expect(updated.targetRatio).toBe(5);
  });
});
