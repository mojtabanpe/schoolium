import { Pipe, PipeTransform } from '@angular/core';
import {
  NumberFormatOptions,
  formatCount,
  formatMoney,
  formatNumber,
  formatOrdinalNumber,
  formatPercent,
  persianize,
} from '../lib/format';

/**
 * The reading half of P0-4. Every number a person sees goes through one of these,
 * so a count in a table, a fee on an invoice and a percentage on a chart axis all
 * use the same digits and the same grouping.
 *
 * They are pure pipes over pure functions, so they cost nothing to sprinkle over a
 * template, and a component that needs the same string in TypeScript imports the
 * function instead of duplicating the formatting.
 *
 *   {{ report.absences | count }}          → ۱۲
 *   {{ invoice.amount | money }}           → ۱٬۲۰۰٬۰۰۰ تومان
 *   {{ invoice.amount | money: null }}     → ۱٬۲۰۰٬۰۰۰
 *   {{ stats.presenceRate | percent1 }}    → ۹۶٫۴٪
 *   {{ student.nationalId | fa }}          → ۰۰۱۲۳۴۵۶۷۸
 */

/** A whole count. */
@Pipe({ name: 'count' })
export class PersianCountPipe implements PipeTransform {
  transform(value: number | string | null | undefined, empty?: string): string {
    return formatCount(value, empty);
  }
}

/** A number that may carry decimals. */
@Pipe({ name: 'num' })
export class PersianNumberPipe implements PipeTransform {
  transform(
    value: number | string | null | undefined,
    options: NumberFormatOptions = {},
  ): string {
    return formatNumber(value, options);
  }
}

/** An amount of money. Pass `null` as the unit to drop the «تومان» suffix. */
@Pipe({ name: 'money' })
export class PersianMoneyPipe implements PipeTransform {
  transform(
    value: number | string | null | undefined,
    currency: string | null = 'تومان',
  ): string {
    return formatMoney(value, { currency });
  }
}

/** A value that is already a percentage, not a fraction. */
@Pipe({ name: 'percent1' })
export class PersianPercentPipe implements PipeTransform {
  transform(
    value: number | string | null | undefined,
    decimals?: number,
  ): string {
    return formatPercent(value, decimals === undefined ? {} : { decimals });
  }
}

/** A year, a period number, a grade level — a number that is never grouped. */
@Pipe({ name: 'plain' })
export class PersianPlainNumberPipe implements PipeTransform {
  transform(value: number | string | null | undefined, empty?: string): string {
    return formatOrdinalNumber(value, empty);
  }
}

/**
 * Persian digits inside a string that is not itself a number — a phone number, a
 * national ID, a `۰۸:۳۰`, a label already assembled elsewhere.
 */
@Pipe({ name: 'fa' })
export class PersianDigitsPipe implements PipeTransform {
  transform(value: string | number | null | undefined, empty?: string): string {
    return persianize(value === null || value === undefined ? value : String(value), empty);
  }
}

/** Everything in this file, for a component's `imports` array. */
export const NUMERAL_PIPES = [
  PersianCountPipe,
  PersianNumberPipe,
  PersianMoneyPipe,
  PersianPercentPipe,
  PersianPlainNumberPipe,
  PersianDigitsPipe,
] as const;
