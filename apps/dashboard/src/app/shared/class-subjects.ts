import { inject, Injectable } from '@angular/core';
import type { Profile, Subject } from '@schoolium/models';
import { AcademicsApi, type ClassSubject } from '../features/academics/academics-api';

/**
 * What a class actually studies, for the forms that used to offer the school's whole
 * subject catalogue (P9-10).
 *
 * `scoped` is the part callers must not ignore. A class whose curriculum nobody has
 * filled in yet returns the full catalogue with `scoped: false`, and the screen says
 * so — narrowing a list to nothing would make it impossible to record a grade in a
 * school that has not reached «کلاس‌ها» yet, which is a worse failure than offering
 * too many subjects.
 */
@Injectable({ providedIn: 'root' })
export class ClassSubjectsService {
  private readonly academics = inject(AcademicsApi);
  /** One class's curriculum is read by three screens and changes rarely. */
  private readonly cache = new Map<string, Promise<ClassSubject[]>>();

  async rows(classId: string): Promise<ClassSubject[]> {
    if (!classId) return [];
    const cached = this.cache.get(classId);
    if (cached) return cached;

    const request = this.academics.curriculum(classId).catch(() => {
      // Let callers fall back for now and retry on the next read.
      if (this.cache.get(classId) === request) this.cache.delete(classId);
      return [];
    });
    this.cache.set(classId, request);
    return request;
  }

  /**
   * The subjects to offer for one class, and whether the list is really the class's.
   * `catalogue` is whatever the screen already loaded from `subjects`, so this costs
   * one request per class rather than a second copy of the catalogue.
   */
  async subjectsFor(
    classId: string,
    catalogue: Subject[],
  ): Promise<{ subjects: Subject[]; scoped: boolean }> {
    const rows = await this.rows(classId);
    if (!rows.length) return { subjects: catalogue, scoped: false };
    const byId = new Map(catalogue.map((subject) => [subject.id, subject]));
    const subjects = rows.map(
      (row) =>
        byId.get(row.subjectId) ?? {
          id: row.subjectId,
          // A subject removed from the catalogue but still on a curriculum keeps the
          // name recorded when it was filed, rather than showing a bare uuid.
          name: row.subjectName ?? row.subjectId,
          code: null,
        },
    );
    return { subjects, scoped: true };
  }

  /**
   * Union of subjects taught across several picked classes.
   * Unlike naively unioning `subjectsFor(...)`, a class with no curriculum yet
   * never floods a scoped class's list with the whole school catalogue; the full
   * catalogue is used only when *none* of the picked classes has a curriculum.
   */
  async scopedSubjectsForClasses(
    classIds: string[],
    catalogue: Subject[],
  ): Promise<{ subjects: Subject[]; scoped: boolean; hasScoped: boolean }> {
    if (!classIds.length) return { subjects: [], scoped: false, hasScoped: false };
    const lists = await Promise.all(classIds.map((id) => this.subjectsFor(id, catalogue)));
    const union = new Map<string, Subject>();
    for (const list of lists) {
      if (!list.scoped) continue;
      for (const subject of list.subjects) union.set(subject.id, subject);
    }
    const scoped = lists.every((list) => list.scoped);
    if (union.size > 0) {
      const subjects = [...union.values()].sort((a, b) => a.name.localeCompare(b.name, 'fa'));
      return { subjects, scoped, hasScoped: true };
    }
    const fallback = [...catalogue].sort((a, b) => a.name.localeCompare(b.name, 'fa'));
    return { subjects: fallback, scoped: false, hasScoped: false };
  }

