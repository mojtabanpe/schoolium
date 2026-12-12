import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@schoolium/data-access';
import { AppButton } from '@schoolium/ui';
import { environment } from '../../environments/environment';
import { REQUEST_QUERY } from '../core/request-link';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterLink, AppButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header
      class="flex flex-wrap items-center justify-between gap-3 border-b bg-card px-4 py-3 sm:px-6"
    >
      <a routerLink="/" class="text-lg font-bold">اسکولیوم</a>
      @if (auth.isAuthenticated()) {
        <div class="flex items-center gap-3">
          <span class="text-sm text-muted-foreground">
            {{ auth.user()?.displayName }}
          </span>
          <app-button variant="outline" size="sm" (click)="logout()"
            >خروج</app-button
          >
        </div>
      } @else {
        <nav class="flex flex-wrap items-center justify-end gap-3">
          <a
            [href]="demoUrl"
            target="_blank"
            rel="noopener"
            class="text-sm font-medium underline"
            >دموی زندهٔ پنل</a
          >
          <a routerLink="/" [queryParams]="requestQuery">
            <app-button size="sm" type="button">درخواست سایت</app-button>
          </a>
          <a routerLink="/login">
            <app-button variant="outline" size="sm" type="button"
              >ورود</app-button
            >
          </a>
        </nav>
      }
    </header>
  `,
})
export class HeaderComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly demoUrl = `${environment.dashboardUrl}/demo`;
  readonly requestQuery = REQUEST_QUERY;

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/']);
  }
}
