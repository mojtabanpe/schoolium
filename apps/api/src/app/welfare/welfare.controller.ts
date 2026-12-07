import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { ActivityDto, BuffetMenuDto, BuffetOrderDto, ConsentDecisionDto, EnrollDto } from './welfare.dto';
import { WelfareService } from './welfare.service';

@Controller('welfare')
@UseGuards(JwtAuthGuard)
export class WelfareController {
  constructor(private readonly welfare: WelfareService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('activities')
  activities(@Req() request: AuthenticatedRequest) { return this.welfare.activities(this.user(request)); }

  @Post('activities')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_welfare')
  createActivity(@Body() body: ActivityDto, @Req() request: AuthenticatedRequest) {
    return this.welfare.createActivity(body, this.user(request));
  }

  @Get('consents')
  consents(@Req() request: AuthenticatedRequest) { return this.welfare.consentForms(this.user(request)); }

  @Patch('consents/:id')
  decideConsent(@Param('id', ParseUUIDPipe) id: string, @Body() body: ConsentDecisionDto, @Req() request: AuthenticatedRequest) {
    return this.welfare.decideConsent(id, body, this.user(request));
  }

  @Get('menus')
  menus(@Req() request: AuthenticatedRequest) { return this.welfare.menus(this.user(request)); }

  @Put('menus')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_welfare')
  saveMenu(@Body() body: BuffetMenuDto, @Req() request: AuthenticatedRequest) {
    return this.welfare.saveMenu(body, this.user(request));
  }

  @Get('orders')
  orders(@Query('menuId') menuId: string | undefined, @Req() request: AuthenticatedRequest) {
    return this.welfare.orders(menuId, this.user(request));
  }

  @Post('menus/:menuId/orders')
  order(@Param('menuId', ParseUUIDPipe) menuId: string, @Body() body: BuffetOrderDto, @Req() request: AuthenticatedRequest) {
    return this.welfare.order(menuId, body, this.user(request));
  }

  @Delete('orders/:id')
  cancelOrder(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.welfare.cancelOrder(id, this.user(request));
  }

  @Get('activities/:id')
  activity(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.welfare.activity(id, this.user(request));
  }

  @Post('activities/:id/publish')
  @UseGuards(PermissionsGuard)
  @Permissions('manage_welfare')
  publish(@Param('id', ParseUUIDPipe) id: string) { return this.welfare.publishActivity(id); }

  @Post('activities/:id/enrollments')
  enroll(@Param('id', ParseUUIDPipe) id: string, @Body() body: EnrollDto, @Req() request: AuthenticatedRequest) {
    return this.welfare.enroll(id, body, this.user(request));
  }

  @Delete('enrollments/:id')
  cancelEnrollment(@Param('id', ParseUUIDPipe) id: string, @Req() request: AuthenticatedRequest) {
    return this.welfare.cancelEnrollment(id, this.user(request));
  }
}
