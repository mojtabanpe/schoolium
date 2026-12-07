import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { BillingService } from './billing.service';

export const BILLING_TOKEN_HEADER = 'x-billing-token';

function scopeOf(context: ExecutionContext, billing: BillingService) {
  const request = context
    .switchToHttp()
    .getRequest<{ headers: Record<string, string | string[] | undefined> }>();
  const raw = request.headers[BILLING_TOKEN_HEADER];
  return billing.tokenScope(Array.isArray(raw) ? raw[0] : raw);
}

/**
 * Second lock on the vendor ledger. `JwtAuthGuard` + `@Roles(SUPER_ADMIN)` already narrow
 * this to one account; this guard means holding that account is still not enough without
 * the passphrase, so a forgotten open session cannot expose the figures.
 */
@Injectable()
export class BillingUnlockGuard implements CanActivate {
  constructor(private readonly billing: BillingService) {}

  canActivate(context: ExecutionContext): boolean {
    if (!scopeOf(context, this.billing)) {
      throw new UnauthorizedException('دسترسی به این بخش نیاز به رمز عبور دارد');
    }
    return true;
  }
}

/**
 * Editing needs the *write* passphrase specifically. 403 rather than 401, because the
 * caller is properly unlocked — just not for this — and a 401 would send the client back
 * to the passphrase form it has already satisfied.
 */
@Injectable()
export class BillingWriteGuard implements CanActivate {
  constructor(private readonly billing: BillingService) {}

  canActivate(context: ExecutionContext): boolean {
    if (scopeOf(context, this.billing) !== 'write') {
      throw new ForbiddenException('ویرایش صورتحساب نیاز به رمز عبور ویرایش دارد');
    }
    return true;
  }
}
