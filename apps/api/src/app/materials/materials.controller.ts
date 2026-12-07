import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  PipeTransform,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { MaterialAudience } from '../../generated/prisma/enums';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { MaterialDto, UpdateMaterialDto } from './materials.dto';
import { MaterialsService } from './materials.service';

/** A subject id: a UUID or an `app_records` source id, within its VarChar(64). */
class SubjectIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(value)) throw new BadRequestException('شناسه درس نامعتبر است');
    return value;
  }
}

@Controller('materials')
@UseGuards(JwtAuthGuard)
export class MaterialsController {
  constructor(private readonly materials: MaterialsService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  /**
   * Readable by anyone signed in — the service decides which shelves they see. There
   * is deliberately no permission on this route: the public repository exists so that
   * a student can reach it.
   */
  @Get()
  list(
    @Query('subjectId') subjectId: string | undefined,
    @Query('audience') audience: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.materials.list(this.user(request), {
      subjectId: subjectId || undefined,
      audience: audience && audience in MaterialAudience ? (audience as MaterialAudience) : undefined,
    });
  }

  /** P14-5. Subjects whose empty folder is off the shelf. */
  @Get('hidden-subjects')
  hiddenSubjects() {
    return this.materials.hiddenSubjects();
  }

  @Put('hidden-subjects/:subjectId')
  hideSubject(@Param('subjectId', SubjectIdPipe) subjectId: string, @Req() request: AuthenticatedRequest) {
    return this.materials.setSubjectHidden(subjectId, true, this.user(request));
  }

  @Delete('hidden-subjects/:subjectId')
  showSubject(@Param('subjectId', SubjectIdPipe) subjectId: string, @Req() request: AuthenticatedRequest) {
    return this.materials.setSubjectHidden(subjectId, false, this.user(request));
  }

  @Post()
  create(@Body() body: MaterialDto, @Req() request: AuthenticatedRequest) {
    return this.materials.create(body, this.user(request));
  }

  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateMaterialDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.materials.update(id, body, this.user(request));
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.materials.remove(id, this.user(request));
  }
}
