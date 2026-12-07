import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { isAbsolute, join, normalize, sep } from 'node:path';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class StorageService {
  private readonly root = process.env.STORAGE_ROOT ?? 'storage';

  /**
   * Scope a relative storage path inside `schools/<schoolId>/...`.
   * Rejects any attempt to address another school's prefix.
   */
  tenantPath(schoolId: string, path: string): string {
    if (!UUID_RE.test(schoolId))
      throw new BadRequestException('شناسهٔ مدرسه نامعتبر است');
    const clean = normalize(path).replace(/^\/+/, '');
    if (
      isAbsolute(clean) ||
      clean === '.' ||
      clean === '..' ||
      clean.startsWith(`..${sep}`)
    ) {
      throw new BadRequestException('مسیر فایل نامعتبر است');
    }
    const prefix = `schools/${schoolId}/`;
    if (clean.startsWith('schools/')) {
      if (!clean.startsWith(prefix)) {
        throw new ForbiddenException('دسترسی به فایل‌های مدرسهٔ دیگر مجاز نیست');
      }
      return clean;
    }
    return `${prefix}${clean}`;
  }

  /**
   * Resolve a file inside one bucket.
   *
   * The path is normalised **before** the bucket is prepended, not after. Joining
   * first and checking afterwards let a caller climb out of its own bucket while
   * staying inside the storage root: `join('attachments', 'x/../../site-media/y')`
   * collapses to `site-media/y`, which never starts with `..` and so passed the
   * check. That was reachable from `POST /attachments/:ownerType/:ownerId/upload`,
   * whose `ownerId` lands in the path — so a parent uploading a document to their
   * own child's file could overwrite public site media.
   */
  target(bucket: string, path: string): string {
    if (!/^[a-zA-Z0-9_-]+$/.test(bucket))
      throw new BadRequestException('نام مخزن نامعتبر است');
    const relative = normalize(path);
    if (
      isAbsolute(relative) ||
      relative === '.' ||
      relative === '..' ||
      relative.startsWith(`..${sep}`)
    ) {
      throw new BadRequestException('مسیر فایل نامعتبر است');
    }
    return join(this.root, bucket, relative);
  }

  async save(bucket: string, path: string, contents: Buffer): Promise<string> {
    const target = this.target(bucket, path);
    await mkdir(target.slice(0, target.lastIndexOf(sep)), { recursive: true });
    await writeFile(target, contents);
    return target;
  }

  async remove(bucket: string, paths: string[]): Promise<void> {
    await Promise.all(
      paths.map((path) => rm(this.target(bucket, path), { force: true })),
    );
  }

  async open(bucket: string, path: string) {
    const target = this.target(bucket, path);
    try {
      await stat(target);
    } catch {
      throw new NotFoundException('فایل پیدا نشد');
    }
    return createReadStream(target);
  }
}
