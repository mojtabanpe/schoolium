import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '@schoolium/data-access';
import { AppButton } from '@schoolium/ui';

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [RouterLink, AppButton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header
      class="flex items-center justify-between border-b bg-card px-6 py-3"
    >
      <a routerLink="/" class="text-lg font-bold">پلتفرم مدرسه</a>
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
        <a routerLink="/login">
          <app-button size="sm" type="button">ورود</app-button>
        </a>
      }
    </header>
  `,
})
export class HeaderComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/']);
  }
}
