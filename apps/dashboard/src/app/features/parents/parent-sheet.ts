import { RELATION_LABELS } from './parent-relation';
import type { ParentImportRow, ParentRowResult } from './parents-api';

/*
 * The spreadsheet side of «ورود اولیا از اکسل»: what the file looks like, reading it
 * back, and the credentials list that comes out. Pure functions over cell arrays,
 * so the Excel libraries are only loaded — lazily, by `parents.ts` — when the office
 * actually opens or saves a file.
 */

type Cell = string | number | boolean | Date | null | undefined | { value?: unknown };
type SheetRow = Cell[];
export interface SheetSpec {
  sheet: string;
  data: SheetRow[];
  columns: { width: number }[];
  rightToLeft: true;
  stickyRowsCount?: number;
}

type Field = keyof Omit<ParentImportRow, 'line'>;

interface Column {
  field: Field;
  title: string;
  aliases: string[];
  width: number;
}

/** In file order. The student is named by national id alone — that is the whole match. */
const COLUMNS: Column[] = [
  { field: 'studentNationalId', title: 'کد ملی دانش‌آموز', aliases: ['کد ملی', 'کدملی دانش آموز'], width: 18 },
  { field: 'relation', title: 'نسبت', aliases: ['نسبت با دانش‌آموز'], width: 10 },
  { field: 'fullName', title: 'نام و نام خانوادگی ولی', aliases: ['نام ولی', 'نام و نام خانوادگی'], width: 26 },
  { field: 'mobile', title: 'موبایل ولی', aliases: ['موبایل', 'شماره موبایل', 'تلفن همراه', 'تلفن همراه ولی'], width: 16 },
  { field: 'job', title: 'شغل', aliases: ['شغل ولی'], width: 16 },
  { field: 'parentNationalId', title: 'کد ملی ولی', aliases: ['کدملی ولی', 'نام کاربری', 'کد ملی والد'], width: 18 },
];

const HEADER_STYLE = { fontWeight: 'bold' as const, backgroundColor: '#E8F3EC' };

