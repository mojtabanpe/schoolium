import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { Roles } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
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

  /** Admin-only: list the submitted requests. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @Get()
  list() {
    return this.requests.list();
  }
}
