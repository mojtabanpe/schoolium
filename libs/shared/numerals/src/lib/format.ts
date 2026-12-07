import {
  PERSIAN_DECIMAL_SEPARATOR,
  PERSIAN_GROUP_SEPARATOR,
  PERSIAN_MINUS,
  toPersianDigits,
} from './digits';

/**
 * Persian-digit number presentation, shared by every user-facing surface.
 *
 * `Intl.NumberFormat('fa-IR')` produces the same strings and would be shorter, but
 * it is only as good as the runtime's ICU data — a Node build without full ICU
 * silently falls back to `en-US` and ships Latin digits to a Persian school. The
 * arithmetic here cannot do that, and `numerals.spec.ts` checks it against `Intl`
 * across a wide range of values, the same way `jalali.spec.ts` checks the calendar.
 *
 * `—` for a missing value rather than `۰`: a fee nobody has recorded and a fee of
 * zero are different facts, and a table that shows them alike hides the first.
 */

export const EMPTY_VALUE = '—';

export interface NumberFormatOptions {
  /** Fixed number of decimal places. Omit to keep the value's own, up to `maxDecimals`. */
  decimals?: number;
  /** Cap on decimals when `decimals` is not fixed. Default 2. */
  maxDecimals?: number;
  /** Thousands grouping. Default `true`; pass `false` for years and identifiers. */
  grouping?: boolean;
  /** Shown when the value is null, undefined or not finite. Default `—`. */
  empty?: string;
}

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, PERSIAN_GROUP_SEPARATOR);
}

/** `1234567.5` → `۱٬۲۳۴٬۵۶۷٫۵` */
export function formatNumber(
  value: number | string | null | undefined,
  options: NumberFormatOptions = {},
): string {
  const { grouping = true, maxDecimals = 2, empty = EMPTY_VALUE } = options;
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (numeric === null || numeric === undefined || !Number.isFinite(numeric)) {
    return empty;
  }

  const places = options.decimals ?? maxDecimals;
  // `toFixed` rounds; trimming afterwards is what makes `maxDecimals` a cap rather
  // than a width, so `۱۲` does not render as `۱۲٫۰۰` in a column of whole tomans.
  let text = Math.abs(numeric).toFixed(places);
  if (options.decimals === undefined && text.includes('.')) {
    text = text.replace(/\.?0+$/, '');
  }

  const [whole, fraction] = text.split('.');
  const body = (grouping ? group(whole) : whole) +
    (fraction ? PERSIAN_DECIMAL_SEPARATOR + fraction : '');
  // The sign goes on after grouping, so it is not itself grouped, and it is
  // `PERSIAN_MINUS` rather than an ASCII hyphen so bidi cannot move it to the far
  // side of the number.
  return (numeric < 0 ? PERSIAN_MINUS : '') + toPersianDigits(body);
}

/** A whole count — students, sessions, absences. Never gains a decimal point. */
export function formatCount(
  value: number | string | null | undefined,
  empty = EMPTY_VALUE,
): string {
  return formatNumber(value, { decimals: 0, empty });
}

/**
 * `1200000` → `۱٬۲۰۰٬۰۰۰ تومان`. Money is stored in whole tomans throughout, so the
 * default is no decimals; pass `decimals` where a school ever prices in rials.
 */
export function formatMoney(
  value: number | string | null | undefined,
  options: NumberFormatOptions & { currency?: string | null } = {},
): string {
  const { currency = 'تومان', ...rest } = options;
  const amount = formatNumber(value, { decimals: 0, ...rest });
  if (amount === (rest.empty ?? EMPTY_VALUE)) return amount;
  return currency ? `${amount} ${currency}` : amount;
}

/** `86.4` → `۸۶٫۴٪`. The value is already a percentage, not a fraction. */
export function formatPercent(
  value: number | string | null | undefined,
  options: NumberFormatOptions = {},
): string {
  const text = formatNumber(value, { maxDecimals: 1, ...options });
  return text === (options.empty ?? EMPTY_VALUE) ? text : `${text}٪`;
}

/**
 * A number that is an identifier rather than a quantity — a year, a period number, a
 * national ID. Persian digits, but never grouped: `۱۴۰۵`, not `۱٬۴۰۵`.
 */
export function formatOrdinalNumber(
  value: number | string | null | undefined,
  empty = EMPTY_VALUE,
): string {
  return formatNumber(value, { decimals: 0, grouping: false, empty });
}

/**
 * Persian digits for a string that is mostly not a number — a phone number, a
 * national ID, `۰۸:۳۰`, a already-built label. Only the digits change.
 */
export function persianize(value: string | null | undefined, empty = EMPTY_VALUE): string {
  if (value === null || value === undefined || value === '') return empty;
  return toPersianDigits(value);
}
