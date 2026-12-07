import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { InvoiceStatus } from '../../generated/prisma/enums';
import { Permissions } from '../auth/auth.decorators';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../auth/roles.guard';
import { ChequeStatusDto, InvoiceChequeDto, InvoiceDto, IssuePlanDto, PaymentDto, TuitionPlanDto } from './finance.dto';
import { FINANCE_PERMISSION, FinanceService } from './finance.service';

@Controller('finance')
@UseGuards(JwtAuthGuard)
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  private user(request: AuthenticatedRequest) {
    if (!request.user) throw new UnauthorizedException();
    return request.user;
  }

  @Get('plans')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  plans() { return this.finance.plans(); }

  @Post('plans')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  createPlan(@Body() body: TuitionPlanDto, @Req() request: AuthenticatedRequest) {
    return this.finance.createPlan(body, this.user(request));
  }

  @Delete('plans/:id')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  retirePlan(@Param('id', ParseUUIDPipe) id: string) { return this.finance.retirePlan(id); }

  /** Readable by finance staff and by the family it concerns; the service scopes it. */
  @Get('invoices')
  invoices(
    @Query('studentId') studentId: string | undefined,
    @Query('status') status: string | undefined,
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.invoices(
      {
        studentId,
        status: status && status in InvoiceStatus ? (status as InvoiceStatus) : undefined,
        q,
        ...this.page(limit, offset),
      },
      this.user(request),
    );
  }

  @Post('invoices')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  createInvoice(@Body() body: InvoiceDto, @Req() request: AuthenticatedRequest) {
    return this.finance.createInvoice(body, this.user(request));
  }

  @Post('invoices/issue-plan')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  issuePlan(@Body() body: IssuePlanDto, @Req() request: AuthenticatedRequest) {
    return this.finance.issuePlan(body, this.user(request));
  }

  @Patch('invoices/:id/cancel')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  cancelInvoice(@Param('id', ParseUUIDPipe) id: string) { return this.finance.cancelInvoice(id); }

  @Post('invoices/:id/payments')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  recordPayment(@Param('id', ParseUUIDPipe) id: string, @Body() body: PaymentDto, @Req() request: AuthenticatedRequest) {
    return this.finance.recordPayment(id, body, this.user(request));
  }

  /** P7-7 — a parent's outstanding balance, and finance's whole-school view. */
  @Get('balance')
  balance(
    @Query('studentId') studentId: string | undefined,
    @Query('q') q: string | undefined,
    @Query('limit') limit: string | undefined,
    @Query('offset') offset: string | undefined,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.balance(this.user(request), { studentId, q, ...this.page(limit, offset) });
  }

  /* ── P7-11 cheques ──────────────────────────────────────────────────────── */

  @Put('invoices/:id/cheque')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  saveCheque(@Param('id', ParseUUIDPipe) id: string, @Body() body: InvoiceChequeDto) {
    return this.finance.saveCheque(id, body);
  }

  /**
   * Moving the registered flag is finance's alone — the guard here is the only thing
   * standing between "we have the cheque" and anyone who can read the invoice.
   */
  @Patch('invoices/:id/cheque/status')
  @UseGuards(PermissionsGuard)
  @Permissions(FINANCE_PERMISSION)
  setChequeStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ChequeStatusDto,
    @Req() request: AuthenticatedRequest,
  ) {
    return this.finance.setChequeStatus(id, body, this.user(request));
  }

  /**
   * A query string is always text, so `limit=۵۰` arrives as a string of Persian
   * digits — already folded to `50` by `NormalizeDigitsPipe` (P0-4) before it gets
   * here. Anything still unparseable falls back to the service's own defaults.
   */
  private page(limit: string | undefined, offset: string | undefined) {
    const parsed = (value: string | undefined) => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    };
    return { limit: parsed(limit), offset: parsed(offset) };
  }
}
