import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { HlmButton } from '@schoolium/button';
import { HlmInput } from '@schoolium/input';
import { HlmLabel } from '@schoolium/label';
import { AppIcon } from '@schoolium/ui';
import type { Class, Subject } from '@schoolium/models';
import { AuthService } from '../../core/services/auth';
import { DatabaseService } from '../../core/services/database.service';
import { ClassSubjectsService } from '../../shared/class-subjects';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import type {
  CourseMaterial,
  MaterialAttachment,
  MaterialAudience,
} from './materials-api';
import { MaterialsApi } from './materials-api';

const MAX_FILE_BYTES = 100 * 1024 * 1024;

/** The folder of materials filed under no subject. */
const NO_SUBJECT = 'none';

export interface SubjectFolder {
  key: string;
  name: string;
  materials: number;
  files: number;
}

/**
 * P14-1. The kinds of file a chapter holds, in the order its sections are shown. A
 * chapter is one material, and its درسنامه and sample questions sit side by side in
 * it — before, each was filed as a material of its own, a folder beside the chapters.
 */
export const FILE_KINDS = [
  { label: 'درسنامه', title: 'درسنامه' },
  { label: 'نمونه سوال', title: 'نمونه سوالات' },
] as const;
const OTHER_TITLE = 'سایر فایل‌ها';

export interface FileSection {
  label: string | null;
  title: string;
  files: MaterialAttachment[];
}

const AUDIENCE_LABELS: Record<MaterialAudience, string> = {
  PUBLIC: 'مخزن عمومی',
  CLASS: 'کلاس‌های مشخص',
  STAFF: 'فقط کادر مدرسه',
};

/**
 * P9-5. «مخزن درسی» — the school's document repository.
 *
 * One screen for both sides of it, because they are the same shelf seen from different
 * heights: an admin with `manage_materials` (teachers no longer hold it) gets the upload form and the
 * edit and delete buttons, and everyone else gets the files they are allowed to read.
 * The API decides which rows come back — this screen never filters for privacy.
 */
