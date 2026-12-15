export const GRADES_BY_LEVEL: Record<string, string[]> = {
  پیش‌دبستانی: ['پیش‌دبستانی'],
  دبستان: ['اول', 'دوم', 'سوم', 'چهارم', 'پنجم', 'ششم'],
  'متوسطه اول': ['هفتم', 'هشتم', 'نهم'],
  'متوسطه دوم': ['دهم', 'یازدهم', 'دوازدهم'],
  دبیرستان: ['دهم', 'یازدهم', 'دوازدهم'],
  هنرستان: ['دهم', 'یازدهم', 'دوازدهم'],
};

export function gradesForSchoolLevel(level: string): string[] {
  if (!level) return [];
  return GRADES_BY_LEVEL[level] ?? [];
}

export function gradeMatchesLevel(level: string, grade: string): boolean {
  if (!grade.trim()) return false;
  const allowed = gradesForSchoolLevel(level);
  if (allowed.length === 0) return grade.trim().length > 0;
  return allowed.includes(grade);
}

/** Clears grade when it is not valid for the newly selected level. */
export function syncGradeWithLevel(level: string, grade: string): string {
  const allowed = gradesForSchoolLevel(level);
  if (grade && allowed.length > 0 && !allowed.includes(grade)) return '';
  return grade;
}
