import {
  Component,
  computed,
  inject,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { SessionSlot } from '@schoolium/data-client';
import { AuthService } from '../../../core/services/auth';
import { DatabaseService } from '../../../core/services/database.service';
import { PersianCountPipe } from '@schoolium/numerals-ui';
import { AppIcon } from '@schoolium/ui';

interface NotificationRow {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

@Component({
  selector: 'gam-navbar',
  host: { class: 'block relative z-20' },
  imports: [PersianCountPipe, RouterLink, AppIcon],
  templateUrl: './navbar.html',
})
export class Navbar implements OnInit {
  toggleSidebar = output<void>();

  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly database = inject(DatabaseService);

  protected readonly notifications = signal<NotificationRow[]>([]);
  protected readonly notificationsOpen = signal(false);
  protected readonly notifCount = computed(
    () => this.notifications().filter((item) => !item.readAt).length,
  );

  async ngOnInit() {
    const { data } =
      await this.database.client.request<NotificationRow[]>('/notifications');
    this.notifications.set(data ?? []);
  }

  protected async openNotification(item: NotificationRow) {
    if (!item.readAt) {
      await this.database.client.request(`/notifications/${item.id}/read`, {});
      this.notifications.update((rows) =>
        rows.map((row) =>
          row.id === item.id
            ? { ...row, readAt: new Date().toISOString() }
            : row,
        ),
      );
    }
    this.notificationsOpen.set(false);
    if (item.link) await this.router.navigateByUrl(item.link);
  }

  protected async signOut() {
    await this.auth.signOut();
    this.router.navigate(['/login']);
  }

  /** Accounts signed in on this browser, so a tab can be pointed at another one. */
  protected readonly accounts = signal<SessionSlot[]>([]);
  protected readonly accountsOpen = signal(false);

  protected readonly roleLabel = (role: string) =>
    ({
      SUPER_ADMIN: 'مدیر ارشد',
      ADMIN: 'مدیر',
      TEACHER: 'معلم',
      STAFF: 'کادر مدرسه',
      STUDENT: 'دانش‌آموز',
      PARENT: 'والدین',
    })[role.toUpperCase()] ?? role;

  protected toggleAccounts() {
    if (!this.accountsOpen()) this.accounts.set(this.auth.slots());
    this.accountsOpen.set(!this.accountsOpen());
  }

  /**
   * Sign in as someone else **beside** this session rather than instead of it: the
   * current tab lets go of its account, the others keep theirs. Each role has its own
   * stored session, so a student, a teacher and an admin can be open at once.
   */
  protected async switchTo(slot: string) {
    this.accountsOpen.set(false);
    if (await this.auth.useSlot(slot)) {
      // Straight to the dashboard: the screen this tab is on may not be one the new
      // role may open, and `navGuard` would bounce it anyway.
      await this.router.navigate(['/dashboard']);
    }
  }
}
