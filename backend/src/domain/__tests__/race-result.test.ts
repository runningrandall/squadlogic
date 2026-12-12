import {
  buildCallUpProgression,
  buildRaceSummaries,
  computeTotalTimeSeconds,
  normalizeAthleteLookupName,
  parseCsvLine,
  parseDurationToSeconds,
  parseLapSplits,
  parseRaceResultsCsv,
  sortResultsChronologically,
  type RaceResult,
} from '../race-result.js';

function makeResult(overrides: Partial<RaceResult> = {}): RaceResult {
  return {
    organizationId: 'org-1',
    teamId: 'team-1',
    raceId: 'race-1',
    raceName: 'Region 1 — Soldier Hollow',
    raceDate: '2026-08-29',
    seasonYear: 2026,
    seriesStage: 'region_1',
    athleteId: 'ath-1',
    athleteName: 'Maya Jensen',
    category: 'JV A Girls',
    status: 'finished',
    finishPlace: 3,
    categorySize: 42,
    callUpPosition: 14,
    teamPoints: 525,
    totalTimeSeconds: 2450,
    lapSplitsSeconds: [1210, 1240],
    source: 'manual',
    createdAt: '2026-08-29T20:00:00.000Z',
    updatedAt: '2026-08-29T20:00:00.000Z',
    ...overrides,
  };
}

