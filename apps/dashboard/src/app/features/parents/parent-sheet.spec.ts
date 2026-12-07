import { credentialsSheets, parseParentSheet, studentListSheets } from './parent-sheet';

describe('parent national-id spreadsheets', () => {
  it('reads the school’s older username column as the parent national id', () => {
    expect(parseParentSheet([
      ['نام و نام خانوادگی دانش آموز', 'کد ملی دانش آموز', 'نام و نام خانوادگی ولی', 'نسبت', 'نام کاربری', 'موبایل ولی', 'رمز عبور'],
      ['دانش‌آموز نمونه', 12345678, 'ولی نمونه', 'مادر', '0098765432', '09120000001', 'old-password'],
    ])).toEqual([{
      line: 2, studentNationalId: '12345678', fullName: 'ولی نمونه', relation: 'مادر',
      parentNationalId: '0098765432', mobile: '09120000001',
    }]);
  });

  it('reads the generated template and skips unfilled parent rows', () => {
    const [sheet] = studentListSheets(['0012345678']);
    expect(parseParentSheet(sheet.data)).toEqual([]);
    sheet.data[1][2] = 'ولی نمونه';
    sheet.data[1][3] = '09120000001';
    sheet.data[1][5] = '0098765432';
    expect(parseParentSheet(sheet.data)[0]).toMatchObject({ parentNationalId: '0098765432', studentNationalId: '0012345678' });
  });

  it('requires the parent national-id column instead of silently importing mobile logins', () => {
    expect(() => parseParentSheet([
      ['کد ملی دانش‌آموز', 'نسبت', 'نام ولی', 'موبایل'],
    ])).toThrow('کد ملی ولی');
  });

  it('exports the actual login identifier, including a leading zero', () => {
    const [sheet] = credentialsSheets([{ line: 2, outcome: 'create', fullName: 'ولی نمونه', mobile: '09120000001', username: '0098765432', password: '0098765432' }]);
    expect(sheet.data[1][1]).toMatchObject({ value: '0098765432', type: String });
    expect(sheet.data[1][2]).toMatchObject({ value: '0098765432', type: String });
  });
});
