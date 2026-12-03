const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

/**
 * Convert Latin digits in a string/number to Persian digits.
 * Presentation-only: never use this on identifiers, URLs, or form-model values.
 */
export function toPersianDigits(value: string | number): string {
  return String(value).replace(/[0-9]/g, (digit) => FA_DIGITS[Number(digit)]);
}

/**
 * Locale-aware number formatting that renders Persian digits, separators and percent.
 * Keep the input a real number so calculations and API payloads stay machine-readable.
 */
export function formatFaNumber(
  value: number,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat('fa-IR', options).format(value);
}
