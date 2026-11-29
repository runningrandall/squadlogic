import { parseCsv, toCsv } from '../csv.js';

describe('csv utilities', () => {
  describe('parseCsv', () => {
    it('parses standard CSV with headers and rows', () => {
      const csv = 'First Name,Last Name,Grade\nAlex,Rider,10\nSam,Trail,11\n';
      expect(parseCsv(csv)).toEqual([
        { 'First Name': 'Alex', 'Last Name': 'Rider', Grade: '10' },
        { 'First Name': 'Sam', 'Last Name': 'Trail', Grade: '11' },
      ]);
    });

    it('handles UTF-8 BOM, CRLF, quoted commas, escaped quotes, and blank lines', () => {
      const csv =
        '\uFEFFName,Notes,Empty\r\n"Smith, ""Jr.""",Allergic to nuts, peanuts,\r\n\r\n"Jane",Simple\r\n';
      expect(parseCsv(csv)).toEqual([
        { Name: 'Smith, "Jr."', Notes: 'Allergic to nuts', Empty: 'peanuts' },
        { Name: 'Jane', Notes: 'Simple', Empty: '' },
      ]);
    });

    it('handles bare CR line endings and blank header columns', () => {
      const csv = 'First,,Last\rAlex,ignored,Rider';
      expect(parseCsv(csv)).toEqual([{ First: 'Alex', Last: 'Rider' }]);
    });

    it('returns empty array for empty or header-only CSV', () => {
      expect(parseCsv('')).toEqual([]);
      expect(parseCsv('First,Last\n')).toEqual([]);
    });
  });

  describe('toCsv', () => {
    it('serializes headers and values with RFC-4180 escaping', () => {
      const output = toCsv(
        ['Name', 'Allergies', 'Hours', 'Eligible', 'Empty'],
        [
          ['Alex', 'Peanuts, "Tree Nuts"', 3, true, null],
          ['Sam', 'Line1\nLine2', 0, false, undefined],
        ],
      );
      expect(output).toBe(
        'Name,Allergies,Hours,Eligible,Empty\r\n' +
          'Alex,"Peanuts, ""Tree Nuts""",3,true,\r\n' +
          'Sam,"Line1\nLine2",0,false,\r\n',
      );
    });
  });
});
