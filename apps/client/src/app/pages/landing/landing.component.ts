import {
  ChangeDetectionStrategy,
  Component,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { RequestService } from '@schoolium/data-access';
import { AppDialog, AppIcon, AppInput } from '@schoolium/ui';
import { environment } from '../../../environments/environment';

interface Feature {
  icon: string;
  title: string;
  desc: string;
}
interface Step {
  icon: string;
  title: string;
  desc: string;
}
interface Module {
  icon: string;
  label: string;
}
interface Plan {
  name: string;
  price: string;
  period: string;
  blurb: string;
  features: string[];
  highlight?: boolean;
  cta: string;
}
interface Faq {
  q: string;
  a: string;
}

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [RouterLink, AppIcon, AppDialog, AppInput],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingComponent {
  private readonly requests = inject(RequestService);
  private readonly reqDialog = viewChild.required(AppDialog);

  /** One-click admin-panel demo (read-only) on the dashboard app. */
  readonly demoUrl = `${environment.dashboardUrl}/demo`;

  readonly menuOpen = signal(false);
  readonly faqOpen = signal<number | null>(0);

  readonly formName = signal('');
  readonly formContact = signal('');
  readonly formSchool = signal('');
  readonly formMessage = signal('');
  readonly formPlan = signal<string | null>(null);
  readonly submitting = signal(false);
  readonly submitted = signal(false);
  readonly formError = signal<string | null>(null);

  readonly navLinks: { label: string; href: string }[] = [
    { label: 'امکانات', href: '#features' },
    { label: 'نحوه کار', href: '#how' },
    { label: 'پلتفرم', href: '#platform' },
    { label: 'تعرفه', href: '#pricing' },
    { label: 'پرسش‌ها', href: '#faq' },
  ];

  readonly stats: { value: string; label: string }[] = [
    { value: '۱۰۰+', label: 'مدرسه‌ی فعال' },
    { value: '۳ روز', label: 'تحویل سایت و پنل' },
    { value: '۹۹.۹٪', label: 'در دسترس بودن' },
  ];

  readonly features: Feature[] = [
    {
      icon: 'lucideGlobe',
      title: 'وب‌سایت اختصاصی مدرسه',
      desc: 'دامنه و هویت بصری ویژه‌ی هر مدرسه، با صفحه‌ی معرفی، اخبار و تماس.',
    },
    {
      icon: 'lucideLayoutDashboard',
      title: 'پنل مدیریت کامل',
      desc: 'مدیریت مدارس، کلاس‌ها، معلمان و دانش‌آموزان در یک داشبورد یکپارچه.',
    },
    {
      icon: 'lucideCalendarDays',
      title: 'کلاس و برنامه هفتگی',
      desc: 'زمان‌بندی کلاس‌ها با منطقه‌ی زمانی تهران و مدیریت ظرفیت و ثبت‌نام.',
    },
    {
      icon: 'lucideClipboardList',
      title: 'امتحان و نمره',
      desc: 'آزمون آنلاین، ثبت نمرات و صدور کارنامه با اعداد فارسی.',
    },
    {
      icon: 'lucideShieldCheck',
      title: 'احراز هویت نقش‌محور',
      desc: 'دسترسی مدیر، معلم، دانش‌آموز و ولی با گاردهای امن و توکن قابل‌ابطال.',
    },
    {
      icon: 'lucidePalette',
      title: 'رابط فارسی و راست‌به‌چپ',
      desc: 'تایپوگرافی وزیرمتن، چیدمان RTL و جزئیات بصری دقیق و مدرن.',
    },
  ];

  readonly steps: Step[] = [
    {
      icon: 'lucideFileText',
      title: 'درخواست بدهید',
      desc: 'مدرسه در چند دقیقه فرم درخواست سایت را تکمیل می‌کند.',
    },
    {
      icon: 'lucideWand2',
      title: 'ما راه‌اندازی می‌کنیم',
      desc: 'پلتفرم را با تمام امکانات برای مدرسه‌ی شما راه‌اندازی می‌کنیم.',
    },
    {
      icon: 'lucideGauge',
      title: 'تحویل و مدیریت',
      desc: 'پنل مدیریت به مدرسه تحویل داده می‌شود؛ محتوای خود را مدیریت کنید.',
    },
  ];

  readonly modules: Module[] = [
    { icon: 'lucideBuilding2', label: 'مدیریت چند-مدرسه‌ای' },
    { icon: 'lucideUsers', label: 'کلاس و ثبت‌نام دانش‌آموز' },
    { icon: 'lucideGraduationCap', label: 'پروفایل معلمان' },
    { icon: 'lucideClipboardList', label: 'امتحان آنلاین' },
    { icon: 'lucideBarChart3', label: 'نمرات و کارنامه' },
    { icon: 'lucideLayoutDashboard', label: 'داشبورد تحلیلی' },
    { icon: 'lucideClock', label: 'تقویم و زمان تهران' },
    { icon: 'lucideShieldCheck', label: 'احراز هویت JWT + نقش‌ها' },
    { icon: 'lucideLock', label: 'رفرش‌توکن قابل‌ابطال' },
    { icon: 'lucidePalette', label: 'رابط فارسی و RTL' },
    { icon: 'lucideMonitorSmartphone', label: 'طراحی واکنش‌گرا' },
    { icon: 'lucideBell', label: 'اعلان و پیام‌رسان' },
  ];

  readonly plans: Plan[] = [
    {
      name: 'پایه',
      price: 'تماس بگیرید',
      period: 'قیمت‌گذاری بر اساس نیاز مدرسه',
      blurb: 'برای مدارس کوچکی که می‌خواهند آنلاین شوند.',
      features: [
        'وب‌سایت معرفی مدرسه',
        'فرم تماس و اخبار',
        'دامنه‌ی اختصاصی',
        'پشتیبانی ایمیلی',
      ],
      cta: 'درخواست قیمت',
    },
    {
      name: 'حرفه‌ای',
      price: 'تماس بگیرید',
      period: 'قیمت‌گذاری بر اساس نیاز مدرسه',
      blurb: 'پلتفرم کامل مدیریت آموزش برای مدارس فعال.',
      features: [
        'همه‌ی امکانات پایه',
        'پنل مدیریت کلاس و دانش‌آموز',
        'امتحان آنلاین و کارنامه',
        'نقش‌های کاربری چندسطحی',
        'پشتیبانی اولویت‌دار',
      ],
      highlight: true,
      cta: 'درخواست قیمت',
    },
    {
      name: 'سازمانی',
      price: 'تماس بگیرید',
      period: 'قیمت‌گذاری بر اساس نیاز مدرسه',
      blurb: 'برای مجموعه‌ها و مناطق چند-مدرسه‌ای.',
      features: [
        'همه‌ی امکانات حرفه‌ای',
        'چند-مدرسه‌ای و گزارش‌گیری مرکزی',
        'یکپارچه‌سازی و API اختصاصی',
        'SLA و مدیر حساب اختصاصی',
      ],
      cta: 'گفت‌وگوی فروش',
    },
  ];

  readonly faqs: Faq[] = [
    {
      q: 'راه‌اندازی سایت مدرسه چقدر طول می‌کشد؟',
      a: 'سایت و پنل مدیریت مدرسه‌ی شما حداکثر ۳ روز پس از تکمیل درخواست، با تمام امکانات آماده‌ی بهره‌برداری تحویل داده می‌شود.',
    },
    {
      q: 'آیا دامنه‌ی اختصاصی ارائه می‌دهید؟',
      a: 'بله. برای هر مدرسه دامنه‌ی اختصاصی و گواهی امنیتی فعال می‌شود و هویت بصری مدرسه روی سایت اعمال می‌گردد.',
    },
    {
      q: 'پنل مدیریت چه امکاناتی دارد؟',
      a: 'مدیریت مدارس، کلاس‌ها، معلمان، دانش‌آموزان، امتحان آنلاین، نمرات و کارنامه، داشبورد تحلیلی و نقش‌های کاربری — همه به‌صورت یکپارچه در اختیار مدرسه قرار می‌گیرد.',
    },
    {
      q: 'داده‌ها امن هستند؟',
      a: 'بله. احراز هویت مبتنی بر JWT با رفرش‌توکن‌های قابل‌ابطال، گاردهای نقش‌محور و ذخیره‌ی رمزنگاری‌شده‌ی رمز عبور اعمال شده است.',
    },
    {
      q: 'امکان ارتقا یا تغییر پلن وجود دارد؟',
      a: 'بله، هر زمان می‌توانید به پلن بالاتر ارتقا دهید یا پلن سازمانی سفارشی درخواست کنید.',
    },
  ];

  toggleMenu(): void {
    this.menuOpen.update((v) => !v);
  }

  toggleFaq(index: number): void {
    this.faqOpen.update((open) => (open === index ? null : index));
  }

  openRequest(plan?: string): void {
    this.submitted.set(false);
    this.formError.set(null);
    this.formPlan.set(plan ?? null);
    this.reqDialog().open();
  }

  submitRequest(): void {
    const fullName = this.formName().trim();
    const contact = this.formContact().trim();
    if (!fullName || !contact) {
      this.formError.set('نام و راه تماس الزامی است.');
      return;
    }
    this.submitting.set(true);
    this.formError.set(null);
    this.requests
      .submit({
        fullName,
        contact,
        schoolName: this.formSchool().trim() || undefined,
        plan: this.formPlan() ?? undefined,
        message: this.formMessage().trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.submitting.set(false);
          this.submitted.set(true);
          this.formName.set('');
          this.formContact.set('');
          this.formSchool.set('');
          this.formMessage.set('');
          this.formPlan.set(null);
        },
        error: () => {
          this.submitting.set(false);
          this.formError.set('ارسال ناموفق بود. لطفاً دوباره تلاش کنید.');
        },
      });
  }
}
