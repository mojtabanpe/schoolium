import {
  Component,
  ElementRef,
  inject,
  signal,
  afterNextRender,
} from '@angular/core';

interface Topic {
  title: string;
  excerpt: string;
  paragraphs: string[];
  icon: 'message' | 'mission' | 'vision' | 'space';
}

@Component({
  selector: 'gam-why',
  templateUrl: './why.html',
  styleUrl: './why.scss',
})
export class WhyComponent {
  private el = inject(ElementRef);

  activeTopic = signal<Topic | null>(null);

  topics: Topic[] = [
    {
      title: 'پیام مدیریت مدرسه',
      excerpt:
        'معرفی کوتاه رویکرد مدیریتی و ارتباط شفاف میان مدرسه، دانش‌آموزان و خانواده‌ها (متن نمونهٔ دمو).',
      icon: 'message',
      paragraphs: [
        'این بخش برای درج پیام خوش‌آمدگویی مدیر هر مدرسه در وب‌سایت اختصاصی اسکولیوم طراحی شده است (دادهٔ آزمایشی دمو).',
        'در نسخهٔ واقعی، مدیر مدرسه دیدگاه آموزشی، اولویت‌های سال تحصیلی و مسیر ارتباطی اولیا با کادر اجرایی را در این کارت منتشر می‌کند.',
      ],
    },
    {
      title: 'رویکرد آموزشی',
      excerpt:
        'ترکیب آموزش حضوری با ابزارهای دیجیتال، پیگیری مستمر پیشرفت تحصیلی و تکالیف (متن نمونهٔ دمو).',
      icon: 'mission',
      paragraphs: [
        'در مدرسه نمونه اسکولیوم، این متن نمونه نشان می‌دهد که چگونه رویکرد آموزشی، مهارت‌آموزی و ارزیابی مستمر هر مدرسه معرفی می‌شود (متن آزمایشی دمو).',
        'گزارش‌های حضور و غیاب، کارنامهٔ میان‌ترم و بازخورد دبیران به‌صورت یکپارچه از طریق پنل در دسترس خانواده‌ها قرار می‌گیرد.',
      ],
    },
    {
      title: 'چشم‌انداز مدرسه',
      excerpt:
        'پرورش مهارت‌های تحلیلی، کار گروهی و آمادگی برای آیندهٔ علمی و شغلی (متن نمونهٔ دمو).',
      icon: 'vision',
      paragraphs: [
        'چشم‌انداز هر مدرسه در قالب اسکولیوم کاملاً قابل ویرایش است؛ این متن نمونه صرفاً برای نمایش ساختار معرفی در نسخهٔ دمو درج شده است.',
      ],
    },
    {
      title: 'فضا و امکانات یادگیری',
      excerpt:
        'معرفی کلاس‌ها، آزمایشگاه‌ها، کارگاه‌های تخصصی و زیرساخت کلاس آنلاین مدرسه (متن نمونهٔ دمو).',
      icon: 'space',
      paragraphs: [
        'هر مدرسه می‌تواند شرح فضاهای آموزشی، کتابخانه، کارگاه‌ها و استانداردهای ایمنی محیط خود را در این بخش معرفی کند (محتوای آزمایشی دمو).',
      ],
    },
  ];

  constructor() {
    afterNextRender(() => {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add('visible');
            }
          });
        },
        { threshold: 0.15 },
      );

      const elements =
        this.el.nativeElement.querySelectorAll('.animate-on-scroll');
      elements.forEach((el: Element) => observer.observe(el));
    });
  }

  openTopic(topic: Topic): void {
    this.activeTopic.set(topic);
  }

  closeTopic(): void {
    this.activeTopic.set(null);
  }
}