describe('race-result domain helpers', () => {
  it('computes total time from explicit total or lap splits', () => {
    expect(computeTotalTimeSeconds([600, 615.5])).toBe(1215.5);
    expect(computeTotalTimeSeconds([600, 615], 1250.456)).toBe(1250.46);
    expect(computeTotalTimeSeconds([])).toBeUndefined();
  });

  it('parses duration strings across seconds, MM:SS, and H:MM:SS formats', () => {
    expect(parseDurationToSeconds('')).toBeUndefined();
    expect(parseDurationToSeconds('  ')).toBeUndefined();
    expect(parseDurationToSeconds('905.5')).toBe(905.5);
    expect(parseDurationToSeconds('12:30')).toBe(750);
    expect(parseDurationToSeconds('12:30.5')).toBe(750.5);
    expect(parseDurationToSeconds('1:02:15')).toBe(3735);
    expect(parseDurationToSeconds('12:75')).toBeNull();
    expect(parseDurationToSeconds('1:65:00')).toBeNull();
    expect(parseDurationToSeconds('1:2:3:4')).toBeNull();
    expect(parseDurationToSeconds('abc')).toBeNull();
    expect(parseDurationToSeconds('-5:10')).toBeNull();
  });

  it('parses delimited lap splits and rejects invalid entries', () => {
    expect(parseLapSplits('')).toEqual([]);
    expect(parseLapSplits('12:00; 12:30; 13:05')).toEqual([720, 750, 785]);
    expect(parseLapSplits('600|610')).toEqual([600, 610]);
    expect(parseLapSplits('10:00,10:15')).toEqual([600, 615]);
    expect(parseLapSplits('12:00;0')).toBeNull();
    expect(parseLapSplits('12:00;bad')).toBeNull();
  });

  it('parses RFC-4180 CSV lines with quotes and escaped quotes', () => {
    expect(parseCsvLine('a,"b, c","say ""hi""",d')).toEqual(['a', 'b, c', 'say "hi"', 'd']);
  });

  it('parses valid race result CSV with flexible headers and firstName+lastName', () => {
    const csv = [
      'firstName,lastName,category,status,place,fieldSize,callUp,points,totalTime,lapSplits,notes',
      'Maya,Jensen,JV A Girls,Finished,3,42,14,525,40:50,"20:10;20:40",Strong climb',
      'Leo,Park,Freshman Boys,DNF,,38,22,0,,15:30,"Flat tire"',
      'Sam,Hill,,DNS,,30,18,0,,,Sick',
    ].join('\r\n');

    const { rows, errors } = parseRaceResultsCsv(csv);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      rowNumber: 2,
      athleteName: 'Maya Jensen',
      category: 'JV A Girls',
      status: 'finished',
      finishPlace: 3,
      categorySize: 42,
      callUpPosition: 14,
      teamPoints: 525,
      totalTimeSeconds: 2450,
      lapSplitsSeconds: [1210, 1240],
      notes: 'Strong climb',
    });
    expect(rows[1]).toMatchObject({
      athleteName: 'Leo Park',
      status: 'dnf',
      totalTimeSeconds: 930,
      lapSplitsSeconds: [930],
    });
    expect(rows[2]).toMatchObject({
      athleteName: 'Sam Hill',
      category: 'Unspecified',
      status: 'dns',
      totalTimeSeconds: undefined,
    });
  });

  it('reports CSV structure and per-row validation errors cleanly', () => {
    expect(parseRaceResultsCsv('athleteName,category').errors).toHaveLength(1);
    expect(parseRaceResultsCsv('category,place\nJV,1').errors[0].message).toContain(
      'athleteName',
    );

    const badCsv = [
      'athleteId,athleteName,category,status,finishPlace,categorySize,callUpPosition,teamPoints,totalTime,lapSplits',
      ',,JV,finished,1,10,1,500,10:00,',
      'a1,Maya,JV,bogus,1,10,1,500,10:00,',
      'a1,Maya,JV,finished,0,10,1,500,10:00,',
      'a1,Maya,JV,finished,1,abc,1,500,10:00,',
      'a1,Maya,JV,finished,1,10,0,500,10:00,',
      'a1,Maya,JV,finished,1,10,1,-5,10:00,',
      'a1,Maya,JV,finished,1,10,1,500,notatime,',
      'a1,Maya,JV,finished,1,10,1,500,,10:00;bad',
      'a1,Maya,JV,,2,20,5,480,25:00,"12:30;12:30"',
    ].join('\n');

    const { rows, errors } = parseRaceResultsCsv(badCsv);
    expect(rows).toHaveLength(1);
    expect(errors).toHaveLength(8);
    expect(rows[0].athleteId).toBe('a1');
  });

  it('builds chronological race summaries and call-up progression', () => {
    const r1a = makeResult({
      raceId: 'r1',
      raceDate: '2026-08-29',
      seriesStage: 'region_1',
      athleteId: 'ath-1',
      athleteName: 'Maya Jensen',
      callUpPosition: 20,
      finishPlace: 4,
      teamPoints: 500,
    });
    const r1b = makeResult({
      raceId: 'r1',
      raceDate: '2026-08-29',
      seriesStage: 'region_1',
      athleteId: 'ath-2',
      athleteName: 'Alex Cruz',
      status: 'dnf',
      finishPlace: undefined,
      callUpPosition: 10,
      teamPoints: 0,
    });
    const r1c = makeResult({
      raceId: 'r1',
      raceDate: '2026-08-29',
      seriesStage: 'region_1',
      athleteId: 'ath-3',
      athleteName: 'Ben Cole',
      status: 'dns',
      finishPlace: undefined,
      callUpPosition: undefined,
      teamPoints: 0,
    });
    const r2a = makeResult({
      raceId: 'r2',
      raceName: 'Region 2 — Vernal',
      raceDate: '2026-09-12',
      seriesStage: 'region_2',
      athleteId: 'ath-1',
      athleteName: 'Maya Jensen',
      callUpPosition: 11,
      finishPlace: 2,
      teamPoints: 540,
    });
    const r2b = makeResult({
      raceId: 'r2b',
      raceName: 'State — St. George',
      raceDate: '2026-09-12',
      seriesStage: 'state',
      athleteId: 'ath-2',
      athleteName: 'Alex Cruz',
      status: 'finished',
      callUpPosition: 12,
      finishPlace: 8,
      teamPoints: 450,
    });
    const r2c = makeResult({
      raceId: 'r2c',
      raceName: 'State Bonus',
      raceDate: '2026-09-12',
      seriesStage: 'state',
      athleteId: 'ath-2',
      athleteName: 'Alex Cruz',
      status: 'finished',
      callUpPosition: 9,
      finishPlace: 6,
      teamPoints: 470,
    });

    const sorted = sortResultsChronologically([r2c, r2b, r2a, r1a]);
    expect(sorted.map((r) => r.raceId)).toEqual(['r1', 'r2', 'r2b', 'r2c']);

    const summaries = buildRaceSummaries([r2a, r1a, r1b, r1c]);
    expect(summaries).toHaveLength(2);
    expect(summaries[0]).toMatchObject({
      raceId: 'r1',
      totalEntries: 3,
      starters: 2,
      finishers: 1,
      dnsCount: 1,
      dnfCount: 1,
      totalTeamPoints: 500,
      podiums: 1,
    });
    expect(summaries[1]).toMatchObject({
      raceId: 'r2',
      podiums: 1,
      totalTeamPoints: 540,
    });

    const progression = buildCallUpProgression([r2a, r1a, r1b, r1c, r2b]);
    expect(progression[0]).toMatchObject({
      athleteId: 'ath-1',
      totalTeamPoints: 1040,
      racesCompleted: 2,
      bestFinishPlace: 2,
      firstCallUp: 20,
      latestCallUp: 11,
      callUpChange: 9,
    });
    expect(progression[0].stages.region_1?.callUpPosition).toBe(20);
    expect(progression[0].stages.region_2?.callUpPosition).toBe(11);
    expect(progression[1]).toMatchObject({
      athleteId: 'ath-2',
      firstCallUp: 10,
      latestCallUp: 12,
      callUpChange: -2,
    });
    expect(progression[2]).toMatchObject({
      athleteId: 'ath-3',
      firstCallUp: null,
      latestCallUp: null,
      callUpChange: null,
      bestFinishPlace: null,
    });
    expect(normalizeAthleteLookupName('  Maya   Jensen ')).toBe('maya jensen');
  });
});
