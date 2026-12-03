import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ClassesService } from './classes.service';
import { CreateClassDto } from './dto/class.dto';

@Controller('classes')
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  @Get()
  list(@Query('schoolId') schoolId?: string) {
    return this.classes.list(schoolId);
  }

  @Post()
  create(@Body() dto: CreateClassDto) {
    return this.classes.create(dto);
  }
}