@Component({
  selector: 'gam-materials',
  imports: [FormsModule, HlmInput, HlmButton, HlmLabel, SkeletonRows, AppIcon],
  templateUrl: './materials.html',
})
export class Materials implements OnInit {
  private readonly api = inject(MaterialsApi);
  private readonly database = inject(DatabaseService);
  private readonly auth = inject(AuthService);
  private readonly classSubjects = inject(ClassSubjectsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly audienceLabels = AUDIENCE_LABELS;
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<CourseMaterial[]>([]);
  protected readonly subjects = signal<Subject[]>([]);
  protected readonly classes = signal<Class[]>([]);
  /** P9-10. Filing a class's material offers that class's own subjects. */
  protected readonly formSubjects = signal<Subject[]>([]);

  protected readonly showModal = signal(false);
  protected readonly saving = signal(false);
  protected readonly modalError = signal<string | null>(null);
  protected readonly editingId = signal<string | null>(null);
  protected readonly deleting = signal<CourseMaterial | null>(null);

  protected readonly searchTerm = signal('');
  /**
   * P12-6. The class whose shelf is on screen, '' for all of them. Offered to whoever
   * sees the whole repository — the office and the staff — because their question is
   * "what does 10-A have", not "what is there". A family has no use for it: they only
   * ever get their own class back from the API.
   */
  protected readonly classFilter = signal('');
  /**
   * P13-2. The empty folders to keep showing while a class is picked: that class's own
   * curriculum, so a first file can still be filed straight into one. Null while no
   * class is picked, when the whole catalogue stands in.
   *
   * Without this the filter looked broken. A manager's shelf seeds a folder for every
   * subject in the school (below), so picking a class changed the counts inside the
   * folders and nothing else — the same wall of subjects stayed on screen.
   */
  protected readonly filterSubjects = signal<Subject[] | null>(null);
  /**
   * The open folder, kept in `?subject=` so the browser's back button leaves it and a
   * folder's link can be shared. Null is the shelf of folders.
   */
  protected readonly openKey = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('subject'))),
    { initialValue: this.route.snapshot.queryParamMap.get('subject') },
  );
  /**
   * The open material inside that folder, kept in `?material=` for the same reasons.
   * A subject holds more than one kind of document — a jozveh, the school's sample
   * questions, a teacher's own ones — so each material is a shelf of its own rather
   * than one long list of every file filed under the subject.
   */
  protected readonly openMaterialKey = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('material'))),
    { initialValue: this.route.snapshot.queryParamMap.get('material') },
  );
  protected mForm: {
    title: string;
    description: string;
    subjectId: string;
    classIds: string[];
    audience: MaterialAudience;
  } = {
    title: '',
    description: '',
    subjectId: '',
    classIds: [],
    audience: 'PUBLIC',
  };
  protected readonly fileKinds = FILE_KINDS;
  /** P14-1. One picked file per kind in the form: a chapter's درسنامه and its questions. */
  private pickedFiles = new Map<string, File>();
  protected readonly pickedNames = signal<Record<string, string>>({});

  /** P14-1. The file being moved to another chapter or relabelled, and the choices made. */
  protected readonly moving = signal<MaterialAttachment | null>(null);
  protected moveForm = { targetId: '', label: '', deleteSource: false };

  protected readonly canManage = computed(() =>
    this.auth.hasPermission('manage_materials'),
  );

  /**
   * P14-5. Subjects a manager took off the shelf because they have no use for a
   * repository. Only their *empty* folder goes: a subject that holds files still shows.
   */
  protected readonly hiddenSubjectIds = signal<Set<string>>(new Set());
  protected readonly hidingFolder = signal<SubjectFolder | null>(null);
  protected readonly showHiddenList = signal(false);
  protected readonly hiddenSubjects = computed(() =>
    this.subjects()
      .filter((subject) => this.hiddenSubjectIds().has(subject.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'fa')),
  );

  /**
   * One folder per subject. A reader sees the subjects that hold something; a manager
   * also sees the empty ones, so a first file can be filed straight into its folder.
   */
  /** The repository narrowed to the chosen class; everything else reads from here. */
  protected readonly scoped = computed(() => {
    const classId = this.classFilter();
    if (!classId) return this.items();
    // A public material belongs to every class, so it stays on each class's shelf.
    return this.items().filter(
      (item) => item.audience !== 'CLASS' || item.classIds.includes(classId),
    );
  });

  protected readonly folders = computed<SubjectFolder[]>(() => {
    const byKey = new Map<string, SubjectFolder>();
    if (this.canManage()) {
      const hidden = this.hiddenSubjectIds();
      for (const subject of this.filterSubjects() ?? this.subjects()) {
        if (hidden.has(subject.id)) continue;
        byKey.set(subject.id, {
          key: subject.id,
          name: subject.name,
          materials: 0,
          files: 0,
        });
      }
    }
    for (const item of this.scoped()) {
      const key = item.subjectId ?? NO_SUBJECT;
      const folder = byKey.get(key) ?? {
        key,
        name: item.subjectId ? (item.subjectName ?? 'درس') : 'بدون درس',
        materials: 0,
        files: 0,
      };
      folder.materials += 1;
      folder.files += item.attachments.length;
      byKey.set(key, folder);
    }
    return [...byKey.values()].sort((a, b) => {
      if (a.key === NO_SUBJECT) return 1;
      if (b.key === NO_SUBJECT) return -1;
      return a.name.localeCompare(b.name, 'fa');
    });
  });

  protected readonly openFolder = computed(() => {
    const key = this.openKey();
    if (!key) return null;
    return (
      this.folders().find((folder) => folder.key === key) ?? {
        key,
        name: key === NO_SUBJECT ? 'بدون درس' : 'درس',
        materials: 0,
        files: 0,
      }
    );
  });

  /** On the shelf, the search narrows the folders: by name, or by a title inside. */
  protected readonly visibleFolders = computed(() => {
    const term = this.searchTerm().trim().toLowerCase();
    if (!term) return this.folders();
    return this.folders().filter(
      (folder) =>
        folder.name.toLowerCase().includes(term) ||
        this.scoped().some(
          (item) =>
            (item.subjectId ?? NO_SUBJECT) === folder.key &&
            this.matches(item, term),
        ),
    );
  });

  /** Inside a folder, its materials, narrowed by the search. */
  protected readonly filtered = computed(() => {
    const key = this.openKey();
    const term = this.searchTerm().trim().toLowerCase();
    return this.scoped().filter(
      (item) =>
        (item.subjectId ?? NO_SUBJECT) === key &&
        (!term || this.matches(item, term)),
    );
  });

  /** The one material whose files are on screen, or null while its folder is open. */
  protected readonly openMaterial = computed(() => {
    const id = this.openMaterialKey();
    if (!id) return null;
    return this.items().find((item) => item.id === id) ?? null;
  });

  /** P14-1. The open chapter's files, one section per kind, the empty kinds included. */
  protected fileSections(item: CourseMaterial): FileSection[] {
    const files = this.visibleFiles(item);
    const known = new Set<string>(FILE_KINDS.map((kind) => kind.label));
    const sections: FileSection[] = FILE_KINDS.map((kind) => ({
      label: kind.label,
      title: kind.title,
      files: files.filter((file) => file.label === kind.label),
    }));
    const other = files.filter((file) => !file.label || !known.has(file.label));
    if (other.length)
      sections.push({ label: null, title: OTHER_TITLE, files: other });
    return sections;
  }

  /** «۱ درسنامه · ۲ نمونه سوال» on a chapter's card. */
  protected kindSummary(item: CourseMaterial): string {
    if (!item.attachments.length) return 'خالی';
    const parts: string[] = [];
    let counted = 0;
    for (const kind of FILE_KINDS) {
      const count = item.attachments.filter(
        (file) => file.label === kind.label,
      ).length;
      counted += count;
      if (count) parts.push(`${count} ${kind.label}`);
    }
    const rest = item.attachments.length - counted;
    if (rest) parts.push(parts.length ? `${rest} فایل دیگر` : `${rest} فایل`);
    return parts.join(' · ');
  }

  /** The chapters a file can move to: the other materials of the same subject. */
  protected moveTargets(): CourseMaterial[] {
    const file = this.moving();
    const source = this.items().find((item) =>
      item.attachments.some((a) => a.id === file?.id),
    );
    if (!source) return [];
    return this.items()
      .filter(
        (item) => item.id !== source.id && item.subjectId === source.subjectId,
      )
      .sort((a, b) => a.title.localeCompare(b.title, 'fa', { numeric: true }));
  }

  /** The material the moving file sits in. */
  protected moveSource(): CourseMaterial | null {
    const file = this.moving();
    return (
      this.items().find((item) =>
        item.attachments.some((a) => a.id === file?.id),
      ) ?? null
    );
  }

  protected startMove(file: MaterialAttachment) {
    const source = this.items().find((item) =>
      item.attachments.some((a) => a.id === file.id),
    );
    // A file filed before kinds existed: guess its kind from the folder it was filed as,
    // which is how «درسنامه درس ۱» came to be a material of its own.
    const guess =
      file.label ??
      FILE_KINDS.find(
        (kind) =>
          source?.title.includes(kind.label) ||
          file.fileName.includes(kind.label),
      )?.label ??
      '';
    this.moveForm = { targetId: '', label: guess, deleteSource: false };
    this.modalError.set(null);
    this.moving.set(file);
  }

  /**
   * Moving the last file out of a material leaves an empty folder behind; the form
   * offers to delete it in the same step, since that folder is usually the mis-filed
   * «درسنامه …» the move is tidying away.
   */
  protected async doMove() {
    const file = this.moving();
    if (!file) return;
    const source = this.moveSource();
    const target = this.moveForm.targetId;
    this.saving.set(true);
    this.modalError.set(null);
    try {
      await this.api.updateFile(file.id, {
        label: this.moveForm.label || null,
        ...(target ? { ownerId: target } : {}),
      });
      if (
        target &&
        source &&
        this.moveForm.deleteSource &&
        source.attachments.length === 1
      ) {
        await this.api.remove(source.id);
        if (this.openMaterialKey() === source.id) this.enterMaterial(target);
      }
      this.moving.set(null);
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(
        e instanceof Error ? e.message : 'انتقال فایل ناموفق بود',
      );
    } finally {
      this.saving.set(false);
    }
  }

  /** P14-1. Add a file of one kind straight into the open chapter, no form. */
  protected async addFile(
    item: CourseMaterial,
    label: string | null,
    event: Event,
  ) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      this.error.set('حجم فایل باید کمتر از ۱۰۰ مگابایت باشد');
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    try {
      await this.api.upload(item.id, file, label);
      await this.load();
    } catch (e: unknown) {
      this.error.set(
        e instanceof Error ? e.message : 'بارگذاری فایل ناموفق بود',
      );
    } finally {
      this.saving.set(false);
    }
  }

  /** Inside an open material, the search narrows its files by name. */
  protected visibleFiles(item: CourseMaterial): MaterialAttachment[] {
    const term = this.searchTerm().trim().toLowerCase();
    if (!term) return item.attachments;
    return item.attachments.filter((file) =>
      file.fileName.toLowerCase().includes(term),
    );
  }

  private matches(item: CourseMaterial, term: string): boolean {
    return (
      item.title.toLowerCase().includes(term) ||
      (item.description ?? '').toLowerCase().includes(term) ||
      item.attachments.some((file) =>
        file.fileName.toLowerCase().includes(term),
      )
    );
  }

  /**
   * Picking a class also leaves whatever folder is open: the open one may hold nothing
   * of this class, and a shelf that is suddenly empty reads as a broken filter.
   */
  protected async pickClassFilter(classId: string) {
    this.classFilter.set(classId);
    if (this.openKey()) this.leaveFolder();
    if (!classId) {
      this.filterSubjects.set(null);
      return;
    }
    const rows = await this.classSubjects.rows(classId);
    // Another class may have been picked while the curriculum loaded.
    if (this.classFilter() !== classId) return;
    const byId = new Map(
      this.subjects().map((subject) => [subject.id, subject]),
    );
    this.filterSubjects.set(
      rows.map(
        (row) =>
          byId.get(row.subjectId) ?? {
            id: row.subjectId,
            name: row.subjectName ?? row.subjectId,
            code: null,
          },
      ),
    );
  }

  protected enterFolder(key: string) {
    this.searchTerm.set('');
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { subject: key },
    });
  }

  protected leaveFolder() {
    this.searchTerm.set('');
    void this.router.navigate([], { relativeTo: this.route, queryParams: {} });
  }

  protected enterMaterial(id: string) {
    this.searchTerm.set('');
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { subject: this.openKey(), material: id },
    });
  }

  /** Back to the subject's shelf of materials, keeping the folder open. */
  protected leaveMaterial() {
    this.searchTerm.set('');
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { subject: this.openKey() },
    });
  }

  async ngOnInit() {
    await this.load();
  }

  private async load() {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.items.set(await this.api.list());
      // Reference data for the upload form and the class names on each card; students
      // and parents are refused it by the data gateway, so only staff ask for it.
      if (this.canManage() || this.auth.isTeacher() || this.auth.isStaff()) {
        await this.loadReferenceData();
      }
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'دریافت مخزن ناموفق بود');
    } finally {
      this.loading.set(false);
    }
  }

  protected async hideFolder() {
    const folder = this.hidingFolder();
    if (!folder) return;
    this.saving.set(true);
    try {
      await this.api.setSubjectHidden(folder.key, true);
      this.hiddenSubjectIds.update((ids) => new Set(ids).add(folder.key));
      this.hidingFolder.set(null);
    } catch (e: unknown) {
      this.error.set(
        e instanceof Error ? e.message : 'حذف درس از مخزن ناموفق بود',
      );
      this.hidingFolder.set(null);
    } finally {
      this.saving.set(false);
    }
  }

  protected async restoreSubject(subjectId: string) {
    this.saving.set(true);
    try {
      await this.api.setSubjectHidden(subjectId, false);
      this.hiddenSubjectIds.update((ids) => {
        const next = new Set(ids);
        next.delete(subjectId);
        return next;
      });
      if (!this.hiddenSubjects().length) this.showHiddenList.set(false);
    } catch (e: unknown) {
      this.error.set(
        e instanceof Error ? e.message : 'بازگرداندن درس ناموفق بود',
      );
    } finally {
      this.saving.set(false);
    }
  }

  private async loadReferenceData() {
    const [subjects, classes] = await Promise.all([
      this.database.client.from('subjects').select('*').order('name'),
      this.database.client.from('classes').select('*').order('name'),
    ]);
    this.subjects.set((subjects.data ?? []) as Subject[]);
    if (this.canManage())
      this.hiddenSubjectIds.set(new Set(await this.api.hiddenSubjects()));
    this.classes.set((classes.data ?? []) as Class[]);
  }

  protected classNames(classIds: string[]): string {
    if (!classIds.length) return '—';
    return classIds
      .map((id) => this.classes().find((item) => item.id === id)?.name ?? id)
      .join('، ');
  }

  protected fileSize(bytes: number | null): string {
    if (!bytes) return '';
    const megabytes = bytes / (1024 * 1024);
    return megabytes >= 1
      ? `${megabytes.toFixed(1)} مگابایت`
      : `${Math.max(1, Math.round(bytes / 1024))} کیلوبایت`;
  }

  protected async openFile(attachment: MaterialAttachment) {
    try {
      await this.api.openFile(attachment);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'دریافت فایل ناموفق بود');
    }
  }

  protected openModal() {
    this.editingId.set(null);
    this.formSubjects.set(this.subjects());
    // Filed from inside a folder, the new material belongs to that subject.
    const key = this.openKey();
    const subjectId = key && key !== NO_SUBJECT ? key : '';
    this.mForm = {
      title: '',
      description: '',
      subjectId,
      classIds: [],
      audience: 'PUBLIC',
    };
    this.clearPick();
    this.modalError.set(null);
    this.showModal.set(true);
  }

  /**
   * P10-20. A material may go to several classes. With exactly one ticked, the subject
   * list narrows to that class's curriculum (P9-10); with several, every subject is
   * offered, since no one curriculum covers them all.
   */
  protected async toggleFormClass(classId: string) {
    const ids = this.mForm.classIds.includes(classId)
      ? this.mForm.classIds.filter((id) => id !== classId)
      : [...this.mForm.classIds, classId];
    this.mForm.classIds = ids;
    if (ids.length !== 1) {
      this.formSubjects.set(this.subjects());
      return;
    }
    const { subjects } = await this.classSubjects.subjectsFor(
      ids[0],
      this.subjects(),
    );
    // Another box may have been ticked while the curriculum loaded.
    if (this.mForm.classIds.length !== 1 || this.mForm.classIds[0] !== ids[0])
      return;
    this.formSubjects.set(subjects);
    if (
      this.mForm.subjectId &&
      !subjects.some((item) => item.id === this.mForm.subjectId)
    ) {
      this.mForm.subjectId = '';
    }
  }

  protected editMaterial(item: CourseMaterial) {
    this.editingId.set(item.id);
    this.formSubjects.set(this.subjects());
    this.mForm = {
      title: item.title,
      description: item.description ?? '',
      subjectId: item.subjectId ?? '',
      classIds: [...item.classIds],
      audience: item.audience,
    };
    this.clearPick();
    this.modalError.set(null);
    this.showModal.set(true);
  }

  protected closeModal() {
    this.clearPick();
    this.showModal.set(false);
  }

  protected onFilePicked(label: string, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      this.modalError.set('حجم فایل باید کمتر از ۱۰۰ مگابایت باشد');
      input.value = '';
      return;
    }
    this.modalError.set(null);
    this.pickedFiles.set(label, file);
    this.pickedNames.update((names) => ({ ...names, [label]: file.name }));
  }

  protected confirmDelete(item: CourseMaterial) {
    this.deleting.set(item);
  }

  protected async doDelete() {
    const item = this.deleting();
    if (!item) return;
    this.saving.set(true);
    try {
      await this.api.remove(item.id);
      this.deleting.set(null);
      // Deleted from inside its own folder, there is nothing left to stand in.
      if (this.openMaterialKey() === item.id) this.leaveMaterial();
      await this.load();
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'حذف ناموفق بود');
    } finally {
      this.saving.set(false);
    }
  }

  protected async removeFile(attachment: MaterialAttachment) {
    this.saving.set(true);
    try {
      await this.api.removeFile(attachment.id);
      await this.load();
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'حذف فایل ناموفق بود');
    } finally {
      this.saving.set(false);
    }
  }

  /**
   * The row is written first and the file attached to it second, because P0-3 keys an
   * attachment on its owner's id — there is nothing to attach to until the material
   * exists. A failed upload therefore leaves an empty material rather than losing the
   * file silently, and the message says so.
   */
  protected async save() {
    this.saving.set(true);
    this.modalError.set(null);
    try {
      if (!this.mForm.title.trim()) throw new Error('عنوان الزامی است');
      if (this.mForm.audience === 'CLASS' && !this.mForm.classIds.length) {
        throw new Error('برای مخزن کلاسی، دست‌کم یک کلاس را انتخاب کنید');
      }

      const body = {
        title: this.mForm.title.trim(),
        description: this.mForm.description.trim() || undefined,
        subjectId: this.mForm.subjectId || undefined,
        classIds: this.mForm.audience === 'CLASS' ? this.mForm.classIds : [],
        audience: this.mForm.audience,
      };
      const id = this.editingId();
      const saved = id
        ? await this.api.update(id, body)
        : await this.api.create(body);

      if (this.pickedFiles.size) {
        try {
          for (const [label, file] of this.pickedFiles) {
            await this.api.upload(saved.id, file, label);
          }
        } catch (uploadError: unknown) {
          await this.load();
          throw new Error(
            `${uploadError instanceof Error ? uploadError.message : 'بارگذاری فایل ناموفق بود'} — مطلب ذخیره شد، فایل‌های جاافتاده را از داخل پوشه اضافه کنید`,
          );
        }
      }

      this.showModal.set(false);
      this.clearPick();
      await this.load();
    } catch (e: unknown) {
      this.modalError.set(e instanceof Error ? e.message : 'خطا در ذخیره‌سازی');
    } finally {
      this.saving.set(false);
    }
  }

  private clearPick() {
    this.pickedFiles = new Map();
    this.pickedNames.set({});
  }
}
