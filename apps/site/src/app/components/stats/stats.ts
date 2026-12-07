import {
  Component,
  signal,
  afterNextRender,
  ElementRef,
  inject,
} from '@angular/core';
import { formatCount } from '@schoolium/numerals';

interface Stat {
  label: string;
  suffix: string;
  target: number;
  current: number;
  icon: 'people' | 'students' | 'graduates' | 'percent' | 'area' | 'experience';
}

@Component({
  selector: 'gam-stats',
  templateUrl: './stats.html',
  styleUrl: './stats.scss',
})
export class StatsComponent {
  private el = inject(ElementRef);

  stats = signal<Stat[]>([
    { label: 'بخش مدیریتی در پنل', suffix: '+', target: 40, current: 0, icon: 'area' },
    { label: 'نقش کاربری مجزا', suffix: '', target: 5, current: 0, icon: 'people' },
    { label: 'صفحهٔ عمومی سایت مدرسه', suffix: '+', target: 10, current: 0, icon: 'experience' },
    { label: 'ماژول آموزشی و مالی', suffix: '+', target: 15, current: 0, icon: 'graduates' },
    { label: 'پشتیبانی راست‌به‌چپ فارسی', suffix: '٪', target: 100, current: 0, icon: 'percent' },
    { label: 'کاربر نمونه در دمو', suffix: '+', target: 10, current: 0, icon: 'students' },
  ]);

  private animated = false;

  fa(n: number): string {
    return formatCount(n);
  }

  constructor() {
    afterNextRender(() => {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting && !this.animated) {
              this.animated = true;
              this.animateCounters();
            }
          });
        },
        { threshold: 0.3 }
      );
      observer.observe(this.el.nativeElement);
    });
  }

  private animateCounters(): void {
    const duration = 2200;
    const steps = 66;
    const interval = duration / steps;
    let step = 0;

    const timer = setInterval(() => {
      step++;
      const progress = step / steps;
      const eased = 1 - Math.pow(1 - progress, 3);

      this.stats.update((stats) =>
        stats.map((s) => ({
          ...s,
          current: Math.round(s.target * eased),
        }))
      );

      if (step >= steps) {
        clearInterval(timer);
      }
    }, interval);
  }
}
