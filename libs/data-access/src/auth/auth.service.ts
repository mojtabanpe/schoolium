import { computed, inject, Injectable } from '@angular/core';
import type {
  AuthResult,
  LoginPayload,
  RegisterPayload,
} from '@schoolium/shared/types';
import {
  finalize,
  map,
  type Observable,
  shareReplay,
  tap,
  throwError,
} from 'rxjs';
import { ApiClient } from '../api-client';
import { TokenStore } from './token-store';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiClient);
  private readonly tokens = inject(TokenStore);
  private refreshInFlight: Observable<AuthResult> | null = null;

  readonly user = computed(() => this.tokens.session());
  readonly isAuthenticated = computed(() => !!this.tokens.accessToken);
  /** True when the session belongs to the fixed read-only demo user. */
  readonly isDemo = computed(() => !!this.tokens.session()?.isDemo);

  login(payload: LoginPayload) {
    return this.api
      .post<AuthResult, LoginPayload>('/auth/login', payload)
      .pipe(tap((session) => this.tokens.setSession(session)));
  }

  /** One-click public demo login: no credentials; the API issues tokens for the fixed demo user only. */
  demo() {
    return this.api
      .post<AuthResult, Record<string, never>>('/auth/demo', {})
      .pipe(tap((session) => this.tokens.setSession(session)));
  }

  register(payload: RegisterPayload) {
    return this.api
      .post<AuthResult, RegisterPayload>('/auth/register', payload)
      .pipe(tap((session) => this.tokens.setSession(session)));
  }

  /** Returns just the public user fields from the session. */
  me() {
    const session = this.tokens.session();
    if (!session) {
      return this.api.get<AuthResult>('/auth/me');
    }
    // Avoid an extra round-trip when we already hold a session.
    return this.api
      .get<{ id: string; username: string; role: string }>('/auth/me')
      .pipe(map(() => session));
  }

  /**
   * Exchanges the stored refresh token for a new session (rotation). Concurrent callers
   * share a single in-flight request; the new tokens are persisted before it completes.
   */
  refresh(): Observable<AuthResult> {
    if (this.refreshInFlight) return this.refreshInFlight;
    const refreshToken = this.tokens.refreshToken;
    if (!refreshToken) {
      return throwError(() => new Error('no refresh token available'));
    }
    this.refreshInFlight = this.api
      .post<AuthResult, { refreshToken: string }>('/auth/refresh', {
        refreshToken,
      })
      .pipe(
        tap((session) => this.tokens.setSession(session)),
        shareReplay({ bufferSize: 1, refCount: true }),
        finalize(() => {
          this.refreshInFlight = null;
        }),
      );
    return this.refreshInFlight;
  }

  /** Revokes the refresh-token family server-side (best-effort), then clears the local session. */
  logout(): void {
    const refreshToken = this.tokens.refreshToken;
    if (refreshToken) {
      this.api
        .post<void, { refreshToken: string }>('/auth/logout', {
          refreshToken,
        })
        .subscribe({ error: () => void 0 });
    }
    this.tokens.clear();
  }
}
