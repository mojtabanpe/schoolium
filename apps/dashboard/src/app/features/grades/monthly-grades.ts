export const PERSIAN_MONTHS = [
  'فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور',
  'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند',
].map((label, index) => ({ label, value: String(index + 1).padStart(2, '0') }));

export function currentGradeMonth(date = new Date()) {
  const parts = new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', {
    timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit',
  }).formatToParts(date);
  return {
    year: parts.find((part) => part.type === 'year')?.value ?? '',
    month: parts.find((part) => part.type === 'month')?.value ?? '',
  };
}

export function gradeStatistics(scores: readonly number[]) {
  const count = scores.length;
  if (!count) return { count, average: null, percent: null, deviation: null };
  const average = scores.reduce((sum, score) => sum + score, 0) / count;
  const variance = scores.reduce((sum, score) => sum + (score - average) ** 2, 0) / count;
  return { count, average, percent: average * 5, deviation: Math.sqrt(variance) };
}

/** Escape spreadsheet formulas in text fields and retain numeric scores as numbers. */
export function gradeReportCsv(rows: readonly (readonly (string | number | null)[])[]): string {
  return '\uFEFF' + rows.map((row) => row.map((cell) => {
    if (typeof cell !== 'string') return cell ?? '';
    const value = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(cell) ? "'" + cell : cell;
    return '"' + value.replaceAll('"', '""') + '"';
  }).join(',')).join('\r\n');
}
