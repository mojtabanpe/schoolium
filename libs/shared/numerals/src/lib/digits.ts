/**
 * Digit folding: the boundary between what a person types and what we store.
 *
 * A Persian keyboard produces `۱۴۰۵`, an Arabic one `١٤٠٥`, and a numeric keypad
 * `1405`. All three mean the same number, so all three must be accepted; only one
 * of them may ever reach the database, a comparison, or `Number()`. Everything that
 * takes user input folds here first — the shared form controls in the browser, and
 * the DTO boundary in the API, because an alternate client is not obliged to use
 * our forms.
 *
 * The reverse direction (`toPersianDigits`) is presentation only, applied where a
 * value is read, never where one is stored: a Persian-digit *string* in a numeric
 * column is a number nobody can sum.
 */

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

/** Grouping and decimal marks as `Intl.NumberFormat('fa-IR')` writes them. */
export const PERSIAN_GROUP_SEPARATOR = '٬';
export const PERSIAN_DECIMAL_SEPARATOR = '٫';
/**
 * A true minus sign behind a left-to-right mark, exactly as `Intl` writes it. An
 * ASCII hyphen is a neutral character: inside an RTL paragraph the bidi algorithm
 * puts it on whichever side of the number the surrounding text argues for, so the
 * same negative balance reads as `۱۲-` in one cell and `-۱۲` in the next.
 */
export const PERSIAN_MINUS = '\u200e\u2212';

export function toPersianDigits(value: string): string {
  return value.replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

/** Persian and Arabic-Indic digits both reach these inputs; fold them to ASCII. */
export function toLatinDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

/** True when the string carries a Persian or Arabic-Indic digit. */
export function hasNonLatinDigits(value: string): boolean {
  return /[۰-۹٠-٩]/.test(value);
}

/**
 * Fold a typed value to its canonical ASCII form: non-Latin digits become Latin,
 * and the separators a Persian keyboard produces become the ones `Number()` reads.
 *
 * Grouping marks are dropped rather than kept, because `۱٬۲۰۰` is one number and
 * `Number('1,200')` is `NaN`. The Arabic decimal mark becomes `.`, the typographic
 * minus becomes `-`, and the bidi marks go, for the same reason — this has to read
 * back everything `formatNumber` writes, or a value cannot survive being shown to
 * someone and typed in again. Nothing else is touched: it is not a general
 * sanitiser, and a value that was never numeric comes back unchanged apart from
 * its digits.
 */
export function normalizeDigits(value: string): string {
  return toLatinDigits(value)
    .replace(/[\u200e\u200f]/g, '')
    .replace(/[٬،,]/g, '')
    .replace(/[٫]/g, '.')
    .replace(/\u2212/g, '-');
}

/**
 * Canonical numeric value of something a person typed, or `null` when it is not a
 * number. Empty and whitespace-only input is `null`, not `0`: an untouched field
 * and a field holding zero are different answers, and `Number('')` conflates them.
 */
export function parseNumeric(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const canonical = normalizeDigits(value).trim();
  if (!canonical) return null;
  const parsed = Number(canonical);
  return Number.isFinite(parsed) ? parsed : null;
}
