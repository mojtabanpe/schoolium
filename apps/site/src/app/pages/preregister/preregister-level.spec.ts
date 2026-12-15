import {
  gradeMatchesLevel,
  gradesForSchoolLevel,
  syncGradeWithLevel,
} from './preregister-level';

describe('preregister-level', () => {
  it('lists grades per school level', () => {
    expect(gradesForSchoolLevel('دبستان')).toContain('اول');
    expect(gradesForSchoolLevel('متوسطه دوم')).toEqual([
      'دهم',
      'یازدهم',
      'دوازدهم',
    ]);
  });

  it('rejects grade that does not match level', () => {
    expect(gradeMatchesLevel('دبستان', 'دهم')).toBe(false);
    expect(gradeMatchesLevel('متوسطه دوم', 'دهم')).toBe(true);
  });

  it('clears grade when level changes away from compatible grades', () => {
    expect(syncGradeWithLevel('دبستان', 'دهم')).toBe('');
    expect(syncGradeWithLevel('متوسطه دوم', 'دهم')).toBe('دهم');
  });
});