/** How headers are compared: no spaces, no ZWNJ, Persian ی/ک, no «(اختیاری)». */
function key(value: string): string {
  return value
    .replace(/\(.*?\)/g, '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\s‌]/g, '')
    .toLowerCase();
}

function text(cell: Cell): string {
  if (cell === null || cell === undefined) return '';
  if (cell instanceof Date) return '';
  if (typeof cell === 'object') return text(cell.value as Cell);
  // A mobile typed as a number arrives as 9121234567; String keeps every digit.
  return String(cell).trim();
}

function header(): SheetRow {
  return COLUMNS.map((column) => ({ value: column.title, ...HEADER_STYLE }) as unknown as Cell);
}

/** Text cells, so Excel keeps the leading zeros of a national id or a mobile. */
function textCell(value: string): Cell {
  return { value, type: String } as unknown as Cell;
}

function guideSheet(): SheetSpec {
  const lines = [
    ['راهنمای تکمیل فایل اولیا'],
    [''],
    ['هر ردیف = یک ولی برای یک دانش‌آموز. پدر و مادر هر کدام یک ردیف جدا دارند.'],
    ['ستون‌های لازم: کد ملی دانش‌آموز، نسبت، نام و نام خانوادگی ولی، موبایل ولی، کد ملی ولی.'],
    ['نسبت یکی از این‌هاست: پدر، مادر، سرپرست.'],
    ['نام کاربری و رمز اولیهٔ ولی کد ملی ۱۰ رقمی خود اوست؛ کد ملی دانش‌آموز را در این ستون ننویسید. اعداد فارسی هم قبول است.'],
    ['خواهر و برادرها: اگر کد ملی ولی در چند ردیف یکی باشد، یک حساب ساخته می‌شود و همهٔ فرزندان به آن وصل می‌شوند.'],
    ['ستون «نام کاربری» فایل‌های قبلی هم به‌عنوان کد ملی ولی خوانده می‌شود. ستون رمز عبور نادیده گرفته می‌شود؛ رمز اولیه همان کد ملی ولی است.'],
    ['ردیفی که نام و موبایل ولی‌اش خالی است نادیده گرفته می‌شود؛ لازم نیست ردیف‌های خالی را پاک کنید.'],
    ['حساب قدیمی با نام کاربری موبایل، با ورود دوبارهٔ فایل به کد ملی تبدیل می‌شود و رمز اولیه هم کد ملی می‌شود. حسابی که نام کاربری آن کد ملی است رمزش تغییر نمی‌کند.'],
  ];
  return {
    sheet: 'راهنما',
    data: lines.map(([line], index) => [index === 0 ? ({ value: line, fontWeight: 'bold' } as unknown as Cell) : line]),
    columns: [{ width: 110 }],
    rightToLeft: true,
  };
}

/**
 * The file the office fills in: two rows — father and mother — per student, with the
 * national id already written so nobody has to type one.
 */
export function studentListSheets(nationalIds: string[]): SheetSpec[] {
  const rows = nationalIds.flatMap((nationalId) =>
    ['پدر', 'مادر'].map((relation) => [textCell(nationalId), relation, '', textCell(''), '', textCell('')]),
  );
  return [
    { sheet: 'اولیا', data: [header(), ...rows], columns: COLUMNS.map((c) => ({ width: c.width })), rightToLeft: true, stickyRowsCount: 1 },
    guideSheet(),
  ];
}

/** A filled example, for showing the format — these people do not exist. */
export function sampleSheets(rows: string[][]): SheetSpec[] {
  return [
    {
      sheet: 'اولیا',
      data: [header(), ...rows.map((row) => row.map((value, index) => (index === 0 || index === 3 || index === 5 ? textCell(value) : value)))],
      columns: COLUMNS.map((c) => ({ width: c.width })),
      rightToLeft: true,
      stickyRowsCount: 1,
    },
    guideSheet(),
  ];
}

/** After a run: the accounts it created and their one-time passwords, to hand out. */
export function credentialsSheets(results: ParentRowResult[]): SheetSpec[] {
  const titles = ['نام ولی', 'نام کاربری (کد ملی)', 'رمز عبور', 'فرزند', 'نسبت'];
  const rows = results
    .filter((row) => row.password)
    .map((row) => [
      row.fullName ?? '',
      textCell(row.username ?? ''),
      textCell(row.password ?? ''),
      row.studentName ?? '',
      row.relation ? RELATION_LABELS[row.relation] : '',
    ]);
  return [
    {
      sheet: 'نام کاربری و رمز',
      data: [titles.map((title) => ({ value: title, ...HEADER_STYLE }) as unknown as Cell), ...rows],
      columns: [{ width: 26 }, { width: 20 }, { width: 14 }, { width: 26 }, { width: 10 }],
      rightToLeft: true,
      stickyRowsCount: 1,
    },
  ];
}

/**
 * Rows of the first sheet → import rows. The header may sit anywhere in the first ten
 * lines and the columns in any order; they are found by title. Throws a message for
 * the office when the file is not this kind of file at all.
 */
export function parseParentSheet(data: Cell[][]): ParentImportRow[] {
  const wanted = COLUMNS;
  const headerIndex = data.slice(0, 10).findIndex((row) =>
    row.some((cell) => key(text(cell)) === key('کد ملی دانش‌آموز')),
  );
  if (headerIndex < 0) throw new Error('ستون «کد ملی دانش‌آموز» در فایل پیدا نشد؛ از فایل نمونه استفاده کنید');

  const titles = data[headerIndex].map((cell) => key(text(cell)));
  const positions = new Map<Field, number>();
  for (const column of wanted) {
    const names = [column.title, ...column.aliases].map(key);
    const index = titles.findIndex((title) => names.includes(title));
    if (index >= 0) positions.set(column.field, index);
  }
  for (const required of ['relation', 'fullName', 'mobile', 'parentNationalId'] as Field[]) {
    if (!positions.has(required)) {
      const title = COLUMNS.find((column) => column.field === required)?.title;
      throw new Error(`ستون «${title}» در فایل پیدا نشد؛ از فایل نمونه استفاده کنید`);
    }
  }

  const rows: ParentImportRow[] = [];
  data.slice(headerIndex + 1).forEach((cells, offset) => {
    const row: ParentImportRow = { line: headerIndex + offset + 2 };
    for (const [field, index] of positions) {
      const value = text(cells[index]);
      if (value) row[field] = value;
    }
    // Unfilled lines of the student list — and blank lines — are not mistakes.
    if (!row.fullName && !row.mobile && !row.parentNationalId) return;
    rows.push(row);
  });
  return rows;
}

export function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}
