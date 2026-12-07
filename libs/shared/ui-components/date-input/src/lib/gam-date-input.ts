import { NgClass } from '@angular/common';
import { Component, computed, ElementRef, forwardRef, HostListener, input, signal } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import {
  JALAALI_MONTHS,
  JALAALI_WEEKDAYS,
  jalaaliMonthLength,
  jalaaliMonthStartColumn,
  toGregorian,
  toJalaali,
  toLatinDigits,
  toPersianDigits,
} from './jalali';

export type GamDateMode = 'date' | 'datetime' | 'month';

/** A blank cell padding the first week, or a day of the month. */
type Cell = { day: number; iso: string; isToday: boolean } | null;

/**
 * A Persian-calendar replacement for `<input type="date|datetime-local|month">`.
 *
 * The **value is unchanged**: it reads and writes exactly the strings the native
 * inputs do — `YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`, `YYYY-MM` — all Gregorian. Only the
 * display and the picker are Jalaali, so every caller, DTO and database column that
 * already speaks ISO keeps working and no migration is needed.
 *
 * Typing is allowed as well as picking, because staff transcribing a date from paper
 * are faster on the keyboard than in a grid.
 */
@Component({
  selector: 'gam-date-input',
  imports: [NgClass],
  // A custom element is inline by default, so the `class="w-full"` the call sites
  // carried over from the native input would have had nothing to apply to.
  host: { class: 'block' },
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => GamDateInput),
      multi: true,
    },
  ],
  template: `
    <div class="relative" dir="rtl">
      <div class="flex flex-wrap gap-2">
        <input
          type="text"
          inputmode="numeric"
          class="min-w-24 flex-1 h-9 rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          [placeholder]="placeholder()"
          [disabled]="disabled()"
          [value]="text()"
          (input)="onType($any($event.target).value)"
          (blur)="commitTyped()"
          (focus)="openPicker()"
        />
        @if (mode() === 'datetime') {
          <input
            type="time"
            class="w-24 h-9 shrink-0 rounded-md border border-input bg-transparent px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            dir="ltr"
            [disabled]="disabled()"
            [value]="time()"
            (input)="onTime($any($event.target).value)"
          />
        }
        <button
          type="button"
          class="w-9 h-9 shrink-0 rounded-md border border-input text-sm hover:bg-accent disabled:opacity-50"
          [disabled]="disabled()"
          [attr.aria-label]="open() ? 'بستن تقویم' : 'باز کردن تقویم'"
          (click)="toggle()"
        >
          📅
        </button>
      </div>

      @if (open() && !disabled()) {
        <!-- Click-away backdrop; a bare (blur) would fire before the grid's click. -->
        <div class="fixed inset-0 z-40" (click)="open.set(false)"></div>
        <!--
          Fixed, not absolute: these inputs live inside modals that scroll with
          overflow-y-auto, and an absolutely positioned popup is clipped by that
          container — the day grid was cut off entirely. Fixed positioning escapes the
          overflow, at the cost of having to measure the anchor ourselves.
        -->
        <div
          class="fixed z-50 w-72 rounded-lg border bg-white p-3 shadow-lg"
          [style.top.px]="popupTop()"
          [style.left.px]="popupLeft()"
        >
          <div class="flex items-center justify-between mb-2">
            <button type="button" class="px-2 py-1 rounded hover:bg-gray-100" (click)="step(-1)" aria-label="قبلی">‹</button>
            <div class="flex items-center gap-1 text-sm font-medium">
              @if (mode() !== 'month') {
                <span>{{ monthName() }}</span>
              }
              <span>{{ fa(viewYear()) }}</span>
            </div>
            <button type="button" class="px-2 py-1 rounded hover:bg-gray-100" (click)="step(1)" aria-label="بعدی">›</button>
          </div>

          @if (mode() === 'month') {
            <div class="grid grid-cols-3 gap-1">
              @for (m of months; track $index) {
                <button
                  type="button"
                  class="py-2 text-xs rounded hover:bg-gray-100"
                  [ngClass]="{ 'bg-blue-600 text-white hover:bg-blue-600': isSelectedMonth($index + 1) }"
                  (click)="pickMonth($index + 1)"
                >
                  {{ m }}
                </button>
              }
            </div>
          } @else {
            <div class="grid grid-cols-7 gap-1 mb-1 text-center text-xs text-gray-500">
              @for (w of weekdays; track w) {
                <span>{{ w }}</span>
              }
            </div>
            <div class="grid grid-cols-7 gap-1">
              @for (cell of cells(); track $index) {
                @if (cell) {
                  <button
                    type="button"
                    class="h-8 text-xs rounded hover:bg-gray-100"
                    [ngClass]="{
                      'bg-blue-600 text-white hover:bg-blue-600': cell.iso === datePart(),
                      'ring-1 ring-blue-400': cell.isToday && cell.iso !== datePart()
                    }"
                    (click)="pickDay(cell.iso)"
                  >
                    {{ fa(cell.day) }}
                  </button>
                } @else {
                  <span></span>
                }
              }
            </div>
          }

          <div class="flex justify-between mt-2 pt-2 border-t">
            <button type="button" class="text-xs text-blue-600 hover:underline" (click)="pickToday()">امروز</button>
            <button type="button" class="text-xs text-gray-500 hover:underline" (click)="clear()">پاک کردن</button>
          </div>
        </div>
      }
    </div>
  `,
})
export class GamDateInput implements ControlValueAccessor {
  readonly mode = input<GamDateMode>('date');

