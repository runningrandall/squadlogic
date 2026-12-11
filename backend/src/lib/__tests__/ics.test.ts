import { buildIcsCalendar } from '../ics.js';

describe('buildIcsCalendar', () => {
  it('generates valid RFC-5545 VCALENDAR with escaping and cancelled status', () => {
    const ics = buildIcsCalendar('Lehi MTB; 2027', [
      {
        uid: 'ev-1@squadlogic.io',
        summary: 'Practice, Corner Canyon',
        startsAt: '2027-06-01T23:30:00.000Z',
        endsAt: '2027-06-02T01:30:00.000Z',
        location: 'Equestrian Park, Draper; UT',
        description: 'Focus: Switchbacks\nBring water',
        cancelled: false,
      },
      {
        uid: 'ev-2@squadlogic.io',
        summary: '[CANCELLED] Rain Out',
        startsAt: '2027-06-03T23:30:00.000Z',
        endsAt: '2027-06-04T01:30:00.000Z',
        cancelled: true,
      },
    ]);

    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('X-WR-CALNAME:Lehi MTB\\; 2027');
    expect(ics).toContain('SUMMARY:Practice\\, Corner Canyon');
    expect(ics).toContain('DTSTART:20270601T233000Z');
    expect(ics).toContain('DESCRIPTION:Focus: Switchbacks\\nBring water');
    expect(ics).toContain('STATUS:CONFIRMED');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).toContain('END:VCALENDAR');
  });

  it('includes X-WR-CALDESC when calendarDescription option is provided', () => {
    const ics = buildIcsCalendar('Lehi MTB', [], {
      calendarDescription: 'Ride Together, Race Strong',
    });
    expect(ics).toContain('X-WR-CALNAME:Lehi MTB');
    expect(ics).toContain('X-WR-CALDESC:Ride Together\\, Race Strong');
  });
});
