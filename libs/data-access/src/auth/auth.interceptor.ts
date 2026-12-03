import {
  HttpErrorResponse,
  type HttpInterceptorFn,
  type HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { TokenStore } from './token-store';

/**
 * Attaches the bearer access token to every API request. On a 401 it refreshes the session
 * once (using the refresh token) and replays the original request with the new token; if the
 * refresh fails the user is logged out. Auth endpoints themselves are never retried, so a bad
 * refresh cannot loop.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const tokens = inject(TokenStore);
  const auth = inject(AuthService);
  const isAuthCall = req.url.includes('/auth/');

  const send = (request: HttpRequest<unknown>) => {
    const token = tokens.accessToken;
    return next(
      token
        ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
        : request,
    );
  };

  return send(req).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status !== 401 || isAuthCall || !tokens.refreshToken) {
        return throwError(() => error);
      }
      return auth.refresh().pipe(
        switchMap(() => send(req)),
        catchError(() => {
          auth.logout();
          return throwError(() => error);
        }),
      );
    }),
  );
};
