import { CreateTimeTrialSchema, RecordTimeTrialResultSchema } from '../time-trial.js';

describe('time-trial domain', () => {
  it('validates CreateTimeTrialSchema with defaults', () => {
    const parsed = CreateTimeTrialSchema.parse({
      name: 'TT #1',
      courseName: 'Eagle Mountain',
      date: '2027-05-15',
    });
    expect(parsed.laps).toBe(1);
  });

  it('validates RecordTimeTrialResultSchema and rejects non-positive durations', () => {
    expect(RecordTimeTrialResultSchema.parse({ durationSeconds: 845 }).lapsCompleted).toBe(1);
    expect(() => RecordTimeTrialResultSchema.parse({ durationSeconds: 0 })).toThrow();
  });
});
