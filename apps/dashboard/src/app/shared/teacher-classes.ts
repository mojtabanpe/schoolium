import { inject, Injectable } from '@angular/core';
import { AcademicsApi } from '../features/academics/academics-api';

/**
 * Which classes a teacher's class pickers offer. The API owns the rule
 * (`teacherClassIds`): homeroom teacher, a timetable cell or the curriculum. The
 * pickers used to filter on homeroom alone, so a subject teacher who is nobody's
 * homeroom teacher found «انتخاب کلاس» empty at roll-call.
 */
@Injectable({ providedIn: 'root' })
export class TeacherClassesService {
  private readonly academics = inject(AcademicsApi);

  /** `classes` narrowed to the caller's own; unchanged for anyone who is not a teacher. */
  async narrow<T extends { id: string }>(classes: T[], isTeacher: boolean): Promise<T[]> {
    if (!isTeacher) return classes;
    const mine = new Set((await this.academics.myClasses().catch(() => [])).map((row) => row.id));
    return classes.filter((item) => mine.has(item.id));
  }
}
