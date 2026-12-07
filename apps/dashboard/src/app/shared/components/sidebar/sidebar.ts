import { Component, computed, inject, output } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AppIcon } from '@schoolium/ui';
import { AuthService } from '../../../core/services/auth';
import type { NavGroup, NavItem } from '../../navigation';
import { NAV_GROUPS, navItemsFor } from '../../navigation';

export type { NavGroup, NavItem } from '../../navigation';
export { ALL_NAV_ITEMS } from '../../navigation';

@Component({
  selector: 'gam-sidebar',
  imports: [RouterLink, RouterLinkActive, AppIcon],
  templateUrl: './sidebar.html',
})
export class Sidebar {
  closeMobile = output<void>();

  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  /** The menu and `navGuard` read the same list — see `shared/navigation.ts`. */
  protected readonly navItems = computed((): NavItem[] =>
    navItemsFor(this.auth.role(), (permission) =>
      this.auth.hasPermission(permission),
    ),
  );

  protected readonly primaryItems = computed(() =>
    this.navItems().filter((item) => item.group === 'primary'),
  );

  protected readonly navGroups = computed((): NavGroup[] =>
    NAV_GROUPS.map((group) => ({
      ...group,
      items: this.navItems().filter((item) => item.group === group.id),
    })).filter((group) => group.items.length > 0),
  );

  protected isGroupActive(group: NavGroup): boolean {
    return group.items.some((item) => this.router.url.startsWith(item.path));
  }

  protected readonly roleLabel = computed(() => {
    const r = this.auth.role();
    const map: Record<string, string> = {
      super_admin: 'مدیر ارشد',
      admin: 'مدیر',
      teacher: 'معلم',
      staff: 'کادر مدرسه',
      student: 'دانش‌آموز',
      parent: 'والدین',
    };
    return r ? (map[r] ?? r) : '';
  });
}
