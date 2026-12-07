import { computed, inject, Injectable, signal } from '@angular/core';
import type { AuthSession, SessionSlot } from '@schoolium/data-client';
import type { Profile, UserRole } from '@schoolium/models';
import { DatabaseService } from './database.service';

const ROLES: readonly UserRole[] = [
  'super_admin',
  'admin',
  'teacher',
  'student',
  'parent',
];

/** The API sends the Prisma enum (`STUDENT`); the app speaks in lower case. */
function toRole(value: string | null | undefined): UserRole | null {
  const normalized = value?.toLowerCase() as UserRole | undefined;
  return normalized && ROLES.includes(normalized) ? normalized : null;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly database = inject(DatabaseService);
  private get client() {
    return this.database.client;
  }

  readonly _session = signal<AuthSession | null>(null);
  readonly _profile = signal<Profile | null>(null);
  readonly _permissions = signal<string[]>([]);

  readonly isLoggedIn = computed(() => !!this._session());

  /**
   * The role comes from the **session**, which every signed-in account has, and only
   * falls back to the profile row.
   *
   * It used to be read from `profiles` alone. Students and parents cannot read that
   * table — it is staff-only in the data gateway, deliberately — so their profile load
   * failed, `role()` stayed null, and the sidebar's "must be a super admin then"
   * fallback showed them the whole administrator menu. The session is issued by the
   * API at sign-in and carries the role it just authenticated.
   */
  readonly role = computed(
    (): UserRole | null =>
      toRole(this._session()?.user.role) ?? this._profile()?.role ?? null,
  );

  /** Whatever we can put in the sidebar footer, session first for the same reason. */
  readonly displayName = computed(
    () => this._profile()?.full_name ?? this._session()?.user.fullName ?? '',
  );
  /** The photo the office put on file (P9-4), shown beside the name wherever it appears. */
  readonly avatarUrl = computed(() => this._profile()?.avatar_url || null);

  readonly isSuperAdmin = computed(() => this.role() === 'super_admin');
  readonly isAdmin = computed(() => this.role() === 'admin');
  readonly isTeacher = computed(() => this.role() === 'teacher');
  /** P12-6. A member of the school's staff who is not a teacher. */
  readonly isStaff = computed(() => this.role() === 'staff');
  readonly isStudent = computed(() => this.role() === 'student');
  readonly isParent = computed(() => this.role() === 'parent');
  readonly isDemo = computed(() => Boolean(this._session()?.user.isDemo));

  readonly ready: Promise<void>;

  constructor() {
    this.client.auth.onSessionChange((session) => {
      this._session.set(session);
      this._permissions.set(session?.user.permissions ?? []);
      if (!session) this._profile.set(null);
    });
    this.ready = this.init();
  }

  private async init(): Promise<void> {
    const {
      data: { session },
    } = await this.client.auth.getSession();
    this._session.set(session);
    if (session) {
      this._permissions.set(session.user.permissions);
      await this.loadProfile();
    }
  }

  /**
   * `GET /users/me` rather than a `profiles` query: it answers for the caller only and
   * is open to every role, so a student sees their own name and photo (P9-4).
   */
  async loadProfile(): Promise<void> {
    const { data } = await this.client.request<Profile>('/users/me');
    if (data) this._profile.set(data as Profile);
  }

  hasPermission(permission: string): boolean {
    if (this.isSuperAdmin()) return true;
    return this._permissions().includes(permission);
  }

  async signIn(
    username: string,
    password: string,
  ): Promise<{ error: string | null }> {
    let data, error;
    try {
      ({ data, error } = await this.client.auth.signInWithPassword({
        email: username,
        password,
      }));
    } catch {
      // Same hang as `requestLoginCode` below: an unreachable API rejects rather
      // than answering, and the login button would spin with nothing said.
      return { error: 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید.' };
    }
    if (error || !data)
      return { error: error?.message ?? 'نام کاربری یا رمز عبور اشتباه است' };
    this._session.set(data);
    await this.loadProfile();
    return { error: null };
  }

  async signInDemo(): Promise<{ error: string | null }> {
    let data, error;
    try {
      ({ data, error } = await this.client.auth.signInDemo());
    } catch {
      return { error: 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید.' };
    }
    if (error || !data)
      return { error: error?.message ?? 'ورود به حالت دمو با خطا مواجه شد' };
    this._session.set(data);
    await this.loadProfile();
    return { error: null };
  }

  /**
   * P13-8. Ask for a login code. The answer is the same for any well-formed number, so
   * the screen can only say "if this number belongs to the school, the code is on its
   * way" — never whether it does.
   */
  async requestLoginCode(phone: string): Promise<{ error: string | null; resendAfterSeconds: number }> {
    // `fetch` rejects rather than answering when the API cannot be reached at all —
    // a phone that lost signal mid-tap, most of the time. Left to propagate it would
    // skip the `loading.set(false)` on the screen and spin forever with nothing said.
    try {
      const { data, error } = await this.client.auth.requestOtp(phone);
      return {
        error: error?.message ?? null,
        resendAfterSeconds: data?.resendAfterSeconds ?? 90,
      };
    } catch {
      return { error: 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید.', resendAfterSeconds: 90 };
    }
  }

  /** Log in with that code; the session is stored exactly as a password login's is. */
  async signInWithLoginCode(phone: string, code: string): Promise<{ error: string | null }> {
    let result;
    try {
      result = await this.client.auth.verifyOtp(phone, code);
    } catch {
      return { error: 'ارتباط با سرور برقرار نشد. اتصال خود را بررسی کنید.' };
    }
    if (result.error || !result.data) return { error: result.error?.message ?? 'کد وارد‌شده درست نیست' };
    this._session.set(result.data);
    await this.loadProfile();
    return { error: null };
  }

  /**
   * Every account signed in on this browser. Each role has its own stored session, so
   * a student, a teacher and an admin can be open in three tabs at once.
   */
  slots(): SessionSlot[] {
    return this.client.slots();
  }

  /** Switch this tab to another account that is already signed in here. */
  async useSlot(slot: string): Promise<boolean> {
    const session = this.client.useSlot(slot);
    if (!session) return false;
    this._session.set(session);
    this._permissions.set(session.user.permissions);
    this._profile.set(null);
    await this.loadProfile();
    return true;
  }

  async signOut(): Promise<void> {
    await this.client.auth.signOut();
    this._session.set(null);
    this._profile.set(null);
    this._permissions.set([]);
  }
}
