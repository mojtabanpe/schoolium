import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { OptionalJwtAuthGuard } from '../auth/optional-jwt.guard';
import { TenancyService } from '../tenancy/tenancy.service';
import { CreateSchoolDto, UpdateSchoolDto } from './dto/school.dto';
import { SchoolsService } from './schools.service';

@Controller('schools')
export class SchoolsController {
  constructor(
    private readonly schools: SchoolsService,
    private readonly tenancy: TenancyService,
  ) {}

  /**
   * Public school directory (the customer-facing client lists schools).
   * Authenticated school users only see their own schools; the platform
   * operator sees all. Anonymous callers get the public directory.
   */
  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  async findAll(@CurrentUser() user?: AuthUser | null) {
    // Anonymous callers get the full public directory.
    const scope = user ? await this.tenancy.readScope(user) : undefined;
    return this.schools.findAll(scope);
  }

  /** Public school profile (name/code/city only — no tenant data). */
  @Get(':id')
  async findOne(@Param('id') id: string) {
    const school = await this.schools.findOne(id);
    if (!school) throw new NotFoundException('مدرسه یافت نشد');
    return school;
  }

  /** Creating tenants is a platform-operator action. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  @Post()
  create(@Body() dto: CreateSchoolDto) {
    return this.schools.create(dto);
  }

  /** Platform operator, or an ADMIN member of that school. */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.ADMIN, Role.SUPER_ADMIN)
  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() dto: UpdateSchoolDto,
    @CurrentUser() user?: AuthUser,
  ) {
    const school = await this.schools.findOne(id);
    if (!school) throw new NotFoundException('مدرسه یافت نشد');
    await this.tenancy.assertSchoolAdmin(user, id);
    return this.schools.update(id, dto);
  }
}
