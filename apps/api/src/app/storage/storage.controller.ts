import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantService } from '../tenant/tenant.service';
import { StorageService } from './storage.service';

interface HeaderResponse {
  setHeader(name: string, value: string): void;
}

const PRIVATE_BUCKETS = new Set(['learning-attachments', 'meeting-files']);

@Controller('storage')
export class StorageController {
  constructor(
    private readonly storage: StorageService,
    private readonly tenant: TenantService,
  ) {}

  @Post('upload')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 100 * 1024 * 1024 },
      storage: memoryStorage(),
    }),
  )
  async upload(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: { bucket: string; path: string },
    @Req() request: AuthenticatedRequest & Request,
  ) {
    if (PRIVATE_BUCKETS.has((body.bucket ?? '').toLowerCase()))
      throw new ForbiddenException();
    const schoolId = await this.tenant.resolveForRequest(request.user, request);
    const scopedPath = this.storage.tenantPath(schoolId, body.path);
    await this.storage.save(body.bucket, scopedPath, file.buffer);
    return { path: scopedPath };
  }

  @Post('remove')
  @UseGuards(JwtAuthGuard)
  async remove(
    @Body() body: { bucket: string; paths: string[] },
    @Req() request: AuthenticatedRequest & Request,
  ) {
    if (PRIVATE_BUCKETS.has((body.bucket ?? '').toLowerCase()))
      throw new ForbiddenException();
    const schoolId = await this.tenant.resolveForRequest(request.user, request);
    const scopedPaths = (body.paths ?? []).map((p) =>
      this.storage.tenantPath(schoolId, p),
    );
    await this.storage.remove(body.bucket, scopedPaths);
    return { ok: true };
  }

  @Get('public/:bucket/*path')
  async publicFile(
    @Param('bucket') bucket: string,
    @Param('path') path: string[],
    @Res({ passthrough: true }) response: HeaderResponse,
  ) {
    if (PRIVATE_BUCKETS.has(bucket.toLowerCase()))
      throw new ForbiddenException('برای دریافت این فایل وارد حساب خود شوید');
    response.setHeader('Cache-Control', 'public, max-age=3600');
    return new StreamableFile(await this.storage.open(bucket, path.join('/')));
  }
}
