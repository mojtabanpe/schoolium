import {
  isLeapJalaaliYear,
  jalaaliMonthLength,
  JalaliDatePipe,
  schoolDateTimeToIso,
  toGregorian,
  toJalaali,
  toLatinDigits,
  toPersianDigits,
  toSchoolDateTimeInput,
} from '@schoolium/date-input';

it('round-trips school time in Tehran, including a date rollover from UTC', () => {
  expect(schoolDateTimeToIso('2026-11-30T09:30')).toBe('2026-11-30T06:00:00.000Z');
  expect(toSchoolDateTimeInput('2026-11-29T21:00:00.000Z')).toBe('2026-11-30T00:30');
  expect(new JalaliDatePipe().transform('2026-11-29T21:00:00.000Z', 'school-datetime'))
    .toBe('۱۴۰۵/۰۹/۰۹ ۰۰:۳۰');
});

/**
 * `Intl` can format a Persian date but not parse one, so it cannot be the
 * implementation — but it makes an excellent independent oracle for the half we do
 * have to hand-roll.
 */
const intl = new Intl.DateTimeFormat('en-u-ca-persian', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'UTC',
});

function oracle(date: Date) {
  const parts = Object.fromEntries(
    intl.formatToParts(date).map((p) => [p.type, p.value]),
  );
  return {
    jy: Number(parts['year']),
    jm: Number(parts['month']),
    jd: Number(parts['day']),
  };
}

describe('jalali conversion', () => {
  it('matches Intl on every day across 60 years, and round-trips', () => {
    let checked = 0;
    const mismatches: string[] = [];
    for (
      let t = Date.UTC(1995, 0, 1, 12);
      t <= Date.UTC(2055, 0, 1, 12);
      t += 86_400_000
    ) {
      const date = new Date(t);
      const iso = date.toISOString().slice(0, 10);
      const mine = toJalaali(date);
      const want = oracle(date);
      checked += 1;
      if (mine.jy !== want.jy || mine.jm !== want.jm || mine.jd !== want.jd) {
        mismatches.push(`${iso}: got ${mine.jy}/${mine.jm}/${mine.jd}`);
      }
      const back = toGregorian(mine.jy, mine.jm, mine.jd)
        .toISOString()
        .slice(0, 10);
      if (back !== iso) mismatches.push(`${iso}: round-tripped to ${back}`);
    }
    expect(checked).toBeGreaterThan(21_000);
    expect(mismatches.slice(0, 5)).toEqual([]);
  });

  it('puts Nowruz on the right Gregorian day', () => {
    const nowruz = (jy: number) =>
      toGregorian(jy, 1, 1).toISOString().slice(0, 10);
    expect(nowruz(1400)).toBe('2021-03-21');
    expect(nowruz(1403)).toBe('2024-03-20');
    expect(nowruz(1404)).toBe('2025-03-21');
    expect(nowruz(1405)).toBe('2026-03-21');
  });

  // The Dey/Bahman range sits before Nowruz, where the year has to be walked back —
  // reading the leap flag after that decrement used to shift these by a day.
  it('handles dates that fall before Nowruz', () => {
    expect(toJalaali(new Date('1992-01-01T12:00:00Z'))).toEqual({
      jy: 1370,
      jm: 10,
      jd: 11,
    });
    expect(toJalaali(new Date('2026-02-20T12:00:00Z'))).toEqual({
      jy: 1404,
      jm: 12,
      jd: 1,
    });
  });

  it('gives Esfand 30 days only in a leap year', () => {
    expect(isLeapJalaaliYear(1403)).toBe(true);
    expect(jalaaliMonthLength(1403, 12)).toBe(30);
    expect(isLeapJalaaliYear(1404)).toBe(false);
    expect(jalaaliMonthLength(1404, 12)).toBe(29);
    expect(jalaaliMonthLength(1404, 1)).toBe(31);
    expect(jalaaliMonthLength(1404, 7)).toBe(30);
  });

  it('has month lengths that add up to the real year length', () => {
    for (const jy of [1400, 1401, 1402, 1403, 1404, 1405, 1406]) {
      const sum = Array.from({ length: 12 }, (_, i) =>
        jalaaliMonthLength(jy, i + 1),
      ).reduce((a, b) => a + b, 0);
      const actual = Math.round(
        (toGregorian(jy + 1, 1, 1).getTime() - toGregorian(jy, 1, 1).getTime()) /
          86_400_000,
      );
      expect(sum).toBe(actual);
    }
  });

  it('folds Persian and Arabic-Indic digits back to ASCII', () => {
    expect(toPersianDigits('1405/06/11')).toBe('۱۴۰۵/۰۶/۱۱');
    expect(toLatinDigits('۱۴۰۵/۰۶/۱۱')).toBe('1405/06/11');
    expect(toLatinDigits('١٤٠٥/٠٦/١١')).toBe('1405/06/11');
  });
});
