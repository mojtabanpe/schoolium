import { Injectable, inject } from '@angular/core';
import { database } from './database';
import { SiteHomeSectionsService } from './site-home-sections.service';
import { SiteProfileService } from './site-profile.service';

/** Loads home-section visibility for navbar on every route (not only `/`). */
@Injectable({ providedIn: 'root' })
export class SiteSectionsCatalogService {
  private readonly profile = inject(SiteProfileService);
  private readonly sections = inject(SiteHomeSectionsService);

  async refresh(): Promise<void> {
    if (this.profile.isDemoProfile) {
      for (const id of [
        'slider',
        'levels',
        'news',
        'facilities',
        'honors',
        'staff',
        'articles',
        'contact',
      ] as const) {
        this.sections.setSection(id, true);
      }
      return;
    }
    if (this.profile.loadState() !== 'ready') return;

    const [
      fields,
      facilities,
      news,
      staff,
      honors,
      articles,
      slides,
      settings,
    ] = await Promise.all([
      database.from('study_fields').select('id').eq('is_active', true).limit(1),
      database
        .from('facilities')
        .select('id')
        .eq('is_active', true)
        .is('parent_id', null)
        .limit(1),
      database
        .from('announcements')
        .select('id')
        .eq('is_published', true)
        .limit(1),
      database.from('site_staff').select('id').eq('is_active', true).limit(1),
      database.from('site_honors').select('id').eq('is_active', true).limit(1),
      database.from('articles').select('id').eq('is_published', true).limit(1),
      database.from('site_slides').select('id').eq('is_active', true).limit(1),
      database.from('site_settings').select('key, value'),
    ]);

    this.sections.setSection('levels', (fields.data?.length ?? 0) > 0);
    this.sections.setSection('facilities', (facilities.data?.length ?? 0) > 0);
    this.sections.setSection('news', (news.data?.length ?? 0) > 0);
    this.sections.setSection('staff', (staff.data?.length ?? 0) > 0);
    this.sections.setSection('honors', (honors.data?.length ?? 0) > 0);
    this.sections.setSection('articles', (articles.data?.length ?? 0) > 0);
    this.sections.setSection('slider', (slides.data?.length ?? 0) > 0);

    const map = new Map<string, string>();
    for (const row of settings.data ?? []) {
      if (row?.key && row.value) map.set(String(row.key), String(row.value));
    }
    const hasContact = !!(
      map.get('address')?.trim() ||
      map.get('phone')?.trim() ||
      map.get('email')?.trim() ||
      map.get('postal_code')?.trim() ||
      map.get('telegram_url')?.trim() ||
      map.get('instagram_url')?.trim() ||
      map.get('rubika_url')?.trim()
    );
    this.sections.setSection('contact', hasContact);
  }
}
