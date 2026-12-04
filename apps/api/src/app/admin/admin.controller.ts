import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Role } from '../../generated/prisma/client';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators';
import { JwtAuthGuard, RolesGuard } from '../auth/auth.guards';
import { AdminService } from './admin.service';
import { SetUserRoleDto, UpsertMembershipDto } from './dto/admin.dto';

/** Platform operator endpoints: platform roles and school memberships. */
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Patch('users/:id/role')
  setUserRole(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: SetUserRoleDto,
  ) {
    return this.admin.setUserRole(user.id, id, dto.role);
  }

  @Get('schools/:id/members')
  listMembers(@Param('id') id: string) {
    return this.admin.listMembers(id);
  }

  @Post('schools/:id/members')
  upsertMember(@Param('id') id: string, @Body() dto: UpsertMembershipDto) {
    return this.admin.upsertMember(id, dto.userId, dto.schoolRole);
  }

  @Delete('schools/:id/members/:userId')
  @HttpCode(204)
  removeMember(@Param('id') id: string, @Param('userId') userId: string) {
    return this.admin.removeMember(id, userId);
  }
}
