import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AttachmentOwnerType,
  MaterialAudience,
  Role,
} from '../../generated/prisma/enums';
import { AttachmentsService } from '../attachments/attachments.service';
import type { AttachmentAccess } from '../attachments/attachments.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import type { MaterialDto, UpdateMaterialDto } from './materials.dto';

/** Uploading and editing. Reading needs nothing beyond being signed in. */
export const MATERIALS_PERMISSION = 'manage_materials';

@Injectable()
export class MaterialsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly attachments: AttachmentsService,
  ) {}

  /**
   * Who sees every shelf of the repository: the office. A teacher does not — P12-5
   * narrowed them to their own subjects, because a repository that opens onto every
   * lesson of the school is not the shelf a teacher came for.
   */
  private seesEverything(actor: AuthenticatedUser): boolean {
    return (
      actor.role === Role.SUPER_ADMIN ||
      actor.role === Role.ADMIN ||
      // Staff are not tied to one class, so «هر کلاسی» is the whole repository.
      actor.role === Role.STAFF
    );
  }

  /** Staff read the repository by subject or by class rather than by their own class. */
  private isStaff(actor: AuthenticatedUser): boolean {
    return this.seesEverything(actor) || actor.role === Role.TEACHER;
  }

  /** Staff hold the whole shelf; only a teacher's slice is narrowed. */

  /**
   * The subjects a teacher stands in front of, from the class curriculum (P9-9) — the
   * same record `teachingPairs` reads, which is the one place that says who teaches
   * what.
   */
  private async taughtSubjectIds(teacherId: string): Promise<string[]> {
    const rows = await this.prisma.classSubject.findMany({
      where: { teacherId },
      select: { subjectId: true },
      distinct: ['subjectId'],
    });
    return rows.map((row) => row.subjectId);
  }

  /**
   * A teacher's slice of the repository: the subjects they teach, plus whatever they
   * filed themselves — a material with no subject is otherwise lost to its own author.
   */
  private async teacherWhere(actor: AuthenticatedUser) {
    return {
      OR: [
        { subjectId: { in: await this.taughtSubjectIds(actor.id) } },
        { uploadedById: actor.id },
      ],
    };
  }

  private canWrite(actor: AuthenticatedUser): boolean {
    return (
      actor.role === Role.SUPER_ADMIN ||
      actor.permissions.includes(MATERIALS_PERMISSION)
    );
  }

  /**
   * The list, scoped to the caller. A student sees the public repository plus the
   * shelves of the classes they are actually in; a parent sees what their children
   * see. Scoping is done in the query rather than in the UI, so an id guessed from a
   * URL does not open a file the family was never meant to have.
   */
  async list(
    actor: AuthenticatedUser,
    filter: { subjectId?: string; audience?: MaterialAudience } = {},
  ) {
    const where = {
      ...(filter.subjectId ? { subjectId: filter.subjectId } : {}),
      ...(filter.audience ? { audience: filter.audience } : {}),
    };
    const rows = this.isStaff(actor)
      ? await this.prisma.courseMaterial.findMany({
          where: {
            ...where,
            ...(this.seesEverything(actor)
              ? {}
              : await this.teacherWhere(actor)),
          },
          include: { uploadedBy: { select: { id: true, fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 500,
        })
      : await this.prisma.courseMaterial.findMany({
          where: {
            ...where,
            OR: [
              { audience: MaterialAudience.PUBLIC },
              {
                audience: MaterialAudience.CLASS,
                classIds: { hasSome: [...(await this.visibleClassIds(actor))] },
              },
            ],
          },
          include: { uploadedBy: { select: { id: true, fullName: true } } },
          orderBy: { createdAt: 'desc' },
          take: 500,
        });

    const files = await this.attachments.listMany(
      AttachmentOwnerType.COURSE_MATERIAL,
      rows.map((row) => row.id),
    );
    return rows.map((row) => ({
      ...row,
      attachments: files.get(row.id) ?? [],
    }));
  }

  /** P14-5. The subjects taken off the shelf. Readers never see empty folders anyway. */
  async hiddenSubjects(): Promise<string[]> {
    const rows = await this.prisma.materialHiddenSubject.findMany({
      select: { subjectId: true },
    });
    return rows.map((row) => row.subjectId);
  }

  async setSubjectHidden(
    subjectId: string,
    hidden: boolean,
    actor: AuthenticatedUser,
  ) {
    if (!this.canWrite(actor))
      throw new ForbiddenException('اجازهٔ ویرایش مخزن را ندارید');
    if (hidden) {
      await this.prisma.materialHiddenSubject.upsert({
        where: { subjectId },
        create: { subjectId, hiddenById: actor.id },
        update: {},
      });
    } else {
      await this.prisma.materialHiddenSubject.deleteMany({
        where: { subjectId },
      });
    }
    return { subjectId, hidden };
  }

  async create(body: MaterialDto, actor: AuthenticatedUser) {
    if (!this.canWrite(actor))
      throw new ForbiddenException('اجازهٔ افزودن فایل به مخزن را ندارید');
    const classIds = cleanClassIds(body.classIds);
    if (body.audience === MaterialAudience.CLASS && !classIds.length) {
      throw new BadRequestException('برای مخزن کلاسی، انتخاب کلاس لازم است');
    }
    return this.prisma.courseMaterial.create({
      data: {
        title: body.title.trim(),
        description: body.description?.trim() || null,
        subjectId: body.subjectId || null,
        subjectName: await this.subjectName(body.subjectId),
        classIds: body.audience === MaterialAudience.CLASS ? classIds : [],
        audience: body.audience,
        uploadedById: actor.id,
      },
    });
  }

  async update(id: string, body: UpdateMaterialDto, actor: AuthenticatedUser) {
    const row = await this.find(id);
    if (!(await this.mayEdit(row.uploadedById, actor)))
      throw new ForbiddenException('این فایل را شما بارگذاری نکرده‌اید');
    const audience = body.audience ?? row.audience;
    const classIds =
      body.classIds !== undefined ? cleanClassIds(body.classIds) : row.classIds;
    if (audience === MaterialAudience.CLASS && !classIds.length) {
      throw new BadRequestException('برای مخزن کلاسی، انتخاب کلاس لازم است');
    }
    return this.prisma.courseMaterial.update({
      where: { id },
      data: {
        ...(body.title !== undefined ? { title: body.title.trim() } : {}),
        ...(body.description !== undefined
          ? { description: body.description.trim() || null }
          : {}),
        ...(body.subjectId !== undefined
          ? {
              subjectId: body.subjectId || null,
              subjectName: await this.subjectName(body.subjectId),
            }
          : {}),
        audience,
        classIds: audience === MaterialAudience.CLASS ? classIds : [],
      },
    });
  }

  /** Deleting the row takes its files with it — an attachment with no owner is litter. */
  async remove(id: string, actor: AuthenticatedUser) {
    const row = await this.find(id);
    if (!(await this.mayEdit(row.uploadedById, actor)))
      throw new ForbiddenException('این فایل را شما بارگذاری نکرده‌اید');
    await this.attachments.removeAll(AttachmentOwnerType.COURSE_MATERIAL, id);
    await this.prisma.courseMaterial.delete({ where: { id } });
    return { id };
  }

  /**
   * P0-3 owner guard. Reading follows exactly the same rule the list does, so a file
   * cannot be fetched by id that the list would not have shown.
   */
  async attachmentAccess(
    materialId: string,
    actor: AuthenticatedUser,
  ): Promise<AttachmentAccess> {
    const row = await this.prisma.courseMaterial.findUnique({
      where: { id: materialId },
    });
    if (!row) return { read: false, write: false };
    const write = await this.mayEdit(row.uploadedById, actor);
    if (this.seesEverything(actor)) return { read: true, write };
    if (actor.role === Role.TEACHER) {
      // Exactly the rule the list uses, so a file cannot be opened by id that the
      // teacher's own shelf would not have shown.
      const read =
        row.uploadedById === actor.id ||
        (!!row.subjectId &&
          (await this.taughtSubjectIds(actor.id)).includes(row.subjectId));
      return { read, write };
    }
    const visible = await this.visibleClassIds(actor);
    const read =
      row.audience === MaterialAudience.PUBLIC ||
      (row.audience === MaterialAudience.CLASS &&
        row.classIds.some((classId) => visible.has(classId)));
    return { read, write };
  }

  private async find(id: string) {
    const row = await this.prisma.courseMaterial.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('فایل مخزن پیدا نشد');
    return row;
  }

  /**
   * A teacher owns what they uploaded; a `manage_students`-style blanket edit right is
   * deliberately not given to every permission holder — an ADMIN may tidy the whole
   * repository, a teacher may not rewrite a colleague's file.
   */
  private async mayEdit(
    uploadedById: string,
    actor: AuthenticatedUser,
  ): Promise<boolean> {
    if (actor.role === Role.SUPER_ADMIN || actor.role === Role.ADMIN)
      return this.canWrite(actor);
    return this.canWrite(actor) && uploadedById === actor.id;
  }

  /** The classes whose shelf this caller may open: their own, or their children's. */
  private async visibleClassIds(
    actor: AuthenticatedUser,
  ): Promise<Set<string>> {
    const studentIds =
      actor.role === Role.STUDENT
        ? [actor.id]
        : actor.role === Role.PARENT
          ? await this.childIds(actor.id)
          : [];
    if (!studentIds.length) return new Set();
    const rows = await this.prisma.user.findMany({
      where: { id: { in: studentIds } },
      select: { classId: true },
    });
    return new Set(rows.flatMap((row) => (row.classId ? [row.classId] : [])));
  }

  private async childIds(parentId: string): Promise<string[]> {
    const rows = await this.prisma.appRecord.findMany({
      where: { sourceTable: 'public.parent_students' },
    });
    return rows
      .map((row) => row.payload as Record<string, unknown>)
      .filter((payload) => String(payload['parent_id']) === parentId)
      .map((payload) => String(payload['student_id']));
  }

  /** Denormalised at write time so a listing never joins back into `app_records`. */
  private async subjectName(subjectId?: string): Promise<string | null> {
    if (!subjectId) return null;
    const row = await this.prisma.appRecord.findFirst({
      where: { sourceTable: 'public.subjects', sourceId: subjectId },
    });
    const payload = (row?.payload ?? null) as Record<string, unknown> | null;
    return payload && payload['name']
      ? String(payload['name']).slice(0, 160)
      : null;
  }
}

/** Trimmed, blank-free and without repeats — the form sends whatever was ticked. */
function cleanClassIds(ids: string[] | undefined): string[] {
  return [...new Set((ids ?? []).map((id) => id.trim()).filter(Boolean))];
}
