import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppButton, AppIcon } from '@schoolium/ui';

@Component({
  selector: 'app-not-found',
  standalone: true,
  imports: [RouterLink, AppButton, AppIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main
      class="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center"
    >
      <app-icon name="lucideSchool" size="32" class="text-muted-foreground" />
      <p class="text-sm font-medium text-muted-foreground">۴۰۴</p>
      <h1 class="text-2xl font-bold">صفحه پیدا نشد</h1>
      <p class="text-sm text-muted-foreground">
        نشانی واردشده وجود ندارد یا جابه‌جا شده است.
      </p>
      <a routerLink="/">
        <app-button type="button">بازگشت به صفحهٔ اصلی</app-button>
      </a>
    </main>
  `,
})
export class NotFoundComponent {}
