export interface ApiError { message: string; code?: string }
export interface ApiResult<T = unknown> { data: T | null; error: ApiError | null; count?: number }
interface Filter { column: string; operator: 'eq' | 'neq' | 'in' | 'is' | 'contains'; value: unknown }
interface Order { column: string; ascending?: boolean; nullsFirst?: boolean }
interface QueryBody {
  table: string;
  operation: 'select' | 'insert' | 'update' | 'delete' | 'upsert';
  select?: string;
  values?: unknown;
  filters: Filter[];
  orders: Order[];
  limit?: number;
  single?: boolean;
  maybeSingle?: boolean;
  head?: boolean;
  or?: string[];
}
export interface SessionUser {
  id: string; email: string; username: string; fullName: string; role: string; permissions: string[]; isDemo?: boolean;
}
export interface AuthSession { accessToken: string; refreshToken: string; user: SessionUser }
/**
 * Sessions are stored **one per role**, so a browser can hold several at once and a
 * tab picks which one it is using.
 *
 * `localStorage` is shared by every tab of an origin, so a single key meant signing in
 * as a teacher in one tab silently replaced the admin session in another — the school
 * could not have a student, a teacher and an admin open side by side to check what
 * each of them sees. The session now lives under `gam.auth.session.<role>`, and each
 * tab remembers *which* of those it is using in `sessionStorage`, which is per tab by
 * definition.
 *
 * A tab with no recorded choice falls back to the last role signed in on this browser,
 * so opening a new tab keeps you signed in as usual. An empty string is the third
 * state: "this tab was deliberately detached" — what signing out leaves behind, so the
 * tab does not reappear as whoever else is still stored, and what `detachTab` sets to
 * reach the login form without signing anybody out.
 */
const LEGACY_SESSION_KEY = 'schoolium.auth.session';
const SESSION_KEY_PREFIX = 'schoolium.auth.session.';
/** sessionStorage — this tab's chosen role slot. `''` means deliberately detached. */
const TAB_SLOT_KEY = 'schoolium.auth.slot';
/** localStorage — what a brand-new tab defaults to. */
const LAST_SLOT_KEY = 'schoolium.auth.last-slot';

/** A storage-safe slot name for a role: `SUPER_ADMIN` → `super_admin`. */
function slotOf(role: string): string {
  return role.toLowerCase().replace(/[^a-z_]/g, '') || 'user';
}

function isTokenExpiringSoon(token: string, skewMs = 60_000): boolean {
  const parts = token.split('.');
  if (parts.length < 2) return true;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: unknown };
    const exp = Number(payload.exp);
    if (!Number.isFinite(exp)) return false;
    return exp * 1000 - Date.now() <= skewMs;
  } catch {
    return true;
  }
}

/** One signed-in account, for a UI that offers to switch between them. */
export interface SessionSlot {
  slot: string;
  user: SessionUser;
  /** True for the account the current tab is using. */
  active: boolean;
}

export class DataClient {
  private refreshPromise: Promise<boolean> | null = null;
  private readonly sessionListeners = new Set<(session: AuthSession | null) => void>();

  constructor(readonly apiUrl: string) {}

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  from<T = any>(table: string): QueryBuilder<T> {
    return new QueryBuilder<T>(this, table);
  }

  readonly auth = {
    getSession: async (): Promise<{ data: { session: AuthSession | null } }> => ({ data: { session: this.getSession() } }),
    signInWithPassword: async (input: { email: string; password: string }) => {
      const response = await this.request<AuthSession>('/auth/login', { identifier: input.email, password: input.password }, false);
      if (response.data) this.setSession(response.data);
      return response;
    },
    signInDemo: async () => {
      const response = await this.request<AuthSession>('/auth/demo', {}, false);
      if (response.data) this.setSession(response.data);
      return response;
    },
    /**
     * P13-8. The SMS login code, for families. `requestOtp` answers the same way for
     * any well-formed number, registered or not, so nothing here can be used to find
     * out whose number the school holds; `verifyOtp` returns the same session a
     * password login does and is stored the same way.
     */
    requestOtp: (phone: string) =>
      this.request<{ sent: true; expiresInSeconds: number; resendAfterSeconds: number }>(
        '/auth/otp/request',
        { phone },
        false,
      ),
    verifyOtp: async (phone: string, code: string) => {
      const response = await this.request<AuthSession>('/auth/otp/verify', { phone, code }, false);
      if (response.data) this.setSession(response.data);
      return response;
    },
    signUp: async (input: { email: string; password: string; options?: { data?: Record<string, unknown> } }) => {
      const result = await this.request<{ user: { id: string } }>('/users', {
        email: input.email, password: input.password, ...input.options?.data,
      });
      return { data: result.data ?? { user: null }, error: result.error };
    },
    signOut: async () => {
      const session = this.getSession();
      if (session) await this.request('/auth/logout', { refreshToken: session.refreshToken }, false).catch(() => undefined);
      this.setSession(null);
      return { error: null };
    },
    onSessionChange: (listener: (session: AuthSession | null) => void) => {
      this.sessionListeners.add(listener);
      return () => this.sessionListeners.delete(listener);
    },
  };

