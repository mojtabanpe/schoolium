import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { CreateRequestDto } from './dto/request.dto';
import { RequestsService } from './requests.service';

@Controller('requests')
export class RequestsController {
  constructor(private readonly requests: RequestsService) {}

  /** Public endpoint: a school submits a request to get a site. */
  @HttpCode(201)
  @Post()
  create(@Body() dto: CreateRequestDto) {
    return this.requests.create(dto);
  }

  /** Platform-operator only: site requests are sales leads (PII), not tenant data. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @Get()
  list() {
    return this.requests.list();
  }
}
