import { Component, inject, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HlmInput } from '@schoolium/input';
import { HlmButton } from '@schoolium/button';
import { HlmLabel } from '@schoolium/label';
import type { NewsletterSubscriber } from '@schoolium/models';
import { DatabaseService } from '../../core/services/database.service';
import { SkeletonRows } from '../../shared/components/skeleton-rows/skeleton-rows';
import { PersianCountPipe } from '@schoolium/numerals-ui';

interface SettingsForm {
  primary_color: string;
  accent_color: string;
  instagram_url: string;
  telegram_url: string;
  rubika_url: string;
  phone: string;
  address: string;
  email: string;
}

const DEFAULT_PRIMARY_COLOR = '#5B2CE6';
const DEFAULT_ACCENT_COLOR = '#C6F432';

const FIELDS: {
  key: Exclude<keyof SettingsForm, 'primary_color' | 'accent_color'>;
  label: string;
  dir: 'ltr' | 'rtl';
  placeholder: string;
}[] = [
  {
    key: 'instagram_url',
    label: 'لینک اینستاگرام',
    dir: 'ltr',
    placeholder: 'https://instagram.com/...',
  },
  {
    key: 'telegram_url',
    label: 'لینک تلگرام',
    dir: 'ltr',
    placeholder: 'https://t.me/...',
  },
  {
    key: 'rubika_url',
    label: 'لینک روبیکا',
    dir: 'ltr',
    placeholder: 'https://rubika.ir/...',
  },
  { key: 'phone', label: 'تلفن', dir: 'ltr', placeholder: '021-...' },
  { key: 'address', label: 'آدرس', dir: 'rtl', placeholder: 'آدرس مدرسه' },
  { key: 'email', label: 'ایمیل', dir: 'ltr', placeholder: 'info@...' },
];

@Component({
  selector: 'gam-site-settings',
  imports: [
    FormsModule,
    HlmInput,
    HlmButton,
    HlmLabel,
    SkeletonRows,
    PersianCountPipe,
  ],
  templateUrl: './site-settings.html',
})
export class SiteSettings implements OnInit {
  private readonly database = inject(DatabaseService);

  protected readonly fields = FIELDS;
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly message = signal<{ text: string; error: boolean } | null>(
    null,
  );
  protected readonly form = signal<SettingsForm>({
    primary_color: DEFAULT_PRIMARY_COLOR,
    accent_color: DEFAULT_ACCENT_COLOR,
    instagram_url: '',
    telegram_url: '',
    rubika_url: '',
    phone: '',
    address: '',
    email: '',
  });
  protected readonly subscribers = signal<NewsletterSubscriber[]>([]);

  async ngOnInit() {
    await Promise.all([this.loadSettings(), this.loadSubscribers()]);
    this.loading.set(false);
  }

  protected setField(key: keyof SettingsForm, value: string) {
    this.form.update((f) => ({ ...f, [key]: value }));
    this.message.set(null);
  }

  protected resetColors() {
    this.form.update((f) => ({
      ...f,
      primary_color: DEFAULT_PRIMARY_COLOR,
      accent_color: DEFAULT_ACCENT_COLOR,
    }));
    this.message.set(null);
  }

  private async loadSettings() {
    const { data } = await this.database.client
      .from('site_settings')
      .select('key, value');
    if (data) {
      this.form.update((f) => {
        const next = { ...f };
        for (const row of data) {
          if (row.key in next && row.value) {
            next[row.key as keyof SettingsForm] = row.value;
          }
        }
        return next;
      });
    }
  }

  private async loadSubscribers() {
    const { data } = await this.database.client
      .from('newsletter_subscribers')
      .select('*')
      .order('created_at', { ascending: false });
    this.subscribers.set((data ?? []) as NewsletterSubscriber[]);
  }

  protected async save() {
    this.saving.set(true);
    this.message.set(null);
    try {
      const f = this.form();
      const rows = (Object.keys(f) as (keyof SettingsForm)[]).map((key) => ({
        key,
        value: f[key],
        updated_at: new Date().toISOString(),
      }));
      const { error } = await this.database.client
        .from('site_settings')
        .upsert(rows);
      if (error) throw error;
      this.message.set({ text: 'تغییرات با موفقیت ذخیره شد', error: false });
    } catch {
      this.message.set({ text: 'ذخیره تغییرات ناموفق بود', error: true });
    } finally {
      this.saving.set(false);
    }
  }

  protected async removeSubscriber(s: NewsletterSubscriber) {
    await this.database.client
      .from('newsletter_subscribers')
      .delete()
      .eq('id', s.id);
    await this.loadSubscribers();
  }
}
