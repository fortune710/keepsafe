import { getEntryCount, hasEntries } from '@/lib/utils';

describe('calendar date lookup', () => {
  it('uses the displayed calendar day when the device is east of UTC', () => {
    const march = new Date(2026, 2, 1);
    const entries = { '2026-03-06': 2 };
    // Midnight on March 6 in Tokyo is still March 5 in UTC.
    const utcConversion = jest.spyOn(Date.prototype, 'toISOString').mockReturnValue('2026-03-05T15:00:00.000Z');
    try {
      expect(hasEntries(6, march, entries)).toBe(true);
      expect(getEntryCount(6, march, entries)).toBe(2);
      expect(hasEntries(7, march, entries)).toBe(false);
    } finally {
      utcConversion.mockRestore();
    }
  });
});