  /**
   * P13-4 / P13-5. The subjects to offer for several classes at once, narrowed to one
   * teacher's own when `teacherId` is given.
   *
   * Three flags, because a narrowed list that silently came out of a fallback is how
   * a form ends up refusing work the school can do:
   * - `scoped`  — every picked class really has a curriculum. False means at least one
   *   contributed the whole catalogue, exactly as `subjectsFor` does.
   * - `mine`    — every picked class's list is the subjects this teacher is down to
   *   teach. False means a class names none of them, so its whole curriculum stands in
   *   rather than an empty picker.
   * - `shared`  — the classes have subjects in common. With none, the union is offered
   *   instead of nothing, and the screen says the list is not shared by all of them.
   */
  async subjectsForClasses(
    classIds: string[],
    catalogue: Subject[],
    options: { teacherId?: string | null } = {},
  ): Promise<{ subjects: Subject[]; scoped: boolean; mine: boolean; shared: boolean }> {
    if (!classIds.length) return { subjects: catalogue, scoped: false, mine: false, shared: true };

    const byId = new Map(catalogue.map((subject) => [subject.id, subject]));
    const named = (row: ClassSubject): Subject =>
      byId.get(row.subjectId) ?? { id: row.subjectId, name: row.subjectName ?? row.subjectId, code: null };

    let scoped = true;
    let mine = !!options.teacherId;
    const perClass: Subject[][] = [];
    for (const classId of classIds) {
      const rows = await this.rows(classId);
      if (!rows.length) {
        scoped = false;
        mine = false;
        perClass.push(catalogue);
        continue;
      }
      const ofTeacher = options.teacherId
        ? rows.filter((row) => row.teacherId === options.teacherId)
        : [];
      if (options.teacherId && !ofTeacher.length) mine = false;
      perClass.push((ofTeacher.length ? ofTeacher : rows).map(named));
    }

    const union = new Map<string, Subject>();
    for (const list of perClass) for (const subject of list) union.set(subject.id, subject);
    const shared = [...union.values()].filter((subject) =>
      perClass.every((list) => list.some((item) => item.id === subject.id)),
    );
    return shared.length
      ? { subjects: shared, scoped, mine, shared: true }
      : { subjects: [...union.values()], scoped, mine, shared: false };
  }

  /** The teacher a class's curriculum names for one subject, if it names one. */
  async teacherFor(classId: string, subjectId: string): Promise<string | null> {
    const row = (await this.rows(classId)).find((item) => item.subjectId === subjectId);
    return row?.teacherId ?? null;
  }

  /**
   * The teachers assigned on the curricula of the picked classes (plus any homeroom
   * teacher for classes that already have curriculum teachers). Falls back to the full
   * teacher list whenever a picked class has no curriculum teachers yet, so a school
   * without teacher assignments is never stuck with an empty picker.
   */
  async teachersForClasses(
    classIds: string[],
    catalogue: Profile[],
    homeroomByClassId: ReadonlyMap<string, string | null> = new Map(),
  ): Promise<{ teachers: Profile[]; scoped: boolean }> {
    if (!classIds.length) return { teachers: catalogue, scoped: false };

    const byId = new Map(catalogue.map((teacher) => [teacher.id, teacher]));
    const picked = new Map<string, Profile>();
    const allRows = await Promise.all(classIds.map((id) => this.rows(id)));

    for (let i = 0; i < classIds.length; i++) {
      const classId = classIds[i];
      const rows = allRows[i];
      let classHasCurriculumTeacher = false;

      for (const row of rows) {
        if (!row.teacherId) continue;
        classHasCurriculumTeacher = true;
        if (picked.has(row.teacherId)) continue;
        const found = byId.get(row.teacherId);
        if (found) {
          picked.set(found.id, found);
        } else if (row.teacher) {
          picked.set(row.teacher.id, {
            id: row.teacher.id,
            full_name: row.teacher.fullName,
            username: null,
            phone: null,
            avatar_url: null,
            class_id: null,
            role: 'teacher',
            is_active: true,
            created_at: '',
          });
        }
      }

      if (!classHasCurriculumTeacher) {
        return { teachers: catalogue, scoped: false };
      }

      const homeroomId = homeroomByClassId.get(classId) ?? null;
      if (homeroomId && !picked.has(homeroomId)) {
        const found = byId.get(homeroomId);
        if (found) picked.set(found.id, found);
      }
    }

    const teachers = [...picked.values()].sort((a, b) =>
      a.full_name.localeCompare(b.full_name, 'fa'),
    );
    return { teachers, scoped: true };
  }

  /** Called after «کلاس‌ها» edits a curriculum, so the next form sees the change. */
  forget(classId?: string): void {
    if (classId) this.cache.delete(classId);
    else this.cache.clear();
  }
}
