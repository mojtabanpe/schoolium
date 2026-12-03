import { Injectable, signal } from '@angular/core';
import type { AuthResult } from '@schoolium/shared/types';

const STORAGE_KEY = 'schoolium.auth';

/**
 * Holds the authenticated session (user + tokens) and persists it to localStorage.
 * Exposes a read-only signal so the UI can react to login/logout.
 */
@Injectable({ providedIn: 'root' })
export class TokenStore {
  private readonly _session = signal<AuthResult | null>(this.read());

  readonly session = this._session.asReadonly();

  get accessToken(): string | null {
    return this._session()?.accessToken ?? null;
  }

  get refreshToken(): string | null {
    return this._session()?.refreshToken ?? null;
  }

  setSession(session: AuthResult): void {
    this._session.set(session);
    this.write(session);
  }

  clear(): void {
    this._session.set(null);
    this.write(null);
  }

  private read(): AuthResult | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as AuthResult) : null;
    } catch {
      return null;
    }
  }

  private write(session: AuthResult | null): void {
    if (typeof localStorage === 'undefined') return;
    try {
      if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* storage unavailable — session stays in-memory only */
    }
  }
}