  protected readonly months = JALAALI_MONTHS;
  protected readonly weekdays = JALAALI_WEEKDAYS;

  /** The ISO value handed to and from `ngModel`. */
  private readonly value = signal('');
  /** What the text box shows while the user is mid-edit, so typing is not fought. */
  private readonly typed = signal<string | null>(null);
  protected readonly open = signal(false);
  protected readonly disabled = signal(false);

  private readonly todayIso = new Date().toISOString().slice(0, 10);
  private readonly viewMonth = signal(1);
  protected readonly viewYear = signal(1400);

  protected readonly popupTop = signal(0);
  protected readonly popupLeft = signal(0);

  private onChange: (value: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  constructor(private readonly host: ElementRef<HTMLElement>) {
    const today = toJalaali(new Date());
    this.viewYear.set(today.jy);
    this.viewMonth.set(today.jm);
  }

  protected toggle(): void {
    if (this.open()) this.open.set(false);
    else this.openPicker();
  }

  /** Opens the picker, anchored to the field and flipped up when space is short. */
  protected openPicker(): void {
    if (this.disabled()) return;
    const rect = this.host.nativeElement.getBoundingClientRect();
    const height = this.mode() === 'month' ? 230 : 300;
    const below = window.innerHeight - rect.bottom;
    this.popupTop.set(
      below < height && rect.top > height ? rect.top - height - 4 : rect.bottom + 4,
    );
    // RTL: align the popup's right edge with the field's, clamped into the viewport.
    this.popupLeft.set(Math.max(8, Math.min(rect.right - 288, window.innerWidth - 296)));
    this.open.set(true);
  }

  /** The anchor moves when anything scrolls, and a fixed popup would not follow it. */
  @HostListener('window:scroll')
  @HostListener('window:resize')
  protected closeOnViewportChange(): void {
    this.open.set(false);
  }

  /* ── ControlValueAccessor ─────────────────────────────────────────────── */

  writeValue(value: string | null): void {
    this.value.set(value ?? '');
    this.typed.set(null);
    this.syncView();
  }
  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }
  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }
  setDisabledState(isDisabled: boolean): void {
    this.disabled.set(isDisabled);
  }

  /* ── Display ──────────────────────────────────────────────────────────── */

  protected readonly placeholder = computed(() =>
    this.mode() === 'month' ? '۱۴۰۵/۰۶' : '۱۴۰۵/۰۶/۱۱',
  );

  /** `YYYY-MM-DD` part of the value, ignoring any time. */
  protected readonly datePart = computed(() => {
    const v = this.value();
    if (!v) return '';
    return this.mode() === 'month' ? `${v}-01` : v.slice(0, 10);
  });

  protected readonly time = computed(() => {
    const v = this.value();
    return v.length >= 16 ? v.slice(11, 16) : '';
  });

  protected readonly text = computed(() => {
    const held = this.typed();
    if (held !== null) return held;
    const iso = this.datePart();
    if (!iso) return '';
    const j = toJalaali(new Date(`${iso}T12:00:00Z`));
    const body =
      this.mode() === 'month'
        ? `${j.jy}/${pad(j.jm)}`
        : `${j.jy}/${pad(j.jm)}/${pad(j.jd)}`;
    return toPersianDigits(body);
  });

  protected readonly monthName = computed(
    () => JALAALI_MONTHS[this.viewMonth() - 1],
  );

  protected readonly cells = computed((): Cell[] => {
    const jy = this.viewYear();
    const jm = this.viewMonth();
    const cells: Cell[] = Array.from(
      { length: jalaaliMonthStartColumn(jy, jm) },
      () => null,
    );
    for (let day = 1; day <= jalaaliMonthLength(jy, jm); day += 1) {
      const iso = toGregorian(jy, jm, day).toISOString().slice(0, 10);
      cells.push({ day, iso, isToday: iso === this.todayIso });
    }
    return cells;
  });

  protected fa(value: number): string {
    return toPersianDigits(String(value));
  }

  protected isSelectedMonth(jm: number): boolean {
    const iso = this.datePart();
    if (!iso) return false;
    const j = toJalaali(new Date(`${iso}T12:00:00Z`));
    return j.jy === this.viewYear() && j.jm === jm;
  }

  /* ── Interaction ──────────────────────────────────────────────────────── */

  protected step(direction: number): void {
    if (this.mode() === 'month') {
      this.viewYear.update((y) => y + direction);
      return;
    }
    let m = this.viewMonth() + direction;
    let y = this.viewYear();
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    this.viewMonth.set(m);
    this.viewYear.set(y);
  }

  protected onType(raw: string): void {
    this.typed.set(raw);
  }

  protected onTime(value: string): void {
    const iso = this.datePart();
    if (!iso) return;
    this.emit(`${iso}T${value || '00:00'}`);
  }

  /** Accepts `1405/6/11`, `۱۴۰۵-۰۶-۱۱`, `14050611` — anything with the right digits. */
  protected commitTyped(): void {
    const raw = this.typed();
    this.typed.set(null);
    this.onTouched();
    if (raw === null) return;
    if (!raw.trim()) {
      this.emit('');
      return;
    }
    const parts = toLatinDigits(raw)
      .split(/\D+/)
      .filter(Boolean)
      .map(Number);
    const wanted = this.mode() === 'month' ? 2 : 3;
    if (parts.length < wanted) return; // leave the value alone; `text()` redraws it
    const [jy, jm, jd = 1] = parts;
    if (jm < 1 || jm > 12) return;
    if (jd < 1 || jd > jalaaliMonthLength(jy, jm)) return;
    this.pickIso(toGregorian(jy, jm, jd).toISOString().slice(0, 10));
  }

  protected pickDay(iso: string): void {
    this.pickIso(iso);
    this.open.set(false);
  }

  protected pickMonth(jm: number): void {
    this.pickIso(toGregorian(this.viewYear(), jm, 1).toISOString().slice(0, 10));
    this.open.set(false);
  }

  protected pickToday(): void {
    this.pickIso(this.todayIso);
    this.open.set(false);
  }

  protected clear(): void {
    this.emit('');
    this.open.set(false);
  }

  /** Applies a Gregorian `YYYY-MM-DD`, reshaped for the current mode. */
  private pickIso(iso: string): void {
    if (this.mode() === 'month') {
      this.emit(iso.slice(0, 7));
    } else if (this.mode() === 'datetime') {
      this.emit(`${iso}T${this.time() || '08:00'}`);
    } else {
      this.emit(iso);
    }
    this.syncView();
  }

  private emit(value: string): void {
    this.value.set(value);
    this.onChange(value);
    this.syncView();
  }

  /** Points the grid at the selected month, so reopening lands where the value is. */
  private syncView(): void {
    const iso = this.datePart();
    if (!iso) return;
    const j = toJalaali(new Date(`${iso}T12:00:00Z`));
    this.viewYear.set(j.jy);
    this.viewMonth.set(j.jm);
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}
