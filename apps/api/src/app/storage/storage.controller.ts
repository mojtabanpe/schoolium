import { Body, Controller, ForbiddenException, Get, Param, Post, Res, StreamableFile, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { StorageService } from './storage.service';

interface HeaderResponse {
  setHeader(name: string, value: string): void;
}

@Controller('storage')
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Post('upload')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('file', {
    limits: { fileSize: 100 * 1024 * 1024 },
    storage: memoryStorage(),
  }))
  async upload(@UploadedFile() file: Express.Multer.File, @Body() body: { bucket: string; path: string }) {
    if (body.bucket?.toLowerCase() === 'learning-attachments') throw new ForbiddenException();
    await this.storage.save(body.bucket, body.path, file.buffer);
    return { path: body.path };
  }

  @Post('remove')
  @UseGuards(JwtAuthGuard)
  async remove(@Body() body: { bucket: string; paths: string[] }) {
    if (body.bucket?.toLowerCase() === 'learning-attachments') throw new ForbiddenException();
    await this.storage.remove(body.bucket, body.paths);
    return { ok: true };
  }

  @Get('public/:bucket/*path')
  async publicFile(@Param('bucket') bucket: string, @Param('path') path: string[], @Res({ passthrough: true }) response: HeaderResponse) {
    if (bucket.toLowerCase() === 'learning-attachments') throw new ForbiddenException('برای دریافت این فایل وارد حساب خود شوید');
    response.setHeader('Cache-Control', 'public, max-age=3600');
    return new StreamableFile(await this.storage.open(bucket, path.join('/')));
  }
}
