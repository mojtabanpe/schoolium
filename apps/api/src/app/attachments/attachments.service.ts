import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import type { AuthenticatedUser } from '../auth/auth.types';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../storage/storage.service';
import type { AttachmentInputDto } from './attachments.dto';

/** Owners whose files live in the private bucket the public storage route cannot read. */
const LEARNING_OWNERS: AttachmentOwnerType[] = [
  AttachmentOwnerType.EXAM, AttachmentOwnerType.ASSIGNMENT, AttachmentOwnerType.LESSON_REPOSITORY, AttachmentOwnerType.EXAM_ANSWER,
];

/** Trimmed and capped to the column; blank means no label. */
function cleanLabel(label: string | null | undefined): string | null {
  const value = label?.trim().slice(0, 40);
  return value || null;
}

/** What an actor may do with the files of one owner row. */
export interface AttachmentAccess {
  read: boolean;
  write: boolean;
}

/**
 * Ownership is feature knowledge — only the attendance module knows who may see an
 * excuse's evidence — so each feature registers its own check and this module refuses
 * to serve an owner type nobody has claimed. A forgotten registration fails closed.
 */
export type AttachmentOwnerGuard = (ownerId: string, actor: AuthenticatedUser) => Promise<AttachmentAccess>;

@Injectable()
export class AttachmentsService {
  private readonly guards = new Map<AttachmentOwnerType, AttachmentOwnerGuard>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** Called from a feature module's `onModuleInit`, next to its job registrations. */
  registerOwner(ownerType: AttachmentOwnerType, guard: AttachmentOwnerGuard) {
    this.guards.set(ownerType, guard);
  }

  async access(ownerType: AttachmentOwnerType, ownerId: string, actor: AuthenticatedUser): Promise<AttachmentAccess> {
    const guard = this.guards.get(ownerType);
    if (!guard) throw new ForbiddenException('برای این نوع پرونده دسترسی تعریف نشده است');
    return guard(ownerId, actor);
  }

  async find(id: string) {
    const row = await this.prisma.attachment.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('فایل پیدا نشد');
    return row;
  }

  list(ownerType: AttachmentOwnerType, ownerId: string) {
    return this.prisma.attachment.findMany({
      where: { ownerType, ownerId },
      orderBy: { createdAt: 'asc' },
    });
  }

  /** One query for a whole page of owners, so a list screen does not fan out. */
  async listMany(ownerType: AttachmentOwnerType, ownerIds: string[]) {
    const rows = ownerIds.length
      ? await this.prisma.attachment.findMany({ where: { ownerType, ownerId: { in: ownerIds } }, orderBy: { createdAt: 'asc' } })
      : [];
    const grouped = new Map<string, typeof rows>();
    for (const row of rows) grouped.set(row.ownerId, [...(grouped.get(row.ownerId) ?? []), row]);
    return grouped;
  }

  attach(ownerType: AttachmentOwnerType, ownerId: string, inputs: AttachmentInputDto[], uploadedById: string) {
    return this.prisma.$transaction(
      inputs.map((input) =>
        this.prisma.attachment.create({
          data: {
            ownerType,
            ownerId,
            url: input.url,
            fileName: input.fileName.slice(0, 255),
            mimeType: input.mimeType ?? null,
            sizeBytes: input.sizeBytes ?? null,
            uploadedById,
          },
        }),
      ),
    );
  }

  /**
   * Make the owner's files exactly `inputs`. Used when a form is re-submitted: the
   * old evidence is no longer part of the request, so it is removed from storage too.
   */
  async replace(ownerType: AttachmentOwnerType, ownerId: string, inputs: AttachmentInputDto[], uploadedById: string) {
    await this.removeAll(ownerType, ownerId);
    return this.attach(ownerType, ownerId, inputs, uploadedById);
  }

  async upload(
    ownerType: AttachmentOwnerType,
    ownerId: string,
    file: Express.Multer.File,
    uploadedById: string,
    label?: string | null,
  ) {
    // A student's answer sheet is a photo or a scan; anything else has no business there.
    if (ownerType === AttachmentOwnerType.EXAM_ANSWER && !/^(image\/|application\/pdf$)/.test(file.mimetype ?? '')) {
      throw new BadRequestException('برای پاسخ‌برگ فقط تصویر یا PDF پذیرفته می‌شود');
    }
    const bucket = LEARNING_OWNERS.includes(ownerType) ? 'learning-attachments' : 'attachments';
    const safeName = (file.originalname || 'file').replace(/[^\w.-]+/g, '_').slice(-120);
    const path = `${ownerType.toLowerCase()}/${ownerId}/${randomUUID()}-${safeName}`;
    await this.storage.save(bucket, path, file.buffer);
    return this.prisma.attachment.create({
      data: {
        ownerType,
        ownerId,
        bucket,
        path,
        url: `/storage/public/${bucket}/${path}`,
        fileName: file.originalname?.slice(0, 255) || safeName,
        mimeType: file.mimetype || null,
        sizeBytes: file.size ?? null,
        label: cleanLabel(label),
        uploadedById,
      },
    });
  }

  /**
   * P14-1. Relabel a file, or move it to another row of the same owner type — a
   * chapter's درسنامه filed as a material of its own is moved into the chapter. The
   * stored file stays where it is: its bucket path is recorded on the row, so only
   * the row changes hands. The caller checks write access on both owners.
   */
  update(id: string, changes: { label?: string | null; ownerId?: string }) {
    return this.prisma.attachment.update({
      where: { id },
      data: {
        ...(changes.label !== undefined ? { label: cleanLabel(changes.label) } : {}),
        ...(changes.ownerId !== undefined ? { ownerId: changes.ownerId } : {}),
      },
    });
  }

  async content(id: string) {
    const row = await this.find(id);
    if (!row.bucket || !row.path) throw new NotFoundException('فایل ذخیره‌شده پیدا نشد');
    return { row, stream: await this.storage.open(row.bucket, row.path) };
  }

  async remove(id: string) {
    const row = await this.find(id);
    await this.deleteStoredFiles([row]);
    await this.prisma.attachment.delete({ where: { id } });
    return row;
  }

  async removeAll(ownerType: AttachmentOwnerType, ownerId: string) {
    const rows = await this.list(ownerType, ownerId);
    await this.deleteStoredFiles(rows);
    const { count } = await this.prisma.attachment.deleteMany({ where: { ownerType, ownerId } });
    return count;
  }

  /**
   * Only files this API stored are deleted. A row that carries just a `url` was
   * uploaded elsewhere, and guessing a bucket path from it would delete the wrong file.
   */
  private async deleteStoredFiles(rows: { bucket: string | null; path: string | null }[]) {
    for (const row of rows) {
      if (row.bucket && row.path) await this.storage.remove(row.bucket, [row.path]);
    }
  }
}
