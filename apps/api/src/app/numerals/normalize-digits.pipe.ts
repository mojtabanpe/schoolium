import { Injectable, PipeTransform } from '@nestjs/common';
import { hasNonLatinDigits, toLatinDigits } from '@schoolium/numerals';

/**
 * Folds Persian and Arabic-Indic digits to ASCII on the way in, for every request.
 *
 * The dashboard's own numeric fields already hand over canonical values (see
 * `GamNumberInput`), but P0-4 asks for the guarantee, not the convention: the API is
 * a public HTTP surface, and an app, a script or a future client that posts
 * `{"amount": "۱۲۰۰"}` must not be able to put a Persian-digit string where a number
 * belongs. Running here — *before* `ValidationPipe` — is what makes `@IsInt()` see a
 * number at all, so such a request is accepted rather than rejected with a confusing
 * "must be a number" against a field that plainly holds one.
 *
 * Only the digits change. Grouping marks and decimal separators are left alone: this
 * runs over every string in the payload, most of which are Persian prose, and a pipe
 * that stripped `،` from a counsellor's note would be corrupting records to tidy up
 * numbers. Stripping those belongs to the numeric fields themselves (`parseNumeric`).
 *
 * Secrets are skipped outright — see `OPAQUE_KEYS`.
 */

/**
 * Values whose bytes are the point, so folding them would change what they *are*.
 * A passphrase containing `۱۲` is a different passphrase from one containing `12`,
 * and silently equating them would both break a working login and widen what counts
 * as the right answer to `BILLING_ACCESS_PASSWORD`.
 */
const OPAQUE_KEYS = /password|passphrase|secret|token|signature|hash/i;

/** Depth guard: a payload nested deeper than this is not a form, it is an attack. */
const MAX_DEPTH = 12;

export function normalizeRequestDigits(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return value;
  if (typeof value === 'string') {
    return hasNonLatinDigits(value) ? toLatinDigits(value) : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => normalizeRequestDigits(item, depth + 1));
  }
  // Only plain objects: a Date, a Buffer or an uploaded file must come through
  // untouched, and rebuilding one from its entries would flatten it into junk.
  if (value === null || typeof value !== 'object') return value;
  if (Object.getPrototypeOf(value) !== Object.prototype) return value;

  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    out[key] = OPAQUE_KEYS.test(key)
      ? item
      : normalizeRequestDigits(item, depth + 1);
  }
  return out;
}

@Injectable()
export class NormalizeDigitsPipe implements PipeTransform {
  transform(value: unknown): unknown {
    return normalizeRequestDigits(value);
  }
}
