import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Req, Res, StreamableFile, UnauthorizedException, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AttachmentOwnerType } from '../../generated/prisma/enums';
import type { AuthenticatedRequest, AuthenticatedUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { StorageService } from '../storage/storage.service';
import { AttachmentListDto, UpdateAttachmentDto } from './attachments.dto';
import { AttachmentsService } from './attachments.service';

interface HeaderResponse {
  setHeader(name: string, value: string): void;
}

@Controller('attachments')
@UseGuards(JwtAuthGuard)
export class AttachmentsController {
  constructor(
    private readonly attachments: AttachmentsService,
    private readonly storage: StorageService,
  ) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  /**
   * Owner ids reach the filesystem through `AttachmentsService.upload`, so they are
   * constrained here rather than trusted. The shape covers both a UUID and an
   * `app_records` source id, and matches the column's own VarChar(64).
   */
  private ownerId(value: string): string {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw new BadRequestException('شناسه پرونده نامعتبر است');
    return value;
  }

  private ownerType(value: string): AttachmentOwnerType {
    const key = value.toUpperCase();
    if (!(key in AttachmentOwnerType)) throw new BadRequestException('نوع پرونده نامعتبر است');
    return key as AttachmentOwnerType;
  }

  private async assert(ownerType: AttachmentOwnerType, ownerId: string, actor: AuthenticatedUser, write: boolean) {
    const access = await this.attachments.access(ownerType, ownerId, actor);
    if (write ? !access.write : !access.read) throw new ForbiddenException('به فایل‌های این پرونده دسترسی ندارید');
  }

  /**
   * Read one file through the owner's own access check.
   *
   * `/storage/public/...` — the `url` on an attachment row — is exactly that, public:
   * anyone holding the link can read it. That is fine for a cover image and wrong for
   * a file whose audience is one class or the staff room, so anything whose visibility
   * actually matters is fetched here instead, where the owning feature's guard runs
   * first.
   *
   * Declared before `:ownerType/:ownerId` on purpose — both are two segments, and
   * Express matches in declaration order.
   */
  @Get(':id/file')
  async download(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: HeaderResponse,
  ) {
    const row = await this.attachments.find(id);
    await this.assert(row.ownerType, row.ownerId, this.user(request), false);
    if (!row.bucket || !row.path) {
      // A file the browser pushed straight to storage has only a URL; there is nothing
      // here to stream, and its own link is the way to it.
      throw new NotFoundException('این فایل روی سرور نگهداری نمی‌شود');
    }
    const learningFile = row.bucket === 'learning-attachments';
    response.setHeader('Content-Type', learningFile ? 'application/octet-stream' : row.mimeType ?? 'application/octet-stream');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    // ASCII only in a header: the file name is user-supplied and may well be Persian.
    response.setHeader(
      'Content-Disposition',
      `${learningFile ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
    );
    response.setHeader('Cache-Control', 'private, max-age=60');
    return new StreamableFile(await this.storage.open(row.bucket, row.path));
  }

  @Get(':id/content')
  async content(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: { setHeader(name: string, value: string): void }) {
    const row = await this.attachments.find(id);
    await this.assert(row.ownerType, row.ownerId, this.user(request), false);
    const file = await this.attachments.content(id);
    response.setHeader('Cache-Control', 'private, no-store');
    response.setHeader('Content-Type', 'application/octet-stream');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(row.fileName)}`);
    return new StreamableFile(file.stream);
  }

  @Get(':ownerType/:ownerId')
  async list(@Param('ownerType') ownerType: string, @Param('ownerId') ownerId: string, @Req() request: AuthenticatedRequest) {
    const type = this.ownerType(ownerType);
    const owner = this.ownerId(ownerId);
    await this.assert(type, owner, this.user(request), false);
    return this.attachments.list(type, owner);
  }

  @Post(':ownerType/:ownerId')
  async record(
    @Param('ownerType') ownerType: string,
    @Param('ownerId') ownerId: string,
    @Body() body: AttachmentListDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const type = this.ownerType(ownerType);
    const owner = this.ownerId(ownerId);
    const actor = this.user(request);
    await this.assert(type, owner, actor, true);
    return this.attachments.attach(type, owner, body.attachments, actor.id);
  }

  @Post(':ownerType/:ownerId/upload')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 }, storage: memoryStorage() }))
  async upload(
    @Param('ownerType') ownerType: string,
    @Param('ownerId') ownerId: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() request: AuthenticatedRequest,
    @Body('label') label?: unknown,
  ) {
    if (!file) throw new BadRequestException('فایلی ارسال نشده است');
    const type = this.ownerType(ownerType);
    const owner = this.ownerId(ownerId);
    const actor = this.user(request);
    await this.assert(type, owner, actor, true);
    return this.attachments.upload(type, owner, file, actor.id, typeof label === 'string' ? label : null);
  }

  /**
   * P14-1. Relabel a file, or move it to another row of the same owner type. Moving
   * needs write access on both ends: taking a file out of one owner is as much an
   * edit of it as putting one into the other.
   */
  @Patch(':id')
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAttachmentDto,
    @Req() request: AuthenticatedRequest,
  ) {
    const row = await this.attachments.find(id);
    const actor = this.user(request);
    await this.assert(row.ownerType, row.ownerId, actor, true);
    if (body.ownerId !== undefined && body.ownerId !== row.ownerId) {
      await this.assert(row.ownerType, this.ownerId(body.ownerId), actor, true);
    }
    return this.attachments.update(id, body);
  }

  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    const row = await this.attachments.find(id);
    await this.assert(row.ownerType, row.ownerId, this.user(request), true);
    return this.attachments.remove(id);
  }
}
