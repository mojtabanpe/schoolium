import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { runWithSchoolId } from './tenant-context';
import { TenantService } from './tenant.service';

/**
 * Platform, authentication, and infrastructure routes that operate outside
 * single-school tenant scoping.
 */
const UNSCOPED_PREFIXES = [
  '/api/auth',
  '/api/health',
  '/api/metrics',
  '/api/requests',
  '/api/billing',
  '/api/jobs',
  '/api/roomkit/events',
];

@Injectable()
export class TenantContextInterceptor implements NestInterceptor {
  constructor(private readonly tenant: TenantService) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const req = context
      .switchToHttp()
      .getRequest<
        AuthenticatedRequest & { originalUrl?: string; url?: string }
      >();
    const path = (req.originalUrl ?? req.url ?? '').split('?')[0];

    if (
      UNSCOPED_PREFIXES.some(
        (prefix) => path === prefix || path.startsWith(`${prefix}/`),
      )
    ) {
      return next.handle();
    }

    const schoolId = await this.tenant.resolveForRequest(req.user, req);

    return new Observable((subscriber) => {
      const subscription = runWithSchoolId(schoolId, () =>
        next.handle().subscribe({
          next: (value) => subscriber.next(value),
          error: (err) => subscriber.error(err),
          complete: () => subscriber.complete(),
        }),
      );
      return () => subscription.unsubscribe();
    });
  }
}
