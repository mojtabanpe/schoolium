import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { Role } from '../../generated/prisma/enums';
import { Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { BillingUnlockGuard, BillingWriteGuard } from './billing-unlock.guard';
import { BillingItemDto, BillingPaymentDto, BillingSubscriptionDto, UnlockBillingDto } from './billing.dto';
import { BillingService } from './billing.service';

/**
 * The vendor ledger — what the school owes for building and running the platform, as
 * opposed to `/finance`, which is the school's own money.
 *
 * `RolesGuard` lets SUPER_ADMIN through any `@Roles` list, so naming SUPER_ADMIN here
 * means super-admin *only*: no ADMIN and no permission grant reaches these figures.
 * Reads then need the passphrase, and writes need the write passphrase on top.
 */
@Controller('billing')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Role.SUPER_ADMIN)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  /** Lets the UI hide the section entirely when no passphrase is configured. */
  @Get('status')
  status() {
    return { configured: this.billing.isConfigured() };
  }

  @Post('unlock')
  unlock(@Body() body: UnlockBillingDto) {
    return this.billing.unlock(body.password);
  }

  @Get('overview')
  @UseGuards(BillingUnlockGuard)
  overview() {
    return this.billing.overview();
  }

  @Post('items')
  @UseGuards(BillingWriteGuard)
  createItem(@Body() body: BillingItemDto) {
    return this.billing.createItem(body);
  }

  @Put('items/:id')
  @UseGuards(BillingWriteGuard)
  updateItem(@Param('id', ParseUUIDPipe) id: string, @Body() body: BillingItemDto) {
    return this.billing.updateItem(id, body);
  }

  @Delete('items/:id')
  @UseGuards(BillingWriteGuard)
  deleteItem(@Param('id', ParseUUIDPipe) id: string) {
    return this.billing.deleteItem(id);
  }

  @Post('payments')
  @UseGuards(BillingWriteGuard)
  createPayment(@Body() body: BillingPaymentDto) {
    return this.billing.createPayment(body);
  }

  @Put('payments/:id')
  @UseGuards(BillingWriteGuard)
  updatePayment(@Param('id', ParseUUIDPipe) id: string, @Body() body: BillingPaymentDto) {
    return this.billing.updatePayment(id, body);
  }

  @Delete('payments/:id')
  @UseGuards(BillingWriteGuard)
  deletePayment(@Param('id', ParseUUIDPipe) id: string) {
    return this.billing.deletePayment(id);
  }

  @Put('subscription')
  @UseGuards(BillingWriteGuard)
  saveSubscription(@Body() body: BillingSubscriptionDto) {
    return this.billing.saveSubscription(body);
  }
}
