import {
  computeAverageSkillScore,
  CreateSkillAssessmentSchema,
  DEFAULT_SKILL_KEYS,
} from '../skill-assessment.js';

describe('skill-assessment domain', () => {
  it('computes average score and handles empty map', () => {
    expect(computeAverageSkillScore({})).toBe(0);
    expect(computeAverageSkillScore({ cornering: 3, braking: 4, climbing: 2 })).toBe(3);
    expect(DEFAULT_SKILL_KEYS).toContain('cornering');
  });

  it('validates CreateSkillAssessmentSchema and rejects empty scores', () => {
    const valid = CreateSkillAssessmentSchema.parse({
      athleteId: 'ath-1',
      assessedAt: '2027-04-20',
      label: 'Baseline',
      scores: { cornering: 3, braking: 2 },
    });
    expect(valid.label).toBe('Baseline');

    expect(() =>
      CreateSkillAssessmentSchema.parse({
        athleteId: 'ath-1',
        assessedAt: '2027-04-20',
        label: 'Baseline',
        scores: {},
      }),
    ).toThrow();
  });
});
