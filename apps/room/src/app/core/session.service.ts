import { Injectable, computed, signal } from '@angular/core';
import { DataClient, type AuthSession } from '@schoolium/data-client';
import { environment } from '../../environments/environment';

/**
 * The room app lives on its own subdomain, so it cannot see the session the
 * dashboard or the public site stored — it signs in for itself against the same
 * `/auth/login` endpoint and keeps its own copy under the same storage key.
 */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly client = new DataClient(environment.apiUrl);

  readonly session = signal<AuthSession | null>(this.client.getSession());
  readonly user = computed(() => this.session()?.user ?? null);
  readonly accessToken = computed(() => this.session()?.accessToken ?? null);

  constructor() {
    this.client.auth.onSessionChange((next) => this.session.set(next));
  }

  /**
   * Returns a valid access token, refreshing an expired one via `/auth/refresh`
   * before it reaches optional-auth routes like `/meetings/join`.
   */
  async freshAccessToken(force = false): Promise<string | null> {
    const current = await this.client.ensureFreshSession(force);
    this.session.set(current);
    return current?.accessToken ?? null;
  }

  async signIn(identifier: string, password: string): Promise<string | null> {
    const { data, error } = await this.client.auth.signInWithPassword({
      email: identifier,
      password,
    });
    if (error) return error.message;
    this.session.set(data ?? this.client.getSession());
    return null;
  }

  async signOut() {
    await this.client.auth.signOut();
    this.session.set(null);
  }
}
