import { Pipe, PipeTransform } from '@angular/core';
import { JALAALI_MONTHS, toJalaali, toPersianDigits } from './jalali';

/**
 * Renders an ISO date (or anything `Date` accepts) in the Persian calendar.
 *
 * The counterpart to `GamDateInput`: values stay Gregorian everywhere they are stored
 * and sent, and become Jalaali only where a person reads them. Showing a raw
 * `2026-09-16` in a table beside a picker that says ۱۴۰۵/۰۶/۲۵ is the same date twice
 * in two calendars, which is worse than either alone.
 *
 *   {{ item.dueDate | jalali }}         → ۱۴۰۵/۰۶/۲۵
 *   {{ item.dueDate | jalali: 'long' }} → ۲۵ شهریور ۱۴۰۵
 *   {{ meeting.startsAt | jalali: 'datetime' }} → ۱۴۰۵/۰۶/۲۵ ۰۸:۳۰
 */
const schoolDateTime = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  timeZone: 'Asia/Tehran',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

@Pipe({ name: 'jalali' })
export class JalaliDatePipe implements PipeTransform {
  transform(
    value: string | Date | null | undefined,
    format: 'short' | 'long' | 'datetime' | 'school-datetime' = 'short',
  ): string {
    if (!value) return '—';
    // A bare `YYYY-MM-DD` parses as UTC midnight, which is the previous day in any
    // negative offset. Pin it to noon so the calendar day is never off by one.
    const date =
      typeof value === 'string' && value.length === 10
        ? new Date(`${value}T12:00:00`)
        : new Date(value);
    if (Number.isNaN(date.getTime())) return '—';

    if (format === 'school-datetime') {
      const parts = Object.fromEntries(schoolDateTime.formatToParts(date).map(({ type, value }) => [type, value]));
      return `${parts['year']}/${parts['month']}/${parts['day']} ${parts['hour']}:${parts['minute']}`;
    }

    const { jy, jm, jd } = toJalaali(date);
    if (format === 'long') {
      return toPersianDigits(`${jd} ${JALAALI_MONTHS[jm - 1]} ${jy}`);
    }
    const day = toPersianDigits(
      `${jy}/${String(jm).padStart(2, '0')}/${String(jd).padStart(2, '0')}`,
    );
    if (format !== 'datetime') return day;
    const time = toPersianDigits(
      `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`,
    );
    return `${day} ${time}`;
  }
}
