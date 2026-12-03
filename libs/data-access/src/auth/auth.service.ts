import { computed, inject, Injectable } from '@angular/core';
import type {
  AuthResult,
  LoginPayload,
  RegisterPayload,
} from '@schoolium/shared/types';
import { map, tap } from 'rxjs';
import { ApiClient } from '../api-client';
import { TokenStore } from './token-store';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiClient);
  private readonly tokens = inject(TokenStore);

  readonly user = computed(() => this.tokens.session());
  readonly isAuthenticated = computed(() => !!this.tokens.accessToken);

  login(payload: LoginPayload) {
    return this.api
      .post<AuthResult, LoginPayload>('/auth/login', payload)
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

  logout(): void {
    this.tokens.clear();
  }
}
