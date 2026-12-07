import { Component, computed, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AuthService } from '../../../core/services/auth';
import { Sidebar } from '../sidebar/sidebar';
import { Navbar } from '../navbar/navbar';

function injectOptionalAuth(): AuthService | null {
  try {
    return inject(AuthService, { optional: true });
  } catch {
    return null;
  }
}

@Component({
  selector: 'gam-layout',
  imports: [RouterOutlet, Sidebar, Navbar],
  templateUrl: './layout.html',
})
export class Layout {
  private readonly auth = injectOptionalAuth();
  protected readonly desktopOpen = signal(true);
  protected readonly mobileOpen = signal(false);
  protected readonly isDemo = computed(() => Boolean(this.auth?.isDemo()));

  protected toggleSidebar() {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      this.desktopOpen.update((open) => !open);
      return;
    }
    this.mobileOpen.update((open) => !open);
  }
}