  readonly functions = {
    invoke: <T>(name: string, options: { body: unknown }) =>
      this.request<T>(name === 'roomkit-admin' ? '/meetings/admin' : `/functions/${name}`, options.body),
  };

  readonly storage = {
    from: (bucket: string) => ({
      upload: async (path: string, file: File, _options?: { cacheControl?: string }) => {
        void _options;
        const form = new FormData();
        form.append('file', file);
        form.append('bucket', bucket);
        form.append('path', path);
        return this.upload('/storage/upload', form);
      },
      remove: (paths: string[]) => this.request('/storage/remove', { bucket, paths }),
      getPublicUrl: (path: string) => ({
        data: { publicUrl: `${this.apiUrl}/storage/public/${encodeURIComponent(bucket)}/${path.split('/').map(encodeURIComponent).join('/')}` },
      }),
    }),
  };

  getSession(): AuthSession | null {
    if (!this.store('local')) return null;
    this.adoptLegacySession();
    const slot = this.activeSlot();
    return slot ? this.readSlot(slot) : null;
  }

  /**
   * Returns a session whose access token is still valid (at least 60s left),
   * rotating it through `/auth/refresh` first when expired or expiring soon.
   * Needed for optional-auth endpoints (such as `/meetings/join`) that silently
   * ignore an expired Bearer token instead of returning 401.
   */
  async ensureFreshSession(force = false): Promise<AuthSession | null> {
    const current = this.getSession();
    if (!current?.accessToken) return null;
    if (!force && !isTokenExpiringSoon(current.accessToken)) return current;
    await this.recoverSession(current.accessToken);
    return this.getSession();
  }

  setSession(session: AuthSession | null): void {
    if (!this.store('local')) return;
    if (session) {
      const slot = slotOf(session.user.role);
      this.write('local', SESSION_KEY_PREFIX + slot, JSON.stringify(session));
      this.write('session', TAB_SLOT_KEY, slot);
      this.write('local', LAST_SLOT_KEY, slot);
    } else {
      const slot = this.activeSlot();
      if (slot) this.remove('local', SESSION_KEY_PREFIX + slot);
      // Detach rather than clear: without this the tab would immediately fall back to
      // `LAST_SLOT_KEY` and appear signed in again as whoever else is still stored.
      this.write('session', TAB_SLOT_KEY, '');
      if (this.read('local', LAST_SLOT_KEY) === slot) {
        const remaining = this.slots().find((row) => row.slot !== slot);
        if (remaining) this.write('local', LAST_SLOT_KEY, remaining.slot);
        else this.remove('local', LAST_SLOT_KEY);
      }
    }
    for (const listener of this.sessionListeners) listener(session);
  }

  /**
   * Stop using this tab's session **without ending it**, so the login form can be
   * reached and another role signed in beside it. The other tabs keep working.
   */
  detachTab(): void {
    this.write('session', TAB_SLOT_KEY, '');
    for (const listener of this.sessionListeners) listener(null);
  }

  /** Point this tab at an account that is already signed in on this browser. */
  useSlot(slot: string): AuthSession | null {
    const session = this.readSlot(slot);
    if (!session) return null;
    this.write('session', TAB_SLOT_KEY, slot);
    this.write('local', LAST_SLOT_KEY, slot);
    for (const listener of this.sessionListeners) listener(session);
    return session;
  }

