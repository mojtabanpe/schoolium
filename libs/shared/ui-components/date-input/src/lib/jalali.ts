/**
 * Jalaali ↔ Gregorian conversion.
 *
 * This is the Borkowski-derived algorithm used by `jalaali-js`, reimplemented here so
 * the dashboard gains a Persian calendar without a new production dependency. It is
 * exact for Jalaali years 1178–1633 (Gregorian 1799–2254), which covers every date a
 * school records.
 *
 * `Intl` can *format* a Persian date, but it cannot parse one back, and the pickers
 * need both directions — hence the arithmetic rather than a wrapper around `Intl`.
 * `jalali.spec.ts` checks this implementation against `Intl` across a 60-year span.
 */

const div = (a: number, b: number): number => Math.trunc(a / b);
const mod = (a: number, b: number): number => a - Math.trunc(a / b) * b;

/**
 * Jalaali years at which the 33-year leap cycle shifts. The algorithm walks these to
 * find which cycle a year sits in; they are not derivable, they are observed.
 */
const BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192,
  2262, 2324, 2394, 2456, 3178,
];

export interface JalaaliDate {
  jy: number;
  jm: number;
  jd: number;
}

interface CycleInfo {
  /** 0 when the year is a leap year. */
  leap: number;
  gy: number;
  /** Day of March on which this Jalaali year starts. */
  march: number;
}

function jalCal(jy: number): CycleInfo {
  const bl = BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = BREAKS[0];
  let jump = 0;

  if (jy < jp || jy >= BREAKS[bl - 1]) {
    throw new RangeError(`Jalaali year out of range: ${jy}`);
  }

  for (let i = 1; i < bl; i += 1) {
    const jm = BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;

  return { leap, gy, march };
}

/** Gregorian date → Julian Day Number. */
function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

/** Julian Day Number → Gregorian date. */
function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j += div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

export function toGregorian(jy: number, jm: number, jd: number): Date {
  const info = jalCal(jy);
  const jdn =
    g2d(info.gy, 3, info.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
  const { gy, gm, gd } = d2g(jdn);
  // Noon UTC, so a later `getFullYear()` in any time zone still lands on this day.
  return new Date(Date.UTC(gy, gm - 1, gd, 12));
}

export function toJalaali(date: Date): JalaaliDate {
  const jdn = g2d(date.getFullYear(), date.getMonth() + 1, date.getDate());
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const info = jalCal(jy);
  const firstDayOfYear = g2d(info.gy, 3, info.march);
  let k = jdn - firstDayOfYear;

  if (k >= 0) {
    if (k <= 185) {
      return { jy, jm: 1 + div(k, 31), jd: mod(k, 31) + 1 };
    }
    k -= 186;
  } else {
    // Before Nowruz, so this belongs to the previous Jalaali year. The leap flag that
    // matters is the one for `jy` as computed above, not for the decremented year —
    // reading it after the decrement shifts every such date by a day.
    jy -= 1;
    k += 179;
    if (info.leap === 1) k += 1;
  }
  return { jy, jm: 7 + div(k, 30), jd: mod(k, 30) + 1 };
}

export function isLeapJalaaliYear(jy: number): boolean {
  return jalCal(jy).leap === 0;
}

/** Days in a Jalaali month: 31 for months 1–6, 30 for 7–11, 29 or 30 for Esfand. */
export function jalaaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isLeapJalaaliYear(jy) ? 30 : 29;
}

export const JALAALI_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
] as const;

/** Saturday first, matching how a Persian calendar is drawn. */
export const JALAALI_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'] as const;

/** Column (0 = Saturday) that the 1st of the given Jalaali month falls in. */
export function jalaaliMonthStartColumn(jy: number, jm: number): number {
  // JS weekday: 0 = Sunday. Saturday-first means shifting by one.
  return (toGregorian(jy, jm, 1).getUTCDay() + 1) % 7;
}

/**
 * Formats an ISO timestamp (or Date) as a local `YYYY-MM-DDTHH:mm` string for
 * `<gam-date-input mode="datetime">`. Slicing `.slice(0, 16)` off a UTC ISO string
 * strips the `Z` and shifts the displayed time by the user's UTC offset.
 */
export function toLocalDateTimeInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    return value;
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const schoolDateTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Tehran',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  timeZoneName: 'longOffset',
});

/** Gregorian picker value in the school's time zone, independent of the browser. */
export function toSchoolDateTimeInput(value: string | Date | null | undefined): string {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(schoolDateTime.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts['year']}-${parts['month']}-${parts['day']}T${parts['hour']}:${parts['minute']}`;
}

/** Convert the date picker’s Tehran wall-clock value to an ISO timestamp. */
export function schoolDateTimeToIso(value: string): string {
  const wallTime = new Date(`${value}Z`);
  const offset = schoolDateTime.formatToParts(wallTime)
    .find(({ type }) => type === 'timeZoneName')?.value.replace('GMT', '') || '+00:00';
  return new Date(`${value}${offset}`).toISOString();
}

/**
 * Digit folding lives in `@schoolium/numerals`, which the API shares — re-exported here so
 * the calendar's own callers keep one import, and there is still only one definition.
 */
export { toLatinDigits, toPersianDigits } from '@schoolium/numerals';
