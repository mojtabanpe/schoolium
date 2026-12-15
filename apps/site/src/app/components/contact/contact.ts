import {
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  afterNextRender,
} from '@angular/core';
import { environment } from '../../../environments/environment';
import { database } from '../../core/database';
import { SiteProfileService } from '../../core/site-profile.service';
import { SiteHomeSectionsService } from '../../core/site-home-sections.service';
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

const EMPTY_CONTACT: ContactInfo = {
  address: '',
  phone: '',
  email: '',
  telegram_url: '',
  rubika: '',
  rubika_url: '',
  instagram: '',
  instagram_url: '',
  postal_code: '',
};

const DEMO_CONTACT: ContactInfo = {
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
  private readonly profile = inject(SiteProfileService);
  private readonly sections = inject(SiteHomeSectionsService);

  info = signal<ContactInfo>(
    environment.siteProfile === 'demo'
      ? { ...DEMO_CONTACT }
      : { ...EMPTY_CONTACT },
  );

  readonly showSection = computed(() => {
    if (this.profile.isDemoProfile) return true;
    const i = this.info();
    return !!(
      i.address?.trim() ||
      i.phone?.trim() ||
      i.email?.trim() ||
      i.postal_code?.trim() ||
      i.telegram_url?.trim() ||
      i.instagram_url?.trim()
    );
  });

  readonly mapUrl = computed(() => {
    const address = this.info().address?.trim();
    if (!address) return null;
    return (
      'https://www.google.com/maps/search/?api=1&query=' +
      encodeURIComponent(address)
    );
  });

  constructor() {
    afterNextRender(() => this.observeReveal());
    if (!this.applyFromCache()) void this.loadSettings();
    this.syncSection();
  }

  private syncSection(): void {
    this.sections.setSection('contact', this.showSection());
  }

  private applyFromCache(): boolean {
    const cached = this.cache.peek<ContactInfo>(KEY);
    if (cached === undefined) return false;
    this.info.set(cached);
    this.syncSection();
    return true;
  }

  private async loadSettings(): Promise<void> {
    try {
      const merged = await this.cache.resolve(KEY, async () => {
        const { data, error } = await database
          .from('site_settings')
          .select('key, value');
        if (error) throw error;

        const base =
          environment.siteProfile === 'demo'
            ? { ...DEMO_CONTACT }
            : { ...EMPTY_CONTACT };
        const m = { ...base };
        for (const row of data ?? []) {
          if (row.key in m && row.value) {
            m[row.key as keyof ContactInfo] = row.value;
          }
        }
        return m;
      });
      this.info.set(merged);
      this.syncSection();
    } catch {
      // keep empty / demo defaults
      this.syncSection();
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
