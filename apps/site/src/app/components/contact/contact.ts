import {
  Component,
  ElementRef,
  inject,
  signal,
  afterNextRender,
} from '@angular/core';
import { database } from '../../core/database';
import { SsrCache } from '../../core/ssr-cache';

interface ContactInfo {
  address: string;
  phone: string;
  email: string;
  telegram_url: string;
  rubika: string;
  rubika_url: string;
  instagram: string;
  instagram_url: string;
  postal_code: string;
}

const DEFAULT_CONTACT: ContactInfo = {
  address: 'تهران، خیابان نمونه، پلاک ۱ (دادهٔ آزمایشی دمو)',
  phone: '021-00000000',
  email: 'demo@schoolium.ir',
  telegram_url: '',
  rubika: '',
  rubika_url: '',
  instagram: '',
  instagram_url: '',
  postal_code: '0000000000',
};

/** SsrCache key for the merged contact info. */
const KEY = 'settings.contact';

@Component({
  selector: 'gam-contact',
  templateUrl: './contact.html',
  styleUrl: './contact.scss',
})
export class ContactComponent {
  private el = inject(ElementRef);
  private readonly cache = inject(SsrCache);

  info = signal<ContactInfo>(DEFAULT_CONTACT);

  /** opens the address in the user's map app */
  readonly mapUrl =
    'https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent('تهران');

  constructor() {
    afterNextRender(() => this.observeReveal());
    if (!this.applyFromCache()) void this.loadSettings();
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<ContactInfo>(KEY);
    if (cached === undefined) return false;
    this.info.set(cached);
    return true;
  }

  private async loadSettings(): Promise<void> {
    try {
      const merged = await this.cache.resolve(KEY, async () => {
        const { data, error } = await database
          .from('site_settings')
          .select('key, value');
        if (error) throw error;

        const m = { ...DEFAULT_CONTACT };
        for (const row of data ?? []) {
          if (row.key in m && row.value) {
            m[row.key as keyof ContactInfo] = row.value;
          }
        }
        return m;
      });
      this.info.set(merged);
    } catch {
      // keep defaults
    }
  }

  private observeReveal(): void {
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

    this.el.nativeElement
      .querySelectorAll('.animate-on-scroll')
      .forEach((el: Element) => observer.observe(el));
  }
}
