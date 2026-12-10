import { canonicalZone, isKnownZone, runtimeZone, wallClock, wallClockToInstant, zoneOffset } from './zone';

const wall = (iso: string) => Date.parse(`${iso}Z`);

describe('isKnownZone', () => {
  it.each(['Europe/Ljubljana', 'America/Santiago', 'UTC', 'Etc/UTC', runtimeZone()])('knows %s', (zone) => {
    expect(isKnownZone(zone)).toBe(true);
  });

  it.each(['Mars/Base', 'europe/ljubljana', '+01:00', '', 42, null])('does not know %j', (zone) => {
    expect(isKnownZone(zone)).toBe(false);
  });

  it.each(['localtime', 'posixrules', 'Factory', 'EST5EDT', 'posix/Europe/Ljubljana', 'right/UTC', 'utc'])(
    'does not know %s, which is not a name of the IANA table',
    (zone) => {
      expect(isKnownZone(zone)).toBe(false);
    },
  );
});

describe('canonicalZone', () => {
  it.each([
    ['Europe/Ljubljana', 'Europe/Belgrade'],
    ['America/Santiago', 'America/Santiago'],
    ['Asia/Calcutta', 'Asia/Kolkata'],
    ['Europe/Kiev', 'Europe/Kyiv'],
    ['US/Pacific', 'America/Los_Angeles'],
    ['EST', 'America/Panama'],
    ['UTC', 'Etc/UTC'],
  ])('resolves %s to %s', (zone, canonical) => {
    expect(canonicalZone(zone)).toBe(canonical);
    expect(isKnownZone(zone)).toBe(true);
  });

  it('evaluates a link with the offsets of its zone', () => {
    expect(zoneOffset(wall('2026-01-15T12:00:00'), 'Asia/Calcutta')).toBe(19_800_000);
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
