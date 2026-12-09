import { isKnownZone, runtimeZone, wallClock, wallClockToInstant, zoneOffset } from './zone';

const wall = (iso: string) => Date.parse(`${iso}Z`);

describe('isKnownZone', () => {
  it.each(['Europe/Ljubljana', 'America/Santiago', 'UTC', 'Etc/UTC', runtimeZone()])('knows %s', (zone) => {
    expect(isKnownZone(zone)).toBe(true);
  });

  it.each(['Mars/Base', 'europe/ljubljana', '+01:00', '', 42, null])('does not know %j', (zone) => {
    expect(isKnownZone(zone)).toBe(false);
  });
});

describe('offsets', () => {
  it('reads the offset of a zone at an instant', () => {
    expect(zoneOffset(wall('2026-01-15T12:00:00'), 'Europe/Ljubljana')).toBe(3_600_000);
    expect(zoneOffset(wall('2026-07-15T12:00:00'), 'Europe/Ljubljana')).toBe(7_200_000);
  });

  it('gives the wall clock of an instant', () => {
    expect(wallClock(wall('2026-10-21T07:00:00'), 'Europe/Ljubljana')).toBe(wall('2026-10-21T09:00:00'));
  });
});

describe('wallClockToInstant', () => {
  it('converts an ordinary wall-clock time', () => {
    expect(wallClockToInstant(wall('2026-10-21T00:00:00'), 'Europe/Ljubljana')).toBe(wall('2026-10-20T22:00:00'));
  });

  it('takes the first instant after a gap', () => {
    expect(wallClockToInstant(wall('2026-03-29T02:30:00'), 'Europe/Ljubljana')).toBe(wall('2026-03-29T01:00:00'));
    expect(wallClockToInstant(wall('2026-09-06T00:00:00'), 'America/Santiago')).toBe(wall('2026-09-06T04:00:00'));
  });

  it('takes the first occurrence in an overlap', () => {
    expect(wallClockToInstant(wall('2026-10-25T02:30:00'), 'Europe/Ljubljana')).toBe(wall('2026-10-25T00:30:00'));
  });
});
