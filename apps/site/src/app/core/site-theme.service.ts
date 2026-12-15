import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { environment } from '../../environments/environment';
import { database } from './database';
import { SiteProfileService } from './site-profile.service';
import { SsrCache } from './ssr-cache';

export interface SiteThemeConfig {
  primaryColor: string;
  accentColor: string;
  schoolName: string;
  heroTitle: string;
  heroSubtitle: string;
  heroImageUrl: string;
  heroStatValue: string;
  heroStatLabel: string;
}

const DEMO_DEFAULT_THEME: SiteThemeConfig = {
  primaryColor: '#5B2CE6',
  accentColor: '#C6F432',
  schoolName: 'مدرسه نمونه اسکولیوم',
  heroTitle: '',
  heroSubtitle: '',
  heroImageUrl: '',
  heroStatValue: '',
  heroStatLabel: '',
};

const SCHOOL_DEFAULT_THEME: SiteThemeConfig = {
  primaryColor: '#5B2CE6',
  accentColor: '#C6F432',
  schoolName: '',
  heroTitle: '',
  heroSubtitle: '',
  heroImageUrl: '',
  heroStatValue: '',
  heroStatLabel: '',
};

function baseTheme(): SiteThemeConfig {
  return environment.siteProfile === 'demo'
    ? { ...DEMO_DEFAULT_THEME }
    : { ...SCHOOL_DEFAULT_THEME };
}

const HEX_RE = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const CACHE_KEY = 'settings.theme.v1';

function expandHex(hex: string): string {
  const clean = hex.trim();
  if (!HEX_RE.test(clean)) return '';
  if (clean.length === 4) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  return clean;
}

function parseRgb(hex: string): [number, number, number] {
  const full = expandHex(hex) || '#5B2CE6';
  return [
    parseInt(full.slice(1, 3), 16),
    parseInt(full.slice(3, 5), 16),
    parseInt(full.slice(5, 7), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function readableInk(hex: string): '#FFFFFF' | '#131810' {
  return relativeLuminance(hex) > 0.36 ? '#131810' : '#FFFFFF';
}

function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = parseRgb(hex);
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parseRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

@Injectable({ providedIn: 'root' })
export class SiteThemeService {
  private readonly doc = inject(DOCUMENT);
  private readonly cache = inject(SsrCache);
  private readonly profile = inject(SiteProfileService);

  readonly config = signal<SiteThemeConfig>(baseTheme());

  init(): void {
    const cached = this.cache.peek<SiteThemeConfig>(CACHE_KEY);
    if (cached) {
      this.apply(cached);
      return;
    }
    this.apply(baseTheme());
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const merged = await this.cache.resolve(CACHE_KEY, async () => {
        const { data, error } = await database
          .from('site_settings')
          .select('key, value');
        if (error) throw error;

        const map = new Map<string, string>();
        for (const row of data ?? []) {
          if (row?.key && typeof row.value === 'string' && row.value.trim()) {
            map.set(String(row.key), row.value.trim());
          }
        }

        const primaryRaw =
          map.get('primary_color') || map.get('theme_primary') || '';
        const accentRaw =
          map.get('accent_color') || map.get('theme_accent') || '';

        const fallbackName =
          map.get('school_name') ||
          this.profile.context()?.name ||
          (environment.siteProfile === 'demo'
            ? DEMO_DEFAULT_THEME.schoolName
            : '');

        return {
          primaryColor:
            expandHex(primaryRaw) || DEMO_DEFAULT_THEME.primaryColor,
          accentColor: expandHex(accentRaw) || DEMO_DEFAULT_THEME.accentColor,
          schoolName: fallbackName,
          heroTitle: map.get('hero_title') || '',
          heroSubtitle: map.get('hero_subtitle') || '',
          heroImageUrl: map.get('hero_image_url') || '',
          heroStatValue: map.get('hero_stat_value') || '',
          heroStatLabel: map.get('hero_stat_label') || '',
        } satisfies SiteThemeConfig;
      });
      this.apply(merged);
    } catch {
      if (environment.siteProfile !== 'demo') {
        const ctx = this.profile.context();
        if (ctx?.name) {
          this.apply({ ...baseTheme(), schoolName: ctx.name });
        }
      }
    }
  }

  private apply(cfg: SiteThemeConfig): void {
    this.config.set(cfg);
    const root = this.doc?.documentElement;
    if (!root) return;

    const primary =
      expandHex(cfg.primaryColor) || DEMO_DEFAULT_THEME.primaryColor;
    const accent = expandHex(cfg.accentColor) || DEMO_DEFAULT_THEME.accentColor;
    const primaryInk = readableInk(primary);
    const accentInk = readableInk(accent);

    root.style.setProperty('--site-primary', primary);
    root.style.setProperty('--site-primary-hover', shadeHex(primary, 0.86));
    root.style.setProperty('--site-primary-soft', rgba(primary, 0.09));
    root.style.setProperty('--site-primary-border', rgba(primary, 0.22));
    root.style.setProperty('--site-primary-ink', primaryInk);
    root.style.setProperty(
      '--site-primary-ink-muted',
      primaryInk === '#FFFFFF'
        ? 'rgba(255, 255, 255, 0.86)'
        : 'rgba(19, 24, 16, 0.78)',
    );

    root.style.setProperty('--site-accent', accent);
    root.style.setProperty('--site-accent-hover', shadeHex(accent, 0.92));
    root.style.setProperty('--site-accent-soft', rgba(accent, 0.22));
    root.style.setProperty('--site-accent-ink', accentInk);
  }
}
