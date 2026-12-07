/** Everything phase 4 reads, loaded once per request. */
export interface ClassRecord {
  id: string;
  name: string;
  teacherId: string | null;
}

export interface SubjectRecord {
  id: string;
  name: string;
}

export interface GradeRecord {
  studentId: string;
  subjectId: string;
  classId: string;
  score: number;
}

/** A single marked result, normalised to a percentage so exams, assignments and term
 * grades can sit in one ranking despite their different ceilings. */
export interface Result {
  studentId: string;
  classId: string | null;
  subjectId: string | null;
  teacherId: string | null;
  percent: number;
  at: Date | null;
  source: 'grade' | 'exam' | 'assignment';
}

export interface RiskFactors {
  absenceRate: number;
  monthlyAbsences: number;
  gradeTrend: number;
  recentAverage: number | null;
  assignmentCompletion: number;
  behaviorFlags: number;
}
