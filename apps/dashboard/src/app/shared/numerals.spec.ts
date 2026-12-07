import {
  formatCount,
  formatMoney,
  formatNumber,
  formatOrdinalNumber,
  formatPercent,
  normalizeDigits,
  parseNumeric,
  persianize,
  toLatinDigits,
  toPersianDigits,
} from '@schoolium/numerals';

/**
 * `Intl.NumberFormat('fa-IR')` is the oracle, not the implementation: it is only as
 * good as the runtime's ICU data, and a build without it quietly formats in ASCII.
 * Checking against it here gets the correctness without the dependency — the same
 * trade `jalali.spec.ts` makes for the calendar.
 */
const intl = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 });

describe('Persian digit presentation', () => {
  it('matches Intl across magnitudes, signs and fractions', () => {
    const values = [
      0, 1, 9, 10, 99, 100, 999, 1000, 1001, 12_345, 999_999, 1_000_000,
      1_234_567, 987_654_321, 0.5, 12.5, 1234.25, -1, -1234, -1_234_567.5,
    ];
    const mismatches = values.filter(
      (value) => formatNumber(value) !== intl.format(value),
    );
    expect(mismatches).toEqual([]);
  });

  it('groups in thousands with the Persian separator', () => {
    expect(formatNumber(1_200_000)).toBe('۱٬۲۰۰٬۰۰۰');
    expect(formatMoney(1_200_000)).toBe('۱٬۲۰۰٬۰۰۰ تومان');
    expect(formatMoney(1_200_000, { currency: null })).toBe('۱٬۲۰۰٬۰۰۰');
  });

  it('writes a negative with a real minus sign that bidi cannot move', () => {
    // U+200E U+2212, not an ASCII hyphen: a neutral `-` in an RTL cell drifts to the
    // wrong end of the number, and `parseNumeric` has to read this back.
    expect(formatNumber(-1234)).toBe('\u200e\u2212۱٬۲۳۴');
    expect(parseNumeric(formatNumber(-1234))).toBe(-1234);
  });

  it('leaves an identifier ungrouped, because a year is not a quantity', () => {
    expect(formatOrdinalNumber(1405)).toBe('۱۴۰۵');
    expect(formatNumber(1405)).toBe('۱٬۴۰۵');
  });

  it('caps decimals without padding whole numbers out to them', () => {
    expect(formatNumber(12)).toBe('۱۲');
    expect(formatNumber(12.5)).toBe('۱۲٫۵');
    expect(formatNumber(12.456)).toBe('۱۲٫۴۶');
    expect(formatNumber(12, { decimals: 2 })).toBe('۱۲٫۰۰');
    expect(formatPercent(96.42)).toBe('۹۶٫۴٪');
    expect(formatCount(12.6)).toBe('۱۳');
  });

  it('shows a missing value as a dash rather than as zero', () => {
    expect(formatNumber(null)).toBe('—');
    expect(formatNumber(undefined)).toBe('—');
    expect(formatNumber(Number.NaN)).toBe('—');
    expect(formatMoney(null)).toBe('—');
    expect(formatPercent(null)).toBe('—');
    expect(formatNumber(0)).toBe('۰');
    expect(formatNumber(null, { empty: '' })).toBe('');
  });

  it('persianises the digits of something that is not itself a number', () => {
    expect(persianize('09121234567')).toBe('۰۹۱۲۱۲۳۴۵۶۷');
    expect(persianize('08:30')).toBe('۰۸:۳۰');
    expect(persianize(null)).toBe('—');
  });
});

describe('canonical numeric input', () => {
  // The three keyboards a school actually has, all meaning the same number.
  const forms = ['۱۲۳۴۵۶۷۸۹۰', '١٢٣٤٥٦٧٨٩٠', '1234567890'];

  it('accepts Persian, Arabic-Indic and ASCII digits alike', () => {
    for (const form of forms) {
      expect(toLatinDigits(form)).toBe('1234567890');
      expect(parseNumeric(form)).toBe(1_234_567_890);
    }
    expect(new Set(forms.map((f) => parseNumeric(f))).size).toBe(1);
    // …and the presentation direction lands back on the Persian form.
    expect(toPersianDigits('1234567890')).toBe(forms[0]);
  });

  it('drops grouping marks and reads either decimal separator', () => {
    expect(normalizeDigits('۱٬۲۳۴٫۵')).toBe('1234.5');
    expect(normalizeDigits('1,234.5')).toBe('1234.5');
    expect(parseNumeric('۱٬۲۳۴٫۵')).toBe(1234.5);
  });

  it('survives a round trip from storage to the screen and back', () => {
    for (const value of [0, 7, 1405, 1_200_000, -42]) {
      expect(parseNumeric(formatNumber(value))).toBe(value);
    }
  });

  it('refuses to turn text into a number', () => {
    expect(parseNumeric('سلام')).toBeNull();
    expect(parseNumeric('')).toBeNull();
  });
});
