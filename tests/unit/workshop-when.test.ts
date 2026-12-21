import { describe, expect, it } from 'vitest';
import { workshopWhen } from '../../src/lib/workshop-when';
import { workshopWith } from './stripe-support';

describe('workshopWhen', () => {
  it('formats date and times in the workshop zone, not the machine zone', () => {
    const when = workshopWhen(workshopWith({}));
    expect(when).toEqual({
      date: 'Saturday, January 23, 2027',
      startTime: '12:00 PM',
      endTime: '4:00 PM',
      zone: 'PST',
      place: 'Example Studio, 1 Example Street',
    });
  });

  it('gives the summer short zone name for a July workshop', () => {
    const when = workshopWhen(
      workshopWith({
        start: { at: '2027-07-24T12:00:00', zone: 'America/Los_Angeles' },
        end: { at: '2027-07-24T16:00:00', zone: 'America/Los_Angeles' },
      }),
    );
    expect(when.zone).toBe('PDT');
  });

  it('says in words that the address is to be confirmed', () => {
    const when = workshopWhen(
      workshopWith({
        status: 'draft',
        venue: { name: 'Example Studio', address: 'to be confirmed' },
      }),
    );
    expect(when.place).toBe('Example Studio, address to be confirmed');
  });
});
