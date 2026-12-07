import {
  NormalizeDigitsPipe,
  normalizeRequestDigits,
} from './normalize-digits.pipe';
import { parseNumeric, toLatinDigits, toPersianDigits } from '@schoolium/numerals';

/** The three keyboards a school actually has, all meaning 1405. */
const PERSIAN = '۱۴۰۵';
const ARABIC = '١٤٠٥';
const ASCII = '1405';

describe('digit folding', () => {
  it('folds Persian, Arabic-Indic and ASCII digits to the same canonical value', () => {
    for (const input of [PERSIAN, ARABIC, ASCII]) {
      expect(toLatinDigits(input)).toBe(ASCII);
      expect(parseNumeric(input)).toBe(1405);
    }
  });

  it('round-trips through the Persian presentation', () => {
    expect(toPersianDigits(ASCII)).toBe(PERSIAN);
    expect(toLatinDigits(toPersianDigits(ASCII))).toBe(ASCII);
  });

  it('reads a grouped, fractional amount typed on any keyboard', () => {
    expect(parseNumeric('۱٬۲۰۰٬۰۰۰')).toBe(1_200_000);
    expect(parseNumeric('1,200,000')).toBe(1_200_000);
    expect(parseNumeric('۱۲٫۵')).toBe(12.5);
    expect(parseNumeric('-۱۲')).toBe(-12);
  });

  it('tells an empty field from a zero one', () => {
    expect(parseNumeric('')).toBeNull();
    expect(parseNumeric('   ')).toBeNull();
    expect(parseNumeric('سلام')).toBeNull();
    expect(parseNumeric('۰')).toBe(0);
  });
});

describe('NormalizeDigitsPipe', () => {
  const pipe = new NormalizeDigitsPipe();

  it('folds digits anywhere in a request body, however nested', () => {
    expect(
      pipe.transform({
        amount: '۱۲۰۰',
        student: { nationalId: ARABIC },
        installments: [{ due: '۱۴۰۵-۰۶-۲۵' }],
      }),
    ).toEqual({
      amount: '1200',
      student: { nationalId: ASCII },
      installments: [{ due: '1405-06-25' }],
    });
  });

  it('leaves Persian prose and its punctuation alone', () => {
    const note = 'دانش‌آموز ۳ جلسه غیبت داشت، پیگیری شود.';
    expect(pipe.transform({ note })).toEqual({
      note: 'دانش‌آموز 3 جلسه غیبت داشت، پیگیری شود.',
    });
  });

  it('does not fold digits inside a secret, which is its bytes and not a number', () => {
    const body = { password: PERSIAN, passphrase: ARABIC, apiToken: PERSIAN };
    expect(pipe.transform(body)).toEqual(body);
  });

  it('passes non-plain objects through untouched', () => {
    const date = new Date('2026-09-02T00:00:00Z');
    const buffer = Buffer.from('۱۲');
    const result = pipe.transform({ date, buffer }) as Record<string, unknown>;
    expect(result['date']).toBe(date);
    expect(result['buffer']).toBe(buffer);
  });

  it('stops descending before a deeply nested payload can exhaust the stack', () => {
    let payload: Record<string, unknown> = { value: PERSIAN };
    for (let i = 0; i < 500; i += 1) payload = { nested: payload };
    expect(() => normalizeRequestDigits(payload)).not.toThrow();
  });
});
