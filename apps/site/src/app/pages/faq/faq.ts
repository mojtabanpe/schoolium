import { Component, signal } from '@angular/core';
import { NavbarComponent } from '../../components/navbar/navbar';
import { FooterComponent } from '../../components/footer/footer';

interface FaqItem {
  q: string;
  /** rendered as separate paragraphs; a leading "— " marks a bullet line */
  a: string[];
}

interface FaqGroup {
  title: string;
  items: FaqItem[];
}

@Component({
  selector: 'gam-faq',
  templateUrl: './faq.html',
  styleUrl: './faq.scss',
  imports: [NavbarComponent, FooterComponent],
})
export class FaqPage {
  /** key is `${groupIndex}-${itemIndex}` */
  private open = signal<string | null>(null);

  readonly groups: FaqGroup[] = [
    {
      title: 'سؤالات عمومی مدرسه (نمونهٔ دمو)',
      items: [
        {
          q: 'این صفحه در وب‌سایت واقعی هر مدرسه چه کاربردی دارد؟',
          a: [
            'این پرسش‌ها محتوای نمونهٔ قالب اسکولیوم هستند. هر مدرسه هنگام راه‌اندازی، پرسش‌های پرتکرار و پاسخ‌های اختصاصی خود (مقاطع، رشته‌ها، ساعات فعالیت و امکانات) را در این بخش قرار می‌دهد.',
          ],
        },
        {
          q: 'اولیا و دانش‌آموزان چگونه به پنل مدرسه دسترسی دارند؟',
          a: [
            'هر دانش‌آموز، ولی، معلم و عضو کادر مدرسه حساب اختصاصی خود را دارد و می‌تواند حضور و غیاب، نمرات، تکالیف، آزمون‌ها و وضعیت مالی را به‌صورت آنلاین پیگیری کند.',
          ],
        },
        {
          q: 'آیا امکانات مدرسه و کادر آموزشی در سایت نمایش داده می‌شود؟',
          a: [
            'بله؛ معرفی مقاطع، رشته‌ها، امکانات، کادر مدرسه، اخبار و افتخارات مستقیماً از پنل مدیریت مدرسه قابل ویرایش و انتشار است.',
          ],
        },
      ],
    },
    {
      title: 'پیش‌ثبت‌نام و پذیرش (نمونهٔ دمو)',
      items: [
        {
          q: 'فرآیند پیش‌ثبت‌نام آنلاین چگونه انجام می‌شود؟',
          a: [
            'متقاضیان فرم صفحهٔ «پیش‌ثبت‌نام» را تکمیل می‌کنند و درخواست بلافاصله در بخش پذیرش پنل مدیر مدرسه ثبت می‌شود (در نسخهٔ دمو این بخش صرفاً برای نمایش است).',
          ],
        },
        {
          q: 'پاسخ‌گویی به درخواست همکاری معلمان چگونه است؟',
          a: [
            'متقاضیان تدریس و همکاری می‌توانند از طریق صفحهٔ «همکاری با ما» مشخصات خود را ارسال کنند تا در پنل مدیریت بررسی شود.',
          ],
        },
      ],
    },
    {
      title: 'امور آموزشی و مالی (نمونهٔ دمو)',
      items: [
        {
          q: 'آیا کلاس آنلاین و آزمون اینترنتی در سامانه وجود دارد؟',
          a: [
            'بله؛ برگزاری کلاس آنلاین، آرشیو جزوه‌ها، ارسال تکلیف و آزمون آنلاین در زیرساخت اسکولیوم پیش‌بینی شده است و متناسب با نیاز هر مدرسه فعال می‌شود.',
          ],
        },
        {
          q: 'اطلاع‌رسانی دربارهٔ شهریه و اقساط چگونه انجام می‌شود؟',
          a: [
            'طرح‌های شهریه، صورت‌حساب‌ها و وضعیت اقساط توسط واحد مالی هر مدرسه تعریف می‌شود و اولیا جزئیات را در پنل خود مشاهده می‌کنند.',
          ],
        },
      ],
    },
  ];

  key(groupIndex: number, itemIndex: number): string {
    return `${groupIndex}-${itemIndex}`;
  }

  isOpen(groupIndex: number, itemIndex: number): boolean {
    return this.open() === this.key(groupIndex, itemIndex);
  }

  toggle(groupIndex: number, itemIndex: number): void {
    const k = this.key(groupIndex, itemIndex);
    this.open.update((current) => (current === k ? null : k));
  }
}
