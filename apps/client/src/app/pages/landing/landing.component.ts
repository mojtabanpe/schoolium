import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  inject,
  OnDestroy,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { RequestService } from '@schoolium/data-access';
import { AppDialog, AppIcon, AppInput } from '@schoolium/ui';
import { environment } from '../../../environments/environment';
import { AdtraceService } from '../../core/adtrace.service';
import { REQUEST_PARAM } from '../../core/request-link';
import { captureUtmFromLocation, readStoredUtm } from '../../core/utm';
import { CONTENT_PAGES } from '../../content/pages.generated';
import { LANDING_FAQS, type LandingFaq } from './landing.seo-data';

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

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [RouterLink, AppIcon, AppDialog, AppInput],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingComponent implements OnInit, OnDestroy {
  private readonly requests = inject(RequestService);
  private readonly adtrace = inject(AdtraceService);
  private readonly reqDialog = viewChild.required(AppDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  /** One-click admin-panel demo (read-only) on the dashboard app. */
  readonly demoUrl = `${environment.dashboardUrl}/demo`;
  /** Public school site live demo origin. */
  readonly lpPages = CONTENT_PAGES.filter((p) => p.kind === 'page');
  readonly blogPages = CONTENT_PAGES.filter((p) => p.kind === 'blog');
  readonly siteDemoUrl = environment.siteDemoUrl;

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

  /** Real, owner-approved statements only — no unverified numbers. */
  readonly stats: { value: string; label: string }[] = [
    { value: '۳ روز', label: 'تحویل سایت و پنل' },
    { value: 'اختصاصی', label: 'سایت و دامنه‌ی هر مدرسه' },
    { value: 'فارسی', label: 'رابط کاربری راست‌به‌چپ' },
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
      title: 'نمرات و کارنامه',
      desc: 'ثبت و مشاهدهٔ نمرات دانش‌آموزان به تفکیک کلاس، با اعداد فارسی.',
    },
    {
      icon: 'lucideShieldCheck',
      title: 'دسترسی جدا برای هر نقش',
      desc: 'ورود امن و سطح دسترسی مجزا برای مدیر، معلم، دانش‌آموز و ولی.',
    },
    {
      icon: 'lucideMonitorSmartphone',
      title: 'کلاس آنلاین داخل پنل مدرسه',
      desc: 'برگزاری کلاس آنلاین و جلسات آموزشی مستقیم داخل پنل، بدون نیاز به ابزار جانبی.',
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
    { icon: 'lucideMonitorSmartphone', label: 'کلاس آنلاین داخل پنل مدرسه' },
    { icon: 'lucideGraduationCap', label: 'پروفایل معلمان' },
    { icon: 'lucideBarChart3', label: 'نمرات و کارنامه' },
    { icon: 'lucideClock', label: 'تقویم و زمان تهران' },
    {
      icon: 'lucideShieldCheck',
      label: 'دسترسی جدا برای مدیر، معلم، دانش‌آموز و ولی',
    },
    { icon: 'lucideLock', label: 'ورود امن' },
    { icon: 'lucidePalette', label: 'رابط فارسی و طراحی واکنش‌گرا' },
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
        'کلاس آنلاین داخل پنل مدرسه',
        'نمرات و کارنامه',
        'دسترسی جدا برای مدیر، معلم، دانش‌آموز و ولی',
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
        'مدیریت چند-مدرسه‌ای یکپارچه',
        'یکپارچه‌سازی و API اختصاصی',
        'پشتیبانی اختصاصی و همراهی در راه‌اندازی',
      ],
      cta: 'گفت‌وگوی فروش',
    },
  ];

  readonly faqs: LandingFaq[] = LANDING_FAQS;

  toggleMenu(): void {
    this.setMenuOpen(!this.menuOpen());
  }

  closeMenu(): void {
    this.setMenuOpen(false);
  }

  private setMenuOpen(open: boolean): void {
    this.menuOpen.set(open);
    if (typeof document !== 'undefined') {
      document.body.style.overflow = open ? 'hidden' : '';
    }
  }

  constructor() {
    // Browser only, so the prerendered HTML never contains an open dialog.
    afterNextRender(() => this.openRequestFromUrl());
  }

  private openRequestFromUrl(): void {
    if (!this.route.snapshot.queryParamMap.has(REQUEST_PARAM)) return;
    this.openRequest();
    // Drop only our param (UTM stays) so refresh/back does not reopen it.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [REQUEST_PARAM]: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  ngOnInit(): void {
    captureUtmFromLocation();
  }

  ngOnDestroy(): void {
    if (typeof document !== 'undefined') {
      document.body.style.overflow = '';
    }
  }

  toggleFaq(index: number): void {
    this.faqOpen.update((open) => (open === index ? null : index));
  }

  openRequest(plan?: string): void {
    this.closeMenu();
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
    const utm = readStoredUtm();
    this.requests
      .submit({
        fullName,
        contact,
        schoolName: this.formSchool().trim() || undefined,
        plan: this.formPlan() ?? undefined,
        message: this.formMessage().trim() || undefined,
        ...utm,
      })
      .subscribe({
        next: () => {
          void this.adtrace.trackSchoolRequestSubmitted();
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
