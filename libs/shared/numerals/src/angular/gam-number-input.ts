import {
  Directive,
  ElementRef,
  HostListener,
  forwardRef,
  inject,
  input,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import { normalizeDigits, parseNumeric, toPersianDigits } from '../lib/digits';
import { formatNumber } from '../lib/format';

/**
 * The writing half of P0-4: a numeric field a Persian keyboard can actually fill.
 *
 * `<input type="number">` cannot be used for this. A browser validates a numeric
 * input against its own grammar, which is ASCII-only: type `۱۲` into one and the
 * element's value goes *empty*, so the form silently loses the number rather than
 * refusing it. That is why this directive drives a `text` input and does the
 * numeric part itself.
 *
 *   <input hlmInput gamNumber [(ngModel)]="form.amount" [min]="1" />
 *   <input hlmInput gamNumber="money" [(ngModel)]="form.fee" />
 *
 * What reaches the model is always a `number` (or `null` for an empty field) in
 * canonical ASCII — never the Persian string the person sees. `min`/`max` are
 * honoured here because the native attributes stop meaning anything once the input
 * is text; they clamp on blur rather than while typing, so `۱` on the way to `۱۵`
 * is not snapped up to the minimum under the cursor.
 */
@Directive({
  selector: 'input[gamNumber]',
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => GamNumberInput),
      multi: true,
    },
  ],
})
export class GamNumberInput implements ControlValueAccessor {
  /** `money` groups the value in thousands while the field is not being edited. */
  readonly gamNumber = input<'' | 'plain' | 'money'>('');
  // A bound limit is not always a `number`: a Prisma `Decimal` arrives over JSON as a
  // string, and the native `max` attribute used to swallow that silently. Parsing it
  // here keeps those call sites working and is the same folding as everywhere else —
  // a limit written in Persian digits is still a limit.
  readonly min = input(null, { transform: parseNumeric });
  readonly max = input(null, { transform: parseNumeric });
  /** Decimal places allowed. `0`, the default, makes the field integer-only. */
  readonly decimals = input<number>(0);

  private readonly el = inject<ElementRef<HTMLInputElement>>(ElementRef);
  private value: number | null = null;
  private onChange: (value: number | null) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor() {
    const el = this.el.nativeElement;
    el.type = 'text';
    // `decimal` rather than `numeric` so a phone keypad still offers the separator
    // when the field allows one; both open a digits-first keyboard.
    el.inputMode = 'decimal';
    // Numbers read left-to-right inside an RTL form, and this keeps the caret and a
    // leading minus sign where the typist expects them.
    el.dir = 'ltr';
  }

  @HostListener('input')
  protected onInput(): void {
    const el = this.el.nativeElement;
    const caret = el.selectionStart ?? el.value.length;
    const before = el.value;

    const canonical = this.canonicalise(before);
    this.value = canonical === '' ? null : Number(canonical);

    // Re-render so a Persian-digit field never shows the ASCII the person typed on a
    // Latin keypad, and vice versa. The rewrite costs the caret its place, so move it
    // by however many characters the cleanup removed ahead of it.
    const rendered = toPersianDigits(canonical);
    if (rendered !== before) {
      el.value = rendered;
      const shift = before.length - rendered.length;
      const position = Math.max(0, caret - shift);
      el.setSelectionRange(position, position);
    }
    this.onChange(this.value);
  }

  @HostListener('focus')
  protected onFocus(): void {
    // Grouping marks are not editable characters — take them away while typing and
    // put them back on blur, so backspacing never has to step over a `٬`.
    if (this.gamNumber() === 'money') this.render(false);
  }

  @HostListener('blur')
  protected onBlur(): void {
    const clamped = this.clamp(this.value);
    if (clamped !== this.value) {
      this.value = clamped;
      this.onChange(this.value);
    }
    this.render(true);
    this.onTouched();
  }

  /* ── ControlValueAccessor ─────────────────────────────────────────────── */

  writeValue(value: number | string | null | undefined): void {
    const canonical =
      typeof value === 'string' ? this.canonicalise(value) : value;
    const numeric =
      canonical === null || canonical === undefined || canonical === ''
        ? null
        : Number(canonical);
    this.value = Number.isFinite(numeric as number) ? (numeric as number) : null;
    this.render(true);
  }
  registerOnChange(fn: (value: number | null) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(isDisabled: boolean): void {
    this.el.nativeElement.disabled = isDisabled;
  }

  /* ── Internals ────────────────────────────────────────────────────────── */

  /**
   * Whatever was typed, in the ASCII form `Number()` reads: digits folded to Latin,
   * grouping dropped, and anything that is not part of a number discarded rather
   * than left to turn the whole field into `NaN`.
   */
  private canonicalise(raw: string): string {
    let text = normalizeDigits(raw).replace(
      this.decimals() > 0 ? /[^0-9.-]/g : /[^0-9-]/g,
      '',
    );
    // A minus belongs at the front and only once; a decimal point only once.
    const negative = text.startsWith('-');
    text = text.replace(/-/g, '');
    const [whole, ...rest] = text.split('.');
    text = rest.length ? `${whole}.${rest.join('').slice(0, this.decimals())}` : whole;
    return text === '' ? '' : (negative ? '-' : '') + text;
  }

  private clamp(value: number | null): number | null {
    if (value === null) return null;
    const min = this.min();
    const max = this.max();
    if (min !== null && value < min) return min;
    if (max !== null && value > max) return max;
    return value;
  }

  /** Paint the current value into the element, grouped or not. */
  private render(grouped: boolean): void {
    this.el.nativeElement.value =
      this.value === null
        ? ''
        : formatNumber(this.value, {
            decimals: this.decimals(),
            grouping: grouped && this.gamNumber() === 'money',
            empty: '',
          });
  }
}
