import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatCount } from '@schoolium/numerals';
import { environment } from '../../../environments/environment';
import { database } from '../../core/database';
import { SiteThemeService } from '../../core/site-theme.service';
import { SsrCache } from '../../core/ssr-cache';

export interface HeroStatData {
  value: string;
  label: string;
  avatars: string[];
}

interface StaffSummaryRow {
  photo_url?: string | null;
}

const HERO_STAFF_KEY = 'hero.staff.real.v1';

@Component({
  selector: 'gam-hero',
  imports: [RouterLink],
  templateUrl: './hero.html',
  styleUrl: './hero.scss',
})
export class HeroComponent {
  private readonly theme = inject(SiteThemeService);
  private readonly cache = inject(SsrCache);

  readonly config = this.theme.config;
  readonly imageFailed = signal(false);
  readonly staffStat = signal<HeroStatData | null>(null);

  /** School-uploaded photo if configured, else our own Iranian student cutout illustration. */
  readonly heroImageUrl = computed(() => {
    const configured = this.config().heroImageUrl?.trim();
    if (configured) return configured;
    return environment.siteProfile === 'demo' ? '/images/hero-student.png' : '';
  });

  /**
   * Real-data-only recessed hero stat card:
   * 1. Explicit real stat from school `site_settings` (`hero_stat_value` + `hero_stat_label`).
   * 2. Otherwise real active `staff_members` count + avatars from the database.
   * 3. Otherwise `null` (card is hidden completely — never fake numbers).
   */
  readonly heroStat = computed<HeroStatData | null>(() => {
    const cfg = this.config();
    if (cfg.heroStatValue && cfg.heroStatLabel) {
      return {
        value: cfg.heroStatValue,
        label: cfg.heroStatLabel,
        avatars: this.staffStat()?.avatars ?? [],
      };
    }
    return this.staffStat();
  });

  constructor() {
    const cached = this.cache.peek<HeroStatData | null>(HERO_STAFF_KEY);
    if (cached !== undefined) {
      this.staffStat.set(cached);
    } else {
      void this.loadRealStaffStat();
    }
  }

  onImageError(): void {
    this.imageFailed.set(true);
  }

  private async loadRealStaffStat(): Promise<void> {
    try {
      const result = await this.cache.resolve<HeroStatData | null>(
        HERO_STAFF_KEY,
        async () => {
          const { data, error } = await database
            .from('site_staff')
            .select('photo_url')
            .eq('is_active', true)
            .limit(100);
          if (error || !data || data.length === 0) return null;
          const rows = data as StaffSummaryRow[];
          const avatars = rows
            .map((r) => r.photo_url)
            .filter(
              (u): u is string => typeof u === 'string' && u.trim().length > 0,
            )
            .slice(0, 3);
          return {
            value: `${formatCount(rows.length)}+`,
            label: 'عضو کادر آموزشی فعال در مدرسه',
            avatars,
          };
        },
      );
      this.staffStat.set(result);
    } catch {
      this.staffStat.set(null);
    }
  }
}
