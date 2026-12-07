import {
  Body,
  Controller,
  Delete,
  Get,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { TenantService } from '../tenant/tenant.service';
import { ChangePasswordDto, SetPasswordDto } from './users.dto';
import { UsersService } from './users.service';

interface CreateUserBody {
  email?: string;
  password?: string;
  full_name?: string;
  role?: string;
}

/**
 * Two halves with different audiences, which is why the role guard is per-route rather
 * than on the class as it used to be: `/users/me` answers to the person asking about
 * themselves — a student included — while everything else is staff administration.
 */
@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    private readonly users: UsersService,
    @Optional() private readonly tenant?: TenantService,
  ) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  private async schoolId(
    request: AuthenticatedRequest,
  ): Promise<string | null> {
    const user = this.user(request);
    if (this.tenant) return this.tenant.resolveForRequest(user, request);
    return user.schoolId ?? null;
  }

  @Get('me')
  async me(@Req() request: AuthenticatedRequest) {
    const user = this.user(request);
    const schoolId =
      user.schoolId ??
      (this.tenant
        ? await this.tenant.resolveForRequest(user, request).catch(() => null)
        : null);
    return this.users.me(user, schoolId);
  }

  @Post('me/password')
  changePassword(
    @Body() body: ChangePasswordDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.users.changeOwnPassword(
      this.user(request),
      body.currentPassword,
      body.newPassword,
    );
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  async create(
    @Body() body: CreateUserBody,
    @Req() request: AuthenticatedRequest,
  ) {
    const actor = this.user(request);
    const schoolId = await this.schoolId(request);
    return this.users.create(body, actor, schoolId);
  }

  @Post(':id/password')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN)
  setPassword(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetPasswordDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.users.setPassword(this.user(request), id, body.newPassword);
  }

  @Delete(':id')
  @UseGuards(RolesGuard)
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  async remove(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() request: AuthenticatedRequest,
  ) {
    const actor = this.user(request);
    const schoolId = await this.schoolId(request);
    return this.users.remove(id, actor, schoolId);
  }
}
