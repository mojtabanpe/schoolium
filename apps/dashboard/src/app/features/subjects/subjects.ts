import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import type { Class, Subject } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { AcademicsApi } from '../academics/academics-api';

/**
 * P9-2. Subjects — «دروس».
 *
 * `subjects` was referenced by grades, exams, the weekly timetable and now the
 * material repository, but there was no screen that could create one: the rows came in
 * with the original data import, so adding a subject meant an INSERT by hand. This is
 * that screen, behind `manage_classes` like the rest of the timetable's reference data.
 *
 * A subject in use is not deleted from underneath the rows that name it — the delete
 * checks for references first and says where they are.
 *
 * P9-11. There is no teacher field here, and there should not be one: a subject is
 * school-wide, and who teaches it differs per class — ریاضی in 10-A and in 10-B are
 * usually two different people. The teacher is chosen per class on «کلاس‌ها». What this
 * screen does show, read-only, is where each subject is taught and by whom, so the
 * absence of the field is an answer rather than a gap.
 */
@Component({
  selector: 'gam-subjects',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows],
  templateUrl: './subjects.html',
})
export class Subjects implements OnInit {
  private readonly database = inject(DatabaseService);
  private readonly academics = inject(AcademicsApi);

  protected readonly loading = signal(true);
  protected readonly items = signal<Subject[]>([]);
  protected readonly filtered = signal<Subject[]>([]);
  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<Subject | null>(null);
  protected readonly deleteError = signal<string | null>(null);
  /** subjectId → the classes that teach it, with the teacher each has assigned. */
  protected readonly taughtIn = signal<Record<string, { className: string; teacherName: string | null }[]>>({});

  protected searchTerm = '';
  protected mForm = { name: '', code: '' };

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    const { data } = await this.database.client
      .from('subjects')
      .select('*')
      .order('name', { ascending: true });
    this.items.set((data ?? []) as Subject[]);
    this.filter();
    this.loading.set(false);
    await this.loadTaughtIn();
  }

  /**
   * Where each subject is taught. Loaded after the table is on screen and failing
   * soft: this is context, and a subject list that will not render because one extra
   * query failed is worse than a column that is briefly empty.
   */
  private async loadTaughtIn() {
    try {
      const [classes, curriculum] = await Promise.all([
        this.database.client.from('classes').select('*'),
        this.academics.curriculum(),
      ]);
      const names = new Map(
        ((classes.data ?? []) as Class[]).map((item) => [item.id, item.name]),
      );
      const grouped: Record<string, { className: string; teacherName: string | null }[]> = {};
      for (const row of curriculum) {
        (grouped[row.subjectId] ??= []).push({
          className: names.get(row.classId) ?? row.classId,
          teacherName: row.teacher?.fullName ?? null,
        });
      }
      for (const list of Object.values(grouped)) {
        list.sort((a, b) => a.className.localeCompare(b.className, 'fa'));
      }
      this.taughtIn.set(grouped);
    } catch {
      this.taughtIn.set({});
    }
  }

  protected filter() {
    const term = this.searchTerm.trim().toLowerCase();
    this.filtered.set(
      this.items().filter(
        (subject) =>
          subject.name.toLowerCase().includes(term) ||
          (subject.code ?? '').toLowerCase().includes(term),
      ),
    );
  }

  protected openModal() {
    this.editingId.set(null);
    this.mForm = { name: '', code: '' };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected editSubject(subject: Subject) {
    this.editingId.set(subject.id);
    this.mForm = { name: subject.name, code: subject.code ?? '' };
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() {
    this.showModal.set(false);
  }

  protected confirmDelete(subject: Subject) {
    this.deleteError.set(null);
    this.deleting.set(subject);
  }

  /**
   * Deleting a subject that a class's curriculum, a timetable slot, an exam or a mark
   * points at would leave those rows naming nothing, so the references are counted
   * first — server-side, by `GET /academics/subjects/:id/usage`, because half of them
   * live in tables this screen cannot read directly — and the delete is refused with
   * the count rather than silently breaking a report.
   */
  protected async doDelete() {
    const subject = this.deleting();
    if (!subject) return;
    this.saving.set(true);
    this.deleteError.set(null);
    try {
      const usage = await this.academics.subjectUsage(subject.id);
      if (usage.total) {
        const where = [
          usage.curriculum ? `${usage.curriculum} کلاس` : '',
          usage.schedule ? `${usage.schedule} خانهٔ برنامهٔ هفتگی` : '',
          usage.exams ? `${usage.exams} آزمون` : '',
          usage.records ? `${usage.records} نمره یا تکلیف` : '',
        ].filter(Boolean);
        this.deleteError.set(
          `این درس در ${where.join('، ')} استفاده شده و حذف نمی‌شود. نام آن را می‌توانید ویرایش کنید.`,
        );
        return;
      }
      await this.database.client.from('subjects').delete().eq('id', subject.id);
      this.deleting.set(null);
      await this.load();
    } catch (e: unknown) {
      this.deleteError.set(e instanceof Error ? e.message : 'حذف درس ناموفق بود');
    } finally {
      this.saving.set(false);
    }
  }

  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      const name = this.mForm.name.trim();
      if (!name) throw new Error('نام درس الزامی است');
      const code = this.mForm.code.trim() || null;
      const id = this.editingId();
      // Two subjects may share a name — «فیزیک ۱» of the math track and of the science
      // track are different subjects with different teachers and work. The code is what
      // tells them apart in every list, so a repeated name needs a code of its own.
      const sameName = this.items().filter((subject) => subject.id !== id && subject.name.trim() === name);
      if (sameName.length && !code) {
        throw new Error('درسی با همین نام وجود دارد؛ برای تشخیص این دو، یک کد درس (مثلاً «ریاضی» یا «تجربی») وارد کنید');
      }
      if (sameName.some((subject) => (subject.code ?? '').trim() === code)) {
        throw new Error('درسی با همین نام و همین کد از قبل ثبت شده است');
      }

      const { error } = id
        ? await this.database.client.from('subjects').update({ name, code }).eq('id', id)
        : await this.database.client.from('subjects').insert({ name, code });
      if (error) throw error;

      this.showModal.set(false);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا در ذخیره‌سازی');
    } finally {
      this.saving.set(false);
    }
  }
}
