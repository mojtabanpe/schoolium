import { Component, inject, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth';

@Component({
  selector: 'schoolium-demo-entry',
  imports: [RouterLink],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-gray-50 p-4" dir="rtl">
      <div class="bg-white rounded-xl shadow-lg p-8 w-full max-w-sm text-center space-y-4">
        <img src="/logo.svg" alt="اسکولیوم" class="h-9 w-auto mx-auto" />
        <h1 class="text-lg font-bold text-gray-800">ورود به دموی کامل اسکولیوم</h1>
        @if (error()) {
          <div class="bg-red-50 border border-red-200 text-red-700 rounded-md px-4 py-3 text-sm">
            {{ error() }}
          </div>
          <a routerLink="/login" class="inline-block text-sm text-emerald-700 hover:underline">
            بازگشت به صفحهٔ ورود
          </a>
        } @else {
          <p class="text-sm text-gray-500">در حال آماده‌سازی نشست دمو (فقط خواندنی)...</p>
        }
      </div>
    </div>
  `,
})
export class DemoEntry implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly error = signal<string | null>(null);

  async ngOnInit() {
    await this.auth.ready;
    const result = await this.auth.signInDemo();
    if (result.error) {
      this.error.set(result.error);
      return;
    }
    this.router.navigate(['/dashboard']);
  }
}
