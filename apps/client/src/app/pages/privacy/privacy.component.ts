import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * Public privacy policy for schoolium.ir, dashboard.schoolium.ir and the
 * Schoolium Android app (ir.schoolium.app). Prerendered as static HTML.
 */
@Component({
  selector: 'app-privacy',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main
      class="mx-auto max-w-3xl px-5 py-10 leading-8 text-slate-700"
      dir="rtl"
    >
      <h1 class="mb-2 text-3xl font-bold text-slate-900">
        سیاست حریم خصوصی اسکولیوم
      </h1>
      <p class="mb-8 text-sm text-slate-500">آخرین به‌روزرسانی: ۱۸ آذر ۱۴۰۵</p>

      <p class="mb-6">
        این سیاست دربارهٔ وب‌سایت اسکولیوم (schoolium.ir)، پنل مدیریت مدرسه
        (dashboard.schoolium.ir)، کلاس آنلاین (room.schoolium.ir) و اپلیکیشن
        اندروید اسکولیوم (ir.schoolium.app) است و توضیح می‌دهد چه اطلاعاتی جمع
        می‌شود و چگونه از آن استفاده می‌کنیم.
      </p>

      <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">
        چه اطلاعاتی جمع می‌شود
      </h2>
      <ul class="list-disc space-y-2 pr-6">
        <li>
          <strong>اطلاعات حساب و مدرسه:</strong> اطلاعاتی که مدرسه یا خود کاربر
          در پنل وارد می‌کند؛ مانند نام، نام کاربری، شمارهٔ تماس و اطلاعات کلاس،
          نمره، حضور و غیاب، تکالیف و امور مالی. این اطلاعات متعلق به مدرسه است
          و فقط برای ارائهٔ خدمت به همان مدرسه استفاده می‌شود.
        </li>
        <li>
          <strong>فرم درخواست و تماس:</strong> نام، راه تماس و توضیحاتی که در
          فرم وب‌سایت وارد می‌کنید، فقط برای پاسخ‌گویی و راه‌اندازی خدمت.
        </li>
        <li>
          <strong>دوربین و میکروفون:</strong> فقط هنگام ورود به کلاس آنلاین و با
          اجازهٔ شما. اپلیکیشن این دسترسی را فقط به صفحه‌های امن پنل و کلاس
          آنلاین اسکولیوم می‌دهد.
        </li>
        <li>
          <strong>فایل‌ها:</strong> فقط فایل‌هایی که خودتان برای بارگذاری انتخاب
          می‌کنید.
        </li>
        <li>
          <strong>دادهٔ آماری نصب و بازدید:</strong> برای سنجش منبع نصب و بازدید
          از سرویس آماری Adtrace استفاده می‌شود که اطلاعاتی مانند شناسهٔ تبلیغاتی
          دستگاه، مدل دستگاه، نسخهٔ سیستم‌عامل و منبع نصب یا بازدید را ثبت
          می‌کند. اسکولیوم تبلیغ نمایش نمی‌دهد.
        </li>
      </ul>

      <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">
        استفاده از اطلاعات
      </h2>
      <ul class="list-disc space-y-2 pr-6">
        <li>ارائه، نگه‌داری و بهبود خدمات پنل مدرسه</li>
        <li>پشتیبانی فنی و پاسخ به درخواست‌ها</li>
        <li>شناخت این‌که کاربران از کجا با اسکولیوم آشنا می‌شوند</li>
      </ul>
      <p class="mt-4">
        اطلاعات کاربران فروخته نمی‌شود و فقط برای ارائهٔ همین خدمات در اختیار
        سرویس‌دهنده‌های فنی (میزبانی سرور، کلاس آنلاین و سرویس آماری) قرار
        می‌گیرد.
      </p>

      <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">
        نگه‌داری، امنیت و حذف
      </h2>
      <p>
        اطلاعات روی سرورهای اسکولیوم نگه‌داری می‌شود و ارتباط با سرور
        رمزنگاری‌شده (HTTPS) است. برای اصلاح یا حذف اطلاعات می‌توانید به مدرسهٔ
        خود یا از راه‌های زیر به پشتیبانی اسکولیوم پیام دهید.
      </p>

      <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">
        کودکان و دانش‌آموزان
      </h2>
      <p>
        حساب دانش‌آموزان را مدرسه می‌سازد و مدیریت می‌کند و مدرسه مسئول گرفتن
        رضایت لازم از اولیا است.
      </p>

      <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">
        تغییرات این سیاست
      </h2>
      <p>
        در صورت تغییر، نسخهٔ تازه در همین صفحه با تاریخ به‌روزرسانی منتشر می‌شود.
      </p>

      <h2 class="mb-3 mt-8 text-xl font-bold text-slate-900">تماس با ما</h2>
      <ul class="list-disc space-y-2 pr-6">
        <li>
          ایمیل:
          <a
            class="text-emerald-700 underline"
            href="mailto:memnpe@gmail.com"
            dir="ltr"
            >memnpe&#64;gmail.com</a
          >
        </li>
        <li>
          فرم تماس در وب‌سایت:
          <a class="text-emerald-700 underline" routerLink="/">schoolium.ir</a>
          (دکمهٔ «تماس با ما»)
        </li>
      </ul>
    </main>
  `,
})
export class PrivacyComponent {}
