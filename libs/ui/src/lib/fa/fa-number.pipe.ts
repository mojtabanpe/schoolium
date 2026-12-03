import { Pipe, type PipeTransform } from '@angular/core';
import { formatFaNumber, toPersianDigits } from './number';

/**
 * Renders a value with Persian digits. Numbers use `Intl` (grouping, percent, decimals);
 * strings are digit-translated only. At the presentation boundary — never for IDs or payloads.
 */
@Pipe({ name: 'faNumber', standalone: true })
export class FaNumberPipe implements PipeTransform {
  transform(
    value: number | string | null | undefined,
    options?: Intl.NumberFormatOptions,
  ): string {
    if (value === null || value === undefined || value === '') return '';
    if (typeof value === 'number') return formatFaNumber(value, options);
    return toPersianDigits(value);
  }
}