  /** Every account signed in on this browser, newest storage order not guaranteed. */
  slots(): SessionSlot[] {
    const store = this.store('local');
    if (!store) return [];
    this.adoptLegacySession();
    const active = this.activeSlot();
    const rows: SessionSlot[] = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (!key?.startsWith(SESSION_KEY_PREFIX)) continue;
      const slot = key.slice(SESSION_KEY_PREFIX.length);
      const session = this.readSlot(slot);
      if (session) rows.push({ slot, user: session.user, active: slot === active });
    }
    return rows.sort((a, b) => a.slot.localeCompare(b.slot));
  }

  /**
   * Which stored session this tab is using: its own choice, else the last one signed
   * in on this browser. `''` in the tab's own record means it was detached.
   */
  private activeSlot(): string | null {
    const chosen = this.read('session', TAB_SLOT_KEY);
    if (chosen !== null) return chosen || null;
    return this.read('local', LAST_SLOT_KEY);
  }

  private readSlot(slot: string): AuthSession | null {
    const raw = this.read('local', SESSION_KEY_PREFIX + slot);
    if (!raw) return null;
    try {
      const session = JSON.parse(raw) as AuthSession;
      return session?.user?.role ? session : null;
    } catch {
      return null;
    }
  }

  /** Carries a session written before this change into its role's slot, once. */
  private adoptLegacySession(): void {
    const raw = this.read('local', LEGACY_SESSION_KEY);
    if (!raw) return;
    this.remove('local', LEGACY_SESSION_KEY);
    try {
      const session = JSON.parse(raw) as AuthSession;
      if (!session?.user?.role) return;
      const slot = slotOf(session.user.role);
      if (!this.read('local', SESSION_KEY_PREFIX + slot)) {
        this.write('local', SESSION_KEY_PREFIX + slot, raw);
      }
      if (this.read('local', LAST_SLOT_KEY) === null) {
        this.write('local', LAST_SLOT_KEY, slot);
      }
    } catch {
      // A corrupt value is simply dropped; the visitor signs in again.
    }
  }

  /**
   * Resolving the store is itself guarded: neither global exists while the public site
   * renders on the server, and both can throw outright — Safari in private mode, a
   * blocked third-party context. A sign-in must not die because of any of that.
   */
  private store(kind: 'local' | 'session'): Storage | null {
    try {
      const store = kind === 'local' ? localStorage : sessionStorage;
      return store ?? null;
    } catch {
      return null;
    }
  }
  private read(kind: 'local' | 'session', key: string): string | null {
    try { return this.store(kind)?.getItem(key) ?? null; } catch { return null; }
  }
  private write(kind: 'local' | 'session', key: string, value: string): void {
    try { this.store(kind)?.setItem(key, value); } catch { /* storage unavailable */ }
  }
  private remove(kind: 'local' | 'session', key: string): void {
    try { this.store(kind)?.removeItem(key); } catch { /* storage unavailable */ }
  }

  execute<T>(body: QueryBody): Promise<ApiResult<T>> { return this.request<T>('/data/query', body); }

  request<T = unknown>(path: string, body?: unknown, authenticated = true, extraHeaders?: Record<string, string>): Promise<ApiResult<T>> {
    return this.send<T>({ path, body, authenticated, headers: extraHeaders });
  }

  /**
   * The general form. `request` covers the GET/POST shorthand most callers want; this
   * one exists for the routes that are genuinely PUT or DELETE.
   */
  async send<T = unknown>(options: {
    path: string;
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    authenticated?: boolean;
    headers?: Record<string, string>;
  }): Promise<ApiResult<T>> {
    const { path, body, authenticated = true } = options;
    const request = () => {
      const headers: Record<string, string> = { 'Content-Type': 'application/json', ...options.headers };
      const accessToken = authenticated ? this.getSession()?.accessToken : null;
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      return {
        accessToken,
        response: fetch(`${this.apiUrl}${path}`, {
          method: options.method ?? (body === undefined ? 'GET' : 'POST'), headers,
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      };
    };

    let response: Response;
    try {
      const firstAttempt = request();
      response = await firstAttempt.response;
      if (
        authenticated &&
        response.status === 401 &&
        await this.recoverSession(firstAttempt.accessToken)
      ) {
        response = await request().response;
        if (response.status === 401) this.setSession(null);
      }
    } catch {
      return { data: null, error: { message: 'خطای ارتباط با سرور' } };
    }
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) return { data: null, error: { message: String(payload['message'] ?? payload['error'] ?? 'خطای ارتباط با سرور') } };
    if ('error' in payload && 'data' in payload) return payload as unknown as ApiResult<T>;
    return { data: payload as T, error: null };
  }

  /** Multipart to any endpoint — `storage.upload` is one caller, not the only one. */
  uploadForm<T = unknown>(path: string, body: FormData): Promise<ApiResult<T>> {
    return this.upload<T>(path, body);
  }

  private async upload<T>(path: string, body: FormData): Promise<ApiResult<T>> {
    const request = () => {
      const headers: Record<string, string> = {};
      const accessToken = this.getSession()?.accessToken ?? null;
      if (accessToken) headers['Authorization'] = `Bearer ${accessToken}`;
      return {
        accessToken,
        response: fetch(`${this.apiUrl}${path}`, { method: 'POST', headers, body }),
      };
    };

    const firstAttempt = request();
    let response = await firstAttempt.response;
    if (response.status === 401 && await this.recoverSession(firstAttempt.accessToken)) {
      response = await request().response;
      if (response.status === 401) this.setSession(null);
    }
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    return response.ok ? { data: payload as T, error: null } : { data: null, error: { message: String(payload['message'] ?? 'بارگذاری فایل ناموفق بود') } };
  }

  private async recoverSession(failedAccessToken: string | null | undefined): Promise<boolean> {
    const currentSession = this.getSession();
    if (!currentSession?.refreshToken) {
      this.setSession(null);
      return false;
    }

    // Another request may already have refreshed the session while this request was
    // in flight. In that case retry with the new access token instead of rotating the
    // refresh token a second time.
    if (failedAccessToken && currentSession.accessToken !== failedAccessToken) return true;
    if (this.refreshPromise) return this.refreshPromise;

    this.refreshPromise = (async () => {
      try {
        const response = await fetch(`${this.apiUrl}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: currentSession.refreshToken }),
        });
        if (!response.ok) {
          if (response.status === 401) this.setSession(null);
          return false;
        }
        const session = await response.json() as AuthSession;
        this.setSession(session);
        return true;
      } catch {
        // A temporary network failure must not destroy an otherwise valid session.
        return false;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }
}

export class QueryBuilder<T> implements PromiseLike<ApiResult<T[]>> {
  private readonly body: QueryBody;
  constructor(private readonly client: DataClient, table: string) {
    this.body = { table, operation: 'select', filters: [], orders: [], or: [] };
  }
  select(columns = '*', options?: { count?: 'exact'; head?: boolean }): this { this.body.select = columns; this.body.head = options?.head; return this; }
  insert(values: unknown): this { this.body.operation = 'insert'; this.body.values = values; return this; }
  update(values: unknown): this { this.body.operation = 'update'; this.body.values = values; return this; }
  delete(): this { this.body.operation = 'delete'; return this; }
  upsert(values: unknown): this { this.body.operation = 'upsert'; this.body.values = values; return this; }
  eq(column: string, value: unknown): this { return this.filter(column, 'eq', value); }
  neq(column: string, value: unknown): this { return this.filter(column, 'neq', value); }
  in(column: string, value: unknown[]): this { return this.filter(column, 'in', value); }
  is(column: string, value: unknown): this { return this.filter(column, 'is', value); }
  contains(column: string, value: unknown[]): this { return this.filter(column, 'contains', value); }
  or(expression: string): this { this.body.or?.push(expression); return this; }
  order(column: string, options: { ascending?: boolean; nullsFirst?: boolean } = {}): this { this.body.orders.push({ column, ...options }); return this; }
  limit(value: number): this { this.body.limit = value; return this; }
  single(): Promise<ApiResult<T>> { this.body.single = true; return this.client.execute<T>(this.body); }
  maybeSingle(): Promise<ApiResult<T>> { this.body.maybeSingle = true; return this.client.execute<T>(this.body); }
  then<TResult1 = ApiResult<T[]>, TResult2 = never>(
    onfulfilled?: ((value: ApiResult<T[]>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return this.client.execute<T[]>(this.body).then(onfulfilled, onrejected);
  }
  private filter(column: string, operator: Filter['operator'], value: unknown): this { this.body.filters.push({ column, operator, value }); return this; }
}
